use chrono::Utc;
use loco_rs::prelude::*;
use rand::Rng;
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, QueryFilter, QueryOrder, Set};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

use crate::{
    mikrotik::{
        format::{format_bytes, format_dtm, generate_voucher_credentials},
        scripts::build_profile_on_login,
    },
    models::{hotspot_profiles, hotspot_vouchers, routers, voucher_batches},
    services::{
        router_conn::connect_router,
        sync_service::{sync_router, upsert_profile_scheduler},
    },
    tenant_ctx::TenantAuth,
};

#[derive(Deserialize)]
pub struct UserFilterQuery {
    pub profile: Option<String>,
    pub comment: Option<String>,
    pub expired: Option<bool>,
    pub refresh: Option<bool>,
}

#[derive(Deserialize)]
pub struct ProfileFilterQuery {
    pub refresh: Option<bool>,
}

#[derive(Deserialize)]
pub struct CreateHotspotUserReq {
    pub server: String,
    pub name: String,
    pub password: String,
    pub profile: String,
    pub time_limit: Option<String>,
    pub data_limit_bytes: Option<i64>,
    pub comment: Option<String>,
}

#[derive(Deserialize)]
pub struct UpdateHotspotUserReq {
    pub server: String,
    pub name: String,
    pub password: String,
    pub profile: String,
    pub disabled: bool,
    pub time_limit: Option<String>,
    pub data_limit_bytes: Option<i64>,
    pub comment: Option<String>,
}

#[derive(Deserialize)]
pub struct GenerateVouchersReq {
    pub qty: usize,
    pub server: String,
    pub user_mode: String,
    pub user_length: usize,
    pub prefix: Option<String>,
    pub charset: String,
    pub profile: String,
    pub time_limit: Option<String>,
    pub data_limit_bytes: Option<i64>,
    pub comment: Option<String>,
}

#[derive(Deserialize)]
pub struct BulkIdsReq {
    pub ids: Vec<String>,
}

#[derive(Deserialize)]
pub struct ProfilePayload {
    pub name: String,
    pub address_pool: Option<String>,
    pub shared_users: String,
    pub rate_limit: Option<String>,
    pub expmode: String,
    pub validity: Option<String>,
    pub price: Option<f64>,
    pub selling_price: Option<f64>,
    pub lock_user: Option<String>,
    pub parent_queue: Option<String>,
}

#[derive(Serialize)]
pub struct ProfileDto {
    pub id: String,
    pub mikrotik_id: Option<String>,
    pub name: String,
    pub address_pool: String,
    pub shared_users: String,
    pub rate_limit: String,
    pub parent_queue: String,
    pub expmode: String,
    pub validity: String,
    pub price: f64,
    pub selling_price: f64,
    pub lock_user: String,
    pub monitor_active: bool,
    pub sync_status: String,
}

async fn find_local_profile(
    db: &DatabaseConnection,
    router_id: i32,
    key: &str,
) -> Result<Option<hotspot_profiles::Model>> {
    if let Ok(num_id) = key.parse::<i32>() {
        if let Some(m) = hotspot_profiles::Entity::find_by_id(num_id)
            .filter(hotspot_profiles::Column::RouterId.eq(router_id))
            .one(db)
            .await?
        {
            return Ok(Some(m));
        }
    }
    let m = hotspot_profiles::Entity::find()
        .filter(hotspot_profiles::Column::RouterId.eq(router_id))
        .filter(hotspot_profiles::Column::MikrotikId.eq(key))
        .one(db)
        .await?;
    Ok(m)
}

async fn find_local_voucher(
    db: &DatabaseConnection,
    router_id: i32,
    key: &str,
) -> Result<Option<hotspot_vouchers::Model>> {
    if let Ok(num_id) = key.parse::<i32>() {
        if let Some(m) = hotspot_vouchers::Entity::find_by_id(num_id)
            .filter(hotspot_vouchers::Column::RouterId.eq(router_id))
            .one(db)
            .await?
        {
            return Ok(Some(m));
        }
    }
    let m = hotspot_vouchers::Entity::find()
        .filter(hotspot_vouchers::Column::RouterId.eq(router_id))
        .filter(hotspot_vouchers::Column::MikrotikId.eq(key))
        .one(db)
        .await?;
    Ok(m)
}

async fn list_profiles(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<ProfileFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    if q.refresh.unwrap_or(false) {
        let _ = sync_router(&ctx.db, router_id).await;
    }

    let router = routers::Entity::find_by_id(router_id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let local_profiles = hotspot_profiles::Entity::find()
        .filter(hotspot_profiles::Column::RouterId.eq(router_id))
        .filter(hotspot_profiles::Column::SyncStatus.ne("pending_delete"))
        .order_by_asc(hotspot_profiles::Column::Id)
        .all(&ctx.db)
        .await?;

    let mut pools = Vec::new();
    let mut queues = Vec::new();
    let mut servers = Vec::new();
    if q.refresh.unwrap_or(false) {
        if let Ok((_r, mut cli)) = connect_router(&ctx.db, router_id).await {
            if let Ok(rows) = cli.comm("/ip/pool/print", &[]).await {
                pools = rows.into_iter().filter_map(|p| p.get("name").cloned()).collect();
            }
            if let Ok(rows) = cli.comm("/queue/simple/print", &[("?dynamic", "false")]).await {
                queues = rows.into_iter().filter_map(|q| q.get("name").cloned()).collect();
            }
            if let Ok(rows) = cli.comm("/ip/hotspot/print", &[]).await {
                servers = rows.into_iter().filter_map(|s| s.get("name").cloned()).collect();
            }
        }
    }

    let items: Vec<ProfileDto> = local_profiles
        .into_iter()
        .map(|p| ProfileDto {
            id: p.id.to_string(),
            mikrotik_id: p.mikrotik_id,
            name: p.name,
            address_pool: p.address_pool,
            shared_users: p.shared_users,
            rate_limit: p.rate_limit,
            parent_queue: p.parent_queue,
            expmode: p.expmode,
            validity: p.validity,
            price: p.price,
            selling_price: p.selling_price,
            lock_user: p.lock_user,
            monitor_active: p.monitor_active,
            sync_status: p.sync_status,
        })
        .collect();

    format::json(serde_json::json!({
        "profiles": items,
        "pools": pools,
        "queues": queues,
        "servers": servers,
        "sync": {
            "last_synced_at": router.last_synced_at,
            "last_sync_status": router.last_sync_status,
            "last_sync_error": router.last_sync_error,
            "sync_interval_sec": router.sync_interval_sec,
        }
    }))
}

async fn create_profile(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<ProfilePayload>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let name = body.name.trim().replace(' ', "-");
    if name.is_empty() {
        return bad_request("Profile name cannot be empty");
    }
    let pool = body.address_pool.unwrap_or_else(|| "none".into());
    let rate = body.rate_limit.unwrap_or_default();
    let parent = body.parent_queue.unwrap_or_else(|| "none".into());
    let validity = body.validity.unwrap_or_default();
    let price = body.price.unwrap_or(0.0);
    let selling_price = body.selling_price.unwrap_or(0.0);
    let price_str = price.to_string();
    let sprice_str = selling_price.to_string();
    let lock = body.lock_user.unwrap_or_else(|| "Disable".into());

    let (on_login, mode_cmd) =
        build_profile_on_login(&name, &body.expmode, &price_str, &validity, &sprice_str, &lock);

    let mut mikrotik_id = None;
    let mut sync_status = "pending_push".to_string();
    let mut last_synced = None;
    let now = Utc::now().fixed_offset();

    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        if cli
            .comm(
                "/ip/hotspot/user/profile/add",
                &[
                    ("name", &name),
                    ("address-pool", &pool),
                    ("rate-limit", &rate),
                    ("shared-users", &body.shared_users),
                    ("status-autorefresh", "1m"),
                    ("on-login", &on_login),
                    ("parent-queue", &parent),
                ],
            )
            .await
            .is_ok()
        {
            let _ = upsert_profile_scheduler(&mut cli, &name, &body.expmode, mode_cmd).await;
            if let Ok(found) = cli.comm("/ip/hotspot/user/profile/print", &[("?name", &name)]).await {
                mikrotik_id = found.first().and_then(|r| r.get(".id").cloned());
            }
            sync_status = "synced".to_string();
            last_synced = Some(now);
        }
    }

    let created = hotspot_profiles::ActiveModel {
        router_id: Set(router_id),
        mikrotik_id: Set(mikrotik_id),
        name: Set(name.clone()),
        address_pool: Set(pool),
        shared_users: Set(body.shared_users),
        rate_limit: Set(rate),
        parent_queue: Set(parent),
        expmode: Set(body.expmode.clone()),
        validity: Set(validity),
        price: Set(price),
        selling_price: Set(selling_price),
        lock_user: Set(lock),
        monitor_active: Set(body.expmode != "0" && sync_status == "synced"),
        sync_status: Set(sync_status.clone()),
        last_synced_at: Set(last_synced),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(serde_json::json!({
        "created": true,
        "id": created.id,
        "name": name,
        "sync_status": sync_status,
    }))
}

async fn update_profile(
    auth: TenantAuth,
    Path((router_id, profile_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
    Json(body): Json<ProfilePayload>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = find_local_profile(&ctx.db, router_id, &profile_key)
        .await?
        .ok_or(Error::NotFound)?;

    let name = body.name.trim().replace(' ', "-");
    let pool = body.address_pool.unwrap_or_else(|| "none".into());
    let rate = body.rate_limit.unwrap_or_default();
    let parent = body.parent_queue.unwrap_or_else(|| "none".into());
    let validity = body.validity.unwrap_or_default();
    let price = body.price.unwrap_or(0.0);
    let selling_price = body.selling_price.unwrap_or(0.0);
    let price_str = price.to_string();
    let sprice_str = selling_price.to_string();
    let lock = body.lock_user.unwrap_or_else(|| "Disable".into());

    let (on_login, mode_cmd) =
        build_profile_on_login(&name, &body.expmode, &price_str, &validity, &sprice_str, &lock);

    let mut sync_status = "pending_push".to_string();
    let mut last_synced = existing.last_synced_at;
    let now = Utc::now().fixed_offset();

    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        let mid_opt = if let Some(ref mid) = existing.mikrotik_id {
            Some(mid.clone())
        } else {
            cli.comm("/ip/hotspot/user/profile/print", &[("?name", &existing.name)])
                .await
                .ok()
                .and_then(|rows| rows.first().and_then(|r| r.get(".id").cloned()))
        };
        if let Some(mid) = mid_opt {
            if cli
                .comm(
                    "/ip/hotspot/user/profile/set",
                    &[
                        (".id", &mid),
                        ("name", &name),
                        ("address-pool", &pool),
                        ("rate-limit", &rate),
                        ("shared-users", &body.shared_users),
                        ("status-autorefresh", "1m"),
                        ("on-login", &on_login),
                        ("parent-queue", &parent),
                    ],
                )
                .await
                .is_ok()
            {
                let _ = upsert_profile_scheduler(&mut cli, &name, &body.expmode, mode_cmd).await;
                sync_status = "synced".to_string();
                last_synced = Some(now);
            }
        }
    }

    let mut am: hotspot_profiles::ActiveModel = existing.into_active_model();
    am.name = Set(name);
    am.address_pool = Set(pool);
    am.shared_users = Set(body.shared_users);
    am.rate_limit = Set(rate);
    am.parent_queue = Set(parent);
    am.expmode = Set(body.expmode.clone());
    am.validity = Set(validity);
    am.price = Set(price);
    am.selling_price = Set(selling_price);
    am.lock_user = Set(lock);
    am.monitor_active = Set(body.expmode != "0" && sync_status == "synced");
    am.sync_status = Set(sync_status.clone());
    am.last_synced_at = Set(last_synced);
    am.updated_at = Set(now);
    am.update(&ctx.db).await?;

    format::json(serde_json::json!({ "updated": true, "sync_status": sync_status }))
}

async fn delete_profile(
    auth: TenantAuth,
    Path((router_id, profile_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = find_local_profile(&ctx.db, router_id, &profile_key)
        .await?
        .ok_or(Error::NotFound)?;

    let mut pushed_delete = existing.mikrotik_id.is_none();
    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        if let Some(ref mid) = existing.mikrotik_id {
            if cli.comm("/ip/hotspot/user/profile/remove", &[(".id", mid)]).await.is_ok() {
                pushed_delete = true;
            }
        } else if let Ok(rows) = cli.comm("/ip/hotspot/user/profile/print", &[("?name", &existing.name)]).await {
            if let Some(mid) = rows.first().and_then(|r| r.get(".id")) {
                if cli.comm("/ip/hotspot/user/profile/remove", &[(".id", mid)]).await.is_ok() {
                    pushed_delete = true;
                }
            }
        }
        if let Ok(sch) = cli.comm("/system/scheduler/print", &[("?name", &existing.name)]).await {
            if let Some(sid) = sch.first().and_then(|r| r.get(".id")) {
                let _ = cli.comm("/system/scheduler/remove", &[(".id", sid)]).await;
            }
        }
    }

    if pushed_delete {
        hotspot_profiles::Entity::delete_by_id(existing.id).exec(&ctx.db).await?;
    } else {
        let mut am: hotspot_profiles::ActiveModel = existing.into_active_model();
        am.sync_status = Set("pending_delete".to_string());
        am.updated_at = Set(Utc::now().fixed_offset());
        am.update(&ctx.db).await?;
    }

    format::json(serde_json::json!({ "deleted": true }))
}

async fn list_users(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<UserFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    if q.refresh.unwrap_or(false) {
        let _ = sync_router(&ctx.db, router_id).await;
    }

    let mut query = hotspot_vouchers::Entity::find()
        .filter(hotspot_vouchers::Column::RouterId.eq(router_id))
        .filter(hotspot_vouchers::Column::SyncStatus.ne("pending_delete"));

    if q.expired.unwrap_or(false) {
        query = query.filter(hotspot_vouchers::Column::LimitUptime.eq("1s"));
    } else if let Some(ref comment) = q.comment.as_deref().filter(|s| !s.is_empty()) {
        query = query.filter(hotspot_vouchers::Column::Comment.eq(*comment));
    } else if let Some(ref prof) = q.profile.as_deref().filter(|s| !s.is_empty() && *s != "all") {
        query = query.filter(hotspot_vouchers::Column::Profile.eq(*prof));
    }

    let rows = query.order_by_desc(hotspot_vouchers::Column::Id).all(&ctx.db).await?;

    let users_out: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|u| {
            let limit_bytes = u.limit_bytes_total.max(0) as u64;
            serde_json::json!({
                "id": u.id.to_string(),
                "mikrotik_id": u.mikrotik_id,
                "server": u.server,
                "name": u.name,
                "password": u.password,
                "profile": u.profile,
                "mac_address": u.mac_address,
                "uptime": format_dtm(&u.uptime),
                "bytes_in": format_bytes(u.bytes_in.max(0) as u64, 2),
                "bytes_out": format_bytes(u.bytes_out.max(0) as u64, 2),
                "limit_uptime": u.limit_uptime,
                "limit_bytes_total": limit_bytes,
                "limit_bytes_fmt": if limit_bytes > 0 { format_bytes(limit_bytes, 2) } else { String::new() },
                "comment": u.comment,
                "disabled": u.disabled,
                "sync_status": u.sync_status,
            })
        })
        .collect();

    format::json(users_out)
}

async fn create_user(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<CreateHotspotUserReq>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let mode_prefix = if body.name == body.password { "vc-" } else { "up-" };
    let raw_comment = body.comment.unwrap_or_default();
    let final_comment = if raw_comment.starts_with("vc-") || raw_comment.starts_with("up-") {
        raw_comment
    } else {
        format!("{mode_prefix}{raw_comment}")
    };
    let tlimit = body.time_limit.filter(|s| !s.is_empty()).unwrap_or_else(|| "0".into());
    let dlimit = body.data_limit_bytes.unwrap_or(0);
    let dlimit_str = dlimit.to_string();

    let mut mikrotik_id = None;
    let mut sync_status = "pending_push".to_string();
    let mut last_synced = None;
    let now = Utc::now().fixed_offset();

    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        if cli
            .comm(
                "/ip/hotspot/user/add",
                &[
                    ("server", &body.server),
                    ("name", &body.name),
                    ("password", &body.password),
                    ("profile", &body.profile),
                    ("disabled", "no"),
                    ("limit-uptime", &tlimit),
                    ("limit-bytes-total", &dlimit_str),
                    ("comment", &final_comment),
                ],
            )
            .await
            .is_ok()
        {
            if let Ok(found) = cli.comm("/ip/hotspot/user/print", &[("?name", &body.name)]).await {
                mikrotik_id = found.first().and_then(|r| r.get(".id").cloned());
            }
            sync_status = "synced".to_string();
            last_synced = Some(now);
        }
    }

    let created = hotspot_vouchers::ActiveModel {
        router_id: Set(router_id),
        mikrotik_id: Set(mikrotik_id),
        server: Set(body.server),
        name: Set(body.name.clone()),
        password: Set(body.password),
        profile: Set(body.profile),
        mac_address: Set(String::new()),
        uptime: Set("0s".into()),
        bytes_in: Set(0),
        bytes_out: Set(0),
        limit_uptime: Set(if tlimit == "0" { String::new() } else { tlimit }),
        limit_bytes_total: Set(dlimit),
        comment: Set(final_comment),
        disabled: Set(false),
        sync_status: Set(sync_status.clone()),
        last_synced_at: Set(last_synced),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(serde_json::json!({
        "created": true,
        "id": created.id,
        "name": body.name,
        "sync_status": sync_status,
    }))
}

async fn update_user(
    auth: TenantAuth,
    Path((router_id, user_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateHotspotUserReq>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = find_local_voucher(&ctx.db, router_id, &user_key)
        .await?
        .ok_or(Error::NotFound)?;

    let tlimit = body.time_limit.filter(|s| !s.is_empty()).unwrap_or_else(|| "0".into());
    let dlimit = body.data_limit_bytes.unwrap_or(0);
    let dlimit_str = dlimit.to_string();
    let disabled_str = if body.disabled { "yes" } else { "no" };
    let comment = body.comment.unwrap_or_default();

    let mut sync_status = "pending_push".to_string();
    let mut last_synced = existing.last_synced_at;
    let now = Utc::now().fixed_offset();

    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        let mid_opt = if let Some(ref mid) = existing.mikrotik_id {
            Some(mid.clone())
        } else {
            cli.comm("/ip/hotspot/user/print", &[("?name", &existing.name)])
                .await
                .ok()
                .and_then(|rows| rows.first().and_then(|r| r.get(".id").cloned()))
        };
        if let Some(mid) = mid_opt {
            if cli
                .comm(
                    "/ip/hotspot/user/set",
                    &[
                        (".id", &mid),
                        ("server", &body.server),
                        ("name", &body.name),
                        ("password", &body.password),
                        ("profile", &body.profile),
                        ("disabled", disabled_str),
                        ("limit-uptime", &tlimit),
                        ("limit-bytes-total", &dlimit_str),
                        ("comment", &comment),
                    ],
                )
                .await
                .is_ok()
            {
                sync_status = "synced".to_string();
                last_synced = Some(now);
            }
        }
    }

    let mut am: hotspot_vouchers::ActiveModel = existing.into_active_model();
    am.server = Set(body.server);
    am.name = Set(body.name);
    am.password = Set(body.password);
    am.profile = Set(body.profile);
    am.disabled = Set(body.disabled);
    am.limit_uptime = Set(if tlimit == "0" { String::new() } else { tlimit });
    am.limit_bytes_total = Set(dlimit);
    am.comment = Set(comment);
    am.sync_status = Set(sync_status.clone());
    am.last_synced_at = Set(last_synced);
    am.updated_at = Set(now);
    am.update(&ctx.db).await?;

    format::json(serde_json::json!({ "updated": true, "sync_status": sync_status }))
}

async fn generate_vouchers(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<GenerateVouchersReq>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let qty = body.qty.clamp(1, 500);
    let now = Utc::now().fixed_offset();

    // Read profile metadata from local DB (no MikroTik call needed!)
    let prof_local = hotspot_profiles::Entity::find()
        .filter(hotspot_profiles::Column::RouterId.eq(router_id))
        .filter(hotspot_profiles::Column::Name.eq(&body.profile))
        .one(&ctx.db)
        .await?;

    let (validity, price, selling_price, lock_user) = prof_local
        .as_ref()
        .map(|p| (p.validity.clone(), p.price, p.selling_price, p.lock_user.eq_ignore_ascii_case("Enable")))
        .unwrap_or_default();

    // Instant collision avoidance against local DB cache
    let existing_rows = hotspot_vouchers::Entity::find()
        .filter(hotspot_vouchers::Column::RouterId.eq(router_id))
        .all(&ctx.db)
        .await?;
    let mut existing_names: HashSet<String> = existing_rows.into_iter().map(|r| r.name).collect();

    let rand_code: u16 = rand::rng().random_range(100..=999);
    let date_tag = Utc::now().format("%m.%d.%y").to_string();
    let adcomment = body.comment.clone().unwrap_or_default();
    let batch_code = format!("{}-{rand_code}-{date_tag}-{adcomment}", body.user_mode);
    let prefix = body.prefix.clone().unwrap_or_default();
    let tlimit = body.time_limit.clone().filter(|s| !s.is_empty()).unwrap_or_else(|| "0".into());
    let dlimit = body.data_limit_bytes.unwrap_or(0);
    let dlimit_str = dlimit.to_string();

    let mut cli_opt = connect_router(&ctx.db, router_id).await.ok().map(|(_, c)| c);
    let mut generated = Vec::with_capacity(qty);
    let mut synced_count = 0usize;
    let mut pending_count = 0usize;

    for _ in 0..qty {
        let mut creds = None;
        for _attempt in 0..20 {
            let (u, p) = generate_voucher_credentials(&body.user_mode, body.user_length, &prefix, &body.charset);
            if existing_names.insert(u.clone()) {
                creds = Some((u, p));
                break;
            }
        }
        let Some((u, p)) = creds else {
            return bad_request("Failed to generate unique voucher codes without collision");
        };

        let mut pushed_ok = false;
        if let Some(ref mut cli) = cli_opt {
            if cli
                .comm(
                    "/ip/hotspot/user/add",
                    &[
                        ("server", &body.server),
                        ("name", &u),
                        ("password", &p),
                        ("profile", &body.profile),
                        ("limit-uptime", &tlimit),
                        ("limit-bytes-total", &dlimit_str),
                        ("comment", &batch_code),
                    ],
                )
                .await
                .is_ok()
            {
                pushed_ok = true;
            } else {
                cli_opt = None;
            }
        }

        let sync_status = if pushed_ok {
            synced_count += 1;
            "synced"
        } else {
            pending_count += 1;
            "pending_push"
        };

        hotspot_vouchers::ActiveModel {
            router_id: Set(router_id),
            mikrotik_id: Set(None),
            server: Set(body.server.clone()),
            name: Set(u.clone()),
            password: Set(p.clone()),
            profile: Set(body.profile.clone()),
            mac_address: Set(String::new()),
            uptime: Set("0s".into()),
            bytes_in: Set(0),
            bytes_out: Set(0),
            limit_uptime: Set(if tlimit == "0" { String::new() } else { tlimit.clone() }),
            limit_bytes_total: Set(dlimit),
            comment: Set(batch_code.clone()),
            disabled: Set(false),
            sync_status: Set(sync_status.to_string()),
            last_synced_at: Set(if pushed_ok { Some(now) } else { None }),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&ctx.db)
        .await?;

        generated.push(serde_json::json!({ "username": u, "password": p }));
    }

    let batch = voucher_batches::ActiveModel {
        router_id: Set(router_id),
        batch_code: Set(batch_code),
        user_mode: Set(body.user_mode),
        qty: Set(qty as i32),
        profile_name: Set(body.profile),
        server_name: Set(body.server),
        validity: Set(validity),
        price: Set(price),
        selling_price: Set(selling_price),
        time_limit: Set(tlimit),
        data_limit_bytes: Set(dlimit),
        lock_user: Set(lock_user),
        comment: Set(adcomment),
        created_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(serde_json::json!({
        "batch": batch,
        "vouchers": generated,
        "synced_count": synced_count,
        "pending_count": pending_count,
    }))
}

async fn delete_user_record(
    db: &DatabaseConnection,
    router_id: i32,
    v: hotspot_vouchers::Model,
    cli_opt: &mut Option<crate::mikrotik::RouterosClient>,
) -> Result<()> {
    let mut pushed_delete = v.mikrotik_id.is_none() && v.sync_status == "pending_push";
    if let Some(cli) = cli_opt.as_mut() {
        if let Some(ref mid) = v.mikrotik_id {
            if cli.comm("/ip/hotspot/user/remove", &[(".id", mid)]).await.is_ok() {
                pushed_delete = true;
            }
        } else if let Ok(found) = cli.comm("/ip/hotspot/user/print", &[("?name", &v.name)]).await {
            if let Some(mid) = found.first().and_then(|r| r.get(".id")) {
                if cli.comm("/ip/hotspot/user/remove", &[(".id", mid)]).await.is_ok() {
                    pushed_delete = true;
                }
            } else {
                pushed_delete = true;
            }
        }
        if let Ok(sch) = cli.comm("/system/scheduler/print", &[("?name", &v.name)]).await {
            if let Some(sid) = sch.first().and_then(|r| r.get(".id")) {
                let _ = cli.comm("/system/scheduler/remove", &[(".id", sid)]).await;
            }
        }
    }

    if pushed_delete {
        hotspot_vouchers::Entity::delete_by_id(v.id).exec(db).await?;
    } else {
        let mut am: hotspot_vouchers::ActiveModel = v.into_active_model();
        am.sync_status = Set("pending_delete".to_string());
        am.updated_at = Set(Utc::now().fixed_offset());
        am.update(db).await?;
    }
    let _ = router_id;
    Ok(())
}

async fn delete_user(
    auth: TenantAuth,
    Path((router_id, user_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = find_local_voucher(&ctx.db, router_id, &user_key)
        .await?
        .ok_or(Error::NotFound)?;
    let mut cli_opt = connect_router(&ctx.db, router_id).await.ok().map(|(_, c)| c);
    delete_user_record(&ctx.db, router_id, existing, &mut cli_opt).await?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn toggle_user(
    auth: TenantAuth,
    Path((router_id, user_key)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = find_local_voucher(&ctx.db, router_id, &user_key)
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
            cli.comm("/ip/hotspot/user/print", &[("?name", &existing.name)])
                .await
                .ok()
                .and_then(|rows| rows.first().and_then(|r| r.get(".id").cloned()))
        };
        if let Some(mid) = mid_opt {
            if cli
                .comm("/ip/hotspot/user/set", &[(".id", &mid), ("disabled", disabled_str)])
                .await
                .is_ok()
            {
                sync_status = "synced".to_string();
                last_synced = Some(now);
            }
        }
    }

    let mut am: hotspot_vouchers::ActiveModel = existing.into_active_model();
    am.disabled = Set(disabled_bool);
    am.sync_status = Set(sync_status.clone());
    am.last_synced_at = Set(last_synced);
    am.updated_at = Set(now);
    am.update(&ctx.db).await?;

    format::json(serde_json::json!({ "updated": true, "sync_status": sync_status }))
}

async fn reset_user(
    auth: TenantAuth,
    Path((router_id, user_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = find_local_voucher(&ctx.db, router_id, &user_key)
        .await?
        .ok_or(Error::NotFound)?;

    let mut sync_status = "pending_push".to_string();
    let mut last_synced = existing.last_synced_at;
    let now = Utc::now().fixed_offset();

    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        let mid_opt = if let Some(ref mid) = existing.mikrotik_id {
            Some(mid.clone())
        } else {
            cli.comm("/ip/hotspot/user/print", &[("?name", &existing.name)])
                .await
                .ok()
                .and_then(|rows| rows.first().and_then(|r| r.get(".id").cloned()))
        };
        if let Some(mid) = mid_opt {
            if cli
                .comm(
                    "/ip/hotspot/user/set",
                    &[(".id", &mid), ("limit-uptime", "0"), ("comment", "")],
                )
                .await
                .is_ok()
            {
                let _ = cli.comm("/ip/hotspot/user/reset-counters", &[(".id", &mid)]).await;
                if let Ok(sch) = cli.comm("/system/scheduler/print", &[("?name", &existing.name)]).await {
                    if let Some(sid) = sch.first().and_then(|r| r.get(".id")) {
                        let _ = cli.comm("/system/scheduler/remove", &[(".id", sid)]).await;
                    }
                }
                sync_status = "synced".to_string();
                last_synced = Some(now);
            }
        }
    }

    let mut am: hotspot_vouchers::ActiveModel = existing.into_active_model();
    am.limit_uptime = Set(String::new());
    am.comment = Set(String::new());
    am.uptime = Set("0s".into());
    am.bytes_in = Set(0);
    am.bytes_out = Set(0);
    am.sync_status = Set(sync_status);
    am.last_synced_at = Set(last_synced);
    am.updated_at = Set(now);
    am.update(&ctx.db).await?;

    format::json(serde_json::json!({ "reset": true }))
}

async fn remove_by_comment(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let comment = q.get("comment").cloned().unwrap_or_default();
    if comment.is_empty() {
        return bad_request("Missing comment query param");
    }
    let matches = hotspot_vouchers::Entity::find()
        .filter(hotspot_vouchers::Column::RouterId.eq(router_id))
        .filter(hotspot_vouchers::Column::Comment.eq(&comment))
        .all(&ctx.db)
        .await?;

    let mut cli_opt = connect_router(&ctx.db, router_id).await.ok().map(|(_, c)| c);
    let mut removed = 0usize;
    for v in matches {
        if v.uptime == "0s" || v.uptime == "00:00:00" || v.uptime.is_empty() {
            delete_user_record(&ctx.db, router_id, v, &mut cli_opt).await?;
            removed += 1;
        }
    }
    format::json(serde_json::json!({ "removed": removed }))
}

async fn remove_expired(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let expired = hotspot_vouchers::Entity::find()
        .filter(hotspot_vouchers::Column::RouterId.eq(router_id))
        .filter(hotspot_vouchers::Column::LimitUptime.eq("1s"))
        .all(&ctx.db)
        .await?;

    let mut cli_opt = connect_router(&ctx.db, router_id).await.ok().map(|(_, c)| c);
    let mut removed = 0usize;
    for v in expired {
        delete_user_record(&ctx.db, router_id, v, &mut cli_opt).await?;
        removed += 1;
    }
    format::json(serde_json::json!({ "removed": removed }))
}

async fn bulk_remove_users(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<BulkIdsReq>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let mut cli_opt = connect_router(&ctx.db, router_id).await.ok().map(|(_, c)| c);
    let mut removed = 0usize;
    for key in body.ids {
        if let Some(v) = find_local_voucher(&ctx.db, router_id, &key).await? {
            delete_user_record(&ctx.db, router_id, v, &mut cli_opt).await?;
            removed += 1;
        }
    }
    format::json(serde_json::json!({ "removed": removed }))
}

async fn list_active(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = if let Some(srv) = q.get("server").filter(|s| !s.is_empty()) {
        cli.comm("/ip/hotspot/active/print", &[("?server", srv)]).await
    } else {
        cli.comm("/ip/hotspot/active/print", &[]).await
    }
    .map_err(|e| Error::BadRequest(e.to_string()))?;

    let out: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|a| {
            let bi = a.get("bytes-in").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            let bo = a.get("bytes-out").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            serde_json::json!({
                "id": a.get(".id").cloned().unwrap_or_default(),
                "server": a.get("server").cloned().unwrap_or_default(),
                "user": a.get("user").cloned().unwrap_or_default(),
                "address": a.get("address").cloned().unwrap_or_default(),
                "mac_address": a.get("mac-address").cloned().unwrap_or_default(),
                "uptime": format_dtm(a.get("uptime").map(String::as_str).unwrap_or("")),
                "time_left": format_dtm(a.get("session-time-left").map(String::as_str).unwrap_or("")),
                "bytes_in": format_bytes(bi, 2),
                "bytes_out": format_bytes(bo, 2),
                "login_by": a.get("login-by").cloned().unwrap_or_default(),
                "comment": a.get("comment").cloned().unwrap_or_default(),
            })
        })
        .collect();
    format::json(out)
}

async fn kick_active(
    auth: TenantAuth,
    Path((router_id, active_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    if let Ok(rows) = cli.comm("/ip/hotspot/active/print", &[("?.id", &active_id)]).await {
        if let Some(uname) = rows.first().and_then(|r| r.get("user")) {
            if let Ok(cookies) = cli.comm("/ip/hotspot/cookie/print", &[("?user", uname)]).await {
                for ck in cookies {
                    if let Some(ck_id) = ck.get(".id") {
                        let _ = cli.comm("/ip/hotspot/cookie/remove", &[(".id", ck_id)]).await;
                    }
                }
            }
        }
    }
    cli.comm("/ip/hotspot/active/remove", &[(".id", &active_id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "kicked": true }))
}

async fn list_hosts(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = match q.get("filter").map(String::as_str) {
        Some("authorized") => cli.comm("/ip/hotspot/host/print", &[("?authorized", "yes")]).await,
        Some("bypassed") => cli.comm("/ip/hotspot/host/print", &[("?bypassed", "yes")]).await,
        _ => cli.comm("/ip/hotspot/host/print", &[]).await,
    }
    .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn remove_host(
    auth: TenantAuth,
    Path((router_id, host_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/ip/hotspot/host/remove", &[(".id", &host_id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "removed": true }))
}

async fn list_ip_bindings(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli.comm("/ip/hotspot/ip-binding/print", &[]).await.map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn toggle_ip_binding(
    auth: TenantAuth,
    Path((router_id, binding_id)): Path<(i32, String)>,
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
    cli.comm("/ip/hotspot/ip-binding/set", &[(".id", &binding_id), ("disabled", disabled)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "updated": true }))
}

async fn remove_ip_binding(
    auth: TenantAuth,
    Path((router_id, binding_id)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/ip/hotspot/ip-binding/remove", &[(".id", &binding_id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;

    if let Some(mac) = q.get("mac").filter(|s| !s.is_empty()) {
        if let Ok(qs) = cli.comm("/queue/simple/print", &[("?name", mac)]).await {
            if let Some(qid) = qs.first().and_then(|r| r.get(".id")) {
                let _ = cli.comm("/queue/simple/remove", &[(".id", qid)]).await;
            }
        }
        if let Ok(schs) = cli.comm("/system/scheduler/print", &[("?name", mac)]).await {
            if let Some(sid) = schs.first().and_then(|r| r.get(".id")) {
                let _ = cli.comm("/system/scheduler/remove", &[(".id", sid)]).await;
            }
        }
    }
    if let Some(addr) = q.get("addr").filter(|s| !s.is_empty()) {
        if let Ok(arps) = cli.comm("/ip/arp/print", &[("?address", addr)]).await {
            if let Some(aid) = arps.first().and_then(|r| r.get(".id")) {
                let _ = cli.comm("/ip/arp/remove", &[(".id", aid)]).await;
            }
        }
        if let Ok(leases) = cli.comm("/ip/dhcp-server/lease/print", &[("?address", addr)]).await {
            if let Some(lid) = leases.first().and_then(|r| r.get(".id")) {
                let _ = cli.comm("/ip/dhcp-server/lease/remove", &[(".id", lid)]).await;
            }
        }
    }

    format::json(serde_json::json!({ "removed": true }))
}

async fn list_cookies(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli.comm("/ip/hotspot/cookie/print", &[]).await.map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn remove_cookie(
    auth: TenantAuth,
    Path((router_id, cookie_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/ip/hotspot/cookie/remove", &[(".id", &cookie_id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "removed": true }))
}

async fn list_logs(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli
        .comm("/log/print", &[("?topics", "hotspot,info,debug")])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    let out: Vec<serde_json::Value> = rows
        .into_iter()
        .rev()
        .filter(|r| r.get("message").is_some_and(|m| m.starts_with("->")))
        .map(|r| {
            serde_json::json!({
                "time": r.get("time").cloned().unwrap_or_default(),
                "topics": r.get("topics").cloned().unwrap_or_default(),
                "message": r.get("message").cloned().unwrap_or_default(),
            })
        })
        .collect();
    format::json(out)
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/routers/{router_id}/hotspot")
        .add("/profiles", get(list_profiles).post(create_profile))
        .add("/profiles/{id}", put(update_profile).delete(delete_profile))
        .add("/users", get(list_users).post(create_user))
        .add("/users/generate", post(generate_vouchers))
        .add("/users/remove-by-comment", post(remove_by_comment))
        .add("/users/remove-expired", post(remove_expired))
        .add("/users/bulk-remove", post(bulk_remove_users))
        .add("/users/{id}", put(update_user).delete(delete_user))
        .add("/users/{id}/toggle", post(toggle_user))
        .add("/users/{id}/reset", post(reset_user))
        .add("/active", get(list_active))
        .add("/active/{id}", delete(kick_active))
        .add("/hosts", get(list_hosts))
        .add("/hosts/{id}", delete(remove_host))
        .add("/ip-bindings", get(list_ip_bindings))
        .add("/ip-bindings/{id}/toggle", post(toggle_ip_binding))
        .add("/ip-bindings/{id}", delete(remove_ip_binding))
        .add("/cookies", get(list_cookies))
        .add("/cookies/{id}", delete(remove_cookie))
        .add("/logs", get(list_logs))
}
