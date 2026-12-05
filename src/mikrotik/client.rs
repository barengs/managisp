use std::collections::HashMap;
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use md5::{Digest, Md5};
use rustls_pki_types::ServerName;
use tokio::io::{self, AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt, ReadBuf};
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_rustls::rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use tokio_rustls::rustls::pki_types::{CertificateDer, UnixTime};
use tokio_rustls::rustls::{ClientConfig, DigitallySignedStruct, Error as RustlsError, SignatureScheme};
use tokio_rustls::TlsConnector;

use super::protocol::{encode_length, parse_reply, read_length, ParsedReply};

#[derive(Debug)]
pub enum RouterosError {
    Io(io::Error),
    Timeout,
    AuthFailed(String),
    Trap(String),
    Fatal(String),
    Protocol(String),
}

impl std::fmt::Display for RouterosError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Io(e) => write!(f, "IO error: {e}"),
            Self::Timeout => write!(f, "Connection or read timeout"),
            Self::AuthFailed(m) => write!(f, "Authentication failed: {m}"),
            Self::Trap(m) => write!(f, "RouterOS API trap: {m}"),
            Self::Fatal(m) => write!(f, "RouterOS API fatal: {m}"),
            Self::Protocol(m) => write!(f, "Protocol error: {m}"),
        }
    }
}

impl std::error::Error for RouterosError {}

impl From<io::Error> for RouterosError {
    fn from(value: io::Error) -> Self {
        Self::Io(value)
    }
}

/// Permissive verifier for self-signed RouterOS API-SSL certificates (matching PHP `verify_peer => false`).
#[derive(Debug)]
struct NoCertVerifier;

impl ServerCertVerifier for NoCertVerifier {
    fn verify_server_cert(
        &self,
        _end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, RustlsError> {
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, RustlsError> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        vec![
            SignatureScheme::RSA_PKCS1_SHA256,
            SignatureScheme::ECDSA_NISTP256_SHA256,
            SignatureScheme::RSA_PSS_SHA256,
            SignatureScheme::ED25519,
        ]
    }
}

enum ApiStream {
    Plain(TcpStream),
    Tls(Box<tokio_rustls::client::TlsStream<TcpStream>>),
}

impl AsyncRead for ApiStream {
    fn poll_read(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        match self.get_mut() {
            Self::Plain(s) => Pin::new(s).poll_read(cx, buf),
            Self::Tls(s) => Pin::new(s).poll_read(cx, buf),
        }
    }
}

impl AsyncWrite for ApiStream {
    fn poll_write(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<io::Result<usize>> {
        match self.get_mut() {
            Self::Plain(s) => Pin::new(s).poll_write(cx, buf),
            Self::Tls(s) => Pin::new(s).poll_write(cx, buf),
        }
    }

    fn poll_flush(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        match self.get_mut() {
            Self::Plain(s) => Pin::new(s).poll_flush(cx),
            Self::Tls(s) => Pin::new(s).poll_flush(cx),
        }
    }

    fn poll_shutdown(self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        match self.get_mut() {
            Self::Plain(s) => Pin::new(s).poll_shutdown(cx),
            Self::Tls(s) => Pin::new(s).poll_shutdown(cx),
        }
    }
}

pub struct RouterosClient {
    stream: ApiStream,
    io_timeout: Duration,
}

impl RouterosClient {
    /// Checks TCP reachability and returns round-trip latency in milliseconds.
    pub async fn ping_tcp(host: &str, port: u16, timeout_secs: u64) -> Result<u128, String> {
        let addr = format!("{host}:{port}");
        let start = Instant::now();
        timeout(Duration::from_secs(timeout_secs), TcpStream::connect(&addr))
            .await
            .map_err(|_| format!("Connection timed out to {addr}"))?
            .map_err(|e| format!("Connection error to {addr}: {e}"))?;
        Ok(start.elapsed().as_millis())
    }

    /// Connects to RouterOS API (plain TCP or TLS) and performs dual-mode auth (pre/post v6.43).
    pub async fn connect(
        host: &str,
        port: u16,
        use_ssl: bool,
        username: &str,
        password: &str,
    ) -> Result<Self, RouterosError> {
        let connect_timeout = Duration::from_secs(8);
        let io_timeout = Duration::from_secs(10);
        let addr = format!("{host}:{port}");
        let tcp = timeout(connect_timeout, TcpStream::connect(&addr))
            .await
            .map_err(|_| RouterosError::Timeout)??;

        let stream = if use_ssl {
            let config = ClientConfig::builder()
                .dangerous()
                .with_custom_certificate_verifier(Arc::new(NoCertVerifier))
                .with_no_client_auth();
            let connector = TlsConnector::from(Arc::new(config));
            let server_name = ServerName::try_from(host.to_string())
                .unwrap_or_else(|_| ServerName::try_from("routeros.local".to_string()).unwrap());
            let tls = timeout(io_timeout, connector.connect(server_name, tcp))
                .await
                .map_err(|_| RouterosError::Timeout)??;
            ApiStream::Tls(Box::new(tls))
        } else {
            ApiStream::Plain(tcp)
        };

        let mut client = Self { stream, io_timeout };
        client.login(username, password).await?;
        Ok(client)
    }

    async fn login(&mut self, username: &str, password: &str) -> Result<(), RouterosError> {
        let words = [
            "/login".to_string(),
            format!("=name={username}"),
            format!("=password={password}"),
        ];
        self.write_sentence(&words).await?;
        let reply = self.read_reply_raw().await?;

        if !reply.traps.is_empty() {
            let msg = reply.traps[0]
                .get("message")
                .cloned()
                .unwrap_or_else(|| "invalid username or password".to_string());
            return Err(RouterosError::AuthFailed(msg));
        }

        // Pre-v6.43 challenge-response fallback
        if let Some(challenge_hex) = reply.ret {
            if challenge_hex.len() == 32 {
                let challenge = hex::decode(&challenge_hex)
                    .map_err(|e| RouterosError::Protocol(e.to_string()))?;
                let mut hasher = Md5::new();
                hasher.update([0u8]);
                hasher.update(password.as_bytes());
                hasher.update(&challenge);
                let digest = hex::encode(hasher.finalize());
                let response = format!("00{digest}");

                let challenge_words = [
                    "/login".to_string(),
                    format!("=name={username}"),
                    format!("=response={response}"),
                ];
                self.write_sentence(&challenge_words).await?;
                let second = self.read_reply_raw().await?;
                if !second.traps.is_empty() {
                    let msg = second.traps[0]
                        .get("message")
                        .cloned()
                        .unwrap_or_else(|| "legacy login failed".to_string());
                    return Err(RouterosError::AuthFailed(msg));
                }
            }
        }

        Ok(())
    }

    async fn write_sentence(&mut self, words: &[String]) -> Result<(), RouterosError> {
        let mut buf = Vec::new();
        for w in words {
            buf.extend_from_slice(&encode_length(w.len()));
            buf.extend_from_slice(w.as_bytes());
        }
        buf.push(0);

        timeout(self.io_timeout, self.stream.write_all(&buf))
            .await
            .map_err(|_| RouterosError::Timeout)??;
        timeout(self.io_timeout, self.stream.flush())
            .await
            .map_err(|_| RouterosError::Timeout)??;
        Ok(())
    }

    async fn read_sentence(&mut self) -> Result<Vec<String>, RouterosError> {
        let mut words = Vec::new();
        loop {
            let len = timeout(self.io_timeout, read_length(&mut self.stream))
                .await
                .map_err(|_| RouterosError::Timeout)??;
            if len == 0 {
                break;
            }
            let mut data = vec![0u8; len];
            timeout(self.io_timeout, self.stream.read_exact(&mut data))
                .await
                .map_err(|_| RouterosError::Timeout)??;
            words.push(String::from_utf8_lossy(&data).to_string());
        }
        Ok(words)
    }

    async fn read_reply_raw(&mut self) -> Result<ParsedReply, RouterosError> {
        let mut sentences = Vec::new();
        loop {
            let sentence = self.read_sentence().await?;
            let is_done = sentence.first().is_some_and(|w| w == "!done");
            let is_fatal = sentence.first().is_some_and(|w| w == "!fatal");
            sentences.push(sentence);
            if is_done || is_fatal {
                break;
            }
        }
        let parsed = parse_reply(&sentences);
        if let Some(fatal) = parsed.fatals.first() {
            return Err(RouterosError::Fatal(fatal.clone()));
        }
        Ok(parsed)
    }

    /// Executes a RouterOS API command and returns parsed `!re` rows.
    /// Keys starting with `?`, `~`, or `.` are encoded directly; all other keys use `=key=val`.
    pub async fn comm(
        &mut self,
        command: &str,
        args: &[(&str, &str)],
    ) -> Result<Vec<HashMap<String, String>>, RouterosError> {
        let reply = self.comm_raw(command, args).await?;
        if let Some(trap) = reply.traps.first() {
            let msg = trap
                .get("message")
                .cloned()
                .unwrap_or_else(|| "RouterOS command failed".to_string());
            return Err(RouterosError::Trap(msg));
        }
        Ok(reply.rows)
    }

    /// Executes a RouterOS API command and returns scalar `!done` `ret` (e.g. `count-only`).
    pub async fn comm_scalar(
        &mut self,
        command: &str,
        args: &[(&str, &str)],
    ) -> Result<Option<String>, RouterosError> {
        let reply = self.comm_raw(command, args).await?;
        if let Some(trap) = reply.traps.first() {
            let msg = trap
                .get("message")
                .cloned()
                .unwrap_or_else(|| "RouterOS command failed".to_string());
            return Err(RouterosError::Trap(msg));
        }
        Ok(reply.ret)
    }

    async fn comm_raw(
        &mut self,
        command: &str,
        args: &[(&str, &str)],
    ) -> Result<ParsedReply, RouterosError> {
        let mut words = Vec::with_capacity(1 + args.len());
        words.push(command.to_string());
        for (k, v) in args {
            if k.starts_with('?') {
                if v.is_empty() && !k.contains('=') {
                    words.push((*k).to_string());
                } else {
                    words.push(format!("{k}={v}"));
                }
            } else if k.starts_with('~') {
                words.push(format!("{k}~{v}"));
            } else if k.starts_with('.') {
                words.push(format!("{k}={v}"));
            } else if v.is_empty() && *k == "count-only" {
                words.push("=count-only=".to_string());
            } else if v.is_empty() && *k == "once" {
                words.push("=once=".to_string());
            } else {
                words.push(format!("={k}={v}"));
            }
        }
        self.write_sentence(&words).await?;
        self.read_reply_raw().await
    }
}
