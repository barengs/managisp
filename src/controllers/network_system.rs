use loco_rs::{controller::extractor::auth as auth_ext, prelude::*};
use serde::Deserialize;
use std::collections::HashMap;

use crate::{
    mikrotik::format::format_dtm,
    models::users,
    services::router_conn::connect_router,
};

#[derive(Deserialize)]
pub struct PppSecretPayload {
    pub name: String,
    pub password: String,
    pub service: Option<String>,
    pub profile: String,
    pub remote_address: Option<String>,
    pub comment: Option<String>,
}

#[derive(Deserialize)]
pub struct PppProfilePayload {
    pub name: String,
    pub local_address: Option<String>,
    pub remote_address: Option<String>,
    pub rate_limit: Option<String>,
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

// --- PPP Module (Restored & completed beyond MIKHMON v3 dead routes) ---
async fn list_ppp_secrets(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli.comm("/ppp/secret/print", &[]).await.map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn create_ppp_secret(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<PppSecretPayload>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let svc = body.service.unwrap_or_else(|| "pppoe".into());
    let comment = body.comment.unwrap_or_default();
    let mut args = vec![
        ("name", body.name.as_str()),
        ("password", body.password.as_str()),
        ("service", svc.as_str()),
        ("profile", body.profile.as_str()),
        ("comment", comment.as_str()),
    ];
    let remote = body.remote_address.unwrap_or_default();
    if !remote.is_empty() {
        args.push(("remote-address", remote.as_str()));
    }
    cli.comm("/ppp/secret/add", &args)
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "created": true }))
}

async fn toggle_ppp_secret(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, id)): Path<(i32, String)>,
    Query(q): Query<HashMap<String, String>>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let disabled = if q.get("disabled").is_some_and(|v| v == "true") {
        "yes"
    } else {
        "no"
    };
    cli.comm("/ppp/secret/set", &[(".id", &id), ("disabled", disabled)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "updated": true }))
}

async fn delete_ppp_secret(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/ppp/secret/remove", &[(".id", &id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn list_ppp_profiles(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let rows = cli.comm("/ppp/profile/print", &[]).await.map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(rows)
}

async fn create_ppp_profile(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<PppProfilePayload>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let local = body.local_address.unwrap_or_default();
    let remote = body.remote_address.unwrap_or_default();
    let rate = body.rate_limit.unwrap_or_default();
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
    cli.comm("/ppp/profile/add", &args)
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    format::json(serde_json::json!({ "created": true }))
}

async fn delete_ppp_profile(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, id)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    cli.comm("/ppp/profile/remove", &[(".id", &id)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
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
        .add("/ppp/secrets/{id}/toggle", post(toggle_ppp_secret))
        .add("/ppp/secrets/{id}", delete(delete_ppp_secret))
        .add("/ppp/profiles", get(list_ppp_profiles).post(create_ppp_profile))
        .add("/ppp/profiles/{id}", delete(delete_ppp_profile))
        .add("/ppp/active", get(list_ppp_active))
        .add("/ppp/active/{id}", delete(remove_ppp_active))
}
