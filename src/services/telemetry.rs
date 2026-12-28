use std::sync::Arc;
use std::time::Duration;

use dashmap::DashMap;
use sea_orm::DatabaseConnection;
use serde::Serialize;
use tokio::sync::{broadcast, RwLock};

use crate::mikrotik::format::{format_bytes, format_dtm};
use crate::services::noc_monitor_service::parse_mikrotik_health;
use crate::services::router_conn::connect_router;

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "type", content = "data")]
pub enum TelemetryEvent {
    Traffic {
        iface: String,
        tx_bps: u64,
        rx_bps: u64,
        timestamp_ms: i64,
    },
    SystemResource {
        date: String,
        time: String,
        timezone: String,
        uptime: String,
        board_name: String,
        model: String,
        version: String,
        cpu_load: String,
        free_memory: String,
        free_hdd: String,
        temperature_c: Option<f64>,
        voltage_v: Option<f64>,
    },
    HotspotStats {
        active_count: String,
        total_users: String,
    },
    PppStats {
        active_count: String,
        total_secrets: String,
    },
    HotspotLogs {
        entries: Vec<LogEntry>,
    },
    Error {
        message: String,
    },
}

#[derive(Clone, Debug, Serialize)]
pub struct LogEntry {
    pub time: String,
    pub user_ip: String,
    pub message: String,
}

struct RouterChannel {
    tx: broadcast::Sender<TelemetryEvent>,
    iface_override: Arc<RwLock<Option<String>>>,
}

pub struct TelemetryHub {
    channels: Arc<DashMap<i32, RouterChannel>>,
}

impl TelemetryHub {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            channels: Arc::new(DashMap::new()),
        })
    }

    pub async fn set_interface(&self, router_id: i32, iface: String) {
        if let Some(entry) = self.channels.get(&router_id) {
            let mut guard = entry.iface_override.write().await;
            *guard = Some(iface);
        }
    }

    pub fn subscribe(&self, db: DatabaseConnection, router_id: i32) -> broadcast::Receiver<TelemetryEvent> {
        if let Some(entry) = self.channels.get(&router_id) {
            return entry.tx.subscribe();
        }

        let (tx, rx) = broadcast::channel(64);
        let iface_override = Arc::new(RwLock::new(None));
        self.channels.insert(
            router_id,
            RouterChannel {
                tx: tx.clone(),
                iface_override: iface_override.clone(),
            },
        );

        let channels = self.channels.clone();
        tokio::spawn(async move {
            let mut tick_count: u64 = 0;
            let mut interval = tokio::time::interval(Duration::from_secs(3));
            let mut client_opt = None;
            let mut default_iface = String::new();

            loop {
                interval.tick().await;
                if tx.receiver_count() == 0 {
                    channels.remove(&router_id);
                    break;
                }

                if client_opt.is_none() {
                    match connect_router(&db, router_id).await {
                        Ok((router, mut cli)) => {
                            if default_iface.is_empty() {
                                if let Ok(ifaces) = cli.comm("/interface/print", &[]).await {
                                    let idx = (router.traffic_iface.max(1) - 1) as usize;
                                    if let Some(found) = ifaces.get(idx).or_else(|| ifaces.first()) {
                                        if let Some(name) = found.get("name") {
                                            default_iface = name.clone();
                                        }
                                    }
                                }
                            }
                            client_opt = Some(cli);
                        }
                        Err(e) => {
                            let _ = tx.send(TelemetryEvent::Error {
                                message: e.to_string(),
                            });
                            tokio::time::sleep(Duration::from_secs(3)).await;
                            continue;
                        }
                    }
                }

                let Some(cli) = client_opt.as_mut() else {
                    continue;
                };

                let chosen_iface = {
                    let guard = iface_override.read().await;
                    guard.clone().unwrap_or_else(|| default_iface.clone())
                };

                if !chosen_iface.is_empty() {
                    match cli
                        .comm("/interface/monitor-traffic", &[("interface", &chosen_iface), ("once", "")])
                        .await
                    {
                        Ok(rows) => {
                            if let Some(row) = rows.first() {
                                let tx_bps = row
                                    .get("tx-bits-per-second")
                                    .and_then(|v| v.parse::<u64>().ok())
                                    .unwrap_or(0);
                                let rx_bps = row
                                    .get("rx-bits-per-second")
                                    .and_then(|v| v.parse::<u64>().ok())
                                    .unwrap_or(0);
                                let _ = tx.send(TelemetryEvent::Traffic {
                                    iface: chosen_iface,
                                    tx_bps,
                                    rx_bps,
                                    timestamp_ms: chrono::Utc::now().timestamp_millis(),
                                });
                            }
                        }
                        Err(_) => {
                            client_opt = None;
                            continue;
                        }
                    }
                }

                // Every 3 ticks (~9 seconds), refresh system resource, hotspot counts, and logs
                if tick_count % 3 == 0 {
                    if let (Ok(clocks), Ok(res_rows), Ok(rb_rows)) = (
                        cli.comm("/system/clock/print", &[]).await,
                        cli.comm("/system/resource/print", &[]).await,
                        cli.comm("/system/routerboard/print", &[]).await,
                    ) {
                        let c = clocks.first();
                        let r = res_rows.first();
                        let rb = rb_rows.first();
                        let free_mem = r
                            .and_then(|m| m.get("free-memory"))
                            .and_then(|v| v.parse::<u64>().ok())
                            .map(|b| format_bytes(b, 2))
                            .unwrap_or_default();
                        let free_hdd = r
                            .and_then(|m| m.get("free-hdd-space"))
                            .and_then(|v| v.parse::<u64>().ok())
                            .map(|b| format_bytes(b, 2))
                            .unwrap_or_default();

                        let health_rows = cli
                            .comm("/system/health/print", &[])
                            .await
                            .unwrap_or_default();
                        let (temperature_c, voltage_v) = parse_mikrotik_health(&health_rows);

                        let _ = tx.send(TelemetryEvent::SystemResource {
                            date: c.and_then(|m| m.get("date")).cloned().unwrap_or_default(),
                            time: c.and_then(|m| m.get("time")).cloned().unwrap_or_default(),
                            timezone: c
                                .and_then(|m| m.get("time-zone-name"))
                                .cloned()
                                .unwrap_or_default(),
                            uptime: r
                                .and_then(|m| m.get("uptime"))
                                .map(|u| format_dtm(u))
                                .unwrap_or_default(),
                            board_name: r
                                .and_then(|m| m.get("board-name"))
                                .cloned()
                                .unwrap_or_default(),
                            model: rb.and_then(|m| m.get("model")).cloned().unwrap_or_default(),
                            version: r.and_then(|m| m.get("version")).cloned().unwrap_or_default(),
                            cpu_load: r.and_then(|m| m.get("cpu-load")).cloned().unwrap_or_default(),
                            free_memory: free_mem,
                            free_hdd,
                            temperature_c,
                            voltage_v,
                        });
                    }

                    let active_count = cli
                        .comm_scalar("/ip/hotspot/active/print", &[("count-only", "")])
                        .await
                        .ok()
                        .flatten()
                        .unwrap_or_else(|| "0".to_string());
                    let total_users = cli
                        .comm_scalar("/ip/hotspot/user/print", &[("count-only", "")])
                        .await
                        .ok()
                        .flatten()
                        .unwrap_or_else(|| "0".to_string());
                    let _ = tx.send(TelemetryEvent::HotspotStats {
                        active_count,
                        total_users,
                    });

                    let ppp_active_count = cli
                        .comm_scalar("/ppp/active/print", &[("count-only", "")])
                        .await
                        .ok()
                        .flatten()
                        .unwrap_or_else(|| "0".to_string());
                    let ppp_total_secrets = cli
                        .comm_scalar("/ppp/secret/print", &[("count-only", "")])
                        .await
                        .ok()
                        .flatten()
                        .unwrap_or_else(|| "0".to_string());
                    let _ = tx.send(TelemetryEvent::PppStats {
                        active_count: ppp_active_count,
                        total_secrets: ppp_total_secrets,
                    });

                    if let Ok(logs) = cli
                        .comm("/log/print", &[("?topics", "hotspot,info,debug")])
                        .await
                    {
                        let entries = logs
                            .iter()
                            .rev()
                            .filter(|row| {
                                row.get("message")
                                    .is_some_and(|m| m.starts_with("->"))
                            })
                            .take(20)
                            .map(|row| {
                                let raw = row.get("message").map(String::as_str).unwrap_or("");
                                let parts: Vec<&str> = raw.split(':').collect();
                                let (user_ip, message) = if parts.len() > 6 {
                                    (
                                        parts[1..=6].join(":"),
                                        parts[7..].join(" ").replace("trying to", ""),
                                    )
                                } else {
                                    (
                                        parts.get(1).copied().unwrap_or("").to_string(),
                                        parts.get(2..).unwrap_or(&[]).join(" ").replace("trying to", ""),
                                    )
                                };
                                LogEntry {
                                    time: row.get("time").cloned().unwrap_or_default(),
                                    user_ip: user_ip.trim().to_string(),
                                    message: message.trim().to_string(),
                                }
                            })
                            .collect();
                        let _ = tx.send(TelemetryEvent::HotspotLogs { entries });
                    }
                }

                tick_count = tick_count.wrapping_add(1);
            }
        });

        rx
    }
}
