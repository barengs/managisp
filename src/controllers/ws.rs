use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Path, Query,
    },
    response::IntoResponse,
    routing::get,
    Extension,
};
use futures_util::{SinkExt, StreamExt};
use loco_rs::{auth::jwt::JWT, prelude::*};
use sea_orm::{ColumnTrait, EntityTrait, QueryFilter};
use serde::Deserialize;
use std::sync::Arc;

use crate::{
    models::{routers, users},
    services::telemetry::TelemetryHub,
};

#[derive(Deserialize)]
pub struct WsQuery {
    pub token: Option<String>,
}

#[derive(Deserialize)]
struct WsClientCommand {
    action: String,
    iface: Option<String>,
}

async fn monitor_router(
    ws: WebSocketUpgrade,
    Path(router_id): Path<i32>,
    Query(query): Query<WsQuery>,
    State(ctx): State<AppContext>,
    Extension(hub): Extension<Arc<TelemetryHub>>,
) -> std::result::Result<impl IntoResponse, Error> {
    let token = query
        .token
        .as_deref()
        .ok_or_else(|| Error::Unauthorized("Missing websocket token".to_string()))?;

    let jwt_cfg = ctx
        .config
        .auth
        .as_ref()
        .and_then(|a| a.jwt.as_ref())
        .ok_or(Error::InternalServerError)?;

    let claims = JWT::new(&jwt_cfg.secret)
        .validate(token)
        .map_err(|_| Error::Unauthorized("Invalid or expired token".to_string()))?;

    let user = users::Entity::find()
        .filter(users::Column::Pid.eq(claims.claims.pid))
        .one(&ctx.db)
        .await?
        .ok_or_else(|| Error::Unauthorized("User not found".to_string()))?;

    let router = routers::Entity::find_by_id(router_id)
        .filter(routers::Column::TenantId.eq(user.tenant_id))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let _ = router;
    Ok(ws.on_upgrade(move |socket| handle_socket(socket, router_id, ctx.db.clone(), hub)))
}

async fn handle_socket(
    socket: WebSocket,
    router_id: i32,
    db: sea_orm::DatabaseConnection,
    hub: Arc<TelemetryHub>,
) {
    let (mut ws_sender, mut ws_receiver) = socket.split();
    let mut rx = hub.subscribe(db, router_id);

    let mut send_task = tokio::spawn(async move {
        while let Ok(event) = rx.recv().await {
            if let Ok(json) = serde_json::to_string(&event) {
                if ws_sender.send(Message::Text(json.into())).await.is_err() {
                    break;
                }
            }
        }
    });

    let hub_recv = hub.clone();
    let mut recv_task = tokio::spawn(async move {
        while let Some(Ok(msg)) = ws_receiver.next().await {
            match msg {
                Message::Text(text) => {
                    if let Ok(cmd) = serde_json::from_str::<WsClientCommand>(&text) {
                        if cmd.action == "switch_iface" {
                            if let Some(iface) = cmd.iface {
                                hub_recv.set_interface(router_id, iface).await;
                            }
                        }
                    }
                }
                Message::Close(_) => break,
                _ => {}
            }
        }
    });

    tokio::select! {
        _ = (&mut send_task) => recv_task.abort(),
        _ = (&mut recv_task) => send_task.abort(),
    }
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("ws")
        .add("/monitor/{router_id}", get(monitor_router))
}
