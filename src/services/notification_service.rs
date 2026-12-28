use chrono::Utc;
use loco_rs::prelude::*;
use rustls_pki_types::ServerName;
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, QueryFilter, Set};
use serde::Serialize;
use std::sync::Arc;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::timeout;
use tokio_rustls::rustls::{ClientConfig, RootCertStore};
use tokio_rustls::TlsConnector;

use crate::{
    crypto::decrypt_secret,
    models::{notification_logs, notification_settings, ppp_secrets, routers},
};

pub const DEFAULT_TEMPLATE_INVOICE: &str =
    "<b>Tagihan Internet {paket}</b>\nPelanggan: <b>{nama}</b> ({username})\nNo. Invoice: <code>{invoice}</code>\nPeriode: {periode}\nTagihan: <b>{nominal}</b>\nJatuh Tempo: {jatuh_tempo}\nSaldo Anda: {saldo}";

pub const DEFAULT_TEMPLATE_PAYMENT: &str =
    "<b>Konfirmasi Pembayaran Lunas</b>\nTerima kasih <b>{nama}</b> ({username})\nNo. Kwitansi: <code>{no_bayar}</code>\nDibayar: <b>{nominal}</b>\nDiskon: {diskon}\nMasuk Saldo: {saldo_masuk}\nTotal Saldo Kini: {sisa_saldo}";

pub const DEFAULT_TEMPLATE_ISOLIR: &str =
    "<b>Info Status Layanan Internet</b>\nPelanggan: <b>{nama}</b> ({username})\nPaket: {paket}\nStatus: <b>{aksi}</b>\nKeterangan: {alasan}";

pub fn parse_http_url(url: &str) -> std::result::Result<(bool, String, u16, String), String> {
    let trimmed = url.trim();
    let (is_https, rest) = if let Some(r) = trimmed.strip_prefix("https://") {
        (true, r)
    } else if let Some(r) = trimmed.strip_prefix("http://") {
        (false, r)
    } else {
        return Err("URL harus diawali http:// atau https://".into());
    };

    let (host_port, path) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, "/"),
    };
    if host_port.is_empty() {
        return Err("Host URL tidak boleh kosong".into());
    }
    let (host, port) = if let Some((h, p)) = host_port.rsplit_once(':') {
        if let Ok(parsed) = p.parse::<u16>() {
            (h.to_string(), parsed)
        } else {
            (host_port.to_string(), if is_https { 443 } else { 80 })
        }
    } else {
        (host_port.to_string(), if is_https { 443 } else { 80 })
    };

    Ok((is_https, host, port, path.to_string()))
}

pub fn normalize_wa_phone(raw: &str) -> String {
    let digits: String = raw.chars().filter(|c| c.is_ascii_digit()).collect();
    if let Some(rest) = digits.strip_prefix('0') {
        format!("62{rest}")
    } else if digits.starts_with("62") {
        digits
    } else if !digits.is_empty() {
        format!("62{digits}")
    } else {
        String::new()
    }
}

pub fn render_template(template: &str, vars: &[(&str, &str)]) -> String {
    let mut out = template.to_string();
    for (k, v) in vars {
        let placeholder = format!("{{{k}}}");
        out = out.replace(&placeholder, v);
    }
    out
}

pub fn format_idr(val: i64) -> String {
    let abs = val.abs().to_string();
    let mut grouped = String::new();
    for (i, ch) in abs.chars().rev().enumerate() {
        if i > 0 && i % 3 == 0 {
            grouped.push('.');
        }
        grouped.push(ch);
    }
    let rev: String = grouped.chars().rev().collect();
    if val < 0 {
        format!("-Rp {rev}")
    } else {
        format!("Rp {rev}")
    }
}

fn tls_client_config() -> Arc<ClientConfig> {
    let root_store = RootCertStore {
        roots: webpki_roots::TLS_SERVER_ROOTS.to_vec(),
    };
    Arc::new(
        ClientConfig::builder()
            .with_root_certificates(root_store)
            .with_no_client_auth(),
    )
}

pub async fn http_post_json(
    url: &str,
    headers: &[(&str, &str)],
    json_body: &str,
) -> std::result::Result<(u16, String), String> {
    let (is_https, host, port, path) = parse_http_url(url)?;
    let addr = format!("{host}:{port}");
    let tcp = timeout(Duration::from_secs(8), TcpStream::connect(&addr))
        .await
        .map_err(|_| format!("Koneksi timeout ke {addr}"))?
        .map_err(|e| format!("Gagal konek ke {addr}: {e}"))?;

    let mut req = format!(
        "POST {path} HTTP/1.1\r\nHost: {host}\r\nUser-Agent: ManagISP/1.0\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n",
        json_body.len()
    );
    for (k, v) in headers {
        req.push_str(&format!("{k}: {v}\r\n"));
    }
    req.push_str("\r\n");
    req.push_str(json_body);

    let mut raw_resp = Vec::new();
    if is_https {
        let server_name = ServerName::try_from(host.clone())
            .map_err(|_| format!("Nama host TLS tidak valid: {host}"))?;
        let connector = TlsConnector::from(tls_client_config());
        let mut tls_stream = timeout(Duration::from_secs(8), connector.connect(server_name, tcp))
            .await
            .map_err(|_| format!("TLS handshake timeout ke {host}"))?
            .map_err(|e| format!("TLS error ke {host}: {e}"))?;
        tls_stream
            .write_all(req.as_bytes())
            .await
            .map_err(|e| format!("HTTP write error: {e}"))?;
        timeout(Duration::from_secs(10), tls_stream.read_to_end(&mut raw_resp))
            .await
            .map_err(|_| "Timeout membaca respons server".to_string())?
            .map_err(|e| format!("HTTP read error: {e}"))?;
    } else {
        let mut plain = tcp;
        plain
            .write_all(req.as_bytes())
            .await
            .map_err(|e| format!("HTTP write error: {e}"))?;
        timeout(Duration::from_secs(10), plain.read_to_end(&mut raw_resp))
            .await
            .map_err(|_| "Timeout membaca respons server".to_string())?
            .map_err(|e| format!("HTTP read error: {e}"))?;
    }

    let text = String::from_utf8_lossy(&raw_resp).to_string();
    let (head, body) = text
        .split_once("\r\n\r\n")
        .or_else(|| text.split_once("\n\n"))
        .unwrap_or((text.as_str(), ""));
    let status_code = head
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|c| c.parse::<u16>().ok())
        .unwrap_or(0);

    Ok((status_code, body.trim().to_string()))
}

pub async fn get_or_create_global_settings(
    db: &DatabaseConnection,
) -> Result<notification_settings::Model> {
    get_or_create_global_settings_for_tenant(db, 1).await
}

pub async fn get_or_create_global_settings_for_tenant(
    db: &DatabaseConnection,
    tenant_id: i32,
) -> Result<notification_settings::Model> {
    if let Some(existing) = notification_settings::Entity::find()
        .filter(notification_settings::Column::TenantId.eq(tenant_id))
        .filter(notification_settings::Column::RouterId.is_null())
        .one(db)
        .await?
    {
        return Ok(existing);
    }

    let created = notification_settings::ActiveModel {
        tenant_id: Set(tenant_id),
        router_id: Set(None),
        telegram_enabled: Set(false),
        telegram_bot_token_enc: Set(String::new()),
        telegram_default_chat_id: Set(String::new()),
        telegram_parse_mode: Set("HTML".to_string()),
        wa_enabled: Set(false),
        wa_provider: Set("waha".to_string()),
        wa_base_url: Set("http://127.0.0.1:3000".to_string()),
        wa_session_name: Set("default".to_string()),
        wa_api_key_enc: Set(String::new()),
        wa_delay_sec: Set(6),
        notify_on_invoice: Set(true),
        notify_on_payment: Set(true),
        notify_on_isolir: Set(true),
        notify_on_olt_los: Set(true),
        notify_on_router_down: Set(true),
        template_invoice: Set(DEFAULT_TEMPLATE_INVOICE.to_string()),
        template_payment: Set(DEFAULT_TEMPLATE_PAYMENT.to_string()),
        template_isolir: Set(DEFAULT_TEMPLATE_ISOLIR.to_string()),
        updated_at: Set(Utc::now().fixed_offset()),
        ..Default::default()
    }
    .insert(db)
    .await?;

    Ok(created)
}

pub async fn effective_settings_for_router(
    db: &DatabaseConnection,
    router_id: Option<i32>,
) -> Result<notification_settings::Model> {
    let mut tenant_id = 1;
    if let Some(rid) = router_id.filter(|&r| r > 0) {
        if let Some(r) = routers::Entity::find_by_id(rid).one(db).await? {
            tenant_id = r.tenant_id;
        }
        if let Some(s) = notification_settings::Entity::find()
            .filter(notification_settings::Column::TenantId.eq(tenant_id))
            .filter(notification_settings::Column::RouterId.eq(rid))
            .one(db)
            .await?
        {
            return Ok(s);
        }
    }
    get_or_create_global_settings_for_tenant(db, tenant_id).await
}

pub async fn effective_settings_for_tenant(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id: Option<i32>,
) -> Result<notification_settings::Model> {
    if let Some(rid) = router_id.filter(|&r| r > 0) {
        if let Some(s) = notification_settings::Entity::find()
            .filter(notification_settings::Column::TenantId.eq(tenant_id))
            .filter(notification_settings::Column::RouterId.eq(rid))
            .one(db)
            .await?
        {
            return Ok(s);
        }
    }
    get_or_create_global_settings_for_tenant(db, tenant_id).await
}

#[derive(Debug, Serialize)]
pub struct TelegramTestResult {
    pub ok: bool,
    pub bot_username: Option<String>,
    pub message_sent: bool,
    pub message: String,
}

pub async fn send_telegram_direct(
    token: &str,
    chat_id: &str,
    text: &str,
    parse_mode: &str,
) -> std::result::Result<(), String> {
    let tok = token.trim();
    let cid = chat_id.trim();
    if tok.is_empty() || cid.is_empty() {
        return Err("Bot Token atau Chat ID Telegram kosong".into());
    }
    let url = format!("https://api.telegram.org/bot{tok}/sendMessage");
    let mut payload = serde_json::json!({
        "chat_id": cid,
        "text": text,
    });
    if !parse_mode.trim().is_empty() && !parse_mode.eq_ignore_ascii_case("text") {
        payload["parse_mode"] = serde_json::Value::String(parse_mode.to_string());
    }
    let (status, body) = http_post_json(&url, &[], &payload.to_string()).await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        let desc = serde_json::from_str::<serde_json::Value>(&body)
            .ok()
            .and_then(|v| v.get("description").and_then(|d| d.as_str()).map(str::to_string))
            .unwrap_or(body);
        Err(format!("Telegram HTTP {status}: {desc}"))
    }
}

pub async fn test_telegram_connection(
    token: &str,
    chat_id: Option<&str>,
    parse_mode: &str,
) -> TelegramTestResult {
    let tok = token.trim();
    if tok.is_empty() {
        return TelegramTestResult {
            ok: false,
            bot_username: None,
            message_sent: false,
            message: "Bot Token Telegram belum diisi".into(),
        };
    }

    let get_me_url = format!("https://api.telegram.org/bot{tok}/getMe");
    let bot_username = match http_post_json(&get_me_url, &[], "{}").await {
        Ok((status, body)) if (200..300).contains(&status) => {
            serde_json::from_str::<serde_json::Value>(&body)
                .ok()
                .and_then(|v| v.get("result")?.get("username")?.as_str().map(str::to_string))
        }
        Ok((status, body)) => {
            return TelegramTestResult {
                ok: false,
                bot_username: None,
                message_sent: false,
                message: format!("Token ditolak Telegram (HTTP {status}): {body}"),
            };
        }
        Err(e) => {
            return TelegramTestResult {
                ok: false,
                bot_username: None,
                message_sent: false,
                message: e,
            };
        }
    };

    if let Some(cid) = chat_id.map(str::trim).filter(|s| !s.is_empty()) {
        let sample = format!(
            "<b>ManagISP Bot Terhubung!</b>\nBot: @{}\nSiap mengirim notifikasi billing, pembayaran, dan monitoring.",
            bot_username.as_deref().unwrap_or("bot")
        );
        match send_telegram_direct(tok, cid, &sample, parse_mode).await {
            Ok(()) => TelegramTestResult {
                ok: true,
                bot_username,
                message_sent: true,
                message: format!("Bot terverifikasi dan pesan uji terkirim ke Chat ID {cid}."),
            },
            Err(e) => TelegramTestResult {
                ok: false,
                bot_username,
                message_sent: false,
                message: format!("Token valid, namun gagal kirim ke Chat ID {cid}: {e}"),
            },
        }
    } else {
        TelegramTestResult {
            ok: true,
            bot_username: bot_username.clone(),
            message_sent: false,
            message: format!(
                "Bot Telegram @{} valid dan terhubung! Isi Chat ID lalu test ulang untuk mengirim pesan uji.",
                bot_username.unwrap_or_default()
            ),
        }
    }
}

pub async fn send_whatsapp_direct(
    provider: &str,
    base_url: &str,
    session_name: &str,
    api_key: &str,
    phone_raw: &str,
    text: &str,
) -> std::result::Result<(), String> {
    let phone = normalize_wa_phone(phone_raw);
    if phone.is_empty() {
        return Err("Nomor HP/WhatsApp tujuan tidak valid".into());
    }
    let base = base_url.trim().trim_end_matches('/');
    if base.is_empty() && provider != "fonnte" {
        return Err("Base URL WA Gateway belum diisi".into());
    }

    let (url, hdrs, body): (String, Vec<(&str, String)>, serde_json::Value) = match provider {
        "waha" => (
            format!("{base}/api/sendText"),
            if api_key.is_empty() {
                vec![]
            } else {
                vec![("X-Api-Key", api_key.to_string())]
            },
            serde_json::json!({
                "session": if session_name.is_empty() { "default" } else { session_name },
                "chatId": format!("{phone}@c.us"),
                "text": text,
            }),
        ),
        "go_whatsapp" => (
            format!("{base}/send/message"),
            if api_key.is_empty() {
                vec![]
            } else {
                vec![("Authorization", format!("Bearer {api_key}"))]
            },
            serde_json::json!({
                "phone": format!("{phone}@s.whatsapp.net"),
                "message": text,
            }),
        ),
        "evolution" => (
            format!(
                "{base}/message/sendText/{}",
                if session_name.is_empty() { "default" } else { session_name }
            ),
            if api_key.is_empty() {
                vec![]
            } else {
                vec![("apikey", api_key.to_string())]
            },
            serde_json::json!({
                "number": phone,
                "text": text,
            }),
        ),
        "fonnte" => (
            if base.is_empty() {
                "https://api.fonnte.com/send".to_string()
            } else {
                base.to_string()
            },
            vec![("Authorization", api_key.to_string())],
            serde_json::json!({
                "target": phone,
                "message": text,
            }),
        ),
        _ => (
            base.to_string(),
            if api_key.is_empty() {
                vec![]
            } else {
                vec![("Authorization", format!("Bearer {api_key}"))]
            },
            serde_json::json!({
                "phone": phone,
                "message": text,
            }),
        ),
    };

    let hdr_refs: Vec<(&str, &str)> = hdrs.iter().map(|(k, v)| (*k, v.as_str())).collect();
    let (status, resp) = http_post_json(&url, &hdr_refs, &body.to_string()).await?;
    if (200..300).contains(&status) {
        Ok(())
    } else {
        Err(format!("WA Gateway HTTP {status}: {resp}"))
    }
}

async fn write_log(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id: Option<i32>,
    ppp_secret_id: Option<i32>,
    channel: &str,
    event_type: &str,
    recipient: &str,
    message: &str,
    res: &std::result::Result<(), String>,
) {
    let _ = notification_logs::ActiveModel {
        tenant_id: Set(tenant_id),
        router_id: Set(router_id),
        ppp_secret_id: Set(ppp_secret_id),
        channel: Set(channel.to_string()),
        event_type: Set(event_type.to_string()),
        recipient: Set(recipient.to_string()),
        message: Set(message.to_string()),
        status: Set(if res.is_ok() { "sent" } else { "failed" }.to_string()),
        error_message: Set(res.as_ref().err().cloned()),
        sent_at: Set(Utc::now().fixed_offset()),
        ..Default::default()
    }
    .insert(db)
    .await;
}

/// Converts basic Telegram HTML tags cleanly for plain-text WA output.
pub fn html_to_plain_text(input: &str) -> String {
    input
        .replace("<b>", "*")
        .replace("</b>", "*")
        .replace("<code>", "`")
        .replace("</code>", "`")
}

pub async fn dispatch_notification_for_event(
    db: &DatabaseConnection,
    router_id: Option<i32>,
    secret: Option<&ppp_secrets::Model>,
    event_type: &str,
    message: &str,
) {
    let Ok(cfg) = effective_settings_for_router(db, router_id).await else {
        return;
    };

    let enabled_for_event = match event_type {
        "invoice" => cfg.notify_on_invoice,
        "payment" => cfg.notify_on_payment,
        "isolir" => cfg.notify_on_isolir,
        "olt_alert" => cfg.notify_on_olt_los,
        "router_alert" => cfg.notify_on_router_down,
        _ => true,
    };
    if !enabled_for_event {
        return;
    }

    let secret_id = secret.map(|s| s.id);

    if cfg.telegram_enabled {
        let token = decrypt_secret(&cfg.telegram_bot_token_enc).unwrap_or_default();
        let mut targets = Vec::new();
        if let Some(cust_cid) = secret
            .and_then(|s| s.telegram_chat_id.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            targets.push(cust_cid.to_string());
        }
        let admin_cid = cfg.telegram_default_chat_id.trim().to_string();
        if !admin_cid.is_empty() && !targets.contains(&admin_cid) {
            targets.push(admin_cid);
        }

        for cid in targets {
            let res = send_telegram_direct(&token, &cid, message, &cfg.telegram_parse_mode).await;
            write_log(db, cfg.tenant_id, router_id, secret_id, "telegram", event_type, &cid, message, &res).await;
        }
    }

    if cfg.wa_enabled {
        if let Some(phone) = secret
            .and_then(|s| s.no_hp.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let key = decrypt_secret(&cfg.wa_api_key_enc).unwrap_or_default();
            let wa_text = html_to_plain_text(message);
            let res = send_whatsapp_direct(
                &cfg.wa_provider,
                &cfg.wa_base_url,
                &cfg.wa_session_name,
                &key,
                phone,
                &wa_text,
            )
            .await;
            write_log(db, cfg.tenant_id, router_id, secret_id, "whatsapp", event_type, phone, &wa_text, &res).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_indonesian_wa_numbers_and_urls() {
        assert_eq!(normalize_wa_phone("0812-3456-7890"), "6281234567890");
        assert_eq!(normalize_wa_phone("+62 813 1111 2222"), "6281311112222");

        let (tls, host, port, path) =
            parse_http_url("https://api.telegram.org/bot123:abc/sendMessage").unwrap();
        assert!(tls);
        assert_eq!(host, "api.telegram.org");
        assert_eq!(port, 443);
        assert_eq!(path, "/bot123:abc/sendMessage");

        let (tls2, host2, port2, path2) = parse_http_url("http://127.0.0.1:3000/api/sendText").unwrap();
        assert!(!tls2);
        assert_eq!(host2, "127.0.0.1");
        assert_eq!(port2, 3000);
        assert_eq!(path2, "/api/sendText");
    }

    #[test]
    fn renders_billing_template_placeholders() {
        let out = render_template(
            "Halo {nama}, tagihan {nominal}, saldo {saldo}",
            &[("nama", "Budi"), ("nominal", "Rp 100.000"), ("saldo", "Rp 50.000")],
        );
        assert_eq!(out, "Halo Budi, tagihan Rp 100.000, saldo Rp 50.000");
        assert_eq!(format_idr(150_000), "Rp 150.000");
    }
}
