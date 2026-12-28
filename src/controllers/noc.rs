use axum::extract::Query;
use chrono::{Duration as ChronoDuration, Utc};
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder,
    QuerySelect, Set,
};
use serde::Deserialize;
use std::collections::HashMap;

use crate::{
    models::{
        network_incidents, network_vlans, olt_devices, olt_onu_optical_history, olt_onus,
        ppp_secrets, router_metric_samples, routers,
    },
    services::noc_monitor_service::{poll_all_routers_for_tenant, poll_router_health},
    tenant_ctx::TenantAuth,
};

#[derive(Deserialize)]
pub struct PollQuery {
    pub router_id: Option<i32>,
}

#[derive(Deserialize)]
pub struct HistoryQuery {
    pub range: Option<String>, // "1h" | "6h" | "24h" | "7d" | "30d"
}

#[derive(Deserialize)]
pub struct OpticalHistoryQuery {
    pub onu_id: Option<i32>,
    pub range: Option<String>,
}

#[derive(Deserialize)]
pub struct IncidentsQuery {
    pub status: Option<String>, // "open" | "all"
    pub limit: Option<u64>,
}

fn parse_range_duration(range: Option<&str>, default_hours: i64) -> ChronoDuration {
    match range.unwrap_or("").trim().to_lowercase().as_str() {
        "1h" => ChronoDuration::hours(1),
        "6h" => ChronoDuration::hours(6),
        "24h" | "1d" => ChronoDuration::hours(24),
        "7d" => ChronoDuration::days(7),
        "30d" => ChronoDuration::days(30),
        _ => ChronoDuration::hours(default_hours),
    }
}

fn downsample_vec<T: Clone>(items: Vec<T>, max_points: usize) -> Vec<T> {
    if items.len() <= max_points || max_points == 0 {
        return items;
    }
    let step = items.len() as f64 / max_points as f64;
    let mut out = Vec::with_capacity(max_points);
    for i in 0..max_points {
        let idx = ((i as f64) * step).floor() as usize;
        if let Some(item) = items.get(idx) {
            out.push(item.clone());
        }
    }
    if let Some(last) = items.last() {
        if out.len() == max_points {
            out[max_points - 1] = last.clone();
        }
    }
    out
}

async fn get_noc_overview(auth: TenantAuth, State(ctx): State<AppContext>) -> Result<Response> {
    let tid = auth.tenant_id();

    let router_list = routers::Entity::find()
        .filter(routers::Column::TenantId.eq(tid))
        .order_by_asc(routers::Column::Id)
        .all(&ctx.db)
        .await?;
    let router_ids: Vec<i32> = router_list.iter().map(|r| r.id).collect();
    let router_name_map: HashMap<i32, String> = router_list
        .iter()
        .map(|r| {
            let label = if r.hotspot_name.trim().is_empty() {
                r.session_name.clone()
            } else {
                r.hotspot_name.clone()
            };
            (r.id, label)
        })
        .collect();

    let vlan_list = network_vlans::Entity::find()
        .filter(network_vlans::Column::TenantId.eq(tid))
        .order_by_asc(network_vlans::Column::VlanId)
        .all(&ctx.db)
        .await?;

    let olt_list = olt_devices::Entity::find()
        .filter(olt_devices::Column::TenantId.eq(tid))
        .order_by_asc(olt_devices::Column::Id)
        .all(&ctx.db)
        .await?;
    let olt_ids: Vec<i32> = olt_list.iter().map(|o| o.id).collect();
    let olt_name_map: HashMap<i32, String> =
        olt_list.iter().map(|o| (o.id, o.name.clone())).collect();

    let onus = if olt_ids.is_empty() {
        Vec::new()
    } else {
        olt_onus::Entity::find()
            .filter(olt_onus::Column::OltId.is_in(olt_ids))
            .all(&ctx.db)
            .await?
    };

    let secrets_map: HashMap<i32, ppp_secrets::Model> = if router_ids.is_empty() {
        HashMap::new()
    } else {
        ppp_secrets::Entity::find()
            .filter(ppp_secrets::Column::RouterId.is_in(router_ids.clone()))
            .all(&ctx.db)
            .await?
            .into_iter()
            .map(|s| (s.id, s))
            .collect()
    };

    let incidents = network_incidents::Entity::find()
        .filter(network_incidents::Column::TenantId.eq(tid))
        .order_by_desc(network_incidents::Column::OpenedAt)
        .limit(50)
        .all(&ctx.db)
        .await?;

    // Compute latest sample active counts per router (last sample)
    let mut latest_ppp_by_router: HashMap<i32, i32> = HashMap::new();
    let mut latest_hs_by_router: HashMap<i32, i32> = HashMap::new();
    let mut latest_tx_by_router: HashMap<i32, i64> = HashMap::new();
    let mut latest_rx_by_router: HashMap<i32, i64> = HashMap::new();
    for rid in &router_ids {
        if let Ok(Some(sample)) = router_metric_samples::Entity::find()
            .filter(router_metric_samples::Column::RouterId.eq(*rid))
            .order_by_desc(router_metric_samples::Column::RecordedAt)
            .one(&ctx.db)
            .await
        {
            if let Some(p) = sample.ppp_active_count {
                latest_ppp_by_router.insert(*rid, p);
            }
            if let Some(h) = sample.hotspot_active_count {
                latest_hs_by_router.insert(*rid, h);
            }
            if let Some(tx) = sample.tx_bps {
                latest_tx_by_router.insert(*rid, tx);
            }
            if let Some(rx) = sample.rx_bps {
                latest_rx_by_router.insert(*rid, rx);
            }
        }
    }

    // KPI aggregations
    let routers_online = router_list
        .iter()
        .filter(|r| r.health_status == "online")
        .count();
    let routers_degraded = router_list
        .iter()
        .filter(|r| r.health_status == "degraded")
        .count();
    let routers_down = router_list
        .iter()
        .filter(|r| r.health_status == "down")
        .count();

    let vlans_up = vlan_list.iter().filter(|v| v.status == "up").count();
    let vlans_down = vlan_list.iter().filter(|v| v.status == "down").count();

    let olts_online = olt_list.iter().filter(|o| o.last_status == "online").count();
    let olts_error = olt_list.iter().filter(|o| o.last_status == "error").count();

    let mut onu_online = 0usize;
    let mut onu_offline = 0usize;
    let mut onu_los = 0usize;
    let mut onu_dying_gasp = 0usize;
    let mut onu_optical_warning = 0usize;
    let mut onu_optical_critical = 0usize;

    // PON breakdown per OLT
    type PonAgg = (usize, usize, usize, usize, Vec<f64>); // total, online, los, dying_gasp, rx_samples
    let mut pon_map: HashMap<(i32, String), PonAgg> = HashMap::new();
    let mut critical_optical_onus: Vec<serde_json::Value> = Vec::new();

    for onu in &onus {
        match onu.status.as_str() {
            "online" => onu_online += 1,
            "los" => onu_los += 1,
            "dying_gasp" => onu_dying_gasp += 1,
            _ => onu_offline += 1,
        }
        let entry = pon_map
            .entry((onu.olt_id, onu.pon_port.clone()))
            .or_insert((0, 0, 0, 0, Vec::new()));
        entry.0 += 1;
        if onu.status == "online" {
            entry.1 += 1;
        } else if onu.status == "los" {
            entry.2 += 1;
        } else if onu.status == "dying_gasp" {
            entry.3 += 1;
        }
        if let Some(rx) = onu.rx_power_dbm {
            entry.4.push(rx);
            if rx <= -27.0 {
                onu_optical_critical += 1;
                let sec = onu.ppp_secret_id.and_then(|sid| secrets_map.get(&sid));
                critical_optical_onus.push(serde_json::json!({
                    "onu_id": onu.id,
                    "olt_id": onu.olt_id,
                    "olt_name": olt_name_map.get(&onu.olt_id).cloned().unwrap_or_default(),
                    "pon_port": onu.pon_port,
                    "onu_index": onu.onu_index,
                    "identifier": onu.identifier,
                    "name": onu.name,
                    "customer_name": sec.and_then(|s| s.nama_pengguna.clone()).unwrap_or_default(),
                    "secret_name": sec.map(|s| s.name.clone()).unwrap_or_default(),
                    "status": onu.status,
                    "rx_power_dbm": rx,
                }));
            } else if rx <= -25.0 {
                onu_optical_warning += 1;
            }
        }
    }

    critical_optical_onus.sort_by(|a, b| {
        let ra = a.get("rx_power_dbm").and_then(|v| v.as_f64()).unwrap_or(0.0);
        let rb = b.get("rx_power_dbm").and_then(|v| v.as_f64()).unwrap_or(0.0);
        ra.partial_cmp(&rb).unwrap_or(std::cmp::Ordering::Equal)
    });
    critical_optical_onus.truncate(20);

    let mut pon_summaries: Vec<serde_json::Value> = pon_map
        .into_iter()
        .map(|((olt_id, pon_port), (total, online, los, dg, rx_vals))| {
            let avg_rx = if rx_vals.is_empty() {
                None
            } else {
                let sum: f64 = rx_vals.iter().sum();
                Some(((sum / rx_vals.len() as f64) * 100.0).round() / 100.0)
            };
            let mass_los = los >= 3 && (los as f64 / total.max(1) as f64) >= 0.40;
            serde_json::json!({
                "olt_id": olt_id,
                "olt_name": olt_name_map.get(&olt_id).cloned().unwrap_or_default(),
                "pon_port": pon_port,
                "total": total,
                "online": online,
                "los": los,
                "dying_gasp": dg,
                "avg_rx_dbm": avg_rx,
                "mass_los": mass_los,
            })
        })
        .collect();
    pon_summaries.sort_by(|a, b| {
        let ma = a.get("mass_los").and_then(|v| v.as_bool()).unwrap_or(false);
        let mb = b.get("mass_los").and_then(|v| v.as_bool()).unwrap_or(false);
        mb.cmp(&ma).then_with(|| {
            let la = a.get("los").and_then(|v| v.as_u64()).unwrap_or(0);
            let lb = b.get("los").and_then(|v| v.as_u64()).unwrap_or(0);
            lb.cmp(&la)
        })
    });

    let open_incidents_count = incidents.iter().filter(|i| i.status != "resolved").count();
    let critical_incidents_count = incidents
        .iter()
        .filter(|i| i.status != "resolved" && i.severity == "critical")
        .count();

    let routers_out: Vec<serde_json::Value> = router_list
        .iter()
        .map(|r| {
            serde_json::json!({
                "id": r.id,
                "session_name": r.session_name,
                "name": if r.hotspot_name.trim().is_empty() { &r.session_name } else { &r.hotspot_name },
                "host": r.host,
                "port": r.port,
                "device_role": r.device_role,
                "parent_router_id": r.parent_router_id,
                "parent_router_name": r.parent_router_id.and_then(|pid| router_name_map.get(&pid)).cloned(),
                "location_name": r.location_name,
                "lat": r.lat,
                "lng": r.lng,
                "health_status": r.health_status,
                "last_health_checked_at": r.last_health_checked_at,
                "last_latency_ms": r.last_latency_ms,
                "consecutive_failures": r.consecutive_failures,
                "last_cpu_load": r.last_cpu_load,
                "last_memory_used_pct": r.last_memory_used_pct,
                "last_temperature_c": r.last_temperature_c,
                "last_voltage_v": r.last_voltage_v,
                "last_uptime": r.last_uptime,
                "last_board_name": r.last_board_name,
                "last_ros_version": r.last_ros_version,
                "last_health_error": r.last_health_error,
                "hotspot_enabled": r.hotspot_enabled,
                "ppp_active_count": latest_ppp_by_router.get(&r.id).copied(),
                "hotspot_active_count": latest_hs_by_router.get(&r.id).copied(),
                "tx_bps": latest_tx_by_router.get(&r.id).copied(),
                "rx_bps": latest_rx_by_router.get(&r.id).copied(),
            })
        })
        .collect();

    let vlans_out: Vec<serde_json::Value> = vlan_list
        .iter()
        .map(|v| {
            serde_json::json!({
                "id": v.id,
                "router_id": v.router_id,
                "router_name": v.router_id.and_then(|rid| router_name_map.get(&rid)).cloned(),
                "vlan_id": v.vlan_id,
                "name": v.name,
                "role": v.role,
                "parent_interface": v.parent_interface,
                "monitor_target_ip": v.monitor_target_ip,
                "status": v.status,
                "last_latency_ms": v.last_latency_ms,
                "last_checked_at": v.last_checked_at,
            })
        })
        .collect();

    let olts_out: Vec<serde_json::Value> = olt_list
        .iter()
        .map(|o| {
            serde_json::json!({
                "id": o.id,
                "router_id": o.router_id,
                "router_name": o.router_id.and_then(|rid| router_name_map.get(&rid)).cloned(),
                "name": o.name,
                "vendor": o.vendor,
                "pon_mode": o.pon_mode,
                "host": o.host,
                "last_status": o.last_status,
                "last_polled_at": o.last_polled_at,
                "pon_port_count": o.pon_port_count,
                "onu_online_count": o.onu_online_count,
                "onu_offline_count": o.onu_offline_count,
            })
        })
        .collect();

    format::json(serde_json::json!({
        "summary": {
            "routers_total": router_list.len(),
            "routers_online": routers_online,
            "routers_degraded": routers_degraded,
            "routers_down": routers_down,
            "vlans_total": vlan_list.len(),
            "vlans_up": vlans_up,
            "vlans_down": vlans_down,
            "olts_total": olt_list.len(),
            "olts_online": olts_online,
            "olts_error": olts_error,
            "onus_total": onus.len(),
            "onus_online": onu_online,
            "onus_offline": onu_offline,
            "onus_los": onu_los,
            "onus_dying_gasp": onu_dying_gasp,
            "onus_optical_warning": onu_optical_warning,
            "onus_optical_critical": onu_optical_critical,
            "incidents_open": open_incidents_count,
            "incidents_critical": critical_incidents_count,
        },
        "routers": routers_out,
        "vlans": vlans_out,
        "olts": olts_out,
        "pon_summaries": pon_summaries,
        "critical_optical_onus": critical_optical_onus,
        "incidents": incidents,
    }))
}

async fn trigger_noc_poll(
    auth: TenantAuth,
    Query(q): Query<PollQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    if let Some(rid) = q.router_id.filter(|&r| r > 0) {
        let _ = auth.find_router(&ctx.db, rid).await?;
        let res = poll_router_health(&ctx.db, rid).await?;
        return format::json(serde_json::json!({
            "polled": 1,
            "results": [res],
        }));
    }
    let results = poll_all_routers_for_tenant(&ctx.db, auth.tenant_id()).await;
    format::json(serde_json::json!({
        "polled": results.len(),
        "results": results,
    }))
}

async fn get_router_history(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<HistoryQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let router = auth.find_router(&ctx.db, router_id).await?;
    let dur = parse_range_duration(q.range.as_deref(), 24);
    let since = (Utc::now() - dur).fixed_offset();

    let rows = router_metric_samples::Entity::find()
        .filter(router_metric_samples::Column::RouterId.eq(router_id))
        .filter(router_metric_samples::Column::RecordedAt.gte(since))
        .order_by_asc(router_metric_samples::Column::RecordedAt)
        .all(&ctx.db)
        .await?;

    let total_samples = rows.len();
    let online_samples = rows
        .iter()
        .filter(|s| s.status == "online" || s.status == "degraded")
        .count();
    let uptime_pct = if total_samples == 0 {
        None
    } else {
        Some(((online_samples as f64 / total_samples as f64) * 1000.0).round() / 10.0)
    };
    let avg_latency_ms = {
        let lats: Vec<i32> = rows.iter().filter_map(|s| s.latency_ms).collect();
        if lats.is_empty() {
            None
        } else {
            Some(lats.iter().map(|&v| v as i64).sum::<i64>() / lats.len() as i64)
        }
    };
    let peak_cpu = rows.iter().filter_map(|s| s.cpu_load).max();
    let peak_temp = rows
        .iter()
        .filter_map(|s| s.temperature_c)
        .reduce(f64::max);

    let sampled = downsample_vec(rows, 240);

    format::json(serde_json::json!({
        "router_id": router.id,
        "router_name": if router.hotspot_name.trim().is_empty() { router.session_name } else { router.hotspot_name },
        "range": q.range.unwrap_or_else(|| "24h".into()),
        "summary": {
            "total_samples": total_samples,
            "uptime_pct": uptime_pct,
            "avg_latency_ms": avg_latency_ms,
            "peak_cpu": peak_cpu,
            "peak_temp_c": peak_temp,
        },
        "samples": sampled,
    }))
}

async fn get_olt_optical_history(
    auth: TenantAuth,
    Path(olt_id): Path<i32>,
    Query(q): Query<OpticalHistoryQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let olt = olt_devices::Entity::find_by_id(olt_id)
        .filter(olt_devices::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let dur = parse_range_duration(q.range.as_deref(), 24 * 7);
    let since = (Utc::now() - dur).fixed_offset();

    let mut sel = olt_onu_optical_history::Entity::find()
        .filter(olt_onu_optical_history::Column::OltId.eq(olt.id))
        .filter(olt_onu_optical_history::Column::RecordedAt.gte(since))
        .order_by_asc(olt_onu_optical_history::Column::RecordedAt);

    if let Some(onu_id) = q.onu_id.filter(|&id| id > 0) {
        sel = sel.filter(olt_onu_optical_history::Column::OnuId.eq(onu_id));
    }

    let rows = sel.all(&ctx.db).await?;
    let rx_vals: Vec<f64> = rows.iter().filter_map(|r| r.rx_power_dbm).collect();
    let first_rx = rx_vals.first().copied();
    let latest_rx = rx_vals.last().copied();
    let min_rx = rx_vals.iter().copied().reduce(f64::min);
    let max_rx = rx_vals.iter().copied().reduce(f64::max);
    let delta_dbm = match (first_rx, latest_rx) {
        (Some(a), Some(b)) => Some(((b - a) * 100.0).round() / 100.0),
        _ => None,
    };
    let degraded_alert = delta_dbm.is_some_and(|d| d <= -3.0)
        || latest_rx.is_some_and(|rx| rx <= -27.0);

    let sampled = downsample_vec(rows, 240);

    format::json(serde_json::json!({
        "olt_id": olt.id,
        "olt_name": olt.name,
        "onu_id": q.onu_id,
        "range": q.range.unwrap_or_else(|| "7d".into()),
        "summary": {
            "first_rx_dbm": first_rx,
            "latest_rx_dbm": latest_rx,
            "min_rx_dbm": min_rx,
            "max_rx_dbm": max_rx,
            "delta_dbm": delta_dbm,
            "degraded_alert": degraded_alert,
        },
        "samples": sampled,
    }))
}

async fn list_incidents(
    auth: TenantAuth,
    Query(q): Query<IncidentsQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let mut sel = network_incidents::Entity::find()
        .filter(network_incidents::Column::TenantId.eq(auth.tenant_id()))
        .order_by_desc(network_incidents::Column::OpenedAt);

    if q.status.as_deref() == Some("open") {
        sel = sel.filter(network_incidents::Column::Status.ne("resolved"));
    }

    let rows = sel.limit(q.limit.unwrap_or(100).min(500)).all(&ctx.db).await?;
    format::json(rows)
}

async fn ack_incident(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let existing = network_incidents::Entity::find_by_id(id)
        .filter(network_incidents::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let mut am: network_incidents::ActiveModel = existing.into_active_model();
    am.status = Set("acknowledged".to_string());
    am.acknowledged_at = Set(Some(Utc::now().fixed_offset()));
    am.acknowledged_by = Set(Some(auth.user.username.clone()));
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn resolve_incident(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let existing = network_incidents::Entity::find_by_id(id)
        .filter(network_incidents::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let mut am: network_incidents::ActiveModel = existing.into_active_model();
    am.status = Set("resolved".to_string());
    am.resolved_at = Set(Some(Utc::now().fixed_offset()));
    if am.acknowledged_by.as_ref().is_none() {
        am.acknowledged_by = Set(Some(auth.user.username.clone()));
    }
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn get_topology(auth: TenantAuth, State(ctx): State<AppContext>) -> Result<Response> {
    let tid = auth.tenant_id();

    let router_list = routers::Entity::find()
        .filter(routers::Column::TenantId.eq(tid))
        .order_by_asc(routers::Column::Id)
        .all(&ctx.db)
        .await?;
    let router_ids: Vec<i32> = router_list.iter().map(|r| r.id).collect();

    let olt_list = olt_devices::Entity::find()
        .filter(olt_devices::Column::TenantId.eq(tid))
        .order_by_asc(olt_devices::Column::Id)
        .all(&ctx.db)
        .await?;
    let olt_ids: Vec<i32> = olt_list.iter().map(|o| o.id).collect();
    let olt_map: HashMap<i32, &olt_devices::Model> =
        olt_list.iter().map(|o| (o.id, o)).collect();

    let vlan_list = network_vlans::Entity::find()
        .filter(network_vlans::Column::TenantId.eq(tid))
        .order_by_asc(network_vlans::Column::VlanId)
        .all(&ctx.db)
        .await?;

    let onus = if olt_ids.is_empty() {
        Vec::new()
    } else {
        olt_onus::Entity::find()
            .filter(olt_onus::Column::OltId.is_in(olt_ids))
            .all(&ctx.db)
            .await?
    };

    let onu_by_secret: HashMap<i32, &olt_onus::Model> = onus
        .iter()
        .filter_map(|o| o.ppp_secret_id.map(|sid| (sid, o)))
        .collect();

    let secrets = if router_ids.is_empty() {
        Vec::new()
    } else {
        ppp_secrets::Entity::find()
            .filter(ppp_secrets::Column::RouterId.is_in(router_ids))
            .filter(ppp_secrets::Column::SyncStatus.ne("pending_delete"))
            .all(&ctx.db)
            .await?
    };

    let router_nodes: Vec<serde_json::Value> = router_list
        .iter()
        .map(|r| {
            serde_json::json!({
                "id": r.id,
                "name": if r.hotspot_name.trim().is_empty() { &r.session_name } else { &r.hotspot_name },
                "session_name": r.session_name,
                "host": r.host,
                "device_role": r.device_role,
                "parent_router_id": r.parent_router_id,
                "location_name": r.location_name,
                "lat": r.lat,
                "lng": r.lng,
                "health_status": r.health_status,
                "last_latency_ms": r.last_latency_ms,
                "last_cpu_load": r.last_cpu_load,
                "last_temperature_c": r.last_temperature_c,
                "last_voltage_v": r.last_voltage_v,
                "last_uptime": r.last_uptime,
            })
        })
        .collect();

    let olt_nodes: Vec<serde_json::Value> = olt_list
        .iter()
        .map(|o| {
            let onu_los = onus
                .iter()
                .filter(|u| u.olt_id == o.id && u.status == "los")
                .count();
            let onu_dg = onus
                .iter()
                .filter(|u| u.olt_id == o.id && u.status == "dying_gasp")
                .count();
            serde_json::json!({
                "id": o.id,
                "router_id": o.router_id,
                "name": o.name,
                "vendor": o.vendor,
                "pon_mode": o.pon_mode,
                "host": o.host,
                "lat": o.lat,
                "lng": o.lng,
                "last_status": o.last_status,
                "pon_port_count": o.pon_port_count,
                "onu_online_count": o.onu_online_count,
                "onu_offline_count": o.onu_offline_count,
                "onu_los_count": onu_los,
                "onu_dying_gasp_count": onu_dg,
            })
        })
        .collect();

    let vlan_nodes: Vec<serde_json::Value> = vlan_list
        .iter()
        .map(|v| {
            serde_json::json!({
                "id": v.id,
                "router_id": v.router_id,
                "vlan_id": v.vlan_id,
                "name": v.name,
                "role": v.role,
                "parent_interface": v.parent_interface,
                "monitor_target_ip": v.monitor_target_ip,
                "status": v.status,
                "last_latency_ms": v.last_latency_ms,
            })
        })
        .collect();

    let customer_nodes: Vec<serde_json::Value> = secrets
        .iter()
        .map(|s| {
            let onu = onu_by_secret.get(&s.id).copied();
            let olt_id = onu.map(|u| u.olt_id);
            let olt_name = olt_id
                .and_then(|oid| olt_map.get(&oid))
                .map(|o| o.name.clone());
            let rx = onu.and_then(|u| u.rx_power_dbm);
            let onu_status = onu.map(|u| u.status.as_str()).unwrap_or("unlinked");

            let health_color = if s.is_isolated || s.disabled {
                "isolated"
            } else if onu_status == "los" {
                "critical"
            } else if onu_status == "dying_gasp" {
                "dying_gasp"
            } else if onu_status == "offline" {
                "offline"
            } else if rx.is_some_and(|v| v <= -27.0) {
                "optical_critical"
            } else if rx.is_some_and(|v| v <= -25.0) {
                "optical_warning"
            } else {
                "healthy"
            };

            serde_json::json!({
                "id": s.id,
                "router_id": s.router_id,
                "secret_name": s.name,
                "nama_pengguna": s.nama_pengguna,
                "alamat": s.alamat,
                "no_hp": s.no_hp,
                "profile": s.profile,
                "lat": s.lat,
                "lng": s.lang,
                "is_isolated": s.is_isolated,
                "disabled": s.disabled,
                "olt_id": olt_id,
                "olt_name": olt_name,
                "pon_port": onu.map(|u| u.pon_port.as_str()),
                "onu_id": onu.map(|u| u.id),
                "onu_status": onu_status,
                "rx_power_dbm": rx,
                "health_color": health_color,
            })
        })
        .collect();

    format::json(serde_json::json!({
        "routers": router_nodes,
        "olts": olt_nodes,
        "vlans": vlan_nodes,
        "customers": customer_nodes,
    }))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/noc")
        .add("/overview", get(get_noc_overview))
        .add("/poll", post(trigger_noc_poll))
        .add("/routers/{id}/history", get(get_router_history))
        .add("/olts/{olt_id}/optical-history", get(get_olt_optical_history))
        .add("/incidents", get(list_incidents))
        .add("/incidents/{id}/ack", post(ack_incident))
        .add("/incidents/{id}/resolve", post(resolve_incident))
        .add("/topology", get(get_topology))
}
