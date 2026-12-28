use std::collections::HashMap;
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use chrono::{Duration as ChronoDuration, Utc};
use dashmap::DashMap;
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, QueryFilter, Set,
};
use serde::Serialize;
use tokio::sync::{Mutex, Semaphore};

use crate::{
    mikrotik::format::format_dtm,
    models::{
        network_incidents, olt_devices, olt_onu_optical_history, olt_onus, router_metric_samples,
        routers, tenants,
    },
    services::{
        notification_service::dispatch_notification_for_event, router_conn::connect_router,
    },
};

const CPU_WARN_THRESHOLD: i32 = 85;
const TEMP_WARN_THRESHOLD_C: f64 = 65.0;
const VOLTAGE_LOW_THRESHOLD_V: f64 = 11.0;
const DOWN_FAILURE_DEBOUNCE: i32 = 2;
const METRIC_RETENTION_DAYS: i64 = 30;

static HEALTH_LOCKS: OnceLock<DashMap<i32, Arc<Mutex<()>>>> = OnceLock::new();

fn health_lock(router_id: i32) -> Arc<Mutex<()>> {
    let map = HEALTH_LOCKS.get_or_init(DashMap::new);
    map.entry(router_id)
        .or_insert_with(|| Arc::new(Mutex::new(())))
        .clone()
}

#[derive(Debug, Clone, Serialize)]
pub struct RouterPollResult {
    pub router_id: i32,
    pub router_name: String,
    pub status: String,
    pub latency_ms: Option<i32>,
    pub cpu_load: Option<i32>,
    pub memory_used_pct: Option<i32>,
    pub temperature_c: Option<f64>,
    pub voltage_v: Option<f64>,
    pub tx_bps: Option<i64>,
    pub rx_bps: Option<i64>,
    pub ppp_active_count: Option<i32>,
    pub hotspot_active_count: Option<i32>,
    pub error: Option<String>,
}

/// Parses RouterOS `/system/health/print` rows across both v6 (flat key/value columns)
/// and v7 (`name` + `value` per-sensor rows).
pub fn parse_mikrotik_health(rows: &[HashMap<String, String>]) -> (Option<f64>, Option<f64>) {
    let mut temp: Option<f64> = None;
    let mut volt: Option<f64> = None;

    for row in rows {
        // RouterOS v7 sensor rows: { "name": "temperature", "value": "42", "type": "C" }
        if let (Some(name), Some(val)) = (row.get("name"), row.get("value")) {
            let n = name.trim().to_lowercase();
            let parsed = val
                .trim()
                .trim_end_matches('C')
                .trim_end_matches('V')
                .trim()
                .parse::<f64>()
                .ok();
            if let Some(num) = parsed {
                if n.contains("voltage") && volt.is_none() {
                    volt = Some((num * 10.0).round() / 10.0);
                } else if n.contains("temp") {
                    // Prefer board/ambient temperature if multiple sensors, else max
                    temp = Some(match temp {
                        Some(prev) => prev.max((num * 10.0).round() / 10.0),
                        None => (num * 10.0).round() / 10.0,
                    });
                }
            }
            continue;
        }

        // RouterOS v6 flat row: { "temperature": "41C", "voltage": "24.2V" }
        for key in ["temperature", "cpu-temperature", "board-temperature"] {
            if let Some(raw) = row.get(key) {
                if let Ok(num) = raw.trim().trim_end_matches('C').trim().parse::<f64>() {
                    temp = Some(match temp {
                        Some(prev) => prev.max((num * 10.0).round() / 10.0),
                        None => (num * 10.0).round() / 10.0,
                    });
                }
            }
        }
        if let Some(raw) = row.get("voltage") {
            if let Ok(num) = raw.trim().trim_end_matches('V').trim().parse::<f64>() {
                volt = Some((num * 10.0).round() / 10.0);
            }
        }
    }

    (temp, volt)
}

pub fn compute_memory_used_pct(free: Option<u64>, total: Option<u64>) -> Option<i32> {
    let (Some(f), Some(t)) = (free, total) else {
        return None;
    };
    if t == 0 {
        return None;
    }
    let used = t.saturating_sub(f);
    let pct = ((used as f64 / t as f64) * 100.0).round() as i32;
    Some(pct.clamp(0, 100))
}

async fn ensure_open_incident(
    db: &DatabaseConnection,
    tenant_id: i32,
    target_type: &str,
    target_id: i32,
    target_name: &str,
    router_id: Option<i32>,
    severity: &str,
    event_code: &str,
    title: &str,
    message: &str,
    alert_event_type: &str,
) {
    let existing = network_incidents::Entity::find()
        .filter(network_incidents::Column::TenantId.eq(tenant_id))
        .filter(network_incidents::Column::TargetType.eq(target_type))
        .filter(network_incidents::Column::TargetId.eq(target_id))
        .filter(network_incidents::Column::EventCode.eq(event_code))
        .filter(network_incidents::Column::Status.ne("resolved"))
        .one(db)
        .await
        .ok()
        .flatten();

    if existing.is_some() {
        return;
    }

    let now = Utc::now().fixed_offset();
    let inserted = network_incidents::ActiveModel {
        tenant_id: Set(tenant_id),
        target_type: Set(target_type.to_string()),
        target_id: Set(target_id),
        target_name: Set(target_name.to_string()),
        router_id: Set(router_id),
        severity: Set(severity.to_string()),
        event_code: Set(event_code.to_string()),
        title: Set(title.to_string()),
        message: Set(message.to_string()),
        status: Set("open".to_string()),
        opened_at: Set(now),
        acknowledged_at: Set(None),
        acknowledged_by: Set(None),
        resolved_at: Set(None),
        ..Default::default()
    }
    .insert(db)
    .await;

    if inserted.is_ok() {
        let notif_text = format!(
            "<b>[NOC {}] {}</b>\nPerangkat: <b>{}</b>\n{}",
            severity.to_uppercase(),
            title,
            target_name,
            message
        );
        dispatch_notification_for_event(db, router_id, None, alert_event_type, &notif_text).await;
    }
}

async fn auto_resolve_incident(
    db: &DatabaseConnection,
    tenant_id: i32,
    target_type: &str,
    target_id: i32,
    target_name: &str,
    router_id: Option<i32>,
    event_code: &str,
    recovery_note: &str,
    alert_event_type: &str,
) {
    let open_rows = network_incidents::Entity::find()
        .filter(network_incidents::Column::TenantId.eq(tenant_id))
        .filter(network_incidents::Column::TargetType.eq(target_type))
        .filter(network_incidents::Column::TargetId.eq(target_id))
        .filter(network_incidents::Column::EventCode.eq(event_code))
        .filter(network_incidents::Column::Status.ne("resolved"))
        .all(db)
        .await
        .unwrap_or_default();

    if open_rows.is_empty() {
        return;
    }

    let now = Utc::now().fixed_offset();
    for inc in open_rows {
        let title = inc.title.clone();
        let mut am: network_incidents::ActiveModel = inc.into_active_model();
        am.status = Set("resolved".to_string());
        am.resolved_at = Set(Some(now));
        let _ = am.update(db).await;

        let notif_text = format!(
            "<b>[NOC RECOVERY] {}</b>\nPerangkat: <b>{}</b>\n{}",
            title, target_name, recovery_note
        );
        dispatch_notification_for_event(db, router_id, None, alert_event_type, &notif_text).await;
    }
}

pub async fn poll_router_health(
    db: &DatabaseConnection,
    router_id: i32,
) -> Result<RouterPollResult> {
    let lock = health_lock(router_id);
    let _guard = lock.lock().await;

    let router = routers::Entity::find_by_id(router_id)
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    let tenant_id = router.tenant_id;
    let router_label = if router.hotspot_name.trim().is_empty() {
        router.session_name.clone()
    } else {
        router.hotspot_name.clone()
    };
    let prev_failures = router.consecutive_failures;
    let traffic_iface_idx = (router.traffic_iface.max(1) - 1) as usize;
    let now = Utc::now().fixed_offset();

    let t0 = Instant::now();
    match connect_router(db, router_id).await {
        Ok((_r, mut cli)) => {
            let latency_ms = t0.elapsed().as_millis().min(i32::MAX as u128) as i32;

            let res_rows = cli
                .comm("/system/resource/print", &[])
                .await
                .unwrap_or_default();
            let health_rows = cli
                .comm("/system/health/print", &[])
                .await
                .unwrap_or_default();

            let r0 = res_rows.first();
            let cpu_load = r0
                .and_then(|m| m.get("cpu-load"))
                .and_then(|v| v.parse::<i32>().ok());
            let free_mem = r0
                .and_then(|m| m.get("free-memory"))
                .and_then(|v| v.parse::<u64>().ok());
            let total_mem = r0
                .and_then(|m| m.get("total-memory"))
                .and_then(|v| v.parse::<u64>().ok());
            let memory_used_pct = compute_memory_used_pct(free_mem, total_mem);
            let uptime = r0
                .and_then(|m| m.get("uptime"))
                .map(|u| format_dtm(u))
                .unwrap_or_default();
            let board_name = r0
                .and_then(|m| m.get("board-name"))
                .cloned()
                .unwrap_or_default();
            let ros_version = r0
                .and_then(|m| m.get("version"))
                .cloned()
                .unwrap_or_default();

            let (temperature_c, voltage_v) = parse_mikrotik_health(&health_rows);

            // Pick target interface for traffic sample
            let mut iface_name = String::new();
            let mut tx_bps: Option<i64> = None;
            let mut rx_bps: Option<i64> = None;
            if let Ok(ifaces) = cli.comm("/interface/print", &[]).await {
                if let Some(found) = ifaces.get(traffic_iface_idx).or_else(|| ifaces.first()) {
                    if let Some(name) = found.get("name") {
                        iface_name = name.clone();
                        if let Ok(t_rows) = cli
                            .comm(
                                "/interface/monitor-traffic",
                                &[("interface", &iface_name), ("once", "")],
                            )
                            .await
                        {
                            if let Some(tr) = t_rows.first() {
                                tx_bps = tr
                                    .get("tx-bits-per-second")
                                    .and_then(|v| v.parse::<i64>().ok());
                                rx_bps = tr
                                    .get("rx-bits-per-second")
                                    .and_then(|v| v.parse::<i64>().ok());
                            }
                        }
                    }
                }
            }

            let ppp_active_count = cli
                .comm_scalar("/ppp/active/print", &[("count-only", "")])
                .await
                .ok()
                .flatten()
                .and_then(|v| v.parse::<i32>().ok());
            let hotspot_active_count = cli
                .comm_scalar("/ip/hotspot/active/print", &[("count-only", "")])
                .await
                .ok()
                .flatten()
                .and_then(|v| v.parse::<i32>().ok());

            let is_degraded = cpu_load.is_some_and(|c| c >= CPU_WARN_THRESHOLD)
                || temperature_c.is_some_and(|t| t >= TEMP_WARN_THRESHOLD_C)
                || voltage_v.is_some_and(|v| v > 0.0 && v < VOLTAGE_LOW_THRESHOLD_V);
            let status = if is_degraded { "degraded" } else { "online" };

            let mut am: routers::ActiveModel = router.into_active_model();
            am.health_status = Set(status.to_string());
            am.last_health_checked_at = Set(Some(now));
            am.last_latency_ms = Set(Some(latency_ms));
            am.consecutive_failures = Set(0);
            am.last_cpu_load = Set(cpu_load);
            am.last_memory_used_pct = Set(memory_used_pct);
            am.last_temperature_c = Set(temperature_c);
            am.last_voltage_v = Set(voltage_v);
            am.last_uptime = Set(uptime);
            am.last_board_name = Set(board_name);
            am.last_ros_version = Set(ros_version);
            am.last_health_error = Set(None);
            am.updated_at = Set(now);
            let _ = am.update(db).await;

            let _ = router_metric_samples::ActiveModel {
                tenant_id: Set(tenant_id),
                router_id: Set(router_id),
                status: Set(status.to_string()),
                latency_ms: Set(Some(latency_ms)),
                cpu_load: Set(cpu_load),
                memory_used_pct: Set(memory_used_pct),
                temperature_c: Set(temperature_c),
                voltage_v: Set(voltage_v),
                tx_bps: Set(tx_bps),
                rx_bps: Set(rx_bps),
                iface_name: Set(iface_name),
                ppp_active_count: Set(ppp_active_count),
                hotspot_active_count: Set(hotspot_active_count),
                recorded_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await;

            // Auto-resolve router_down incident if previously failing
            auto_resolve_incident(
                db,
                tenant_id,
                "router",
                router_id,
                &router_label,
                Some(router_id),
                "router_down",
                &format!("MikroTik kembali online (latency {} ms).", latency_ms),
                "router_alert",
            )
            .await;

            // Threshold checks for CPU / Temperature / Voltage
            if let Some(cpu) = cpu_load {
                if cpu >= CPU_WARN_THRESHOLD {
                    ensure_open_incident(
                        db,
                        tenant_id,
                        "router",
                        router_id,
                        &router_label,
                        Some(router_id),
                        "warning",
                        "router_high_cpu",
                        "CPU MikroTik Tinggi",
                        &format!("Beban CPU mencapai {}% (ambang >= {}%).", cpu, CPU_WARN_THRESHOLD),
                        "router_alert",
                    )
                    .await;
                } else {
                    auto_resolve_incident(
                        db,
                        tenant_id,
                        "router",
                        router_id,
                        &router_label,
                        Some(router_id),
                        "router_high_cpu",
                        &format!("CPU kembali normal ({}%).", cpu),
                        "router_alert",
                    )
                    .await;
                }
            }

            if let Some(temp) = temperature_c {
                if temp >= TEMP_WARN_THRESHOLD_C {
                    ensure_open_incident(
                        db,
                        tenant_id,
                        "router",
                        router_id,
                        &router_label,
                        Some(router_id),
                        "warning",
                        "router_high_temp",
                        "Suhu MikroTik Tinggi",
                        &format!(
                            "Suhu perangkat mencapai {:.1}°C (ambang >= {:.1}°C).",
                            temp, TEMP_WARN_THRESHOLD_C
                        ),
                        "router_alert",
                    )
                    .await;
                } else {
                    auto_resolve_incident(
                        db,
                        tenant_id,
                        "router",
                        router_id,
                        &router_label,
                        Some(router_id),
                        "router_high_temp",
                        &format!("Suhu perangkat kembali normal ({:.1}°C).", temp),
                        "router_alert",
                    )
                    .await;
                }
            }

            if let Some(volt) = voltage_v {
                if volt > 0.0 && volt < VOLTAGE_LOW_THRESHOLD_V {
                    ensure_open_incident(
                        db,
                        tenant_id,
                        "router",
                        router_id,
                        &router_label,
                        Some(router_id),
                        "critical",
                        "router_low_voltage",
                        "Tegangan PSU/Aki MikroTik Rendah",
                        &format!(
                            "Tegangan terbaca {:.1}V (di bawah ambang {:.1}V). Periksa PSU/aki POP.",
                            volt, VOLTAGE_LOW_THRESHOLD_V
                        ),
                        "router_alert",
                    )
                    .await;
                } else {
                    auto_resolve_incident(
                        db,
                        tenant_id,
                        "router",
                        router_id,
                        &router_label,
                        Some(router_id),
                        "router_low_voltage",
                        &format!("Tegangan kembali normal ({:.1}V).", volt),
                        "router_alert",
                    )
                    .await;
                }
            }

            Ok(RouterPollResult {
                router_id,
                router_name: router_label,
                status: status.to_string(),
                latency_ms: Some(latency_ms),
                cpu_load,
                memory_used_pct,
                temperature_c,
                voltage_v,
                tx_bps,
                rx_bps,
                ppp_active_count,
                hotspot_active_count,
                error: None,
            })
        }
        Err(err) => {
            let err_msg = err.to_string();
            let failures = prev_failures + 1;
            let status = if failures >= DOWN_FAILURE_DEBOUNCE {
                "down"
            } else {
                "degraded"
            };

            let mut am: routers::ActiveModel = router.into_active_model();
            am.health_status = Set(status.to_string());
            am.last_health_checked_at = Set(Some(now));
            am.consecutive_failures = Set(failures);
            am.last_health_error = Set(Some(err_msg.clone()));
            am.updated_at = Set(now);
            let _ = am.update(db).await;

            let _ = router_metric_samples::ActiveModel {
                tenant_id: Set(tenant_id),
                router_id: Set(router_id),
                status: Set(status.to_string()),
                latency_ms: Set(None),
                cpu_load: Set(None),
                memory_used_pct: Set(None),
                temperature_c: Set(None),
                voltage_v: Set(None),
                tx_bps: Set(None),
                rx_bps: Set(None),
                iface_name: Set(String::new()),
                ppp_active_count: Set(None),
                hotspot_active_count: Set(None),
                recorded_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await;

            if failures >= DOWN_FAILURE_DEBOUNCE {
                ensure_open_incident(
                    db,
                    tenant_id,
                    "router",
                    router_id,
                    &router_label,
                    Some(router_id),
                    "critical",
                    "router_down",
                    "MikroTik Tidak Terjangkau (DOWN)",
                    &format!(
                        "Gagal konek {}x berturut-turut: {}",
                        failures, err_msg
                    ),
                    "router_alert",
                )
                .await;
            }

            Ok(RouterPollResult {
                router_id,
                router_name: router_label,
                status: status.to_string(),
                latency_ms: None,
                cpu_load: None,
                memory_used_pct: None,
                temperature_c: None,
                voltage_v: None,
                tx_bps: None,
                rx_bps: None,
                ppp_active_count: None,
                hotspot_active_count: None,
                error: Some(err_msg),
            })
        }
    }
}

pub async fn poll_all_routers_for_tenant(
    db: &DatabaseConnection,
    tenant_id: i32,
) -> Vec<RouterPollResult> {
    let list = routers::Entity::find()
        .filter(routers::Column::TenantId.eq(tenant_id))
        .all(db)
        .await
        .unwrap_or_default();

    let sem = Arc::new(Semaphore::new(6));
    let mut handles = Vec::new();
    for r in list {
        let db_c = db.clone();
        let sem_c = sem.clone();
        let rid = r.id;
        handles.push(tokio::spawn(async move {
            let _permit = sem_c.acquire().await;
            poll_router_health(&db_c, rid).await.ok()
        }));
    }

    let mut results = Vec::new();
    for h in handles {
        if let Ok(Some(res)) = h.await {
            results.push(res);
        }
    }
    results
}

/// Records historical optical power samples for an OLT's ONUs and detects PON Mass LOS outages.
pub async fn record_olt_optical_samples_and_alerts(
    db: &DatabaseConnection,
    olt: &olt_devices::Model,
) {
    let onus = olt_onus::Entity::find()
        .filter(olt_onus::Column::OltId.eq(olt.id))
        .all(db)
        .await
        .unwrap_or_default();

    if onus.is_empty() {
        return;
    }

    let now = Utc::now().fixed_offset();
    let mut by_pon: HashMap<String, (usize, usize, usize)> = HashMap::new(); // (total, los, dying_gasp)

    for onu in &onus {
        let entry = by_pon.entry(onu.pon_port.clone()).or_insert((0, 0, 0));
        entry.0 += 1;
        if onu.status == "los" {
            entry.1 += 1;
        } else if onu.status == "dying_gasp" {
            entry.2 += 1;
        }

        let _ = olt_onu_optical_history::ActiveModel {
            tenant_id: Set(olt.tenant_id),
            olt_id: Set(olt.id),
            onu_id: Set(onu.id),
            pon_port: Set(onu.pon_port.clone()),
            onu_index: Set(onu.onu_index.clone()),
            status: Set(onu.status.clone()),
            rx_power_dbm: Set(onu.rx_power_dbm),
            tx_power_dbm: Set(onu.tx_power_dbm),
            distance_m: Set(onu.distance_m),
            recorded_at: Set(now),
            ..Default::default()
        }
        .insert(db)
        .await;
    }

    // Mass LOS detection per PON port (>= 3 ONUs LOS and >= 40% of port)
    let mut mass_los_ports = Vec::new();
    for (pon, (total, los, _dg)) in &by_pon {
        if *los >= 3 && (*los as f64 / (*total).max(1) as f64) >= 0.40 {
            mass_los_ports.push(format!("{pon} ({los}/{total} LOS)"));
        }
    }
    mass_los_ports.sort();

    if !mass_los_ports.is_empty() {
        ensure_open_incident(
            db,
            olt.tenant_id,
            "olt",
            olt.id,
            &olt.name,
            olt.router_id,
            "critical",
            "pon_mass_los",
            "Indikasi Kabel Feeder / ODC Putus (Mass LOS)",
            &format!(
                "Terdeteksi LOS massal pada OLT {}: {}. Segera periksa jalur optik/SFP PON.",
                olt.name,
                mass_los_ports.join(", ")
            ),
            "olt_alert",
        )
        .await;
    } else {
        auto_resolve_incident(
            db,
            olt.tenant_id,
            "olt",
            olt.id,
            &olt.name,
            olt.router_id,
            "pon_mass_los",
            &format!("Status PON OLT {} kembali normal (tidak ada Mass LOS).", olt.name),
            "olt_alert",
        )
        .await;
    }
}

pub async fn prune_old_metrics(db: &DatabaseConnection) {
    let cutoff = (Utc::now() - ChronoDuration::days(METRIC_RETENTION_DAYS)).fixed_offset();
    let _ = router_metric_samples::Entity::delete_many()
        .filter(router_metric_samples::Column::RecordedAt.lt(cutoff))
        .exec(db)
        .await;
    let _ = olt_onu_optical_history::Entity::delete_many()
        .filter(olt_onu_optical_history::Column::RecordedAt.lt(cutoff))
        .exec(db)
        .await;
}

pub fn spawn_noc_monitor_loop(db: DatabaseConnection) {
    tokio::spawn(async move {
        // Gentle startup delay so DB & HTTP server finish booting first
        tokio::time::sleep(Duration::from_secs(20)).await;
        let mut tick: u64 = 0;

        loop {
            let active_tenant_ids: Vec<i32> = tenants::Entity::find()
                .filter(tenants::Column::Status.ne("suspended"))
                .all(&db)
                .await
                .unwrap_or_default()
                .into_iter()
                .map(|t| t.id)
                .collect();

            if !active_tenant_ids.is_empty() {
                let all_routers = routers::Entity::find()
                    .filter(routers::Column::TenantId.is_in(active_tenant_ids))
                    .all(&db)
                    .await
                    .unwrap_or_default();

                let sem = Arc::new(Semaphore::new(6));
                let mut handles = Vec::new();
                for r in all_routers {
                    let db_c = db.clone();
                    let sem_c = sem.clone();
                    let rid = r.id;
                    handles.push(tokio::spawn(async move {
                        let _permit = sem_c.acquire().await;
                        let _ = poll_router_health(&db_c, rid).await;
                    }));
                }
                for h in handles {
                    let _ = h.await;
                }
            }

            if tick % 60 == 0 {
                prune_old_metrics(&db).await;
            }
            tick = tick.wrapping_add(1);
            tokio::time::sleep(Duration::from_secs(60)).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_routeros_v6_and_v7_health_rows() {
        let mut v6 = HashMap::new();
        v6.insert("temperature".into(), "43C".into());
        v6.insert("voltage".into(), "24.1V".into());
        assert_eq!(parse_mikrotik_health(&[v6]), (Some(43.0), Some(24.1)));

        let mut v7_t = HashMap::new();
        v7_t.insert("name".into(), "cpu-temperature".into());
        v7_t.insert("value".into(), "52.5".into());
        let mut v7_v = HashMap::new();
        v7_v.insert("name".into(), "voltage".into());
        v7_v.insert("value".into(), "23.8".into());
        assert_eq!(parse_mikrotik_health(&[v7_t, v7_v]), (Some(52.5), Some(23.8)));
    }

    #[test]
    fn computes_memory_usage_percentage() {
        assert_eq!(compute_memory_used_pct(Some(256), Some(1024)), Some(75));
        assert_eq!(compute_memory_used_pct(Some(0), Some(1024)), Some(100));
        assert_eq!(compute_memory_used_pct(Some(10), Some(0)), None);
    }
}
