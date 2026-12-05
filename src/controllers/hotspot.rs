use chrono::Utc;
use loco_rs::{controller::extractor::auth as auth_ext, prelude::*};
use rand::Rng;
use sea_orm::{ActiveModelTrait, Set};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

use crate::{
    mikrotik::{
        format::{format_bytes, format_dtm, generate_voucher_credentials},
        scripts::{
            build_profile_bgservice, build_profile_on_login, parse_profile_on_login,
            random_scheduler_timing,
        },
    },
    models::{users, voucher_batches},
    services::router_conn::connect_router,
};

#[derive(Deserialize)]
pub struct UserFilterQuery {
    pub profile: Option<String>,
    pub comment: Option<String>,
    pub expired: Option<bool>,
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
}

async fn list_profiles(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let profiles = cli.comm("/ip/hotspot/user/profile/print", &[]).await.map_err(|e| Error::BadRequest(e.to_string()))?;
    let schedulers = cli.comm("/system/scheduler/print", &[]).await.unwrap_or_default();

    let mut sch_map: HashMap<String, bool> = HashMap::new();
    for s in schedulers {
        if let Some(name) = s.get("name") {
            let disabled = s.get("disabled").is_some_and(|v| v == "true");
            sch_map.insert(name.clone(), !disabled);
        }
    }

    let pools = cli.comm("/ip/pool/print", &[]).await.unwrap_or_default();
    let queues = cli.comm("/queue/simple/print", &[("?dynamic", "false")]).await.unwrap_or_default();
    let servers = cli.comm("/ip/hotspot/print", &[]).await.unwrap_or_default();

    let items: Vec<ProfileDto> = profiles
        .into_iter()
        .map(|p| {
            let name = p.get("name").cloned().unwrap_or_default();
            let meta = parse_profile_on_login(p.get("on-login").map(String::as_str).unwrap_or(""));
            let monitor_active = sch_map.get(&name).copied().unwrap_or(false);
            ProfileDto {
                id: p.get(".id").cloned().unwrap_or_default(),
                name,
                address_pool: p.get("address-pool").cloned().unwrap_or_else(|| "none".into()),
                shared_users: p.get("shared-users").cloned().unwrap_or_else(|| "1".into()),
                rate_limit: p.get("rate-limit").cloned().unwrap_or_default(),
                parent_queue: p.get("parent-queue").cloned().unwrap_or_else(|| "none".into()),
                expmode: meta.expmode,
                validity: meta.validity,
                price: meta.price,
                selling_price: meta.selling_price,
                lock_user: meta.lock_user,
                monitor_active,
            }
        })
        .collect();

    format::json(serde_json::json!({
        "profiles": items,
        "pools": pools.iter().filter_map(|p| p.get("name")).collect::<Vec<_>>(),
        "queues": queues.iter().filter_map(|q| q.get("name")).collect::<Vec<_>>(),
        "servers": servers.iter().filter_map(|s| s.get("name")).collect::<Vec<_>>(),
    }))
}

async fn upsert_profile_scheduler(
    cli: &mut crate::mikrotik::RouterosClient,
    name: &str,
    expmode: &str,
    mode_cmd: Option<&'static str>,
) -> Result<()> {
    let existing = cli
        .comm("/system/scheduler/print", &[("?name", name)])
        .await
        .unwrap_or_default();
    let mon_id = existing.first().and_then(|r| r.get(".id").cloned());

    if expmode != "0" {
        if let Some(cmd) = mode_cmd {
            let (start_time, interval) = random_scheduler_timing();
            let bg = build_profile_bgservice(name, cmd);
            let comment = format!("Monitor Profile {name}");
            if let Some(id) = mon_id {
                cli.comm(
                    "/system/scheduler/set",
                    &[
                        (".id", &id),
                        ("name", name),
                        ("start-time", &start_time),
                        ("interval", &interval),
                        ("on-event", &bg),
                        ("disabled", "no"),
                        ("comment", &comment),
                    ],
                )
                .await
                .map_err(|e| Error::BadRequest(e.to_string()))?;
            } else {
                cli.comm(
                    "/system/scheduler/add",
                    &[
                        ("name", name),
                        ("start-time", &start_time),
                        ("interval", &interval),
                        ("on-event", &bg),
                        ("disabled", "no"),
                        ("comment", &comment),
                    ],
                )
                .await
                .map_err(|e| Error::BadRequest(e.to_string()))?;
            }
        }
    } else if let Some(id) = mon_id {
        let _ = cli.comm("/system/scheduler/remove", &[(".id", &id)]).await;
    }
    Ok(())
}

async fn create_profile(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<ProfilePayload>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let name = body.name.trim().replace(' ', "-");
    let pool = body.address_pool.unwrap_or_else(|| "none".into());
    let rate = body.rate_limit.unwrap_or_default();
    let parent = body.parent_queue.unwrap_or_else(|| "none".into());
    let validity = body.validity.unwrap_or_default();
    let price_str = body.price.map(|v| v.to_string()).unwrap_or_else(|| "0".into());
    let sprice_str = body.selling_price.map(|v| v.to_string()).unwrap_or_else(|| "0".into());
    let lock = body.lock_user.unwrap_or_else(|| "Disable".into());

    let (on_login, mode_cmd) =
        build_profile_on_login(&name, &body.expmode, &price_str, &validity, &sprice_str, &lock);

    cli.comm(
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
    .map_err(|e| Error::BadRequest(e.to_string()))?;

    upsert_profile_scheduler(&mut cli, &name, &body.expmode, mode_cmd).await?;
    format::json(serde_json::json!({ "created": true, "name": name }))
}

async fn update_profile(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, profile_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
    Json(body): Json<ProfilePayload>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let name = body.name.trim().replace(' ', "-");
    let pool = body.address_pool.unwrap_or_else(|| "none".into());
    let rate = body.rate_limit.unwrap_or_default();
    let parent = body.parent_queue.unwrap_or_else(|| "none".into());
    let validity = body.validity.unwrap_or_default();
    let price_str = body.price.map(|v| v.to_string()).unwrap_or_else(|| "0".into());
    let sprice_str = body.selling_price.map(|v| v.to_string()).unwrap_or_else(|| "0".into());
    let lock = body.lock_user.unwrap_or_else(|| "Disable".into());

    let (on_login, mode_cmd) =
        build_profile_on_login(&name, &body.expmode, &price_str, &validity, &sprice_str, &lock);

    cli.comm(
        "/ip/hotspot/user/profile/set",
        &[
            (".id", &profile_id),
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
    .map_err(|e| Error::BadRequest(e.to_string()))?;

    upsert_profile_scheduler(&mut cli, &name, &body.expmode, mode_cmd).await?;
    format::json(serde_json::json!({ "updated": true }))
}

async fn delete_profile(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, profile_id)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/ip/hotspot/user/profile/remove", &[(".id", &profile_id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;

    if let Some(pname) = q.get("name") {
        if let Ok(sch) = cli.comm("/system/scheduler/print", &[("?name", pname)]).await {
            if let Some(sid) = sch.first().and_then(|r| r.get(".id")) {
                let _ = cli.comm("/system/scheduler/remove", &[(".id", sid)]).await;
            }
        }
    }
    format::json(serde_json::json!({ "deleted": true }))
}

async fn list_users(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    Query(q): Query<UserFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = if q.expired.unwrap_or(false) {
        cli.comm("/ip/hotspot/user/print", &[("?limit-uptime", "1s")]).await
    } else if let Some(ref comment) = q.comment.as_deref().filter(|s| !s.is_empty()) {
        cli.comm("/ip/hotspot/user/print", &[("?comment", comment)]).await
    } else if let Some(ref prof) = q.profile.as_deref().filter(|s| !s.is_empty() && *s != "all") {
        cli.comm("/ip/hotspot/user/print", &[("?profile", prof)]).await
    } else {
        cli.comm("/ip/hotspot/user/print", &[]).await
    }
    .map_err(|e| Error::BadRequest(e.to_string()))?;

    let users_out: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|u| {
            let bytes_in = u.get("bytes-in").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            let bytes_out = u.get("bytes-out").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            let limit_bytes = u.get("limit-bytes-total").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            serde_json::json!({
                "id": u.get(".id").cloned().unwrap_or_default(),
                "server": u.get("server").cloned().unwrap_or_else(|| "all".into()),
                "name": u.get("name").cloned().unwrap_or_default(),
                "password": u.get("password").cloned().unwrap_or_default(),
                "profile": u.get("profile").cloned().unwrap_or_default(),
                "mac_address": u.get("mac-address").cloned().unwrap_or_default(),
                "uptime": format_dtm(u.get("uptime").map(String::as_str).unwrap_or("")),
                "bytes_in": format_bytes(bytes_in, 2),
                "bytes_out": format_bytes(bytes_out, 2),
                "limit_uptime": u.get("limit-uptime").cloned().unwrap_or_default(),
                "limit_bytes_total": limit_bytes,
                "limit_bytes_fmt": if limit_bytes > 0 { format_bytes(limit_bytes, 2) } else { String::new() },
                "comment": u.get("comment").cloned().unwrap_or_default(),
                "disabled": u.get("disabled").is_some_and(|v| v == "true"),
            })
        })
        .collect();

    format::json(users_out)
}

async fn create_user(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<CreateHotspotUserReq>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let mode_prefix = if body.name == body.password { "vc-" } else { "up-" };
    let raw_comment = body.comment.unwrap_or_default();
    let final_comment = if raw_comment.starts_with("vc-") || raw_comment.starts_with("up-") {
        raw_comment
    } else {
        format!("{mode_prefix}{raw_comment}")
    };
    let tlimit = body.time_limit.filter(|s| !s.is_empty()).unwrap_or_else(|| "0".into());
    let dlimit = body.data_limit_bytes.unwrap_or(0).to_string();

    cli.comm(
        "/ip/hotspot/user/add",
        &[
            ("server", &body.server),
            ("name", &body.name),
            ("password", &body.password),
            ("profile", &body.profile),
            ("disabled", "no"),
            ("limit-uptime", &tlimit),
            ("limit-bytes-total", &dlimit),
            ("comment", &final_comment),
        ],
    )
    .await
    .map_err(|e| Error::BadRequest(e.to_string()))?;

    format::json(serde_json::json!({ "created": true, "name": body.name }))
}

async fn update_user(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, user_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateHotspotUserReq>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let tlimit = body.time_limit.filter(|s| !s.is_empty()).unwrap_or_else(|| "0".into());
    let dlimit = body.data_limit_bytes.unwrap_or(0).to_string();
    let disabled_str = if body.disabled { "yes" } else { "no" };
    let comment = body.comment.unwrap_or_default();

    cli.comm(
        "/ip/hotspot/user/set",
        &[
            (".id", &user_id),
            ("server", &body.server),
            ("name", &body.name),
            ("password", &body.password),
            ("profile", &body.profile),
            ("disabled", disabled_str),
            ("limit-uptime", &tlimit),
            ("limit-bytes-total", &dlimit),
            ("comment", &comment),
        ],
    )
    .await
    .map_err(|e| Error::BadRequest(e.to_string()))?;

    format::json(serde_json::json!({ "updated": true }))
}

async fn generate_vouchers(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<GenerateVouchersReq>,
) -> Result<Response> {
    let qty = body.qty.clamp(1, 500);
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;

    // Fetch profile metadata
    let prof_rows = cli
        .comm("/ip/hotspot/user/profile/print", &[("?name", &body.profile)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    let meta = prof_rows
        .first()
        .and_then(|r| r.get("on-login"))
        .map(|s| parse_profile_on_login(s))
        .unwrap_or_default();

    // Collision avoidance: fetch existing hotspot usernames once
    let existing_rows = cli.comm("/ip/hotspot/user/print", &[(".proplist", "name")]).await.unwrap_or_default();
    let mut existing_names: HashSet<String> = existing_rows
        .into_iter()
        .filter_map(|r| r.get("name").cloned())
        .collect();

    let rand_code: u16 = rand::rng().random_range(100..=999);
    let date_tag = Utc::now().format("%m.%d.%y").to_string();
    let adcomment = body.comment.clone().unwrap_or_default();
    let batch_code = format!("{}-{rand_code}-{date_tag}-{adcomment}", body.user_mode);
    let prefix = body.prefix.clone().unwrap_or_default();
    let tlimit = body.time_limit.clone().filter(|s| !s.is_empty()).unwrap_or_else(|| "0".into());
    let dlimit = body.data_limit_bytes.unwrap_or(0);
    let dlimit_str = dlimit.to_string();

    let mut generated = Vec::with_capacity(qty);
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

        cli.comm(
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
        .map_err(|e| Error::BadRequest(e.to_string()))?;

        generated.push(serde_json::json!({ "username": u, "password": p }));
    }

    let batch = voucher_batches::ActiveModel {
        router_id: Set(router_id),
        batch_code: Set(batch_code.clone()),
        user_mode: Set(body.user_mode),
        qty: Set(qty as i32),
        profile_name: Set(body.profile),
        server_name: Set(body.server),
        validity: Set(meta.validity),
        price: Set(meta.price),
        selling_price: Set(meta.selling_price),
        time_limit: Set(tlimit),
        data_limit_bytes: Set(dlimit),
        lock_user: Set(meta.lock_user.eq_ignore_ascii_case("Enable")),
        comment: Set(adcomment),
        created_at: Set(Utc::now().fixed_offset()),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(serde_json::json!({
        "batch": batch,
        "vouchers": generated,
    }))
}

async fn delete_user(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, user_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    if let Ok(u) = cli.comm("/ip/hotspot/user/print", &[("?.id", &user_id)]).await {
        if let Some(uname) = u.first().and_then(|r| r.get("name")) {
            if let Ok(sch) = cli.comm("/system/scheduler/print", &[("?name", uname)]).await {
                if let Some(sid) = sch.first().and_then(|r| r.get(".id")) {
                    let _ = cli.comm("/system/scheduler/remove", &[(".id", sid)]).await;
                }
            }
        }
    }
    cli.comm("/ip/hotspot/user/remove", &[(".id", &user_id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn toggle_user(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, user_id)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let disabled = if q.get("disabled").is_some_and(|v| v == "true") {
        "yes"
    } else {
        "no"
    };
    cli.comm("/ip/hotspot/user/set", &[(".id", &user_id), ("disabled", disabled)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "updated": true }))
}

async fn reset_user(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, user_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm(
        "/ip/hotspot/user/set",
        &[(".id", &user_id), ("limit-uptime", "0"), ("comment", "")],
    )
    .await
    .map_err(|e| Error::BadRequest(e.to_string()))?;
    cli.comm("/ip/hotspot/user/reset-counters", &[(".id", &user_id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;

    if let Ok(u) = cli.comm("/ip/hotspot/user/print", &[("?.id", &user_id)]).await {
        if let Some(uname) = u.first().and_then(|r| r.get("name")) {
            if let Ok(sch) = cli.comm("/system/scheduler/print", &[("?name", uname)]).await {
                if let Some(sid) = sch.first().and_then(|r| r.get(".id")) {
                    let _ = cli.comm("/system/scheduler/remove", &[(".id", sid)]).await;
                }
            }
        }
    }
    format::json(serde_json::json!({ "reset": true }))
}

async fn remove_by_comment(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let comment = q.get("comment").cloned().unwrap_or_default();
    if comment.is_empty() {
        return bad_request("Missing comment query param");
    }
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let users_to_del = cli
        .comm(
            "/ip/hotspot/user/print",
            &[("?comment", &comment), ("?uptime", "00:00:00")],
        )
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    let mut removed = 0usize;
    for u in users_to_del {
        if let Some(id) = u.get(".id") {
            let _ = cli.comm("/ip/hotspot/user/remove", &[(".id", id)]).await;
            removed += 1;
        }
    }
    format::json(serde_json::json!({ "removed": removed }))
}

async fn remove_expired(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let expired = cli
        .comm("/ip/hotspot/user/print", &[("?limit-uptime", "1s")])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    let mut removed = 0usize;
    for u in expired {
        if let Some(id) = u.get(".id") {
            let _ = cli.comm("/ip/hotspot/user/remove", &[(".id", id)]).await;
            removed += 1;
        }
    }
    format::json(serde_json::json!({ "removed": removed }))
}

async fn bulk_remove_users(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<BulkIdsReq>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let mut removed = 0usize;
    for id in body.ids {
        if cli.comm("/ip/hotspot/user/remove", &[(".id", &id)]).await.is_ok() {
            removed += 1;
        }
    }
    format::json(serde_json::json!({ "removed": removed }))
}

async fn list_active(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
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
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, active_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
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
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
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
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, host_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/ip/hotspot/host/remove", &[(".id", &host_id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "removed": true }))
}

async fn list_ip_bindings(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli.comm("/ip/hotspot/ip-binding/print", &[]).await.map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn toggle_ip_binding(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, binding_id)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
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
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, binding_id)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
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
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli.comm("/ip/hotspot/cookie/print", &[]).await.map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn remove_cookie(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, cookie_id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/ip/hotspot/cookie/remove", &[(".id", &cookie_id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "removed": true }))
}

async fn list_logs(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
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
