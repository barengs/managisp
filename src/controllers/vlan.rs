use axum::{extract::Query, http::StatusCode};
use chrono::Utc;
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set,
};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

use crate::{
    models::{network_vlans, ppp_secrets, routers},
    services::router_conn::connect_router,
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
pub struct VlanListQuery {
    pub router_id: Option<i32>,
    pub role: Option<String>,
}

#[derive(Deserialize)]
pub struct VlanPayload {
    pub router_id: Option<i32>,
    pub vlan_id: i32,
    pub name: String,
    pub role: Option<String>, // "customer" | "infrastructure" | "management"
    pub parent_interface: Option<String>,
    pub switch_device: Option<String>,
    pub tagged_ports: Option<String>,
    pub untagged_ports: Option<String>,
    pub ip_subnet: Option<String>,
    pub monitor_target_ip: Option<String>,
    pub ppp_secret_id: Option<i32>,
    pub customer_name: Option<String>,
    pub bandwidth_label: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct LiveMikrotikVlan {
    pub mikrotik_id: String,
    pub name: String,
    pub vlan_id: i32,
    pub parent_interface: String,
    pub mtu: String,
    pub running: bool,
    pub disabled: bool,
    pub rx_byte: i64,
    pub tx_byte: i64,
    pub link_downs: i64,
    pub ip_addresses: Vec<String>,
    pub comment: String,
}

#[derive(Debug, Serialize)]
pub struct LiveBridgeVlan {
    pub mikrotik_id: String,
    pub bridge: String,
    pub vlan_ids: String,
    pub current_tagged: String,
    pub current_untagged: String,
    pub tagged: String,
    pub untagged: String,
    pub dynamic: bool,
    pub disabled: bool,
    pub comment: String,
}

#[derive(Debug, Serialize)]
pub struct LiveMikrotikInterface {
    pub name: String,
    pub iface_type: String,
    pub mac_address: String,
    pub mtu: String,
    pub running: bool,
    pub disabled: bool,
    pub rx_byte: i64,
    pub tx_byte: i64,
    pub link_downs: i64,
    pub ip_addresses: Vec<String>,
    pub comment: String,
}

#[derive(Debug, Serialize)]
pub struct LiveMikrotikNeighbor {
    pub identity: String,
    pub interface_name: String,
    pub address: String,
    pub mac_address: String,
    pub platform: String,
    pub board: String,
    pub version: String,
}

#[derive(Debug, Serialize)]
pub struct LiveVlanSnapshot {
    pub router_id: i32,
    pub router_name: String,
    pub router_online: bool,
    pub identity: String,
    pub board_name: String,
    pub version: String,
    pub uptime: String,
    pub interfaces: Vec<LiveMikrotikVlan>,
    pub bridge_vlans: Vec<LiveBridgeVlan>,
    pub all_interfaces: Vec<LiveMikrotikInterface>,
    pub neighbors: Vec<LiveMikrotikNeighbor>,
}

pub fn parse_mikrotik_ping_latency_ms(rows: &[HashMap<String, String>]) -> Option<i32> {
    let mut samples = Vec::new();
    for row in rows {
        if row.get("status").is_some_and(|s| s.eq_ignore_ascii_case("timeout")) {
            continue;
        }
        if let Some(raw_time) = row.get("time").or_else(|| row.get("avg-rtt")) {
            let trimmed = raw_time.trim().to_lowercase();
            if let Some(ms_part) = trimmed.split("ms").next() {
                if let Ok(ms) = ms_part.trim().parse::<i32>() {
                    samples.push(ms.max(0));
                    continue;
                }
            }
            if trimmed.ends_with("us") {
                if let Ok(us) = trimmed.trim_end_matches("us").trim().parse::<i32>() {
                    samples.push((us / 1000).max(1));
                }
            }
        }
    }
    if samples.is_empty() {
        // Fallback: check "received" counter > 0
        let any_recv = rows.iter().any(|r| {
            r.get("received")
                .and_then(|v| v.parse::<i32>().ok())
                .is_some_and(|n| n > 0)
        });
        if any_recv { Some(1) } else { None }
    } else {
        let sum: i32 = samples.iter().sum();
        Some((sum / samples.len() as i32).max(0))
    }
}

async fn list_vlans(
    auth: TenantAuth,
    Query(q): Query<VlanListQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("vlan")?;
    let tid = auth.tenant_id();
    let mut sel = network_vlans::Entity::find()
        .filter(network_vlans::Column::TenantId.eq(tid))
        .order_by_asc(network_vlans::Column::VlanId)
        .order_by_asc(network_vlans::Column::Id);
    if let Some(rid) = q.router_id.filter(|&r| r > 0) {
        let _ = auth.find_router(&ctx.db, rid).await?;
        sel = sel.filter(network_vlans::Column::RouterId.eq(rid));
    }
    if let Some(ref role) = q.role.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        sel = sel.filter(network_vlans::Column::Role.eq(*role));
    }
    let rows = sel.all(&ctx.db).await?;

    let routers_map: HashMap<i32, routers::Model> = routers::Entity::find()
        .filter(routers::Column::TenantId.eq(tid))
        .all(&ctx.db)
        .await?
        .into_iter()
        .map(|r| (r.id, r))
        .collect();
    let router_ids: Vec<i32> = routers_map.keys().copied().collect();
    let secrets_map: HashMap<i32, ppp_secrets::Model> = if router_ids.is_empty() {
        HashMap::new()
    } else {
        ppp_secrets::Entity::find()
            .filter(ppp_secrets::Column::RouterId.is_in(router_ids))
            .all(&ctx.db)
            .await?
            .into_iter()
            .map(|s| (s.id, s))
            .collect()
    };

    let out: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|v| {
            let rtr = v.router_id.and_then(|rid| routers_map.get(&rid));
            let sec = v.ppp_secret_id.and_then(|sid| secrets_map.get(&sid));
            serde_json::json!({
                "id": v.id,
                "router_id": v.router_id,
                "router_name": rtr.map(|r| r.hotspot_name.as_str()),
                "vlan_id": v.vlan_id,
                "name": v.name,
                "role": v.role,
                "parent_interface": v.parent_interface,
                "switch_device": v.switch_device,
                "tagged_ports": v.tagged_ports,
                "untagged_ports": v.untagged_ports,
                "ip_subnet": v.ip_subnet,
                "monitor_target_ip": v.monitor_target_ip,
                "ppp_secret_id": v.ppp_secret_id,
                "secret_name": sec.map(|s| s.name.as_str()),
                "customer_name": if !v.customer_name.is_empty() {
                    v.customer_name.clone()
                } else {
                    sec.and_then(|s| s.nama_pengguna.clone()).unwrap_or_default()
                },
                "bandwidth_label": v.bandwidth_label,
                "status": v.status,
                "last_latency_ms": v.last_latency_ms,
                "last_checked_at": v.last_checked_at,
                "notes": v.notes,
                "updated_at": v.updated_at,
            })
        })
        .collect();

    format::json(out)
}

async fn create_vlan(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<VlanPayload>,
) -> Result<Response> {
    auth.require_module("vlan")?;
    let rid_opt = body.router_id.filter(|&r| r > 0);
    if let Some(rid) = rid_opt {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    if !(1..=4094).contains(&body.vlan_id) {
        return bad_request("VLAN ID harus antara 1 sampai 4094 (IEEE 802.1Q)");
    }
    let name = body.name.trim().to_string();
    if name.is_empty() {
        return bad_request("Nama VLAN wajib diisi");
    }
    let role = match body.role.as_deref().unwrap_or("infrastructure") {
        "customer" | "infrastructure" | "management" => body.role.unwrap_or_else(|| "infrastructure".into()),
        _ => return bad_request("Role harus customer, infrastructure, atau management"),
    };

    let now = Utc::now().fixed_offset();
    let created = network_vlans::ActiveModel {
        tenant_id: Set(auth.tenant_id()),
        router_id: Set(rid_opt),
        vlan_id: Set(body.vlan_id),
        name: Set(name),
        role: Set(role),
        parent_interface: Set(body.parent_interface.unwrap_or_default().trim().to_string()),
        switch_device: Set(body.switch_device.unwrap_or_default().trim().to_string()),
        tagged_ports: Set(body.tagged_ports.unwrap_or_default().trim().to_string()),
        untagged_ports: Set(body.untagged_ports.unwrap_or_default().trim().to_string()),
        ip_subnet: Set(body.ip_subnet.unwrap_or_default().trim().to_string()),
        monitor_target_ip: Set(body.monitor_target_ip.unwrap_or_default().trim().to_string()),
        ppp_secret_id: Set(body.ppp_secret_id.filter(|&id| id > 0)),
        customer_name: Set(body.customer_name.unwrap_or_default().trim().to_string()),
        bandwidth_label: Set(body.bandwidth_label.unwrap_or_default().trim().to_string()),
        status: Set("unknown".into()),
        last_latency_ms: Set(None),
        last_checked_at: Set(None),
        notes: Set(body.notes.unwrap_or_default()),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(created)
}

async fn update_vlan(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<VlanPayload>,
) -> Result<Response> {
    auth.require_module("vlan")?;
    let rid_opt = body.router_id.filter(|&r| r > 0);
    if let Some(rid) = rid_opt {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    if !(1..=4094).contains(&body.vlan_id) {
        return bad_request("VLAN ID harus antara 1 sampai 4094");
    }
    let existing = network_vlans::Entity::find_by_id(id)
        .filter(network_vlans::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let name = body.name.trim().to_string();
    if name.is_empty() {
        return bad_request("Nama VLAN wajib diisi");
    }

    let mut am: network_vlans::ActiveModel = existing.into_active_model();
    am.router_id = Set(body.router_id.filter(|&r| r > 0));
    am.vlan_id = Set(body.vlan_id);
    am.name = Set(name);
    if let Some(r) = body.role {
        if matches!(r.as_str(), "customer" | "infrastructure" | "management") {
            am.role = Set(r);
        }
    }
    if let Some(v) = body.parent_interface {
        am.parent_interface = Set(v.trim().to_string());
    }
    if let Some(v) = body.switch_device {
        am.switch_device = Set(v.trim().to_string());
    }
    if let Some(v) = body.tagged_ports {
        am.tagged_ports = Set(v.trim().to_string());
    }
    if let Some(v) = body.untagged_ports {
        am.untagged_ports = Set(v.trim().to_string());
    }
    if let Some(v) = body.ip_subnet {
        am.ip_subnet = Set(v.trim().to_string());
    }
    if let Some(v) = body.monitor_target_ip {
        am.monitor_target_ip = Set(v.trim().to_string());
    }
    am.ppp_secret_id = Set(body.ppp_secret_id.filter(|&sid| sid > 0));
    if let Some(v) = body.customer_name {
        am.customer_name = Set(v.trim().to_string());
    }
    if let Some(v) = body.bandwidth_label {
        am.bandwidth_label = Set(v.trim().to_string());
    }
    if let Some(v) = body.notes {
        am.notes = Set(v);
    }
    am.updated_at = Set(Utc::now().fixed_offset());

    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn delete_vlan(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("vlan")?;
    let _existing = network_vlans::Entity::find_by_id(id)
        .filter(network_vlans::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let res = network_vlans::Entity::delete_by_id(id).exec(&ctx.db).await?;
    if res.rows_affected == 0 {
        return not_found();
    }
    format::json(serde_json::json!({ "deleted": true }))
}

async fn ping_vlan_target(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("vlan")?;
    let vlan = network_vlans::Entity::find_by_id(id)
        .filter(network_vlans::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let target_ip = vlan
        .monitor_target_ip
        .trim()
        .split('/')
        .next()
        .unwrap_or("")
        .trim()
        .to_string();
    if target_ip.is_empty() {
        return bad_request("Isi kolom Target IP Monitor pada VLAN ini terlebih dahulu untuk uji ping.");
    }

    let rid = vlan
        .router_id
        .ok_or_else(|| Error::BadRequest("Pilih Router POP pada VLAN agar ping dapat dikirim lewat MikroTik.".into()))?;

    let (_router, mut cli) = connect_router(&ctx.db, rid).await?;
    let rows = cli
        .comm("/ping", &[("address", &target_ip), ("count", "3")])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;

    let latency_ms = parse_mikrotik_ping_latency_ms(&rows);
    let status = if latency_ms.is_some() { "up" } else { "down" };
    let now = Utc::now().fixed_offset();

    let mut am: network_vlans::ActiveModel = vlan.into_active_model();
    am.status = Set(status.to_string());
    am.last_latency_ms = Set(latency_ms);
    am.last_checked_at = Set(Some(now));
    am.updated_at = Set(now);
    am.update(&ctx.db).await?;

    format::json(serde_json::json!({
        "ok": latency_ms.is_some(),
        "target_ip": target_ip,
        "status": status,
        "latency_ms": latency_ms,
    }))
}

async fn fetch_live_router_vlans(
    ctx: &AppContext,
    router_id: i32,
) -> Result<LiveVlanSnapshot> {
    let (router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let ident_rows = cli.comm("/system/identity/print", &[]).await.unwrap_or_default();
    let res_rows = cli.comm("/system/resource/print", &[]).await.unwrap_or_default();
    let vlan_rows = cli
        .comm("/interface/vlan/print", &[])
        .await
        .unwrap_or_default();
    let all_ifaces_raw = cli.comm("/interface/print", &[]).await.unwrap_or_default();
    let ip_addrs = cli.comm("/ip/address/print", &[]).await.unwrap_or_default();
    let bridge_vlan_rows = cli
        .comm("/interface/bridge/vlan/print", &[])
        .await
        .unwrap_or_default();
    let switch_vlan_rows = cli
        .comm("/interface/ethernet/switch/vlan/print", &[])
        .await
        .unwrap_or_default();
    let neighbor_rows = cli.comm("/ip/neighbor/print", &[]).await.unwrap_or_default();

    let identity = ident_rows
        .first()
        .and_then(|r| r.get("name"))
        .cloned()
        .unwrap_or_else(|| router.hotspot_name.clone());
    let board_name = res_rows
        .first()
        .and_then(|r| r.get("board-name"))
        .cloned()
        .unwrap_or_default();
    let version = res_rows
        .first()
        .and_then(|r| r.get("version"))
        .cloned()
        .unwrap_or_default();
    let uptime = res_rows
        .first()
        .and_then(|r| r.get("uptime"))
        .cloned()
        .unwrap_or_default();

    let iface_stats: HashMap<String, &HashMap<String, String>> = all_ifaces_raw
        .iter()
        .filter_map(|r| r.get("name").map(|n| (n.clone(), r)))
        .collect();

    let mut iface_ips: HashMap<String, Vec<String>> = HashMap::new();
    for addr in ip_addrs {
        if let (Some(iface), Some(ip)) = (addr.get("interface"), addr.get("address")) {
            iface_ips.entry(iface.clone()).or_default().push(ip.clone());
        }
    }

    let interfaces: Vec<LiveMikrotikVlan> = vlan_rows
        .into_iter()
        .map(|r| {
            let name = r.get("name").cloned().unwrap_or_default();
            let stats_row = iface_stats.get(&name).copied();
            let rx_byte = stats_row
                .and_then(|s| s.get("rx-byte"))
                .and_then(|v| v.parse::<i64>().ok())
                .unwrap_or(0);
            let tx_byte = stats_row
                .and_then(|s| s.get("tx-byte"))
                .and_then(|v| v.parse::<i64>().ok())
                .unwrap_or(0);
            let link_downs = stats_row
                .and_then(|s| s.get("link-downs"))
                .and_then(|v| v.parse::<i64>().ok())
                .unwrap_or(0);

            LiveMikrotikVlan {
                mikrotik_id: r.get(".id").cloned().unwrap_or_default(),
                name: name.clone(),
                vlan_id: r.get("vlan-id").and_then(|v| v.parse::<i32>().ok()).unwrap_or(0),
                parent_interface: r.get("interface").cloned().unwrap_or_default(),
                mtu: r.get("mtu").cloned().unwrap_or_else(|| "1500".into()),
                running: r.get("running").is_some_and(|v| v == "true"),
                disabled: r.get("disabled").is_some_and(|v| v == "true"),
                rx_byte,
                tx_byte,
                link_downs,
                ip_addresses: iface_ips.get(&name).cloned().unwrap_or_default(),
                comment: r.get("comment").cloned().unwrap_or_default(),
            }
        })
        .collect();

    let mut bridge_vlans: Vec<LiveBridgeVlan> = bridge_vlan_rows
        .into_iter()
        .map(|b| LiveBridgeVlan {
            mikrotik_id: b.get(".id").cloned().unwrap_or_default(),
            bridge: b.get("bridge").cloned().unwrap_or_default(),
            vlan_ids: b.get("vlan-ids").cloned().unwrap_or_default(),
            current_tagged: b.get("current-tagged").cloned().unwrap_or_default(),
            current_untagged: b.get("current-untagged").cloned().unwrap_or_default(),
            tagged: b.get("tagged").cloned().unwrap_or_default(),
            untagged: b.get("untagged").cloned().unwrap_or_default(),
            dynamic: b.get("dynamic").is_some_and(|v| v == "true"),
            disabled: b.get("disabled").is_some_and(|v| v == "true"),
            comment: b.get("comment").cloned().unwrap_or_default(),
        })
        .collect();

    for sw in switch_vlan_rows {
        let sw_name = sw.get("switch").cloned().unwrap_or_else(|| "switch1".into());
        let vlan_id = sw.get("vlan-id").cloned().unwrap_or_default();
        let ports = sw.get("ports").cloned().unwrap_or_default();
        bridge_vlans.push(LiveBridgeVlan {
            mikrotik_id: sw.get(".id").cloned().unwrap_or_else(|| format!("sw-{vlan_id}")),
            bridge: format!("Switch Chip: {sw_name}"),
            vlan_ids: vlan_id,
            current_tagged: ports.clone(),
            current_untagged: String::new(),
            tagged: ports,
            untagged: String::new(),
            dynamic: false,
            disabled: sw.get("disabled").is_some_and(|v| v == "true"),
            comment: sw.get("comment").cloned().unwrap_or_default(),
        });
    }

    let all_interfaces: Vec<LiveMikrotikInterface> = all_ifaces_raw
        .into_iter()
        .map(|r| {
            let name = r.get("name").cloned().unwrap_or_default();
            LiveMikrotikInterface {
                name: name.clone(),
                iface_type: r.get("type").cloned().unwrap_or_default(),
                mac_address: r.get("mac-address").cloned().unwrap_or_default(),
                mtu: r.get("actual-mtu").or_else(|| r.get("mtu")).cloned().unwrap_or_default(),
                running: r.get("running").is_some_and(|v| v == "true"),
                disabled: r.get("disabled").is_some_and(|v| v == "true"),
                rx_byte: r.get("rx-byte").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0),
                tx_byte: r.get("tx-byte").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0),
                link_downs: r.get("link-downs").and_then(|v| v.parse::<i64>().ok()).unwrap_or(0),
                ip_addresses: iface_ips.remove(&name).unwrap_or_default(),
                comment: r.get("comment").cloned().unwrap_or_default(),
            }
        })
        .collect();

    let neighbors: Vec<LiveMikrotikNeighbor> = neighbor_rows
        .into_iter()
        .map(|n| LiveMikrotikNeighbor {
            identity: n.get("identity").cloned().unwrap_or_else(|| "Unknown".into()),
            interface_name: n.get("interface").or_else(|| n.get("interface-name")).cloned().unwrap_or_default(),
            address: n.get("address").or_else(|| n.get("address4")).cloned().unwrap_or_default(),
            mac_address: n.get("mac-address").cloned().unwrap_or_default(),
            platform: n.get("platform").cloned().unwrap_or_default(),
            board: n.get("board").cloned().unwrap_or_default(),
            version: n.get("version").cloned().unwrap_or_default(),
        })
        .collect();

    Ok(LiveVlanSnapshot {
        router_id,
        router_name: router.hotspot_name,
        router_online: true,
        identity,
        board_name,
        version,
        uptime,
        interfaces,
        bridge_vlans,
        all_interfaces,
        neighbors,
    })
}

async fn get_live_vlans(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("vlan")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let snap = fetch_live_router_vlans(&ctx, router_id).await?;
    format::json(snap)
}

async fn import_vlans_from_mikrotik(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("vlan")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let snap = fetch_live_router_vlans(&ctx, router_id).await?;
    let existing = network_vlans::Entity::find()
        .filter(network_vlans::Column::TenantId.eq(auth.tenant_id()))
        .filter(network_vlans::Column::RouterId.eq(router_id))
        .all(&ctx.db)
        .await?;
    let mut existing_keys: HashSet<(i32, String)> = existing
        .into_iter()
        .map(|v| (v.vlan_id, v.name.to_lowercase()))
        .collect();

    let now = Utc::now().fixed_offset();
    let mut imported_count = 0usize;

    for iface in snap.interfaces {
        if iface.vlan_id <= 0 {
            continue;
        }
        let key = (iface.vlan_id, iface.name.to_lowercase());
        if existing_keys.contains(&key) {
            continue;
        }
        existing_keys.insert(key);

        let ip_sub = iface.ip_addresses.first().cloned().unwrap_or_default();
        let lower_name = iface.name.to_lowercase();
        let lower_comment = iface.comment.to_lowercase();
        let guessed_role = if lower_name.contains("cust")
            || lower_name.contains("pelanggan")
            || lower_name.contains("client")
            || lower_name.contains("metro")
            || lower_comment.contains("pelanggan")
        {
            "customer"
        } else if lower_name.contains("mgmt") || lower_name.contains("olt") {
            "management"
        } else {
            "infrastructure"
        };

        let status = if iface.disabled {
            "disabled"
        } else if iface.running {
            "up"
        } else {
            "down"
        };

        network_vlans::ActiveModel {
            tenant_id: Set(auth.tenant_id()),
            router_id: Set(Some(router_id)),
            vlan_id: Set(iface.vlan_id),
            name: Set(iface.name),
            role: Set(guessed_role.into()),
            parent_interface: Set(iface.parent_interface),
            switch_device: Set(snap.router_name.clone()),
            tagged_ports: Set(String::new()),
            untagged_ports: Set(String::new()),
            ip_subnet: Set(ip_sub),
            monitor_target_ip: Set(String::new()),
            ppp_secret_id: Set(None),
            customer_name: Set(String::new()),
            bandwidth_label: Set(String::new()),
            status: Set(status.into()),
            last_latency_ms: Set(None),
            last_checked_at: Set(Some(now)),
            notes: Set(iface.comment),
            created_at: Set(now),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&ctx.db)
        .await?;
        imported_count += 1;
    }

    format::json(serde_json::json!({
        "imported_count": imported_count,
        "bridge_vlans_seen": snap.bridge_vlans.len(),
    }))
}

async fn toggle_mikrotik_vlan(
    auth: TenantAuth,
    Path((router_id, mk_id)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("vlan")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let disabled = if q.get("disabled").is_some_and(|v| v == "true") {
        "yes"
    } else {
        "no"
    };
    cli.comm("/interface/vlan/set", &[(".id", &mk_id), ("disabled", disabled)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "updated": true }))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api")
        .add("/vlans", get(list_vlans).post(create_vlan))
        .add("/vlans/{id}", put(update_vlan).delete(delete_vlan))
        .add("/vlans/{id}/ping", post(ping_vlan_target))
        .add("/routers/{router_id}/vlans/live", get(get_live_vlans))
        .add("/routers/{router_id}/vlans/import", post(import_vlans_from_mikrotik))
        .add("/routers/{router_id}/vlans/{id}/toggle", post(toggle_mikrotik_vlan))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_mikrotik_ping_rtt_samples() {
        let mut r1 = HashMap::new();
        r1.insert("time".into(), "2ms".into());
        let mut r2 = HashMap::new();
        r2.insert("time".into(), "4ms320us".into());
        let mut r3 = HashMap::new();
        r3.insert("status".into(), "timeout".into());

        assert_eq!(parse_mikrotik_ping_latency_ms(&[r1, r2, r3.clone()]), Some(3));
        assert_eq!(parse_mikrotik_ping_latency_ms(&[r3]), None);
    }
}
