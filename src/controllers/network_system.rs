use chrono::{DateTime, FixedOffset, NaiveDate, NaiveDateTime, TimeZone, Utc};
use loco_rs::prelude::*;
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, QuerySelect, Set};
use serde::Deserialize;
use std::collections::HashMap;

use crate::{
    mikrotik::format::{format_bytes, format_dtm},
    models::{ppp_isolir_logs, ppp_isolir_settings, ppp_profiles, ppp_secrets},
    services::{
        isolir_service::{
            compute_next_paid_until, evaluate_billing_status, get_or_create_isolir_settings,
            isolate_secret, run_auto_isolir_for_router, unisolate_secret,
        },
        router_conn::connect_router,
        sync_service::sync_router,
    },
    tenant_ctx::TenantAuth,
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

fn deserialize_opt_i64<'de, D>(deserializer: D) -> std::result::Result<Option<i64>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum IntOrStr {
        Int(i64),
        Str(String),
    }

    match Option::<IntOrStr>::deserialize(deserializer)? {
        None => Ok(None),
        Some(IntOrStr::Int(v)) => Ok(Some(v)),
        Some(IntOrStr::Str(s)) => {
            let t = s.trim();
            if t.is_empty() {
                Ok(None)
            } else {
                t.parse::<i64>().map(Some).map_err(serde::de::Error::custom)
            }
        }
    }
}

fn deserialize_opt_i32<'de, D>(deserializer: D) -> std::result::Result<Option<i32>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum IntOrStr {
        Int(i32),
        Str(String),
    }

    match Option::<IntOrStr>::deserialize(deserializer)? {
        None => Ok(None),
        Some(IntOrStr::Int(v)) => Ok(Some(v)),
        Some(IntOrStr::Str(s)) => {
            let t = s.trim();
            if t.is_empty() {
                Ok(None)
            } else {
                t.parse::<i32>().map(Some).map_err(serde::de::Error::custom)
            }
        }
    }
}

fn parse_opt_paid_until(val: Option<String>) -> Result<Option<DateTime<FixedOffset>>> {
    let Some(raw) = normalize_opt_str(val) else {
        return Ok(None);
    };
    if let Ok(dt) = DateTime::parse_from_rfc3339(&raw) {
        return Ok(Some(dt));
    }
    if let Ok(d) = NaiveDate::parse_from_str(&raw, "%Y-%m-%d") {
        let naive = d.and_hms_opt(23, 59, 59).unwrap();
        let offset = FixedOffset::east_opt(7 * 3600).unwrap();
        let dt = offset
            .from_local_datetime(&naive)
            .single()
            .unwrap_or_else(|| Utc.from_utc_datetime(&naive).fixed_offset());
        return Ok(Some(dt));
    }
    Err(Error::BadRequest(format!("Format tanggal paid_until tidak valid: {raw}")))
}

#[derive(Deserialize)]
pub struct RegistrationFeeOptionPayload {
    pub apply_registration_fee: Option<bool>,
    #[serde(default, deserialize_with = "deserialize_opt_i64")]
    pub fee_amount: Option<i64>,
    pub discount_type: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_i64")]
    pub discount_value: Option<i64>,
    #[serde(default, deserialize_with = "deserialize_opt_i64")]
    pub max_discount_amount: Option<i64>,
    pub discount_reason: Option<String>,
    pub payment_mode: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_i32")]
    pub payment_account_id: Option<i32>,
    pub entry_date: Option<String>,
    pub notes: Option<String>,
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
    pub telegram_chat_id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_f64")]
    pub lat: Option<f64>,
    #[serde(default, deserialize_with = "deserialize_opt_f64")]
    pub lang: Option<f64>,
    #[serde(default, deserialize_with = "deserialize_opt_i64")]
    pub monthly_price: Option<i64>,
    #[serde(default, deserialize_with = "deserialize_opt_i32")]
    pub billing_cycle_day: Option<i32>,
    pub paid_until: Option<String>,
    pub auto_isolir_exempt: Option<bool>,
    pub is_free: Option<bool>,
    pub registration_fee: Option<RegistrationFeeOptionPayload>,
}

fn parse_opt_cutoff_at(val: Option<String>) -> Result<Option<DateTime<FixedOffset>>> {
    let Some(raw) = normalize_opt_str(val) else {
        return Ok(None);
    };
    if let Ok(dt) = DateTime::parse_from_rfc3339(&raw) {
        return Ok(Some(dt));
    }
    let offset = FixedOffset::east_opt(7 * 3600).unwrap();
    for fmt in ["%Y-%m-%dT%H:%M", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d %H:%M:%S"] {
        if let Ok(ndt) = NaiveDateTime::parse_from_str(&raw, fmt) {
            let dt = offset
                .from_local_datetime(&ndt)
                .single()
                .unwrap_or_else(|| Utc.from_utc_datetime(&ndt).fixed_offset());
            return Ok(Some(dt));
        }
    }
    if let Ok(d) = NaiveDate::parse_from_str(&raw, "%Y-%m-%d") {
        let naive = d.and_hms_opt(0, 0, 0).unwrap();
        let dt = offset
            .from_local_datetime(&naive)
            .single()
            .unwrap_or_else(|| Utc.from_utc_datetime(&naive).fixed_offset());
        return Ok(Some(dt));
    }
    Err(Error::BadRequest(format!("Format tanggal batas tidak valid: {raw}")))
}

#[derive(Deserialize)]
pub struct IsolirSettingsPayload {
    pub enabled: bool,
    pub billing_cycle_type: String,
    pub default_due_day: i32,
    pub grace_days: i32,
    pub billing_period_days: i32,
    pub isolir_action: String,
    pub isolir_profile: String,
    pub isolir_comment_prefix: Option<String>,
    pub auto_kick_active: bool,
    pub check_interval_min: i32,
    pub cutoff_at: Option<String>,
    pub isolate_unpaid_without_date: Option<bool>,
}

#[derive(Deserialize)]
pub struct PaySecretPayload {
    pub months: Option<i32>,
    pub paid_until: Option<String>,
    pub reason: Option<String>,
}

#[derive(Deserialize)]
pub struct BulkPeriodPayload {
    pub months: Option<i32>,
    pub paid_until: Option<String>,
    pub only_unconfigured: Option<bool>,
    #[serde(default, deserialize_with = "deserialize_opt_i32")]
    pub billing_cycle_day: Option<i32>,
}

#[derive(Deserialize)]
pub struct PppProfilePayload {
    pub name: String,
    pub local_address: Option<String>,
    pub remote_address: Option<String>,
    pub rate_limit: Option<String>,
    pub monthly_price: Option<i64>,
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
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli
        .comm("/ip/dhcp-server/lease/print", &[])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn list_interfaces(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli
        .comm("/interface/print", &[])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn list_schedulers(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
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
    auth: TenantAuth,
    Path((router_id, sch_id)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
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
    auth: TenantAuth,
    Path((router_id, sch_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/system/scheduler/remove", &[(".id", &sch_id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn reboot_router(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let _ = cli.comm("/system/reboot", &[]).await;
    format::json(serde_json::json!({ "rebooting": true }))
}

async fn shutdown_router(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let _ = cli.comm("/system/shutdown", &[]).await;
    format::json(serde_json::json!({ "shutting_down": true }))
}

#[derive(Deserialize)]
pub struct SystemLogsQuery {
    pub topics: Option<String>,
    pub search: Option<String>,
    pub limit: Option<usize>,
}

async fn list_system_logs(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<SystemLogsQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli
        .comm("/log/print", &[])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;

    let topic_filter = q
        .topics
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
        .map(str::to_lowercase);
    let search_filter = q
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);
    let limit = q.limit.unwrap_or(500).clamp(1, 5000);

    let out: Vec<serde_json::Value> = rows
        .into_iter()
        .rev()
        .filter(|r| {
            let topics = r.get("topics").map(String::as_str).unwrap_or("").to_lowercase();
            let message = r.get("message").map(String::as_str).unwrap_or("").to_lowercase();
            let time = r.get("time").map(String::as_str).unwrap_or("").to_lowercase();
            if let Some(ref tf) = topic_filter {
                if !topics.split(',').any(|t| t.trim() == tf) && !topics.contains(tf) {
                    return false;
                }
            }
            if let Some(ref sf) = search_filter {
                if !message.contains(sf) && !topics.contains(sf) && !time.contains(sf) {
                    return false;
                }
            }
            true
        })
        .take(limit)
        .map(|r| {
            serde_json::json!({
                "id": r.get(".id").cloned().unwrap_or_default(),
                "time": r.get("time").cloned().unwrap_or_default(),
                "topics": r.get("topics").cloned().unwrap_or_default(),
                "message": r.get("message").cloned().unwrap_or_default(),
            })
        })
        .collect();
    format::json(out)
}

#[derive(Deserialize)]
pub struct FirewallConnectionsQuery {
    pub protocol: Option<String>,
    pub search: Option<String>,
    pub limit: Option<usize>,
}

#[derive(Deserialize)]
pub struct BulkDeleteConnectionsPayload {
    pub ids: Vec<String>,
}

async fn list_firewall_connections(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<FirewallConnectionsQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli
        .comm("/ip/firewall/connection/print", &[])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;

    let proto_filter = q
        .protocol
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
        .map(str::to_lowercase);
    let search_filter = q
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);
    let limit = q.limit.unwrap_or(1000).clamp(1, 5000);

    let out: Vec<serde_json::Value> = rows
        .into_iter()
        .filter(|r| {
            let protocol = r.get("protocol").map(String::as_str).unwrap_or("").to_lowercase();
            let src = r.get("src-address").map(String::as_str).unwrap_or("").to_lowercase();
            let dst = r.get("dst-address").map(String::as_str).unwrap_or("").to_lowercase();
            let reply_src = r.get("reply-src-address").map(String::as_str).unwrap_or("").to_lowercase();
            let reply_dst = r.get("reply-dst-address").map(String::as_str).unwrap_or("").to_lowercase();
            let tcp_state = r.get("tcp-state").map(String::as_str).unwrap_or("").to_lowercase();
            let conn_mark = r.get("connection-mark").map(String::as_str).unwrap_or("").to_lowercase();
            let comment = r.get("comment").map(String::as_str).unwrap_or("").to_lowercase();

            if let Some(ref pf) = proto_filter {
                if protocol != *pf {
                    return false;
                }
            }
            if let Some(ref sf) = search_filter {
                if !src.contains(sf)
                    && !dst.contains(sf)
                    && !reply_src.contains(sf)
                    && !reply_dst.contains(sf)
                    && !protocol.contains(sf)
                    && !tcp_state.contains(sf)
                    && !conn_mark.contains(sf)
                    && !comment.contains(sf)
                {
                    return false;
                }
            }
            true
        })
        .take(limit)
        .map(|r| {
            let orig_bytes = r.get("orig-bytes").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            let repl_bytes = r.get("repl-bytes").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            serde_json::json!({
                "id": r.get(".id").cloned().unwrap_or_default(),
                "protocol": r.get("protocol").cloned().unwrap_or_default(),
                "src_address": r.get("src-address").cloned().unwrap_or_default(),
                "dst_address": r.get("dst-address").cloned().unwrap_or_default(),
                "reply_src_address": r.get("reply-src-address").cloned().unwrap_or_default(),
                "reply_dst_address": r.get("reply-dst-address").cloned().unwrap_or_default(),
                "tcp_state": r.get("tcp-state").cloned().unwrap_or_default(),
                "connection_mark": r.get("connection-mark").cloned().unwrap_or_default(),
                "timeout": format_dtm(r.get("timeout").map(String::as_str).unwrap_or("")),
                "orig_bytes": orig_bytes,
                "repl_bytes": repl_bytes,
                "orig_bytes_fmt": format_bytes(orig_bytes, 2),
                "repl_bytes_fmt": format_bytes(repl_bytes, 2),
                "comment": r.get("comment").cloned().unwrap_or_default(),
            })
        })
        .collect();
    format::json(out)
}

async fn delete_firewall_connection(
    auth: TenantAuth,
    Path((router_id, conn_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/ip/firewall/connection/remove", &[(".id", &conn_id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn bulk_delete_firewall_connections(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<BulkDeleteConnectionsPayload>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let mut deleted = 0usize;
    let mut failed = 0usize;
    for conn_id in body.ids {
        let id = conn_id.trim();
        if id.is_empty() {
            continue;
        }
        match cli.comm("/ip/firewall/connection/remove", &[(".id", id)]).await {
            Ok(_) => deleted += 1,
            Err(_) => failed += 1,
        }
    }
    format::json(serde_json::json!({ "deleted": deleted, "failed": failed }))
}

// --- PPP Module (DB-first cache + write-through + auto-sync) ---
async fn list_ppp_secrets(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<RefreshQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("pppoe")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    if q.refresh.unwrap_or(false) {
        let _ = sync_router(&ctx.db, router_id).await;
    }
    let settings = get_or_create_isolir_settings(&ctx.db, router_id).await?;
    let rows = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .filter(ppp_secrets::Column::SyncStatus.ne("pending_delete"))
        .order_by_asc(ppp_secrets::Column::Id)
        .all(&ctx.db)
        .await?;

    let now = Utc::now().fixed_offset();
    let out: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let billing_status = evaluate_billing_status(&r, &settings, now);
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
                "telegram_chat_id": r.telegram_chat_id,
                "lat": r.lat,
                "lang": r.lang,
                "monthly_price": r.monthly_price,
                "billing_cycle_day": r.billing_cycle_day,
                "paid_until": r.paid_until,
                "is_isolated": r.is_isolated,
                "isolated_at": r.isolated_at,
                "original_profile": r.original_profile,
                "auto_isolir_exempt": r.auto_isolir_exempt,
                "is_free": r.is_free,
                "credit_balance": r.credit_balance,
                "billing_status": billing_status,
                "sync_status": r.sync_status,
            })
        })
        .collect();
    format::json(out)
}

async fn create_ppp_secret(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<PppSecretPayload>,
) -> Result<Response> {
    auth.require_module("pppoe")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    auth.check_quota(&ctx.db, "ppp").await?;
    let svc = body.service.unwrap_or_else(|| "pppoe".into());
    let comment = body.comment.unwrap_or_default();
    let remote = body.remote_address.unwrap_or_default();
    let paid_until = parse_opt_paid_until(body.paid_until)?;
    let cycle_day = body.billing_cycle_day.map(|d| d.clamp(1, 31));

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
        telegram_chat_id: Set(normalize_opt_str(body.telegram_chat_id)),
        lat: Set(body.lat),
        lang: Set(body.lang),
        monthly_price: Set(body.monthly_price),
        billing_cycle_day: Set(cycle_day),
        paid_until: Set(paid_until),
        is_isolated: Set(false),
        isolated_at: Set(None),
        original_profile: Set(None),
        auto_isolir_exempt: Set(body.auto_isolir_exempt.unwrap_or(false)),
        is_free: Set(body.is_free.unwrap_or(false)),
        credit_balance: Set(0),
        sync_status: Set(sync_status.clone()),
        last_synced_at: Set(last_synced),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    let reg_fee_result = if let Some(rf) = body.registration_fee {
        if rf.apply_registration_fee.unwrap_or(false) {
            Some(
                crate::services::registration_fee_service::record_registration_fee_for_secret(
                    &ctx.db,
                    auth.tenant_id(),
                    router_id,
                    &created,
                    crate::services::registration_fee_service::RecordRegistrationFeeInput {
                        fee_amount: rf.fee_amount,
                        discount_type: rf.discount_type,
                        discount_value: rf.discount_value,
                        max_discount_amount: rf.max_discount_amount,
                        discount_reason: rf.discount_reason,
                        payment_mode: rf.payment_mode,
                        payment_account_id: rf.payment_account_id,
                        entry_date: rf.entry_date,
                        notes: rf.notes,
                    },
                    &auth.user.username,
                )
                .await?,
            )
        } else {
            None
        }
    } else {
        None
    };

    format::json(serde_json::json!({
        "created": true,
        "id": created.id,
        "sync_status": sync_status,
        "registration_fee_result": reg_fee_result,
    }))
}

async fn update_ppp_secret(
    auth: TenantAuth,
    Path((router_id, id_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
    Json(body): Json<PppSecretPayload>,
) -> Result<Response> {
    auth.require_module("pppoe")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = find_local_ppp_secret(&ctx.db, router_id, &id_key)
        .await?
        .ok_or(Error::NotFound)?;
    let svc = body.service.unwrap_or_else(|| "pppoe".into());
    let comment = body.comment.unwrap_or_default();
    let remote = body.remote_address.unwrap_or_default();
    let disabled = body.disabled.unwrap_or(existing.disabled);
    let disabled_str = if disabled { "yes" } else { "no" };
    let paid_until = parse_opt_paid_until(body.paid_until)?;
    let cycle_day = body.billing_cycle_day.map(|d| d.clamp(1, 31));
    let exempt = body.auto_isolir_exempt.unwrap_or(existing.auto_isolir_exempt);
    let is_free = body.is_free.unwrap_or(existing.is_free);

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
    am.telegram_chat_id = Set(normalize_opt_str(body.telegram_chat_id));
    am.lat = Set(body.lat);
    am.lang = Set(body.lang);
    am.monthly_price = Set(body.monthly_price);
    am.billing_cycle_day = Set(cycle_day);
    am.paid_until = Set(paid_until);
    am.auto_isolir_exempt = Set(exempt);
    am.is_free = Set(is_free);
    am.sync_status = Set(sync_status.clone());
    am.last_synced_at = Set(last_synced);
    am.updated_at = Set(now);
    am.update(&ctx.db).await?;

    format::json(serde_json::json!({ "updated": true, "sync_status": sync_status }))
}

async fn toggle_ppp_secret(
    auth: TenantAuth,
    Path((router_id, id_key)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("pppoe")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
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
    auth: TenantAuth,
    Path((router_id, id_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("pppoe")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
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
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<RefreshQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("pppoe")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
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
                "monthly_price": r.monthly_price,
                "sync_status": r.sync_status,
            })
        })
        .collect();
    format::json(out)
}

async fn create_ppp_profile(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<PppProfilePayload>,
) -> Result<Response> {
    auth.require_module("pppoe")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let local = body.local_address.unwrap_or_default();
    let remote = body.remote_address.unwrap_or_default();
    let rate = body.rate_limit.unwrap_or_default();
    let monthly_price = body.monthly_price.filter(|&p| p > 0);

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
        monthly_price: Set(monthly_price),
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
    auth: TenantAuth,
    Path((router_id, id_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
    Json(body): Json<PppProfilePayload>,
) -> Result<Response> {
    auth.require_module("pppoe")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = find_local_ppp_profile(&ctx.db, router_id, &id_key)
        .await?
        .ok_or(Error::NotFound)?;
    let local = body.local_address.unwrap_or_default();
    let remote = body.remote_address.unwrap_or_default();
    let rate = body.rate_limit.unwrap_or_default();
    let next_price = body.monthly_price.filter(|&p| p > 0);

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
    am.monthly_price = Set(next_price);
    am.sync_status = Set(sync_status.clone());
    am.last_synced_at = Set(last_synced);
    am.updated_at = Set(now);
    am.update(&ctx.db).await?;

    format::json(serde_json::json!({ "updated": true, "sync_status": sync_status }))
}

async fn delete_ppp_profile(
    auth: TenantAuth,
    Path((router_id, id_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("pppoe")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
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
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("pppoe")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli.comm("/ppp/active/print", &[]).await.map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn remove_ppp_active(
    auth: TenantAuth,
    Path((router_id, id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("pppoe")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/ppp/active/remove", &[(".id", &id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "removed": true }))
}

async fn bulk_delete_ppp_active(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<BulkDeleteConnectionsPayload>,
) -> Result<Response> {
    auth.require_module("pppoe")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let mut deleted = 0usize;
    let mut failed = 0usize;
    for active_id in body.ids {
        let id = active_id.trim();
        if id.is_empty() {
            continue;
        }
        match cli.comm("/ppp/active/remove", &[(".id", id)]).await {
            Ok(_) => deleted += 1,
            Err(_) => failed += 1,
        }
    }
    format::json(serde_json::json!({ "deleted": deleted, "failed": failed }))
}

// --- PPPoE Auto-Isolir & Billing Period Endpoints ---
async fn get_isolir_settings(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("auto_isolir")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let settings = get_or_create_isolir_settings(&ctx.db, router_id).await?;
    format::json(settings)
}

async fn update_isolir_settings(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<IsolirSettingsPayload>,
) -> Result<Response> {
    auth.require_module("auto_isolir")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = get_or_create_isolir_settings(&ctx.db, router_id).await?;
    let cycle_type = match body.billing_cycle_type.as_str() {
        "fixed_date" => "fixed_date".to_string(),
        "per_user" => "per_user".to_string(),
        _ => "fixed_day".to_string(),
    };
    let isolir_action = if body.isolir_action == "disable_secret" {
        "disable_secret".to_string()
    } else {
        "change_profile".to_string()
    };
    let isolir_profile = if body.isolir_profile.trim().is_empty() {
        "ISOLIR".to_string()
    } else {
        body.isolir_profile.trim().to_string()
    };
    let cutoff_at = parse_opt_cutoff_at(body.cutoff_at)?;
    let isolate_unpaid = body
        .isolate_unpaid_without_date
        .unwrap_or(existing.isolate_unpaid_without_date);

    let mut am: ppp_isolir_settings::ActiveModel = existing.into_active_model();
    am.enabled = Set(body.enabled);
    am.billing_cycle_type = Set(cycle_type);
    am.default_due_day = Set(body.default_due_day.clamp(1, 31));
    am.grace_days = Set(body.grace_days.clamp(0, 60));
    am.billing_period_days = Set(body.billing_period_days.clamp(1, 365));
    am.isolir_action = Set(isolir_action);
    am.isolir_profile = Set(isolir_profile);
    am.isolir_comment_prefix = Set(body
        .isolir_comment_prefix
        .unwrap_or_else(|| "[ISOLIR]".to_string()));
    am.auto_kick_active = Set(body.auto_kick_active);
    am.check_interval_min = Set(body.check_interval_min.clamp(1, 1440));
    am.cutoff_at = Set(cutoff_at);
    am.isolate_unpaid_without_date = Set(isolate_unpaid);
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;

    format::json(updated)
}

async fn run_isolir_now(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("auto_isolir")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let dry_run = q.get("dry_run").is_some_and(|v| v == "true");
    let report = run_auto_isolir_for_router(&ctx.db, router_id, dry_run).await?;
    format::json(report)
}

async fn list_isolir_logs(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("auto_isolir")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let logs = ppp_isolir_logs::Entity::find()
        .filter(ppp_isolir_logs::Column::RouterId.eq(router_id))
        .order_by_desc(ppp_isolir_logs::Column::CreatedAt)
        .limit(100)
        .all(&ctx.db)
        .await?;
    format::json(logs)
}

async fn pay_ppp_secret(
    auth: TenantAuth,
    Path((router_id, id_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
    Json(body): Json<PaySecretPayload>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = find_local_ppp_secret(&ctx.db, router_id, &id_key)
        .await?
        .ok_or(Error::NotFound)?;
    let settings = get_or_create_isolir_settings(&ctx.db, router_id).await?;
    let now = Utc::now().fixed_offset();

    let new_paid_until = if let Some(explicit) = parse_opt_paid_until(body.paid_until)? {
        explicit
    } else {
        compute_next_paid_until(
            now,
            existing.paid_until,
            &settings,
            existing.billing_cycle_day,
            body.months.unwrap_or(1),
        )
    };

    let reason = body
        .reason
        .unwrap_or_else(|| format!("Perpanjangan periode hingga {}", new_paid_until.format("%Y-%m-%d")));

    let was_isolated = existing.is_isolated;
    let sid = existing.id;
    let sname = existing.name.clone();
    let prof = existing.profile.clone();

    let mut am: ppp_secrets::ActiveModel = existing.into_active_model();
    am.paid_until = Set(Some(new_paid_until));
    am.updated_at = Set(now);
    let saved = am.update(&ctx.db).await?;

    if was_isolated {
        let updated = unisolate_secret(&ctx.db, router_id, saved, &settings, &reason).await?;
        return format::json(serde_json::json!({
            "paid": true,
            "unisolated": true,
            "paid_until": updated.paid_until,
        }));
    }

    ppp_isolir_logs::ActiveModel {
        router_id: Set(router_id),
        ppp_secret_id: Set(Some(sid)),
        secret_name: Set(sname),
        action: Set("extend_payment".to_string()),
        reason: Set(reason),
        previous_profile: Set(Some(prof.clone())),
        new_profile: Set(Some(prof)),
        created_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(serde_json::json!({
        "paid": true,
        "unisolated": false,
        "paid_until": new_paid_until,
    }))
}

async fn manual_isolir_secret(
    auth: TenantAuth,
    Path((router_id, id_key)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("auto_isolir")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = find_local_ppp_secret(&ctx.db, router_id, &id_key)
        .await?
        .ok_or(Error::NotFound)?;
    let settings = get_or_create_isolir_settings(&ctx.db, router_id).await?;
    let action = q.get("action").map(String::as_str).unwrap_or("isolir");

    if action == "unisolir" {
        let updated = unisolate_secret(
            &ctx.db,
            router_id,
            existing,
            &settings,
            "Buka isolir manual oleh admin",
        )
        .await?;
        format::json(serde_json::json!({ "is_isolated": updated.is_isolated, "profile": updated.profile }))
    } else {
        let mut cli_conn = connect_router(&ctx.db, router_id).await.ok().map(|(_, c)| c);
        let updated = isolate_secret(
            &ctx.db,
            router_id,
            existing,
            &settings,
            "Isolir manual oleh admin",
            cli_conn.as_mut(),
        )
        .await?;
        format::json(serde_json::json!({ "is_isolated": updated.is_isolated, "profile": updated.profile }))
    }
}

async fn bulk_set_ppp_period(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<BulkPeriodPayload>,
) -> Result<Response> {
    auth.require_module("auto_isolir")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let settings = get_or_create_isolir_settings(&ctx.db, router_id).await?;
    let now = Utc::now().fixed_offset();
    let explicit = parse_opt_paid_until(body.paid_until)?;
    let only_unconfigured = body.only_unconfigured.unwrap_or(true);

    let secrets = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .filter(ppp_secrets::Column::SyncStatus.ne("pending_delete"))
        .all(&ctx.db)
        .await?;

    let mut updated_count = 0usize;
    for s in secrets {
        if only_unconfigured && s.paid_until.is_some() {
            continue;
        }
        let target_day = body.billing_cycle_day.or(s.billing_cycle_day);
        let new_paid = explicit.unwrap_or_else(|| {
            compute_next_paid_until(
                now,
                s.paid_until,
                &settings,
                target_day,
                body.months.unwrap_or(1),
            )
        });
        let mut am: ppp_secrets::ActiveModel = s.into_active_model();
        am.paid_until = Set(Some(new_paid));
        if let Some(d) = body.billing_cycle_day {
            am.billing_cycle_day = Set(Some(d.clamp(1, 31)));
        }
        am.updated_at = Set(now);
        am.update(&ctx.db).await?;
        updated_count += 1;
    }

    format::json(serde_json::json!({ "updated_count": updated_count }))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/routers/{router_id}")
        .add("/dhcp/leases", get(list_dhcp_leases))
        .add("/interfaces", get(list_interfaces))
        .add("/system/scheduler", get(list_schedulers))
        .add("/system/scheduler/{id}/toggle", post(toggle_scheduler))
        .add("/system/scheduler/{id}", delete(delete_scheduler))
        .add("/system/logs", get(list_system_logs))
        .add("/firewall/connections", get(list_firewall_connections))
        .add("/firewall/connections/bulk-delete", post(bulk_delete_firewall_connections))
        .add("/firewall/connections/{id}", delete(delete_firewall_connection))
        .add("/system/reboot", post(reboot_router))
        .add("/system/shutdown", post(shutdown_router))
        .add("/ppp/secrets", get(list_ppp_secrets).post(create_ppp_secret))
        .add("/ppp/secrets/bulk-period", post(bulk_set_ppp_period))
        .add("/ppp/secrets/{id}", put(update_ppp_secret).delete(delete_ppp_secret))
        .add("/ppp/secrets/{id}/toggle", post(toggle_ppp_secret))
        .add("/ppp/secrets/{id}/pay", post(pay_ppp_secret))
        .add("/ppp/secrets/{id}/isolir", post(manual_isolir_secret))
        .add("/ppp/profiles", get(list_ppp_profiles).post(create_ppp_profile))
        .add("/ppp/profiles/{id}", put(update_ppp_profile).delete(delete_ppp_profile))
        .add("/ppp/active", get(list_ppp_active))
        .add("/ppp/active/bulk-delete", post(bulk_delete_ppp_active))
        .add("/ppp/active/{id}", delete(remove_ppp_active))
        .add("/ppp/isolir/settings", get(get_isolir_settings).put(update_isolir_settings))
        .add("/ppp/isolir/run", post(run_isolir_now))
        .add("/ppp/isolir/logs", get(list_isolir_logs))
}
