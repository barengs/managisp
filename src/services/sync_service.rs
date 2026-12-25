use std::collections::{HashMap, HashSet};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use chrono::Utc;
use dashmap::DashMap;
use loco_rs::prelude::*;
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, QueryFilter, Set};
use serde::Serialize;
use tokio::sync::Mutex;

use crate::{
    mikrotik::{
        scripts::{
            build_profile_bgservice, build_profile_on_login, parse_profile_on_login,
            random_scheduler_timing,
        },
        RouterosClient,
    },
    models::{hotspot_profiles, hotspot_vouchers, ppp_profiles, ppp_secrets, routers, sales_records, tenants},
    services::router_conn::connect_router,
};

static SYNC_LOCKS: OnceLock<DashMap<i32, Arc<Mutex<()>>>> = OnceLock::new();

fn router_lock(router_id: i32) -> Arc<Mutex<()>> {
    let map = SYNC_LOCKS.get_or_init(DashMap::new);
    map.entry(router_id)
        .or_insert_with(|| Arc::new(Mutex::new(())))
        .clone()
}

#[derive(Debug, Clone, Serialize)]
pub struct SyncReport {
    pub router_id: i32,
    pub ok: bool,
    pub pushed_pending: usize,
    pub deleted_pending: usize,
    pub hotspot_profiles: usize,
    pub hotspot_vouchers: usize,
    pub ppp_profiles: usize,
    pub ppp_secrets: usize,
    pub sales_synced: usize,
    pub error: Option<String>,
    pub last_synced_at: String,
}

pub async fn upsert_profile_scheduler(
    cli: &mut RouterosClient,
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

/// Performs a full two-way synchronization for one router:
/// 1) Pushes any local `pending_push` / `pending_delete` records to MikroTik.
/// 2) Pulls authoritative Hotspot Profiles, Hotspot Vouchers, PPP Profiles, PPP Secrets, and Sales Logs into local DB.
pub async fn sync_router(db: &DatabaseConnection, router_id: i32) -> SyncReport {
    let lock = router_lock(router_id);
    let _guard = lock.lock().await;
    let now = Utc::now().fixed_offset();

    let mut report = SyncReport {
        router_id,
        ok: false,
        pushed_pending: 0,
        deleted_pending: 0,
        hotspot_profiles: 0,
        hotspot_vouchers: 0,
        ppp_profiles: 0,
        ppp_secrets: 0,
        sales_synced: 0,
        error: None,
        last_synced_at: now.to_rfc3339(),
    };

    let (_router, mut cli) = match connect_router(db, router_id).await {
        Ok(c) => c,
        Err(e) => {
            let err_msg = e.to_string();
            let _ = update_router_sync_status(db, router_id, "error", Some(err_msg.clone())).await;
            report.error = Some(err_msg);
            return report;
        }
    };

    let res = sync_inner(db, router_id, &mut cli, &mut report).await;
    match res {
        Ok(()) => {
            report.ok = true;
            let _ = update_router_sync_status(db, router_id, "ok", None).await;
        }
        Err(e) => {
            let err_msg = e.to_string();
            report.error = Some(err_msg.clone());
            let _ = update_router_sync_status(db, router_id, "error", Some(err_msg)).await;
        }
    }

    report
}

async fn update_router_sync_status(
    db: &DatabaseConnection,
    router_id: i32,
    status: &str,
    err: Option<String>,
) -> Result<()> {
    if let Some(router) = routers::Entity::find_by_id(router_id).one(db).await? {
        let now = Utc::now().fixed_offset();
        let mut am: routers::ActiveModel = router.into_active_model();
        if status == "ok" {
            am.last_synced_at = Set(Some(now));
        }
        am.last_sync_status = Set(status.to_string());
        am.last_sync_error = Set(err);
        am.updated_at = Set(now);
        am.update(db).await?;
    }
    Ok(())
}

async fn sync_inner(
    db: &DatabaseConnection,
    router_id: i32,
    cli: &mut RouterosClient,
    report: &mut SyncReport,
) -> Result<()> {
    let now = Utc::now().fixed_offset();

    // --- PHASE A: PUSH PENDING LOCAL CHANGES TO MIKROTIK ---
    // 1. Pending Hotspot Profiles
    let pending_profs = hotspot_profiles::Entity::find()
        .filter(hotspot_profiles::Column::RouterId.eq(router_id))
        .filter(hotspot_profiles::Column::SyncStatus.ne("synced"))
        .all(db)
        .await?;
    for p in pending_profs {
        if p.sync_status == "pending_delete" {
            if let Some(ref mid) = p.mikrotik_id {
                let _ = cli.comm("/ip/hotspot/user/profile/remove", &[(".id", mid)]).await;
            } else if let Ok(found) = cli.comm("/ip/hotspot/user/profile/print", &[("?name", &p.name)]).await {
                if let Some(mid) = found.first().and_then(|r| r.get(".id")) {
                    let _ = cli.comm("/ip/hotspot/user/profile/remove", &[(".id", mid)]).await;
                }
            }
            if let Ok(sch) = cli.comm("/system/scheduler/print", &[("?name", &p.name)]).await {
                if let Some(sid) = sch.first().and_then(|r| r.get(".id")) {
                    let _ = cli.comm("/system/scheduler/remove", &[(".id", sid)]).await;
                }
            }
            hotspot_profiles::Entity::delete_by_id(p.id).exec(db).await?;
            report.deleted_pending += 1;
        } else if p.sync_status == "pending_push" {
            let price_str = p.price.to_string();
            let sprice_str = p.selling_price.to_string();
            let (on_login, mode_cmd) = build_profile_on_login(
                &p.name,
                &p.expmode,
                &price_str,
                &p.validity,
                &sprice_str,
                &p.lock_user,
            );
            let existing = cli
                .comm("/ip/hotspot/user/profile/print", &[("?name", &p.name)])
                .await
                .unwrap_or_default();
            if let Some(mid) = p.mikrotik_id.as_deref().or_else(|| existing.first().and_then(|r| r.get(".id").map(String::as_str))) {
                cli.comm(
                    "/ip/hotspot/user/profile/set",
                    &[
                        (".id", mid),
                        ("name", &p.name),
                        ("address-pool", &p.address_pool),
                        ("rate-limit", &p.rate_limit),
                        ("shared-users", &p.shared_users),
                        ("status-autorefresh", "1m"),
                        ("on-login", &on_login),
                        ("parent-queue", &p.parent_queue),
                    ],
                )
                .await
                .map_err(|e| Error::BadRequest(e.to_string()))?;
            } else {
                cli.comm(
                    "/ip/hotspot/user/profile/add",
                    &[
                        ("name", &p.name),
                        ("address-pool", &p.address_pool),
                        ("rate-limit", &p.rate_limit),
                        ("shared-users", &p.shared_users),
                        ("status-autorefresh", "1m"),
                        ("on-login", &on_login),
                        ("parent-queue", &p.parent_queue),
                    ],
                )
                .await
                .map_err(|e| Error::BadRequest(e.to_string()))?;
            }
            upsert_profile_scheduler(cli, &p.name, &p.expmode, mode_cmd).await?;
            let mut am: hotspot_profiles::ActiveModel = p.into_active_model();
            am.sync_status = Set("synced".to_string());
            am.last_synced_at = Set(Some(now));
            am.update(db).await?;
            report.pushed_pending += 1;
        }
    }

    // 2. Pending Hotspot Vouchers
    let pending_vouchers = hotspot_vouchers::Entity::find()
        .filter(hotspot_vouchers::Column::RouterId.eq(router_id))
        .filter(hotspot_vouchers::Column::SyncStatus.ne("synced"))
        .all(db)
        .await?;
    for v in pending_vouchers {
        if v.sync_status == "pending_delete" {
            if let Some(ref mid) = v.mikrotik_id {
                let _ = cli.comm("/ip/hotspot/user/remove", &[(".id", mid)]).await;
            } else if let Ok(found) = cli.comm("/ip/hotspot/user/print", &[("?name", &v.name)]).await {
                if let Some(mid) = found.first().and_then(|r| r.get(".id")) {
                    let _ = cli.comm("/ip/hotspot/user/remove", &[(".id", mid)]).await;
                }
            }
            hotspot_vouchers::Entity::delete_by_id(v.id).exec(db).await?;
            report.deleted_pending += 1;
        } else if v.sync_status == "pending_push" {
            let tlimit = if v.limit_uptime.is_empty() { "0".to_string() } else { v.limit_uptime.clone() };
            let dlimit = v.limit_bytes_total.to_string();
            let disabled_str = if v.disabled { "yes" } else { "no" };
            let existing = cli
                .comm("/ip/hotspot/user/print", &[("?name", &v.name)])
                .await
                .unwrap_or_default();
            if let Some(mid) = v.mikrotik_id.as_deref().or_else(|| existing.first().and_then(|r| r.get(".id").map(String::as_str))) {
                cli.comm(
                    "/ip/hotspot/user/set",
                    &[
                        (".id", mid),
                        ("server", &v.server),
                        ("name", &v.name),
                        ("password", &v.password),
                        ("profile", &v.profile),
                        ("disabled", disabled_str),
                        ("limit-uptime", &tlimit),
                        ("limit-bytes-total", &dlimit),
                        ("comment", &v.comment),
                    ],
                )
                .await
                .map_err(|e| Error::BadRequest(e.to_string()))?;
            } else {
                cli.comm(
                    "/ip/hotspot/user/add",
                    &[
                        ("server", &v.server),
                        ("name", &v.name),
                        ("password", &v.password),
                        ("profile", &v.profile),
                        ("disabled", disabled_str),
                        ("limit-uptime", &tlimit),
                        ("limit-bytes-total", &dlimit),
                        ("comment", &v.comment),
                    ],
                )
                .await
                .map_err(|e| Error::BadRequest(e.to_string()))?;
            }
            let mut am: hotspot_vouchers::ActiveModel = v.into_active_model();
            am.sync_status = Set("synced".to_string());
            am.last_synced_at = Set(Some(now));
            am.update(db).await?;
            report.pushed_pending += 1;
        }
    }

    // 3. Pending PPP Profiles
    let pending_ppp_profs = ppp_profiles::Entity::find()
        .filter(ppp_profiles::Column::RouterId.eq(router_id))
        .filter(ppp_profiles::Column::SyncStatus.ne("synced"))
        .all(db)
        .await?;
    for pp in pending_ppp_profs {
        if pp.sync_status == "pending_delete" {
            if let Some(ref mid) = pp.mikrotik_id {
                let _ = cli.comm("/ppp/profile/remove", &[(".id", mid)]).await;
            } else if let Ok(found) = cli.comm("/ppp/profile/print", &[("?name", &pp.name)]).await {
                if let Some(mid) = found.first().and_then(|r| r.get(".id")) {
                    let _ = cli.comm("/ppp/profile/remove", &[(".id", mid)]).await;
                }
            }
            ppp_profiles::Entity::delete_by_id(pp.id).exec(db).await?;
            report.deleted_pending += 1;
        } else if pp.sync_status == "pending_push" {
            let mut args = vec![("name", pp.name.as_str())];
            if !pp.local_address.is_empty() {
                args.push(("local-address", pp.local_address.as_str()));
            }
            if !pp.remote_address.is_empty() {
                args.push(("remote-address", pp.remote_address.as_str()));
            }
            if !pp.rate_limit.is_empty() {
                args.push(("rate-limit", pp.rate_limit.as_str()));
            }
            let existing = cli.comm("/ppp/profile/print", &[("?name", &pp.name)]).await.unwrap_or_default();
            if let Some(mid) = pp.mikrotik_id.as_deref().or_else(|| existing.first().and_then(|r| r.get(".id").map(String::as_str))) {
                args.push((".id", mid));
                cli.comm("/ppp/profile/set", &args).await.map_err(|e| Error::BadRequest(e.to_string()))?;
            } else {
                cli.comm("/ppp/profile/add", &args).await.map_err(|e| Error::BadRequest(e.to_string()))?;
            }
            let mut am: ppp_profiles::ActiveModel = pp.into_active_model();
            am.sync_status = Set("synced".to_string());
            am.last_synced_at = Set(Some(now));
            am.update(db).await?;
            report.pushed_pending += 1;
        }
    }

    // 4. Pending PPP Secrets
    let pending_secrets = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .filter(ppp_secrets::Column::SyncStatus.ne("synced"))
        .all(db)
        .await?;
    for ps in pending_secrets {
        if ps.sync_status == "pending_delete" {
            if let Some(ref mid) = ps.mikrotik_id {
                let _ = cli.comm("/ppp/secret/remove", &[(".id", mid)]).await;
            } else if let Ok(found) = cli.comm("/ppp/secret/print", &[("?name", &ps.name)]).await {
                if let Some(mid) = found.first().and_then(|r| r.get(".id")) {
                    let _ = cli.comm("/ppp/secret/remove", &[(".id", mid)]).await;
                }
            }
            ppp_secrets::Entity::delete_by_id(ps.id).exec(db).await?;
            report.deleted_pending += 1;
        } else if ps.sync_status == "pending_push" {
            let disabled_str = if ps.disabled { "yes" } else { "no" };
            let mut args = vec![
                ("name", ps.name.as_str()),
                ("password", ps.password.as_str()),
                ("service", ps.service.as_str()),
                ("profile", ps.profile.as_str()),
                ("comment", ps.comment.as_str()),
                ("disabled", disabled_str),
            ];
            if !ps.remote_address.is_empty() {
                args.push(("remote-address", ps.remote_address.as_str()));
            }
            let existing = cli.comm("/ppp/secret/print", &[("?name", &ps.name)]).await.unwrap_or_default();
            if let Some(mid) = ps.mikrotik_id.as_deref().or_else(|| existing.first().and_then(|r| r.get(".id").map(String::as_str))) {
                args.push((".id", mid));
                cli.comm("/ppp/secret/set", &args).await.map_err(|e| Error::BadRequest(e.to_string()))?;
            } else {
                cli.comm("/ppp/secret/add", &args).await.map_err(|e| Error::BadRequest(e.to_string()))?;
            }
            let mut am: ppp_secrets::ActiveModel = ps.into_active_model();
            am.sync_status = Set("synced".to_string());
            am.last_synced_at = Set(Some(now));
            am.update(db).await?;
            report.pushed_pending += 1;
        }
    }

    // --- PHASE B: PULL AUTHORITATIVE DATA FROM MIKROTIK INTO DB ---
    // 1. Pull Hotspot Profiles + Scheduler Monitor State
    let mt_profiles = cli
        .comm("/ip/hotspot/user/profile/print", &[])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    let schedulers = cli.comm("/system/scheduler/print", &[]).await.unwrap_or_default();
    let mut sch_map: HashMap<String, bool> = HashMap::new();
    for s in schedulers {
        if let Some(name) = s.get("name") {
            let disabled = s.get("disabled").is_some_and(|v| v == "true");
            sch_map.insert(name.clone(), !disabled);
        }
    }

    let existing_local_profs: HashMap<String, hotspot_profiles::Model> = hotspot_profiles::Entity::find()
        .filter(hotspot_profiles::Column::RouterId.eq(router_id))
        .all(db)
        .await?
        .into_iter()
        .map(|m| (m.name.clone(), m))
        .collect();

    let mut seen_prof_names = HashSet::new();
    for p in mt_profiles {
        let Some(name) = p.get("name").cloned().filter(|s| !s.is_empty()) else {
            continue;
        };
        seen_prof_names.insert(name.clone());
        let meta = parse_profile_on_login(p.get("on-login").map(String::as_str).unwrap_or(""));
        let monitor_active = sch_map.get(&name).copied().unwrap_or(false);
        let mikrotik_id = p.get(".id").cloned();
        let addr_pool = p.get("address-pool").cloned().unwrap_or_else(|| "none".into());
        let shared = p.get("shared-users").cloned().unwrap_or_else(|| "1".into());
        let rate = p.get("rate-limit").cloned().unwrap_or_default();
        let parent = p.get("parent-queue").cloned().unwrap_or_else(|| "none".into());

        if let Some(existing) = existing_local_profs.get(&name) {
            let mut am: hotspot_profiles::ActiveModel = existing.clone().into_active_model();
            am.mikrotik_id = Set(mikrotik_id);
            am.address_pool = Set(addr_pool);
            am.shared_users = Set(shared);
            am.rate_limit = Set(rate);
            am.parent_queue = Set(parent);
            am.expmode = Set(meta.expmode);
            am.validity = Set(meta.validity);
            am.price = Set(meta.price);
            am.selling_price = Set(meta.selling_price);
            am.lock_user = Set(meta.lock_user);
            am.monitor_active = Set(monitor_active);
            am.sync_status = Set("synced".to_string());
            am.last_synced_at = Set(Some(now));
            am.updated_at = Set(now);
            am.update(db).await?;
        } else {
            hotspot_profiles::ActiveModel {
                router_id: Set(router_id),
                mikrotik_id: Set(mikrotik_id),
                name: Set(name),
                address_pool: Set(addr_pool),
                shared_users: Set(shared),
                rate_limit: Set(rate),
                parent_queue: Set(parent),
                expmode: Set(meta.expmode),
                validity: Set(meta.validity),
                price: Set(meta.price),
                selling_price: Set(meta.selling_price),
                lock_user: Set(meta.lock_user),
                monitor_active: Set(monitor_active),
                sync_status: Set("synced".to_string()),
                last_synced_at: Set(Some(now)),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?;
        }
        report.hotspot_profiles += 1;
    }
    for (name, m) in existing_local_profs {
        if m.sync_status == "synced" && !seen_prof_names.contains(&name) {
            hotspot_profiles::Entity::delete_by_id(m.id).exec(db).await?;
        }
    }

    // 2. Pull Hotspot Vouchers / Users
    let mt_users = cli
        .comm("/ip/hotspot/user/print", &[])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;

    let existing_local_vouchers: HashMap<String, hotspot_vouchers::Model> = hotspot_vouchers::Entity::find()
        .filter(hotspot_vouchers::Column::RouterId.eq(router_id))
        .all(db)
        .await?
        .into_iter()
        .map(|m| (m.name.clone(), m))
        .collect();

    let mut seen_voucher_names = HashSet::new();
    for u in mt_users {
        let Some(name) = u.get("name").cloned().filter(|s| !s.is_empty()) else {
            continue;
        };
        seen_voucher_names.insert(name.clone());
        let mikrotik_id = u.get(".id").cloned();
        let server = u.get("server").cloned().unwrap_or_else(|| "all".into());
        let password = u.get("password").cloned().unwrap_or_default();
        let profile = u.get("profile").cloned().unwrap_or_else(|| "default".into());
        let mac_address = u.get("mac-address").cloned().unwrap_or_default();
        let uptime = u.get("uptime").cloned().unwrap_or_else(|| "0s".into());
        let bytes_in = u.get("bytes-in").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
        let bytes_out = u.get("bytes-out").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
        let limit_uptime = u.get("limit-uptime").cloned().unwrap_or_default();
        let limit_bytes_total = u.get("limit-bytes-total").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0);
        let comment = u.get("comment").cloned().unwrap_or_default();
        let disabled = u.get("disabled").is_some_and(|v| v == "true");

        if let Some(existing) = existing_local_vouchers.get(&name) {
            let mut am: hotspot_vouchers::ActiveModel = existing.clone().into_active_model();
            am.mikrotik_id = Set(mikrotik_id);
            am.server = Set(server);
            am.password = Set(password);
            am.profile = Set(profile);
            am.mac_address = Set(mac_address);
            am.uptime = Set(uptime);
            am.bytes_in = Set(bytes_in);
            am.bytes_out = Set(bytes_out);
            am.limit_uptime = Set(limit_uptime);
            am.limit_bytes_total = Set(limit_bytes_total);
            am.comment = Set(comment);
            am.disabled = Set(disabled);
            am.sync_status = Set("synced".to_string());
            am.last_synced_at = Set(Some(now));
            am.updated_at = Set(now);
            am.update(db).await?;
        } else {
            hotspot_vouchers::ActiveModel {
                router_id: Set(router_id),
                mikrotik_id: Set(mikrotik_id),
                server: Set(server),
                name: Set(name),
                password: Set(password),
                profile: Set(profile),
                mac_address: Set(mac_address),
                uptime: Set(uptime),
                bytes_in: Set(bytes_in),
                bytes_out: Set(bytes_out),
                limit_uptime: Set(limit_uptime),
                limit_bytes_total: Set(limit_bytes_total),
                comment: Set(comment),
                disabled: Set(disabled),
                sync_status: Set("synced".to_string()),
                last_synced_at: Set(Some(now)),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?;
        }
        report.hotspot_vouchers += 1;
    }
    for (name, m) in existing_local_vouchers {
        if m.sync_status == "synced" && !seen_voucher_names.contains(&name) {
            hotspot_vouchers::Entity::delete_by_id(m.id).exec(db).await?;
        }
    }

    // 3. Pull PPP Profiles
    let mt_ppp_profs = cli
        .comm("/ppp/profile/print", &[])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;

    let existing_local_ppp_profs: HashMap<String, ppp_profiles::Model> = ppp_profiles::Entity::find()
        .filter(ppp_profiles::Column::RouterId.eq(router_id))
        .all(db)
        .await?
        .into_iter()
        .map(|m| (m.name.clone(), m))
        .collect();

    let mut seen_ppp_prof_names = HashSet::new();
    for pp in mt_ppp_profs {
        let Some(name) = pp.get("name").cloned().filter(|s| !s.is_empty()) else {
            continue;
        };
        seen_ppp_prof_names.insert(name.clone());
        let mikrotik_id = pp.get(".id").cloned();
        let local_address = pp.get("local-address").cloned().unwrap_or_default();
        let remote_address = pp.get("remote-address").cloned().unwrap_or_default();
        let rate_limit = pp.get("rate-limit").cloned().unwrap_or_default();

        if let Some(existing) = existing_local_ppp_profs.get(&name) {
            let mut am: ppp_profiles::ActiveModel = existing.clone().into_active_model();
            am.mikrotik_id = Set(mikrotik_id);
            am.local_address = Set(local_address);
            am.remote_address = Set(remote_address);
            am.rate_limit = Set(rate_limit);
            am.sync_status = Set("synced".to_string());
            am.last_synced_at = Set(Some(now));
            am.updated_at = Set(now);
            am.update(db).await?;
        } else {
            ppp_profiles::ActiveModel {
                router_id: Set(router_id),
                mikrotik_id: Set(mikrotik_id),
                name: Set(name),
                local_address: Set(local_address),
                remote_address: Set(remote_address),
                rate_limit: Set(rate_limit),
                monthly_price: Set(None),
                sync_status: Set("synced".to_string()),
                last_synced_at: Set(Some(now)),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?;
        }
        report.ppp_profiles += 1;
    }
    for (name, m) in existing_local_ppp_profs {
        if m.sync_status == "synced" && !seen_ppp_prof_names.contains(&name) {
            ppp_profiles::Entity::delete_by_id(m.id).exec(db).await?;
        }
    }

    // 4. Pull PPP Secrets
    let mt_secrets = cli
        .comm("/ppp/secret/print", &[])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;

    let existing_local_secrets: HashMap<String, ppp_secrets::Model> = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .all(db)
        .await?
        .into_iter()
        .map(|m| (m.name.clone(), m))
        .collect();

    let mut seen_secret_names = HashSet::new();
    for s in mt_secrets {
        let Some(name) = s.get("name").cloned().filter(|str_v| !str_v.is_empty()) else {
            continue;
        };
        seen_secret_names.insert(name.clone());
        let mikrotik_id = s.get(".id").cloned();
        let password = s.get("password").cloned().unwrap_or_default();
        let service = s.get("service").cloned().unwrap_or_else(|| "any".into());
        let profile = s.get("profile").cloned().unwrap_or_else(|| "default".into());
        let remote_address = s.get("remote-address").cloned().unwrap_or_default();
        let comment = s.get("comment").cloned().unwrap_or_default();
        let disabled = s.get("disabled").is_some_and(|v| v == "true");

        if let Some(existing) = existing_local_secrets.get(&name) {
            let mut am: ppp_secrets::ActiveModel = existing.clone().into_active_model();
            am.mikrotik_id = Set(mikrotik_id);
            am.password = Set(password);
            am.service = Set(service);
            am.profile = Set(profile);
            am.remote_address = Set(remote_address);
            am.comment = Set(comment);
            am.disabled = Set(disabled);
            am.sync_status = Set("synced".to_string());
            am.last_synced_at = Set(Some(now));
            am.updated_at = Set(now);
            am.update(db).await?;
        } else {
            ppp_secrets::ActiveModel {
                router_id: Set(router_id),
                mikrotik_id: Set(mikrotik_id),
                name: Set(name),
                password: Set(password),
                service: Set(service),
                profile: Set(profile),
                remote_address: Set(remote_address),
                comment: Set(comment),
                disabled: Set(disabled),
                nama_pengguna: Set(None),
                alamat: Set(None),
                no_hp: Set(None),
                telegram_chat_id: Set(None),
                lat: Set(None),
                lang: Set(None),
                monthly_price: Set(None),
                billing_cycle_day: Set(None),
                paid_until: Set(None),
                is_isolated: Set(false),
                isolated_at: Set(None),
                original_profile: Set(None),
                auto_isolir_exempt: Set(false),
                is_free: Set(false),
                credit_balance: Set(0),
                sync_status: Set("synced".to_string()),
                last_synced_at: Set(Some(now)),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?;
        }
        report.ppp_secrets += 1;
    }
    for (name, m) in existing_local_secrets {
        if m.sync_status == "synced" && !seen_secret_names.contains(&name) {
            ppp_secrets::Entity::delete_by_id(m.id).exec(db).await?;
        }
    }

    // 5. Sync Sales Records (`/system/script` comment=mikhmon)
    report.sales_synced = sync_sales_scripts(db, router_id, cli).await?;

    Ok(())
}

pub async fn sync_sales_scripts(
    db: &DatabaseConnection,
    router_id: i32,
    cli: &mut RouterosClient,
) -> Result<usize> {
    let scripts = cli
        .comm("/system/script/print", &[("?comment", "mikhmon")])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;

    let mut inserted = 0usize;
    let now = Utc::now().fixed_offset();

    for row in scripts {
        let Some(raw_name) = row.get("name") else {
            continue;
        };
        let parts: Vec<&str> = raw_name.split("-|-").collect();
        if parts.len() < 4 {
            continue;
        }
        let sale_date = parts[0].trim().to_string();
        let sale_time = parts[1].trim().to_string();
        let username = parts[2].trim().to_string();
        let price = parts[3].trim().parse::<f64>().unwrap_or(0.0);
        let ip_address = parts.get(4).copied().unwrap_or("").to_string();
        let mac_address = parts.get(5).copied().unwrap_or("").to_string();
        let validity = parts.get(6).copied().unwrap_or("").to_string();
        let profile_name = parts.get(7).copied().unwrap_or("").to_string();
        let comment = parts.get(8).copied().unwrap_or("").to_string();
        let month_key = row
            .get("owner")
            .cloned()
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| {
                let dparts: Vec<&str> = sale_date.split('/').collect();
                if dparts.len() == 3 {
                    format!("{}{}", dparts[0], dparts[2])
                } else {
                    String::new()
                }
            });

        let exists = sales_records::Entity::find()
            .filter(sales_records::Column::RouterId.eq(router_id))
            .filter(sales_records::Column::SaleDate.eq(&sale_date))
            .filter(sales_records::Column::SaleTime.eq(&sale_time))
            .filter(sales_records::Column::Username.eq(&username))
            .one(db)
            .await?;

        if exists.is_none() {
            sales_records::ActiveModel {
                router_id: Set(router_id),
                mikrotik_script_id: Set(row.get(".id").cloned()),
                sale_date: Set(sale_date),
                sale_time: Set(sale_time),
                month_key: Set(month_key),
                username: Set(username),
                price: Set(price),
                ip_address: Set(ip_address),
                mac_address: Set(mac_address),
                validity: Set(validity),
                profile_name: Set(profile_name),
                comment: Set(comment),
                journal_entry_id: Set(None),
                created_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?;
            inserted += 1;
        }
    }
    Ok(inserted)
}

/// Spawns the periodic background scheduler that automatically synchronizes routers
/// according to their configured `sync_interval_sec`.
pub fn spawn_auto_sync_loop(db: DatabaseConnection) {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(30));
        loop {
            ticker.tick().await;
            let Ok(all_routers) = routers::Entity::find().all(&db).await else {
                continue;
            };
            let now = Utc::now().fixed_offset();

            for r in all_routers {
                if r.sync_interval_sec <= 0 {
                    continue;
                }
                if let Ok(Some(t)) = tenants::Entity::find_by_id(r.tenant_id).one(&db).await {
                    if t.status == "suspended" && t.id != 1 {
                        continue;
                    }
                }
                let due = match r.last_synced_at {
                    None => true,
                    Some(last) => (now - last).num_seconds() >= i64::from(r.sync_interval_sec),
                };
                if due {
                    let db_clone = db.clone();
                    let rid = r.id;
                    tokio::spawn(async move {
                        let res = sync_router(&db_clone, rid).await;
                        if res.ok {
                            tracing::info!(
                                router_id = rid,
                                profiles = res.hotspot_profiles,
                                vouchers = res.hotspot_vouchers,
                                ppp_profiles = res.ppp_profiles,
                                ppp_secrets = res.ppp_secrets,
                                "auto-sync completed"
                            );
                        } else {
                            tracing::warn!(router_id = rid, error = ?res.error, "auto-sync failed");
                        }
                    });
                }
            }
        }
    });
}
