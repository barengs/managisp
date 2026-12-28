use axum::{extract::Query, http::StatusCode};
use chrono::Utc;
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder,
    QuerySelect, Set,
};
use serde::Deserialize;

use crate::{
    crypto::{decrypt_secret, encrypt_secret},
    models::{notification_logs, notification_settings, ppp_secrets},
    services::notification_service::{
        effective_settings_for_tenant, get_or_create_global_settings_for_tenant,
        html_to_plain_text, send_telegram_direct, send_whatsapp_direct, test_telegram_connection,
        DEFAULT_TEMPLATE_INVOICE, DEFAULT_TEMPLATE_ISOLIR, DEFAULT_TEMPLATE_PAYMENT,
    },
    tenant_ctx::TenantAuth,
};

fn bad_request(msg: impl Into<String>) -> Result<Response> {
    Ok((
        StatusCode::BAD_REQUEST,
        axum::Json(serde_json::json!({ "error": msg.into() })),
    )
        .into_response())
}

#[derive(Deserialize)]
pub struct NotificationQuery {
    pub router_id: Option<i32>,
}

#[derive(Deserialize)]
pub struct SaveNotificationSettingsPayload {
    pub router_id: Option<i32>,
    pub telegram_enabled: bool,
    pub telegram_bot_token: Option<String>,
    pub telegram_default_chat_id: Option<String>,
    pub telegram_parse_mode: Option<String>,
    pub wa_enabled: bool,
    pub wa_provider: Option<String>,
    pub wa_base_url: Option<String>,
    pub wa_session_name: Option<String>,
    pub wa_api_key: Option<String>,
    pub wa_delay_sec: Option<i32>,
    pub notify_on_invoice: Option<bool>,
    pub notify_on_payment: Option<bool>,
    pub notify_on_isolir: Option<bool>,
    pub notify_on_olt_los: Option<bool>,
    pub notify_on_router_down: Option<bool>,
    pub template_invoice: Option<String>,
    pub template_payment: Option<String>,
    pub template_isolir: Option<String>,
}

#[derive(Deserialize)]
pub struct TestTelegramPayload {
    pub router_id: Option<i32>,
    pub bot_token: Option<String>,
    pub chat_id: Option<String>,
    pub parse_mode: Option<String>,
}

#[derive(Deserialize)]
pub struct TestWhatsappPayload {
    pub router_id: Option<i32>,
    pub provider: Option<String>,
    pub base_url: Option<String>,
    pub session_name: Option<String>,
    pub api_key: Option<String>,
    pub target_phone: String,
    pub message: Option<String>,
}

#[derive(Deserialize)]
pub struct SendManualPayload {
    pub router_id: Option<i32>,
    pub ppp_secret_id: Option<i32>,
    pub channel: String, // "telegram" | "whatsapp" | "both"
    pub recipient: Option<String>,
    pub message: String,
}

async fn get_settings(
    auth: TenantAuth,
    Query(q): Query<NotificationQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("notifications")?;
    if let Some(rid) = q.router_id.filter(|&r| r > 0) {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let s = effective_settings_for_tenant(&ctx.db, auth.tenant_id(), q.router_id).await?;
    format::json(serde_json::json!({
        "id": s.id,
        "router_id": s.router_id,
        "telegram_enabled": s.telegram_enabled,
        "has_telegram_token": !s.telegram_bot_token_enc.is_empty(),
        "telegram_default_chat_id": s.telegram_default_chat_id,
        "telegram_parse_mode": s.telegram_parse_mode,
        "wa_enabled": s.wa_enabled,
        "wa_provider": s.wa_provider,
        "wa_base_url": s.wa_base_url,
        "wa_session_name": s.wa_session_name,
        "has_wa_api_key": !s.wa_api_key_enc.is_empty(),
        "wa_delay_sec": s.wa_delay_sec,
        "notify_on_invoice": s.notify_on_invoice,
        "notify_on_payment": s.notify_on_payment,
        "notify_on_isolir": s.notify_on_isolir,
        "notify_on_olt_los": s.notify_on_olt_los,
        "notify_on_router_down": s.notify_on_router_down,
        "template_invoice": if s.template_invoice.is_empty() { DEFAULT_TEMPLATE_INVOICE } else { &s.template_invoice },
        "template_payment": if s.template_payment.is_empty() { DEFAULT_TEMPLATE_PAYMENT } else { &s.template_payment },
        "template_isolir": if s.template_isolir.is_empty() { DEFAULT_TEMPLATE_ISOLIR } else { &s.template_isolir },
        "updated_at": s.updated_at,
    }))
}

async fn save_settings(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<SaveNotificationSettingsPayload>,
) -> Result<Response> {
    auth.require_module("notifications")?;
    let tid = auth.tenant_id();
    let target_rid = body.router_id.filter(|&r| r > 0);
    if let Some(rid) = target_rid {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let existing = if let Some(rid) = target_rid {
        notification_settings::Entity::find()
            .filter(notification_settings::Column::TenantId.eq(tid))
            .filter(notification_settings::Column::RouterId.eq(rid))
            .one(&ctx.db)
            .await?
    } else {
        Some(get_or_create_global_settings_for_tenant(&ctx.db, tid).await?)
    };

    let now = Utc::now().fixed_offset();
    let saved = if let Some(ex) = existing {
        let mut am: notification_settings::ActiveModel = ex.into_active_model();
        am.telegram_enabled = Set(body.telegram_enabled);
        if let Some(tok) = body.telegram_bot_token.as_deref() {
            if !tok.trim().is_empty() {
                am.telegram_bot_token_enc =
                    Set(encrypt_secret(tok.trim()).map_err(|_| Error::InternalServerError)?);
            }
        }
        if let Some(cid) = body.telegram_default_chat_id {
            am.telegram_default_chat_id = Set(cid.trim().to_string());
        }
        if let Some(pm) = body.telegram_parse_mode {
            am.telegram_parse_mode = Set(pm);
        }
        am.wa_enabled = Set(body.wa_enabled);
        if let Some(p) = body.wa_provider {
            am.wa_provider = Set(p);
        }
        if let Some(u) = body.wa_base_url {
            am.wa_base_url = Set(u.trim().to_string());
        }
        if let Some(sn) = body.wa_session_name {
            am.wa_session_name = Set(sn.trim().to_string());
        }
        if let Some(k) = body.wa_api_key.as_deref() {
            if !k.trim().is_empty() {
                am.wa_api_key_enc =
                    Set(encrypt_secret(k.trim()).map_err(|_| Error::InternalServerError)?);
            }
        }
        if let Some(d) = body.wa_delay_sec {
            am.wa_delay_sec = Set(d.clamp(1, 120));
        }
        if let Some(v) = body.notify_on_invoice {
            am.notify_on_invoice = Set(v);
        }
        if let Some(v) = body.notify_on_payment {
            am.notify_on_payment = Set(v);
        }
        if let Some(v) = body.notify_on_isolir {
            am.notify_on_isolir = Set(v);
        }
        if let Some(v) = body.notify_on_olt_los {
            am.notify_on_olt_los = Set(v);
        }
        if let Some(v) = body.notify_on_router_down {
            am.notify_on_router_down = Set(v);
        }
        if let Some(t) = body.template_invoice {
            am.template_invoice = Set(t);
        }
        if let Some(t) = body.template_payment {
            am.template_payment = Set(t);
        }
        if let Some(t) = body.template_isolir {
            am.template_isolir = Set(t);
        }
        am.updated_at = Set(now);
        am.update(&ctx.db).await?
    } else {
        let tok_enc = encrypt_secret(body.telegram_bot_token.as_deref().unwrap_or("").trim())
            .map_err(|_| Error::InternalServerError)?;
        let key_enc = encrypt_secret(body.wa_api_key.as_deref().unwrap_or("").trim())
            .map_err(|_| Error::InternalServerError)?;
        notification_settings::ActiveModel {
            tenant_id: Set(tid),
            router_id: Set(target_rid),
            telegram_enabled: Set(body.telegram_enabled),
            telegram_bot_token_enc: Set(tok_enc),
            telegram_default_chat_id: Set(body.telegram_default_chat_id.unwrap_or_default().trim().to_string()),
            telegram_parse_mode: Set(body.telegram_parse_mode.unwrap_or_else(|| "HTML".into())),
            wa_enabled: Set(body.wa_enabled),
            wa_provider: Set(body.wa_provider.unwrap_or_else(|| "waha".into())),
            wa_base_url: Set(body.wa_base_url.unwrap_or_else(|| "http://127.0.0.1:3000".into())),
            wa_session_name: Set(body.wa_session_name.unwrap_or_else(|| "default".into())),
            wa_api_key_enc: Set(key_enc),
            wa_delay_sec: Set(body.wa_delay_sec.unwrap_or(6).clamp(1, 120)),
            notify_on_invoice: Set(body.notify_on_invoice.unwrap_or(true)),
            notify_on_payment: Set(body.notify_on_payment.unwrap_or(true)),
            notify_on_isolir: Set(body.notify_on_isolir.unwrap_or(true)),
            notify_on_olt_los: Set(body.notify_on_olt_los.unwrap_or(true)),
            notify_on_router_down: Set(body.notify_on_router_down.unwrap_or(true)),
            template_invoice: Set(body.template_invoice.unwrap_or_else(|| DEFAULT_TEMPLATE_INVOICE.into())),
            template_payment: Set(body.template_payment.unwrap_or_else(|| DEFAULT_TEMPLATE_PAYMENT.into())),
            template_isolir: Set(body.template_isolir.unwrap_or_else(|| DEFAULT_TEMPLATE_ISOLIR.into())),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&ctx.db)
        .await?
    };

    format::json(serde_json::json!({
        "saved": true,
        "id": saved.id,
        "has_telegram_token": !saved.telegram_bot_token_enc.is_empty(),
        "has_wa_api_key": !saved.wa_api_key_enc.is_empty(),
    }))
}

async fn test_telegram_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<TestTelegramPayload>,
) -> Result<Response> {
    auth.require_module("notifications")?;
    let tid = auth.tenant_id();
    if let Some(rid) = body.router_id.filter(|&r| r > 0) {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let saved = effective_settings_for_tenant(&ctx.db, tid, body.router_id).await?;
    let token = body
        .bot_token
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| decrypt_secret(&saved.telegram_bot_token_enc).unwrap_or_default());

    let chat_id = body
        .chat_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(saved.telegram_default_chat_id.as_str());
    let parse_mode = body
        .parse_mode
        .as_deref()
        .unwrap_or(saved.telegram_parse_mode.as_str());

    let res = test_telegram_connection(&token, Some(chat_id), parse_mode).await;

    if res.message_sent || !res.ok {
        let _ = notification_logs::ActiveModel {
            tenant_id: Set(tid),
            router_id: Set(body.router_id.filter(|&r| r > 0)),
            ppp_secret_id: Set(None),
            channel: Set("telegram".into()),
            event_type: Set("test".into()),
            recipient: Set(chat_id.to_string()),
            message: Set("Uji koneksi Telegram Bot ManagISP".into()),
            status: Set(if res.ok { "sent" } else { "failed" }.into()),
            error_message: Set(if res.ok { None } else { Some(res.message.clone()) }),
            sent_at: Set(Utc::now().fixed_offset()),
            ..Default::default()
        }
        .insert(&ctx.db)
        .await;
    }

    format::json(res)
}

async fn test_whatsapp_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<TestWhatsappPayload>,
) -> Result<Response> {
    auth.require_module("notifications")?;
    let tid = auth.tenant_id();
    if let Some(rid) = body.router_id.filter(|&r| r > 0) {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let saved = effective_settings_for_tenant(&ctx.db, tid, body.router_id).await?;
    let provider = body.provider.unwrap_or(saved.wa_provider);
    let base_url = body.base_url.unwrap_or(saved.wa_base_url);
    let session = body.session_name.unwrap_or(saved.wa_session_name);
    let api_key = body
        .api_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| decrypt_secret(&saved.wa_api_key_enc).unwrap_or_default());
    let text = body
        .message
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "*ManagISP WA Gateway Terhubung!* Ini adalah pesan uji notifikasi ISP.".into());

    let res = send_whatsapp_direct(&provider, &base_url, &session, &api_key, &body.target_phone, &text).await;
    let _ = notification_logs::ActiveModel {
        tenant_id: Set(tid),
        router_id: Set(body.router_id.filter(|&r| r > 0)),
        ppp_secret_id: Set(None),
        channel: Set("whatsapp".into()),
        event_type: Set("test".into()),
        recipient: Set(body.target_phone.clone()),
        message: Set(text),
        status: Set(if res.is_ok() { "sent" } else { "failed" }.into()),
        error_message: Set(res.as_ref().err().cloned()),
        sent_at: Set(Utc::now().fixed_offset()),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await;

    format::json(serde_json::json!({
        "ok": res.is_ok(),
        "message": res.err().unwrap_or_else(|| format!("Pesan uji WA berhasil dikirim ke {}.", body.target_phone)),
    }))
}

async fn send_manual_notification(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<SendManualPayload>,
) -> Result<Response> {
    auth.require_module("notifications")?;
    let tid = auth.tenant_id();
    if let Some(rid) = body.router_id.filter(|&r| r > 0) {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    if body.message.trim().is_empty() {
        return bad_request("Isi pesan tidak boleh kosong");
    }
    let cfg = effective_settings_for_tenant(&ctx.db, tid, body.router_id).await?;
    let secret = if let Some(sid) = body.ppp_secret_id {
        ppp_secrets::Entity::find_by_id(sid).one(&ctx.db).await?
    } else {
        None
    };

    let mut sent_channels = Vec::new();
    let mut errors = Vec::new();

    if body.channel == "telegram" || body.channel == "both" {
        let cid = body
            .recipient
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| secret.as_ref().and_then(|s| s.telegram_chat_id.as_deref()))
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(cfg.telegram_default_chat_id.as_str());
        let token = decrypt_secret(&cfg.telegram_bot_token_enc).unwrap_or_default();
        let res = send_telegram_direct(&token, cid, &body.message, &cfg.telegram_parse_mode).await;
        let _ = notification_logs::ActiveModel {
            tenant_id: Set(tid),
            router_id: Set(body.router_id),
            ppp_secret_id: Set(body.ppp_secret_id),
            channel: Set("telegram".into()),
            event_type: Set("manual".into()),
            recipient: Set(cid.to_string()),
            message: Set(body.message.clone()),
            status: Set(if res.is_ok() { "sent" } else { "failed" }.into()),
            error_message: Set(res.as_ref().err().cloned()),
            sent_at: Set(Utc::now().fixed_offset()),
            ..Default::default()
        }
        .insert(&ctx.db)
        .await;
        match res {
            Ok(()) => sent_channels.push(format!("Telegram ({cid})")),
            Err(e) => errors.push(format!("Telegram: {e}")),
        }
    }

    if body.channel == "whatsapp" || body.channel == "both" {
        let phone = body
            .recipient
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .or_else(|| secret.as_ref().and_then(|s| s.no_hp.as_deref()))
            .unwrap_or("");
        let key = decrypt_secret(&cfg.wa_api_key_enc).unwrap_or_default();
        let wa_text = html_to_plain_text(&body.message);
        let res = send_whatsapp_direct(
            &cfg.wa_provider,
            &cfg.wa_base_url,
            &cfg.wa_session_name,
            &key,
            phone,
            &wa_text,
        )
        .await;
        let _ = notification_logs::ActiveModel {
            tenant_id: Set(tid),
            router_id: Set(body.router_id),
            ppp_secret_id: Set(body.ppp_secret_id),
            channel: Set("whatsapp".into()),
            event_type: Set("manual".into()),
            recipient: Set(phone.to_string()),
            message: Set(wa_text),
            status: Set(if res.is_ok() { "sent" } else { "failed" }.into()),
            error_message: Set(res.as_ref().err().cloned()),
            sent_at: Set(Utc::now().fixed_offset()),
            ..Default::default()
        }
        .insert(&ctx.db)
        .await;
        match res {
            Ok(()) => sent_channels.push(format!("WhatsApp ({phone})")),
            Err(e) => errors.push(format!("WhatsApp: {e}")),
        }
    }

    if !errors.is_empty() && sent_channels.is_empty() {
        return bad_request(errors.join(" | "));
    }

    format::json(serde_json::json!({
        "ok": true,
        "sent_channels": sent_channels,
        "errors": errors,
    }))
}

async fn list_logs(
    auth: TenantAuth,
    Query(q): Query<NotificationQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("notifications")?;
    let mut sel = notification_logs::Entity::find()
        .filter(notification_logs::Column::TenantId.eq(auth.tenant_id()))
        .order_by_desc(notification_logs::Column::Id)
        .limit(200);
    if let Some(rid) = q.router_id.filter(|&r| r > 0) {
        sel = sel.filter(notification_logs::Column::RouterId.eq(rid));
    }
    let rows = sel.all(&ctx.db).await?;
    format::json(rows)
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/notifications")
        .add("/settings", get(get_settings).put(save_settings))
        .add("/test-telegram", post(test_telegram_handler))
        .add("/test-whatsapp", post(test_whatsapp_handler))
        .add("/send", post(send_manual_notification))
        .add("/logs", get(list_logs))
}
