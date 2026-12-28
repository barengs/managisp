use axum::{extract::Query, http::StatusCode};
use chrono::Utc;
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set,
};
use serde::Deserialize;
use std::collections::HashMap;

use crate::{
    crypto::{decrypt_secret, encrypt_secret},
    models::{olt_devices, olt_onus, ppp_secrets},
    olt::{
        telnet::{olt_session_lock, TelnetClient},
        vendors::{poll_olt_device, pre_commands_for_vendor, test_olt_connection, vendor_catalog},
        OltVendor,
    },
    services::noc_monitor_service::record_olt_optical_samples_and_alerts,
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
pub struct OltQuery {
    pub router_id: Option<i32>,
}

#[derive(Deserialize)]
pub struct OltDevicePayload {
    pub router_id: Option<i32>,
    pub name: String,
    pub vendor: String,
    pub pon_mode: Option<String>,
    pub model: Option<String>,
    pub host: String,
    pub management_protocol: Option<String>,
    pub snmp_port: Option<i32>,
    pub snmp_community: Option<String>,
    pub cli_port: Option<i32>,
    pub cli_username: Option<String>,
    pub cli_password: Option<String>,
    pub enable_password: Option<String>,
    pub notes: Option<String>,
    pub lat: Option<f64>,
    pub lng: Option<f64>,
}

#[derive(Deserialize)]
pub struct BindOnuPayload {
    pub ppp_secret_id: Option<i32>,
}

#[derive(Deserialize)]
pub struct CliCommandPayload {
    pub command: String,
}

async fn list_vendors(auth: TenantAuth) -> Result<Response> {
    auth.require_module("olt")?;
    format::json(vendor_catalog())
}

async fn list_olts(
    auth: TenantAuth,
    Query(q): Query<OltQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("olt")?;
    let mut sel = olt_devices::Entity::find()
        .filter(olt_devices::Column::TenantId.eq(auth.tenant_id()))
        .order_by_asc(olt_devices::Column::Id);
    if let Some(rid) = q.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
        sel = sel.filter(olt_devices::Column::RouterId.eq(rid));
    }
    let rows = sel.all(&ctx.db).await?;
    format::json(rows)
}

async fn create_olt(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<OltDevicePayload>,
) -> Result<Response> {
    auth.require_module("olt")?;
    auth.check_quota(&ctx.db, "olt").await?;
    let rid_opt = body.router_id.filter(|&r| r > 0);
    if let Some(rid) = rid_opt {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let name = body.name.trim().to_string();
    let host = body.host.trim().to_string();
    if name.is_empty() || host.is_empty() {
        return bad_request("Nama OLT dan Host/IP (via VPN MikroTik) wajib diisi");
    }
    let Some(vendor) = OltVendor::from_str_id(&body.vendor) else {
        return bad_request("Merk OLT tidak dikenal (dukung: vsol, jolink, hioso, global, hsgq, cdata, zte, huawei)");
    };

    let enc_pass = encrypt_secret(body.cli_password.as_deref().unwrap_or(""))
        .map_err(|_| Error::InternalServerError)?;
    let enc_enable = encrypt_secret(body.enable_password.as_deref().unwrap_or(""))
        .map_err(|_| Error::InternalServerError)?;
    let now = Utc::now().fixed_offset();

    let created = olt_devices::ActiveModel {
        tenant_id: Set(auth.tenant_id()),
        router_id: Set(rid_opt),
        name: Set(name),
        vendor: Set(vendor.id().to_string()),
        pon_mode: Set(body.pon_mode.unwrap_or_else(|| "GPON".into())),
        model: Set(body.model.unwrap_or_default().trim().to_string()),
        host: Set(host),
        management_protocol: Set(body.management_protocol.unwrap_or_else(|| "snmp_telnet".into())),
        snmp_port: Set(body.snmp_port.unwrap_or(161).clamp(1, 65535)),
        snmp_community: Set(body
            .snmp_community
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "public".into())),
        cli_port: Set(body.cli_port.unwrap_or(23).clamp(1, 65535)),
        cli_username: Set(body.cli_username.unwrap_or_default().trim().to_string()),
        cli_password_enc: Set(enc_pass),
        enable_password_enc: Set(enc_enable),
        notes: Set(body.notes.unwrap_or_default()),
        lat: Set(body.lat),
        lng: Set(body.lng),
        last_polled_at: Set(None),
        last_status: Set("never".into()),
        last_message: Set(None),
        pon_port_count: Set(0),
        onu_online_count: Set(0),
        onu_offline_count: Set(0),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(created)
}

async fn update_olt(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<OltDevicePayload>,
) -> Result<Response> {
    auth.require_module("olt")?;
    let rid_opt = body.router_id.filter(|&r| r > 0);
    if let Some(rid) = rid_opt {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let existing = olt_devices::Entity::find_by_id(id)
        .filter(olt_devices::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let name = body.name.trim().to_string();
    let host = body.host.trim().to_string();
    if name.is_empty() || host.is_empty() {
        return bad_request("Nama OLT dan Host/IP wajib diisi");
    }
    let Some(vendor) = OltVendor::from_str_id(&body.vendor) else {
        return bad_request("Merk OLT tidak valid");
    };

    let mut am: olt_devices::ActiveModel = existing.into_active_model();
    am.router_id = Set(body.router_id.filter(|&r| r > 0));
    am.name = Set(name);
    am.vendor = Set(vendor.id().to_string());
    if let Some(m) = body.pon_mode {
        am.pon_mode = Set(m);
    }
    if let Some(mdl) = body.model {
        am.model = Set(mdl.trim().to_string());
    }
    am.host = Set(host);
    if let Some(proto) = body.management_protocol {
        am.management_protocol = Set(proto);
    }
    if let Some(sp) = body.snmp_port {
        am.snmp_port = Set(sp.clamp(1, 65535));
    }
    if let Some(comm) = body.snmp_community.filter(|s| !s.trim().is_empty()) {
        am.snmp_community = Set(comm);
    }
    if let Some(cp) = body.cli_port {
        am.cli_port = Set(cp.clamp(1, 65535));
    }
    if let Some(cu) = body.cli_username {
        am.cli_username = Set(cu.trim().to_string());
    }
    if let Some(pw) = body.cli_password.as_deref() {
        if !pw.is_empty() {
            am.cli_password_enc =
                Set(encrypt_secret(pw).map_err(|_| Error::InternalServerError)?);
        }
    }
    if let Some(epw) = body.enable_password.as_deref() {
        if !epw.is_empty() {
            am.enable_password_enc =
                Set(encrypt_secret(epw).map_err(|_| Error::InternalServerError)?);
        }
    }
    if let Some(n) = body.notes {
        am.notes = Set(n);
    }
    if body.lat.is_some() {
        am.lat = Set(body.lat);
    }
    if body.lng.is_some() {
        am.lng = Set(body.lng);
    }
    am.updated_at = Set(Utc::now().fixed_offset());

    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn delete_olt(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("olt")?;
    let _ = olt_devices::Entity::find_by_id(id)
        .filter(olt_devices::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    olt_onus::Entity::delete_many()
        .filter(olt_onus::Column::OltId.eq(id))
        .exec(&ctx.db)
        .await?;
    let res = olt_devices::Entity::delete_by_id(id).exec(&ctx.db).await?;
    if res.rows_affected == 0 {
        return not_found();
    }
    format::json(serde_json::json!({ "deleted": true }))
}

async fn test_olt(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("olt")?;
    let olt = olt_devices::Entity::find_by_id(id)
        .filter(olt_devices::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let vendor = OltVendor::from_str_id(&olt.vendor).unwrap_or(OltVendor::Vsol);
    let pass = decrypt_secret(&olt.cli_password_enc).unwrap_or_default();
    let en_pass = decrypt_secret(&olt.enable_password_enc).unwrap_or_default();

    let lock = olt_session_lock(olt.id);
    let _guard = lock.lock().await;

    let report = test_olt_connection(
        vendor,
        &olt.host,
        &olt.management_protocol,
        olt.snmp_port,
        &olt.snmp_community,
        olt.cli_port,
        &olt.cli_username,
        &pass,
        if en_pass.is_empty() { None } else { Some(en_pass.as_str()) },
    )
    .await;

    let now = Utc::now().fixed_offset();
    let mut am: olt_devices::ActiveModel = olt.into_active_model();
    am.last_status = Set(if report.ok { "online" } else { "error" }.into());
    am.last_message = Set(Some(report.message.clone()));
    if !report.pon_ports_detected.is_empty() {
        am.pon_port_count = Set(report.pon_ports_detected.len() as i32);
    }
    am.updated_at = Set(now);
    am.update(&ctx.db).await?;

    format::json(report)
}

async fn sync_olt(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("olt")?;
    let olt = olt_devices::Entity::find_by_id(id)
        .filter(olt_devices::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let vendor = OltVendor::from_str_id(&olt.vendor).unwrap_or(OltVendor::Vsol);
    let pass = decrypt_secret(&olt.cli_password_enc).unwrap_or_default();
    let en_pass = decrypt_secret(&olt.enable_password_enc).unwrap_or_default();

    let lock = olt_session_lock(olt.id);
    let _guard = lock.lock().await;

    let poll = poll_olt_device(
        vendor,
        &olt.pon_mode,
        &olt.host,
        &olt.management_protocol,
        olt.snmp_port,
        &olt.snmp_community,
        olt.cli_port,
        &olt.cli_username,
        &pass,
        if en_pass.is_empty() { None } else { Some(en_pass.as_str()) },
    )
    .await;

    let now = Utc::now().fixed_offset();
    let router_id = olt.router_id;

    if !poll.onus.is_empty() {
        let existing_rows = olt_onus::Entity::find()
            .filter(olt_onus::Column::OltId.eq(olt.id))
            .all(&ctx.db)
            .await?;
        let mut by_key: HashMap<(String, String), olt_onus::Model> = existing_rows
            .into_iter()
            .map(|r| ((r.pon_port.clone(), r.onu_index.clone()), r))
            .collect();

        for item in &poll.onus {
            let k = (item.pon_port.clone(), item.onu_index.clone());
            if let Some(ex) = by_key.remove(&k) {
                let mut am: olt_onus::ActiveModel = ex.into_active_model();
                am.router_id = Set(router_id);
                if !item.identifier.is_empty() {
                    am.identifier = Set(item.identifier.clone());
                }
                if !item.name.is_empty() {
                    am.name = Set(item.name.clone());
                }
                am.status = Set(item.status.clone());
                if item.rx_power_dbm.is_some() {
                    am.rx_power_dbm = Set(item.rx_power_dbm);
                }
                if item.tx_power_dbm.is_some() {
                    am.tx_power_dbm = Set(item.tx_power_dbm);
                }
                if item.distance_m.is_some() {
                    am.distance_m = Set(item.distance_m);
                }
                am.last_reason = Set(item.last_reason.clone());
                am.updated_at = Set(now);
                am.update(&ctx.db).await?;
            } else {
                olt_onus::ActiveModel {
                    olt_id: Set(olt.id),
                    router_id: Set(router_id),
                    ppp_secret_id: Set(None),
                    pon_port: Set(item.pon_port.clone()),
                    onu_index: Set(item.onu_index.clone()),
                    identifier: Set(item.identifier.clone()),
                    name: Set(item.name.clone()),
                    status: Set(item.status.clone()),
                    rx_power_dbm: Set(item.rx_power_dbm),
                    tx_power_dbm: Set(item.tx_power_dbm),
                    distance_m: Set(item.distance_m),
                    last_reason: Set(item.last_reason.clone()),
                    updated_at: Set(now),
                    ..Default::default()
                }
                .insert(&ctx.db)
                .await?;
            }
        }
    }

    let mut am: olt_devices::ActiveModel = olt.into_active_model();
    am.last_polled_at = Set(Some(now));
    am.last_status = Set(if poll.ok { "online" } else { "error" }.into());
    am.last_message = Set(Some(
        poll.sys_descr
            .as_ref()
            .map(|sd| format!("{} • {sd}", poll.raw_summary))
            .unwrap_or_else(|| poll.raw_summary.clone()),
    ));
    am.pon_port_count = Set(poll.pon_port_count as i32);
    am.onu_online_count = Set(poll.onu_online_count as i32);
    am.onu_offline_count = Set(poll.onu_offline_count as i32);
    am.updated_at = Set(now);
    let updated_olt = am.update(&ctx.db).await?;

    if !poll.onus.is_empty() {
        record_olt_optical_samples_and_alerts(&ctx.db, &updated_olt).await;
    }

    format::json(poll)
}

async fn list_olt_onus(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("olt")?;
    let olt = olt_devices::Entity::find_by_id(id)
        .filter(olt_devices::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let onus = olt_onus::Entity::find()
        .filter(olt_onus::Column::OltId.eq(id))
        .order_by_asc(olt_onus::Column::PonPort)
        .order_by_asc(olt_onus::Column::OnuIndex)
        .all(&ctx.db)
        .await?;

    let secrets_map: HashMap<i32, ppp_secrets::Model> = if let Some(rid) = olt.router_id {
        ppp_secrets::Entity::find()
            .filter(ppp_secrets::Column::RouterId.eq(rid))
            .all(&ctx.db)
            .await?
            .into_iter()
            .map(|s| (s.id, s))
            .collect()
    } else {
        HashMap::new()
    };

    let out: Vec<serde_json::Value> = onus
        .into_iter()
        .map(|o| {
            let linked = o.ppp_secret_id.and_then(|sid| secrets_map.get(&sid));
            serde_json::json!({
                "id": o.id,
                "olt_id": o.olt_id,
                "router_id": o.router_id,
                "ppp_secret_id": o.ppp_secret_id,
                "secret_name": linked.map(|s| s.name.as_str()),
                "nama_pengguna": linked.and_then(|s| s.nama_pengguna.as_deref()),
                "no_hp": linked.and_then(|s| s.no_hp.as_deref()),
                "pon_port": o.pon_port,
                "onu_index": o.onu_index,
                "identifier": o.identifier,
                "name": o.name,
                "status": o.status,
                "rx_power_dbm": o.rx_power_dbm,
                "tx_power_dbm": o.tx_power_dbm,
                "distance_m": o.distance_m,
                "last_reason": o.last_reason,
                "updated_at": o.updated_at,
            })
        })
        .collect();

    format::json(out)
}

async fn bind_onu_secret(
    auth: TenantAuth,
    Path(onu_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<BindOnuPayload>,
) -> Result<Response> {
    auth.require_module("olt")?;
    let existing = olt_onus::Entity::find_by_id(onu_id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let _owner_olt = olt_devices::Entity::find_by_id(existing.olt_id)
        .filter(olt_devices::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let mut am: olt_onus::ActiveModel = existing.into_active_model();
    am.ppp_secret_id = Set(body.ppp_secret_id.filter(|&v| v > 0));
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn exec_olt_cli(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<CliCommandPayload>,
) -> Result<Response> {
    auth.require_module("olt")?;
    let cmd = body.command.trim();
    if cmd.is_empty() {
        return bad_request("Perintah CLI tidak boleh kosong");
    }
    let lower = cmd.to_lowercase();
    if lower.contains("erase") || lower.contains("reset factory") || lower.contains("format") {
        return bad_request("Perintah destruktif diblokir dari terminal web");
    }

    let olt = olt_devices::Entity::find_by_id(id)
        .filter(olt_devices::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    if olt.management_protocol == "snmp" {
        return bad_request("OLT ini diset hanya menggunakan SNMP; ubah protokol ke Telnet atau SNMP + Telnet.");
    }

    let vendor = OltVendor::from_str_id(&olt.vendor).unwrap_or(OltVendor::Vsol);
    let pass = decrypt_secret(&olt.cli_password_enc).unwrap_or_default();
    let en_pass = decrypt_secret(&olt.enable_password_enc).unwrap_or_default();

    let lock = olt_session_lock(olt.id);
    let _guard = lock.lock().await;

    let mut cli = TelnetClient::connect(&olt.host, olt.cli_port, 3500)
        .await
        .map_err(Error::BadRequest)?;
    let pre = pre_commands_for_vendor(vendor);
    cli.login(
        &olt.cli_username,
        &pass,
        if en_pass.is_empty() { None } else { Some(en_pass.as_str()) },
        &pre,
    )
    .await
    .map_err(Error::BadRequest)?;

    let output = cli.exec(cmd, 6000).await.map_err(Error::BadRequest)?;
    format::json(serde_json::json!({
        "command": cmd,
        "vendor": vendor.display_name(),
        "output": output,
    }))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api")
        .add("/olts/vendors", get(list_vendors))
        .add("/olts", get(list_olts).post(create_olt))
        .add("/olts/{id}", put(update_olt).delete(delete_olt))
        .add("/olts/{id}/test", post(test_olt))
        .add("/olts/{id}/sync", post(sync_olt))
        .add("/olts/{id}/onus", get(list_olt_onus))
        .add("/olts/{id}/cli", post(exec_olt_cli))
        .add("/olts/onus/{onu_id}/bind", put(bind_onu_secret))
}
