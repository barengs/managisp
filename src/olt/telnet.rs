use dashmap::DashMap;
use std::{
    sync::{Arc, OnceLock},
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    sync::Mutex,
};

static OLT_LOCKS: OnceLock<DashMap<i32, Arc<Mutex<()>>>> = OnceLock::new();

pub fn olt_session_lock(olt_id: i32) -> Arc<Mutex<()>> {
    let map = OLT_LOCKS.get_or_init(DashMap::new);
    map.entry(olt_id)
        .or_insert_with(|| Arc::new(Mutex::new(())))
        .clone()
}

/// Strips RFC 854 Telnet IAC commands while preparing polite refusals (WONT / DONT).
pub fn filter_telnet_iac(raw: &[u8], replies: &mut Vec<u8>) -> Vec<u8> {
    let mut clean = Vec::with_capacity(raw.len());
    let mut i = 0;
    while i < raw.len() {
        if raw[i] == 0xFF && i + 1 < raw.len() {
            let cmd = raw[i + 1];
            match cmd {
                // WILL (251) / WONT (252) / DO (253) / DONT (254)
                251..=254 if i + 2 < raw.len() => {
                    let opt = raw[i + 2];
                    if cmd == 253 {
                        // DO -> WONT (except Suppress Go Ahead = 3)
                        replies.extend_from_slice(&[0xFF, if opt == 3 { 251 } else { 252 }, opt]);
                    } else if cmd == 251 {
                        // WILL -> DO for ECHO(1)/SGA(3), else DONT
                        replies.extend_from_slice(&[
                            0xFF,
                            if opt == 1 || opt == 3 { 253 } else { 254 },
                            opt,
                        ]);
                    }
                    i += 3;
                }
                // Subnegotiation IAC SB ... IAC SE
                250 => {
                    i += 2;
                    while i + 1 < raw.len() {
                        if raw[i] == 0xFF && raw[i + 1] == 0xF0 {
                            i += 2;
                            break;
                        }
                        i += 1;
                    }
                }
                _ => i += 2,
            }
        } else {
            clean.push(raw[i]);
            i += 1;
        }
    }
    clean
}

/// Strips ANSI CSI escape sequences so CLI outputs from ZTE/Huawei/VSOL parse cleanly.
pub fn strip_ansi_sequences(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\x1b' {
            if chars.peek() == Some(&'[') {
                chars.next();
                for nc in chars.by_ref() {
                    if ('@'..='~').contains(&nc) {
                        break;
                    }
                }
            }
        } else if c != '\r' && c != '\0' {
            out.push(c);
        }
    }
    out
}

pub struct TelnetClient {
    stream: TcpStream,
}

impl TelnetClient {
    pub async fn connect(host: &str, port: i32, timeout_ms: u64) -> Result<Self, String> {
        let addr = format!("{host}:{port}");
        let stream = tokio::time::timeout(Duration::from_millis(timeout_ms), TcpStream::connect(&addr))
            .await
            .map_err(|_| format!("Koneksi Telnet TCP timeout ke {addr}"))?
            .map_err(|e| format!("Gagal terhubung Telnet ke {addr}: {e}"))?;
        Ok(Self { stream })
    }

    async fn read_until_any(&mut self, markers: &[&str], timeout_ms: u64) -> Result<String, String> {
        let mut acc = String::new();
        let mut buf = [0u8; 4096];
        let deadline = tokio::time::Instant::now() + Duration::from_millis(timeout_ms);

        loop {
            let now = tokio::time::Instant::now();
            if now >= deadline {
                break;
            }
            let rem = deadline - now;
            match tokio::time::timeout(rem.min(Duration::from_millis(450)), self.stream.read(&mut buf)).await {
                Ok(Ok(0)) => break,
                Ok(Ok(n)) => {
                    let mut replies = Vec::new();
                    let clean = filter_telnet_iac(&buf[..n], &mut replies);
                    if !replies.is_empty() {
                        let _ = self.stream.write_all(&replies).await;
                    }
                    let text = strip_ansi_sequences(&String::from_utf8_lossy(&clean));
                    acc.push_str(&text);

                    let lower = acc.to_lowercase();
                    if lower.contains("--more--") || lower.contains("---- more ----") || lower.contains("press any key") {
                        let _ = self.stream.write_all(b" ").await;
                    }
                    if markers.iter().any(|m| {
                        let ml = m.to_lowercase();
                        lower.trim_end().ends_with(&ml) || lower.lines().last().is_some_and(|l| l.trim_end().ends_with(&ml))
                    }) {
                        break;
                    }
                }
                Ok(Err(e)) => return Err(format!("Telnet read error: {e}")),
                Err(_) => {
                    // Idle pause: if we already have prompt-like ending or enough banner, check carefully
                    let trimmed = acc.trim_end();
                    if trimmed.ends_with('#') || trimmed.ends_with('>') || trimmed.ends_with(':') {
                        break;
                    }
                }
            }
        }
        Ok(acc)
    }

    async fn send_line(&mut self, line: &str) -> Result<(), String> {
        let payload = format!("{line}\r\n");
        self.stream
            .write_all(payload.as_bytes())
            .await
            .map_err(|e| format!("Telnet write error: {e}"))?;
        let _ = self.stream.flush().await;
        Ok(())
    }

    pub async fn login(
        &mut self,
        username: &str,
        password: &str,
        enable_password: Option<&str>,
        pre_commands: &[&str],
    ) -> Result<String, String> {
        let banner = self
            .read_until_any(&["username:", "login:", "user name:", "user:", "password:", ">", "#"], 3500)
            .await?;
        let lower_b = banner.to_lowercase();

        if lower_b.contains("username") || lower_b.contains("login") || lower_b.contains("user") {
            self.send_line(username).await?;
            let after_user = self
                .read_until_any(&["password:", ">", "#"], 3000)
                .await?;
            if after_user.to_lowercase().contains("password") {
                self.send_line(password).await?;
            }
        } else if lower_b.contains("password") {
            self.send_line(password).await?;
        }

        let after_login = self
            .read_until_any(&[">", "#", "failed", "incorrect", "invalid", "error"], 3500)
            .await?;
        let lower_after = after_login.to_lowercase();
        if lower_after.contains("incorrect")
            || lower_after.contains("login failed")
            || lower_after.contains("authentication failed")
        {
            return Err("Username atau password Telnet OLT ditolak".into());
        }

        if after_login.trim_end().ends_with('>') {
            self.send_line("enable").await?;
            let en_resp = self.read_until_any(&["password:", "#", ">"], 2500).await?;
            if en_resp.to_lowercase().contains("password") {
                let en_pw = enable_password.filter(|s| !s.is_empty()).unwrap_or(password);
                self.send_line(en_pw).await?;
                let _ = self.read_until_any(&["#", ">"], 2500).await?;
            }
        }

        for cmd in pre_commands {
            let _ = self.exec(cmd, 2000).await;
        }

        Ok(banner.trim().to_string())
    }

    pub async fn exec(&mut self, command: &str, timeout_ms: u64) -> Result<String, String> {
        self.send_line(command).await?;
        self.read_until_any(&["#", ">", ")#"], timeout_ms).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_ansi_and_iac() {
        let mut replies = Vec::new();
        let raw = [0xFF, 0xFD, 0x18, b'Z', b'T', b'E', 0xFF, 0xFB, 0x01];
        let clean = filter_telnet_iac(&raw, &mut replies);
        assert_eq!(clean, b"ZTE");
        // DO 0x18 -> WONT 0x18; WILL 0x01 -> DO 0x01
        assert_eq!(replies, vec![0xFF, 0xFC, 0x18, 0xFF, 0xFD, 0x01]);

        let ansi = "\x1b[1;32mOnline\x1b[0m\r\n--More--";
        assert_eq!(strip_ansi_sequences(ansi), "Online\n--More--");
    }
}
