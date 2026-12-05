use chrono::Utc;
use loco_rs::{controller::extractor::auth as auth_ext, prelude::*};
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, QueryFilter, QueryOrder, Set};
use serde::Deserialize;
use std::collections::HashMap;

use crate::{
    mikrotik::format::format_dtm,
    models::{ppp_profiles, ppp_secrets, users},
    services::{router_conn::connect_router, sync_service::sync_router},
};

#[derive(Deserialize)]
pub struct RefreshQuery {
    pub refresh: Option<bool>,
}

fn normalize_opt_str(val: Option<String>) -> Option<String> {
    val.and_then(|s| {
        let t = s.trim().to_string();
        if t.is_empty() { None } else { Some(t) }
    })
}

fn deserialize_opt_f64<'de, D>(deserializer: D) -> std::result::Result<Option<f64>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum NumOrStr {
        Float(f64),
        Str(String),
    }

    match Option::<NumOrStr>::deserialize(deserializer)? {
        None => Ok(None),
        Some(NumOrStr::Float(v)) => Ok(Some(v)),
        Some(NumOrStr::Str(s)) => {
            let t = s.trim();
            if t.is_empty() {
                Ok(None)
            } else {
                t.parse::<f64>().map(Some).map_err(serde::de::Error::custom)
            }
        }
    }
}

#[derive(Deserialize)]
pub struct PppSecretPayload {
    pub name: String,
    pub password: String,
    pub service: Option<String>,
    pub profile: String,
    pub remote_address: Option<String>,
    pub comment: Option<String>,
    pub disabled: Option<bool>,
    pub nama_pengguna: Option<String>,
    pub alamat: Option<String>,
    pub no_hp: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_f64")]
    pub lat: Option<f64>,
    #[serde(default, deserialize_with = "deserialize_opt_f64")]
    pub lang: Option<f64>,
}

#[derive(Deserialize)]
pub struct PppProfilePayload {
    pub name: String,
    pub local_address: Option<String>,
    pub remote_address: Option<String>,
    pub rate_limit: Option<String>,
}

async fn find_local_ppp_profile(
    db: &DatabaseConnection,
    router_id: i32,
    key: &str,
) -> Result<Option<ppp_profiles::Model>> {
    if let Ok(num_id) = key.parse::<i32>() {
        if let Some(m) = ppp_profiles::Entity::find_by_id(num_id)
            .filter(ppp_profiles::Column::RouterId.eq(router_id))
            .one(db)
            .await?
        {
            return Ok(Some(m));
        }
    }
    let m = ppp_profiles::Entity::find()
        .filter(ppp_profiles::Column::RouterId.eq(router_id))
        .filter(ppp_profiles::Column::MikrotikId.eq(key))
        .one(db)
        .await?;
    Ok(m)
}

async fn find_local_ppp_secret(
    db: &DatabaseConnection,
    router_id: i32,
    key: &str,
) -> Result<Option<ppp_secrets::Model>> {
    if let Ok(num_id) = key.parse::<i32>() {
        if let Some(m) = ppp_secrets::Entity::find_by_id(num_id)
            .filter(ppp_secrets::Column::RouterId.eq(router_id))
            .one(db)
            .await?
        {
            return Ok(Some(m));
        }
    }
    let m = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .filter(ppp_secrets::Column::MikrotikId.eq(key))
        .one(db)
        .await?;
    Ok(m)
}

async fn list_dhcp_leases(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli
        .comm("/ip/dhcp-server/lease/print", &[])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn list_interfaces(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli
        .comm("/interface/print", &[])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn list_schedulers(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli
        .comm("/system/scheduler/print", &[])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    let out: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|s| {
            serde_json::json!({
                "id": s.get(".id").cloned().unwrap_or_default(),
                "name": s.get("name").cloned().unwrap_or_default(),
                "start_date": s.get("start-date").cloned().unwrap_or_default(),
                "start_time": s.get("start-time").cloned().unwrap_or_default(),
                "interval": format_dtm(s.get("interval").map(String::as_str).unwrap_or("")),
                "next_run": s.get("next-run").cloned().unwrap_or_default(),
                "run_count": s.get("run-count").cloned().unwrap_or_default(),
                "comment": s.get("comment").cloned().unwrap_or_default(),
                "disabled": s.get("disabled").is_some_and(|v| v == "true"),
            })
        })
        .collect();
    format::json(out)
}

async fn toggle_scheduler(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, sch_id)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let disabled = if q.get("disabled").is_some_and(|v| v == "true") {
        "yes"
    } else {
        "no"
    };
    cli.comm("/system/scheduler/set", &[(".id", &sch_id), ("disabled", disabled)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "updated": true }))
}

async fn delete_scheduler(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, sch_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/system/scheduler/remove", &[(".id", &sch_id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn reboot_router(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let _ = cli.comm("/system/reboot", &[]).await;
    format::json(serde_json::json!({ "rebooting": true }))
}

async fn shutdown_router(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let _ = cli.comm("/system/shutdown", &[]).await;
    format::json(serde_json::json!({ "shutting_down": true }))
}

// --- PPP Module (DB-first cache + write-through + auto-sync) ---
async fn list_ppp_secrets(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    Query(q): Query<RefreshQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    if q.refresh.unwrap_or(false) {
        let _ = sync_router(&ctx.db, router_id).await;
    }
    let rows = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .filter(ppp_secrets::Column::SyncStatus.ne("pending_delete"))
        .order_by_asc(ppp_secrets::Column::Id)
        .all(&ctx.db)
        .await?;

    let out: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.id.to_string(),
                "mikrotik_id": r.mikrotik_id,
                "name": r.name,
                "password": r.password,
                "service": r.service,
                "profile": r.profile,
                "remote_address": r.remote_address,
                "comment": r.comment,
                "disabled": r.disabled,
                "nama_pengguna": r.nama_pengguna,
                "alamat": r.alamat,
                "no_hp": r.no_hp,
                "lat": r.lat,
                "lang": r.lang,
                "sync_status": r.sync_status,
            })
        })
        .collect();
    format::json(out)
}

async fn create_ppp_secret(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<PppSecretPayload>,
) -> Result<Response> {
    let svc = body.service.unwrap_or_else(|| "pppoe".into());
    let comment = body.comment.unwrap_or_default();
    let remote = body.remote_address.unwrap_or_default();

    let mut mikrotik_id = None;
    let mut sync_status = "pending_push".to_string();
    let mut last_synced = None;
    let now = Utc::now().fixed_offset();

    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        let mut args = vec![
            ("name", body.name.as_str()),
            ("password", body.password.as_str()),
            ("service", svc.as_str()),
            ("profile", body.profile.as_str()),
            ("comment", comment.as_str()),
        ];
        if !remote.is_empty() {
            args.push(("remote-address", remote.as_str()));
        }
        if cli.comm("/ppp/secret/add", &args).await.is_ok() {
            if let Ok(found) = cli.comm("/ppp/secret/print", &[("?name", &body.name)]).await {
                mikrotik_id = found.first().and_then(|r| r.get(".id").cloned());
            }
            sync_status = "synced".to_string();
            last_synced = Some(now);
        }
    }

    let created = ppp_secrets::ActiveModel {
        router_id: Set(router_id),
        mikrotik_id: Set(mikrotik_id),
        name: Set(body.name),
        password: Set(body.password),
        service: Set(svc),
        profile: Set(body.profile),
        remote_address: Set(remote),
        comment: Set(comment),
        disabled: Set(body.disabled.unwrap_or(false)),
        nama_pengguna: Set(normalize_opt_str(body.nama_pengguna)),
        alamat: Set(normalize_opt_str(body.alamat)),
        no_hp: Set(normalize_opt_str(body.no_hp)),
        lat: Set(body.lat),
        lang: Set(body.lang),
        sync_status: Set(sync_status.clone()),
        last_synced_at: Set(last_synced),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(serde_json::json!({ "created": true, "id": created.id, "sync_status": sync_status }))
}

async fn update_ppp_secret(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, id_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
    Json(body): Json<PppSecretPayload>,
) -> Result<Response> {
    let existing = find_local_ppp_secret(&ctx.db, router_id, &id_key)
        .await?
        .ok_or(Error::NotFound)?;
    let svc = body.service.unwrap_or_else(|| "pppoe".into());
    let comment = body.comment.unwrap_or_default();
    let remote = body.remote_address.unwrap_or_default();
    let disabled = body.disabled.unwrap_or(existing.disabled);
    let disabled_str = if disabled { "yes" } else { "no" };

    let mut sync_status = "pending_push".to_string();
    let mut last_synced = existing.last_synced_at;
    let now = Utc::now().fixed_offset();

    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        let mid_opt = if let Some(ref mid) = existing.mikrotik_id {
            Some(mid.clone())
        } else {
            cli.comm("/ppp/secret/print", &[("?name", &existing.name)])
                .await
                .ok()
                .and_then(|rows| rows.first().and_then(|r| r.get(".id").cloned()))
        };
        if let Some(mid) = mid_opt {
            let mut args = vec![
                (".id", mid.as_str()),
                ("name", body.name.as_str()),
                ("password", body.password.as_str()),
                ("service", svc.as_str()),
                ("profile", body.profile.as_str()),
                ("comment", comment.as_str()),
                ("disabled", disabled_str),
            ];
            if !remote.is_empty() {
                args.push(("remote-address", remote.as_str()));
            }
            if cli.comm("/ppp/secret/set", &args).await.is_ok() {
                sync_status = "synced".to_string();
                last_synced = Some(now);
            }
        }
    }

    let mut am: ppp_secrets::ActiveModel = existing.into_active_model();
    am.name = Set(body.name);
    am.password = Set(body.password);
    am.service = Set(svc);
    am.profile = Set(body.profile);
    am.remote_address = Set(remote);
    am.comment = Set(comment);
    am.disabled = Set(disabled);
    am.nama_pengguna = Set(normalize_opt_str(body.nama_pengguna));
    am.alamat = Set(normalize_opt_str(body.alamat));
    am.no_hp = Set(normalize_opt_str(body.no_hp));
    am.lat = Set(body.lat);
    am.lang = Set(body.lang);
    am.sync_status = Set(sync_status.clone());
    am.last_synced_at = Set(last_synced);
    am.updated_at = Set(now);
    am.update(&ctx.db).await?;

    format::json(serde_json::json!({ "updated": true, "sync_status": sync_status }))
}

async fn toggle_ppp_secret(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, id_key)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let existing = find_local_ppp_secret(&ctx.db, router_id, &id_key)
        .await?
        .ok_or(Error::NotFound)?;
    let disabled_bool = q.get("disabled").is_some_and(|v| v == "true");
    let disabled_str = if disabled_bool { "yes" } else { "no" };

    let mut sync_status = "pending_push".to_string();
    let mut last_synced = existing.last_synced_at;
    let now = Utc::now().fixed_offset();

    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        let mid_opt = if let Some(ref mid) = existing.mikrotik_id {
            Some(mid.clone())
        } else {
            cli.comm("/ppp/secret/print", &[("?name", &existing.name)])
                .await
                .ok()
                .and_then(|rows| rows.first().and_then(|r| r.get(".id").cloned()))
        };
        if let Some(mid) = mid_opt {
            if cli
                .comm("/ppp/secret/set", &[(".id", &mid), ("disabled", disabled_str)])
                .await
                .is_ok()
            {
                sync_status = "synced".to_string();
                last_synced = Some(now);
            }
        }
    }

    let mut am: ppp_secrets::ActiveModel = existing.into_active_model();
    am.disabled = Set(disabled_bool);
    am.sync_status = Set(sync_status.clone());
    am.last_synced_at = Set(last_synced);
    am.updated_at = Set(now);
    am.update(&ctx.db).await?;

    format::json(serde_json::json!({ "updated": true, "sync_status": sync_status }))
}

async fn delete_ppp_secret(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, id_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let existing = find_local_ppp_secret(&ctx.db, router_id, &id_key)
        .await?
        .ok_or(Error::NotFound)?;

    let mut pushed_delete = existing.mikrotik_id.is_none() && existing.sync_status == "pending_push";
    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        if let Some(ref mid) = existing.mikrotik_id {
            if cli.comm("/ppp/secret/remove", &[(".id", mid)]).await.is_ok() {
                pushed_delete = true;
            }
        } else if let Ok(found) = cli.comm("/ppp/secret/print", &[("?name", &existing.name)]).await {
            if let Some(mid) = found.first().and_then(|r| r.get(".id")) {
                if cli.comm("/ppp/secret/remove", &[(".id", mid)]).await.is_ok() {
                    pushed_delete = true;
                }
            } else {
                pushed_delete = true;
            }
        }
    }

    if pushed_delete {
        ppp_secrets::Entity::delete_by_id(existing.id).exec(&ctx.db).await?;
    } else {
        let mut am: ppp_secrets::ActiveModel = existing.into_active_model();
        am.sync_status = Set("pending_delete".to_string());
        am.updated_at = Set(Utc::now().fixed_offset());
        am.update(&ctx.db).await?;
    }
    format::json(serde_json::json!({ "deleted": true }))
}

async fn list_ppp_profiles(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    Query(q): Query<RefreshQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    if q.refresh.unwrap_or(false) {
        let _ = sync_router(&ctx.db, router_id).await;
    }
    let rows = ppp_profiles::Entity::find()
        .filter(ppp_profiles::Column::RouterId.eq(router_id))
        .filter(ppp_profiles::Column::SyncStatus.ne("pending_delete"))
        .order_by_asc(ppp_profiles::Column::Id)
        .all(&ctx.db)
        .await?;

    let out: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.id.to_string(),
                "mikrotik_id": r.mikrotik_id,
                "name": r.name,
                "local_address": r.local_address,
                "remote_address": r.remote_address,
                "rate_limit": r.rate_limit,
                "sync_status": r.sync_status,
            })
        })
        .collect();
    format::json(out)
}

async fn create_ppp_profile(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<PppProfilePayload>,
) -> Result<Response> {
    let local = body.local_address.unwrap_or_default();
    let remote = body.remote_address.unwrap_or_default();
    let rate = body.rate_limit.unwrap_or_default();

    let mut mikrotik_id = None;
    let mut sync_status = "pending_push".to_string();
    let mut last_synced = None;
    let now = Utc::now().fixed_offset();

    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        let mut args = vec![("name", body.name.as_str())];
        if !local.is_empty() {
            args.push(("local-address", local.as_str()));
        }
        if !remote.is_empty() {
            args.push(("remote-address", remote.as_str()));
        }
        if !rate.is_empty() {
            args.push(("rate-limit", rate.as_str()));
        }
        if cli.comm("/ppp/profile/add", &args).await.is_ok() {
            if let Ok(found) = cli.comm("/ppp/profile/print", &[("?name", &body.name)]).await {
                mikrotik_id = found.first().and_then(|r| r.get(".id").cloned());
            }
            sync_status = "synced".to_string();
            last_synced = Some(now);
        }
    }

    let created = ppp_profiles::ActiveModel {
        router_id: Set(router_id),
        mikrotik_id: Set(mikrotik_id),
        name: Set(body.name),
        local_address: Set(local),
        remote_address: Set(remote),
        rate_limit: Set(rate),
        sync_status: Set(sync_status.clone()),
        last_synced_at: Set(last_synced),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(serde_json::json!({ "created": true, "id": created.id, "sync_status": sync_status }))
}

async fn update_ppp_profile(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, id_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
    Json(body): Json<PppProfilePayload>,
) -> Result<Response> {
    let existing = find_local_ppp_profile(&ctx.db, router_id, &id_key)
        .await?
        .ok_or(Error::NotFound)?;
    let local = body.local_address.unwrap_or_default();
    let remote = body.remote_address.unwrap_or_default();
    let rate = body.rate_limit.unwrap_or_default();

    let mut sync_status = "pending_push".to_string();
    let mut last_synced = existing.last_synced_at;
    let now = Utc::now().fixed_offset();

    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        let mid_opt = if let Some(ref mid) = existing.mikrotik_id {
            Some(mid.clone())
        } else {
            cli.comm("/ppp/profile/print", &[("?name", &existing.name)])
                .await
                .ok()
                .and_then(|rows| rows.first().and_then(|r| r.get(".id").cloned()))
        };
        if let Some(mid) = mid_opt {
            let mut args = vec![(".id", mid.as_str()), ("name", body.name.as_str())];
            if !local.is_empty() {
                args.push(("local-address", local.as_str()));
            }
            if !remote.is_empty() {
                args.push(("remote-address", remote.as_str()));
            }
            if !rate.is_empty() {
                args.push(("rate-limit", rate.as_str()));
            }
            if cli.comm("/ppp/profile/set", &args).await.is_ok() {
                sync_status = "synced".to_string();
                last_synced = Some(now);
            }
        }
    }

    let mut am: ppp_profiles::ActiveModel = existing.into_active_model();
    am.name = Set(body.name);
    am.local_address = Set(local);
    am.remote_address = Set(remote);
    am.rate_limit = Set(rate);
    am.sync_status = Set(sync_status.clone());
    am.last_synced_at = Set(last_synced);
    am.updated_at = Set(now);
    am.update(&ctx.db).await?;

    format::json(serde_json::json!({ "updated": true, "sync_status": sync_status }))
}

async fn delete_ppp_profile(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, id_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let existing = find_local_ppp_profile(&ctx.db, router_id, &id_key)
        .await?
        .ok_or(Error::NotFound)?;

    let mut pushed_delete = existing.mikrotik_id.is_none() && existing.sync_status == "pending_push";
    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        if let Some(ref mid) = existing.mikrotik_id {
            if cli.comm("/ppp/profile/remove", &[(".id", mid)]).await.is_ok() {
                pushed_delete = true;
            }
        } else if let Ok(found) = cli.comm("/ppp/profile/print", &[("?name", &existing.name)]).await {
            if let Some(mid) = found.first().and_then(|r| r.get(".id")) {
                if cli.comm("/ppp/profile/remove", &[(".id", mid)]).await.is_ok() {
                    pushed_delete = true;
                }
            } else {
                pushed_delete = true;
            }
        }
    }

    if pushed_delete {
        ppp_profiles::Entity::delete_by_id(existing.id).exec(&ctx.db).await?;
    } else {
        let mut am: ppp_profiles::ActiveModel = existing.into_active_model();
        am.sync_status = Set("pending_delete".to_string());
        am.updated_at = Set(Utc::now().fixed_offset());
        am.update(&ctx.db).await?;
    }
    format::json(serde_json::json!({ "deleted": true }))
}

async fn list_ppp_active(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli.comm("/ppp/active/print", &[]).await.map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn remove_ppp_active(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/ppp/active/remove", &[(".id", &id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "removed": true }))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/routers/{router_id}")
        .add("/dhcp/leases", get(list_dhcp_leases))
        .add("/interfaces", get(list_interfaces))
        .add("/system/scheduler", get(list_schedulers))
        .add("/system/scheduler/{id}/toggle", post(toggle_scheduler))
        .add("/system/scheduler/{id}", delete(delete_scheduler))
        .add("/system/reboot", post(reboot_router))
        .add("/system/shutdown", post(shutdown_router))
        .add("/ppp/secrets", get(list_ppp_secrets).post(create_ppp_secret))
        .add("/ppp/secrets/{id}", put(update_ppp_secret).delete(delete_ppp_secret))
        .add("/ppp/secrets/{id}/toggle", post(toggle_ppp_secret))
        .add("/ppp/profiles", get(list_ppp_profiles).post(create_ppp_profile))
        .add("/ppp/profiles/{id}", put(update_ppp_profile).delete(delete_ppp_profile))
        .add("/ppp/active", get(list_ppp_active))
        .add("/ppp/active/{id}", delete(remove_ppp_active))
}
