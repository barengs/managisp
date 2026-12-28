use axum::extract::Multipart;
use chrono::Utc;
use loco_rs::prelude::*;
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::Deserialize;
use std::path::PathBuf;

use crate::{
    crypto::{decrypt_secret, encrypt_secret},
    mikrotik::RouterosClient,
    models::routers,
    services::{noc_monitor_service::poll_router_health, sync_service::sync_router},
    tenant_ctx::TenantAuth,
};

#[derive(Deserialize)]
pub struct RouterPayload {
    pub session_name: String,
    pub host: String,
    pub port: Option<i32>,
    pub use_ssl: Option<bool>,
    pub api_user: String,
    pub api_password: Option<String>,
    pub hotspot_name: String,
    pub dns_name: String,
    pub currency: Option<String>,
    pub auto_reload_sec: Option<i32>,
    pub traffic_iface: Option<i32>,
    pub idle_timeout_min: Option<i32>,
    pub live_report: Option<bool>,
    pub info_landing: Option<String>,
    pub sync_interval_sec: Option<i32>,
    pub device_role: Option<String>,
    pub parent_router_id: Option<i32>,
    pub location_name: Option<String>,
    pub lat: Option<f64>,
    pub lng: Option<f64>,
    pub hotspot_enabled: Option<bool>,
}

fn sanitize_session_name(raw: &str) -> Result<String> {
    let cleaned: String = raw
        .trim()
        .chars()
        .map(|c| if c.is_ascii_whitespace() { '-' } else { c })
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    if cleaned.is_empty() || cleaned.eq_ignore_ascii_case("mikhmon") {
        return Err(Error::BadRequest(
            "Invalid session name (empty or reserved 'mikhmon')".to_string(),
        ));
    }
    Ok(cleaned)
}

async fn list_routers(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let items = routers::Entity::find()
        .filter(routers::Column::TenantId.eq(auth.tenant_id()))
        .order_by_asc(routers::Column::Id)
        .all(&ctx.db)
        .await?;
    format::json(items)
}

async fn get_one(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let item = auth.find_router(&ctx.db, id).await?;
    format::json(item)
}

async fn create_router(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<RouterPayload>,
) -> Result<Response> {
    auth.check_quota(&ctx.db, "router").await?;
    let session_name = sanitize_session_name(&body.session_name)?;
    if routers::Entity::find()
        .filter(routers::Column::TenantId.eq(auth.tenant_id()))
        .filter(routers::Column::SessionName.eq(&session_name))
        .one(&ctx.db)
        .await?
        .is_some()
    {
        return bad_request("Session name already exists");
    }

    let enc_pass = encrypt_secret(body.api_password.as_deref().unwrap_or(""))
        .map_err(|_| Error::InternalServerError)?;
    let now = Utc::now().fixed_offset();
    let reload = body.auto_reload_sec.unwrap_or(10).max(10);

    let created = routers::ActiveModel {
        tenant_id: Set(auth.tenant_id()),
        session_name: Set(session_name),
        host: Set(body.host.trim().to_string()),
        port: Set(body.port.unwrap_or(8728)),
        use_ssl: Set(body.use_ssl.unwrap_or(false)),
        api_user: Set(body.api_user.trim().to_string()),
        api_password_enc: Set(enc_pass),
        hotspot_name: Set(body.hotspot_name.trim().to_string()),
        dns_name: Set(body.dns_name.trim().to_string()),
        currency: Set(body.currency.unwrap_or_else(|| "Rp".to_string())),
        auto_reload_sec: Set(reload),
        traffic_iface: Set(body.traffic_iface.unwrap_or(1).max(1)),
        idle_timeout_min: Set(body.idle_timeout_min.unwrap_or(10)),
        live_report: Set(body.live_report.unwrap_or(true)),
        info_landing: Set(body.info_landing.unwrap_or_default()),
        logo_filename: Set(None),
        sync_interval_sec: Set(body.sync_interval_sec.unwrap_or(300).max(0)),
        last_synced_at: Set(None),
        last_sync_status: Set("never".to_string()),
        last_sync_error: Set(None),
        device_role: Set(body.device_role.unwrap_or_else(|| "pop".to_string())),
        parent_router_id: Set(body.parent_router_id.filter(|&p| p > 0)),
        location_name: Set(body.location_name.unwrap_or_default().trim().to_string()),
        lat: Set(body.lat),
        lng: Set(body.lng),
        health_status: Set("unknown".to_string()),
        last_health_checked_at: Set(None),
        last_latency_ms: Set(None),
        consecutive_failures: Set(0),
        last_cpu_load: Set(None),
        last_memory_used_pct: Set(None),
        last_temperature_c: Set(None),
        last_voltage_v: Set(None),
        last_uptime: Set(String::new()),
        last_board_name: Set(String::new()),
        last_ros_version: Set(String::new()),
        last_health_error: Set(None),
        hotspot_enabled: Set(body.hotspot_enabled.unwrap_or(true)),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    let db_clone = ctx.db.clone();
    let rid = created.id;
    tokio::spawn(async move {
        let _ = poll_router_health(&db_clone, rid).await;
        let _ = sync_router(&db_clone, rid).await;
    });

    format::json(created)
}

async fn update_router(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<RouterPayload>,
) -> Result<Response> {
    auth.require_active()?;
    let existing = auth.find_router(&ctx.db, id).await?;

    let session_name = sanitize_session_name(&body.session_name)?;
    let mut am: routers::ActiveModel = existing.into_active_model();
    am.session_name = Set(session_name);
    am.host = Set(body.host.trim().to_string());
    if let Some(p) = body.port {
        am.port = Set(p);
    }
    if let Some(ssl) = body.use_ssl {
        am.use_ssl = Set(ssl);
    }
    am.api_user = Set(body.api_user.trim().to_string());
    if let Some(new_pw) = body.api_password.as_deref() {
        if !new_pw.is_empty() {
            let enc = encrypt_secret(new_pw).map_err(|_| Error::InternalServerError)?;
            am.api_password_enc = Set(enc);
        }
    }
    am.hotspot_name = Set(body.hotspot_name.trim().to_string());
    am.dns_name = Set(body.dns_name.trim().to_string());
    if let Some(c) = body.currency {
        am.currency = Set(c);
    }
    if let Some(r) = body.auto_reload_sec {
        am.auto_reload_sec = Set(r.max(10));
    }
    if let Some(i) = body.traffic_iface {
        am.traffic_iface = Set(i.max(1));
    }
    if let Some(t) = body.idle_timeout_min {
        am.idle_timeout_min = Set(t);
    }
    if let Some(lr) = body.live_report {
        am.live_report = Set(lr);
    }
    if let Some(il) = body.info_landing {
        am.info_landing = Set(il);
    }
    if let Some(si) = body.sync_interval_sec {
        am.sync_interval_sec = Set(si.max(0));
    }
    if let Some(dr) = body.device_role {
        if matches!(dr.as_str(), "core" | "distribution" | "pop" | "cpe") {
            am.device_role = Set(dr);
        }
    }
    if body.parent_router_id.is_some() {
        am.parent_router_id = Set(body.parent_router_id.filter(|&p| p > 0 && p != id));
    }
    if let Some(loc) = body.location_name {
        am.location_name = Set(loc.trim().to_string());
    }
    if body.lat.is_some() {
        am.lat = Set(body.lat);
    }
    if body.lng.is_some() {
        am.lng = Set(body.lng);
    }
    if let Some(he) = body.hotspot_enabled {
        am.hotspot_enabled = Set(he);
    }
    am.updated_at = Set(Utc::now().fixed_offset());

    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn delete_router(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _existing = auth.find_router(&ctx.db, id).await?;
    let res = routers::Entity::delete_by_id(id).exec(&ctx.db).await?;
    if res.rows_affected == 0 {
        return not_found();
    }
    format::json(serde_json::json!({ "deleted": true }))
}

async fn ping_router(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let router = auth.find_router(&ctx.db, id).await?;

    match RouterosClient::ping_tcp(&router.host, router.port as u16, 8).await {
        Ok(ms) => format::json(serde_json::json!({
            "ok": true,
            "host": router.host,
            "port": router.port,
            "latency_ms": ms,
        })),
        Err(err) => format::json(serde_json::json!({
            "ok": false,
            "host": router.host,
            "port": router.port,
            "error": err,
        })),
    }
}

async fn test_connect(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let router = auth.find_router(&ctx.db, id).await?;
    let password = decrypt_secret(&router.api_password_enc).map_err(|_| Error::InternalServerError)?;

    match RouterosClient::connect(&router.host, router.port as u16, router.use_ssl, &router.api_user, &password).await {
        Ok(mut client) => {
            let ident = client
                .comm("/system/identity/print", &[])
                .await
                .ok()
                .and_then(|rows| rows.first().and_then(|r| r.get("name").cloned()))
                .unwrap_or_else(|| router.hotspot_name.clone());
            let version = client
                .comm("/system/resource/print", &[])
                .await
                .ok()
                .and_then(|rows| rows.first().and_then(|r| r.get("version").cloned()))
                .unwrap_or_default();

            let db_clone = ctx.db.clone();
            tokio::spawn(async move {
                let _ = sync_router(&db_clone, id).await;
            });

            format::json(serde_json::json!({
                "connected": true,
                "identity": ident,
                "version": version,
            }))
        }
        Err(e) => format::json(serde_json::json!({
            "connected": false,
            "error": e.to_string(),
        })),
    }
}

async fn trigger_sync(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _router = auth.find_router(&ctx.db, id).await?;
    let report = sync_router(&ctx.db, id).await;
    format::json(report)
}

async fn upload_logo(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    mut multipart: Multipart,
) -> Result<Response> {
    auth.require_active()?;
    let router = auth.find_router(&ctx.db, id).await?;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?
    {
        if field.name() == Some("logo") {
            let bytes = field
                .bytes()
                .await
                .map_err(|e| Error::BadRequest(e.to_string()))?;
            if bytes.len() > 2 * 1024 * 1024 {
                return bad_request("Logo exceeds 2MB limit");
            }
            let is_png = bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]);
            let is_jpg = bytes.starts_with(&[0xFF, 0xD8, 0xFF]);
            if !is_png && !is_jpg {
                return bad_request("Only valid PNG or JPEG images are allowed");
            }
            let ext = if is_png { "png" } else { "jpg" };
            let filename = format!("logo-router-{id}.{ext}");
            let dir = PathBuf::from("uploads");
            tokio::fs::create_dir_all(&dir).await?;
            tokio::fs::write(dir.join(&filename), &bytes).await?;

            let mut am: routers::ActiveModel = router.into_active_model();
            am.logo_filename = Set(Some(filename.clone()));
            am.updated_at = Set(Utc::now().fixed_offset());
            am.update(&ctx.db).await?;

            return format::json(serde_json::json!({
                "uploaded": true,
                "url": format!("/api/uploads/{filename}"),
            }));
        }
    }

    bad_request("Missing 'logo' multipart field")
}

async fn serve_upload(Path(filename): Path<String>) -> Result<Response> {
    if filename.contains("..") || filename.contains('/') || filename.contains('\\') {
        return bad_request("Invalid filename");
    }
    let path = PathBuf::from("uploads").join(&filename);
    let data = tokio::fs::read(&path).await.map_err(|_| Error::NotFound)?;
    let content_type = if filename.ends_with(".png") {
        "image/png"
    } else if filename.ends_with(".jpg") || filename.ends_with(".jpeg") {
        "image/jpeg"
    } else if filename.ends_with(".pdf") {
        "application/pdf"
    } else {
        "application/octet-stream"
    };
    Ok((
        [(axum::http::header::CONTENT_TYPE, content_type)],
        data,
    )
        .into_response())
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api")
        .add("/routers", get(list_routers).post(create_router))
        .add(
            "/routers/{id}",
            get(get_one).put(update_router).delete(delete_router),
        )
        .add("/routers/{id}/ping", post(ping_router))
        .add("/routers/{id}/connect", post(test_connect))
        .add("/routers/{id}/sync", post(trigger_sync))
        .add("/routers/{id}/logo", post(upload_logo))
        .add("/uploads/{filename}", get(serve_upload))
}
