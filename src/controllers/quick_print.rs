use chrono::Utc;
use loco_rs::{controller::extractor::auth as auth_ext, prelude::*};
use rand::Rng;
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, QueryFilter, QueryOrder, Set};
use serde::Deserialize;

use crate::{
    mikrotik::{format::generate_voucher_credentials, scripts::parse_profile_on_login},
    models::{quick_prints, users, voucher_batches},
    services::router_conn::connect_router,
};

#[derive(Deserialize)]
pub struct QuickPrintPayload {
    pub package_name: String,
    pub server_name: String,
    pub user_mode: String,
    pub user_length: i32,
    pub prefix: Option<String>,
    pub char_set: String,
    pub profile_name: String,
    pub time_limit: Option<String>,
    pub data_limit_bytes: Option<i64>,
    pub comment: Option<String>,
}

async fn list_quick_prints(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let items = quick_prints::Entity::find()
        .filter(quick_prints::Column::RouterId.eq(router_id))
        .order_by_asc(quick_prints::Column::Id)
        .all(&ctx.db)
        .await?;
    format::json(items)
}

async fn create_quick_print(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<QuickPrintPayload>,
) -> Result<Response> {
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let prof_rows = cli
        .comm("/ip/hotspot/user/profile/print", &[("?name", &body.profile_name)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    let meta = prof_rows
        .first()
        .and_then(|r| r.get("on-login"))
        .map(|s| parse_profile_on_login(s))
        .unwrap_or_default();

    let now = Utc::now().fixed_offset();
    let created = quick_prints::ActiveModel {
        router_id: Set(router_id),
        package_name: Set(body.package_name.trim().to_string()),
        server_name: Set(body.server_name),
        user_mode: Set(body.user_mode),
        user_length: Set(body.user_length.clamp(3, 8)),
        prefix: Set(body.prefix.unwrap_or_default()),
        char_set: Set(body.char_set),
        profile_name: Set(body.profile_name),
        time_limit: Set(body.time_limit.filter(|s| !s.is_empty()).unwrap_or_else(|| "0".into())),
        data_limit_bytes: Set(body.data_limit_bytes.unwrap_or(0)),
        comment: Set(body.comment.unwrap_or_default()),
        validity: Set(meta.validity),
        price: Set(meta.price),
        selling_price: Set(meta.selling_price),
        lock_user: Set(meta.lock_user.eq_ignore_ascii_case("Enable")),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(created)
}

async fn update_quick_print(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, qp_id)): Path<(i32, i32)>,
    State(ctx): State<AppContext>,
    Json(body): Json<QuickPrintPayload>,
) -> Result<Response> {
    let existing = quick_prints::Entity::find_by_id(qp_id)
        .filter(quick_prints::Column::RouterId.eq(router_id))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let prof_rows = cli
        .comm("/ip/hotspot/user/profile/print", &[("?name", &body.profile_name)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;
    let meta = prof_rows
        .first()
        .and_then(|r| r.get("on-login"))
        .map(|s| parse_profile_on_login(s))
        .unwrap_or_default();

    let mut am: quick_prints::ActiveModel = existing.into_active_model();
    am.package_name = Set(body.package_name.trim().to_string());
    am.server_name = Set(body.server_name);
    am.user_mode = Set(body.user_mode);
    am.user_length = Set(body.user_length.clamp(3, 8));
    am.prefix = Set(body.prefix.unwrap_or_default());
    am.char_set = Set(body.char_set);
    am.profile_name = Set(body.profile_name);
    am.time_limit = Set(body.time_limit.filter(|s| !s.is_empty()).unwrap_or_else(|| "0".into()));
    am.data_limit_bytes = Set(body.data_limit_bytes.unwrap_or(0));
    am.comment = Set(body.comment.unwrap_or_default());
    am.validity = Set(meta.validity);
    am.price = Set(meta.price);
    am.selling_price = Set(meta.selling_price);
    am.lock_user = Set(meta.lock_user.eq_ignore_ascii_case("Enable"));
    am.updated_at = Set(Utc::now().fixed_offset());

    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn delete_quick_print(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, qp_id)): Path<(i32, i32)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let res = quick_prints::Entity::delete_many()
        .filter(quick_prints::Column::Id.eq(qp_id))
        .filter(quick_prints::Column::RouterId.eq(router_id))
        .exec(&ctx.db)
        .await?;
    if res.rows_affected == 0 {
        return not_found();
    }
    format::json(serde_json::json!({ "deleted": true }))
}

async fn execute_quick_print(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path((router_id, qp_id)): Path<(i32, i32)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let qp = quick_prints::Entity::find_by_id(qp_id)
        .filter(quick_prints::Column::RouterId.eq(router_id))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let (username, password) = generate_voucher_credentials(
        &qp.user_mode,
        qp.user_length as usize,
        &qp.prefix,
        &qp.char_set,
    );
    let rand_code: u16 = rand::rng().random_range(100..=999);
    let date_tag = Utc::now().format("%m.%d.%y").to_string();
    let commt = format!("{}-{rand_code}-{date_tag}-{}", qp.user_mode, qp.comment);
    let dlimit_str = qp.data_limit_bytes.to_string();

    cli.comm(
        "/ip/hotspot/user/add",
        &[
            ("server", &qp.server_name),
            ("name", &username),
            ("password", &password),
            ("profile", &qp.profile_name),
            ("limit-uptime", &qp.time_limit),
            ("limit-bytes-total", &dlimit_str),
            ("comment", &commt),
        ],
    )
    .await
    .map_err(|e| Error::BadRequest(e.to_string()))?;

    format::json(serde_json::json!({
        "username": username,
        "password": password,
        "profile": qp.profile_name,
        "validity": qp.validity,
        "time_limit": qp.time_limit,
        "data_limit_bytes": qp.data_limit_bytes,
        "price": qp.price,
        "selling_price": qp.selling_price,
        "comment": commt,
        "user_mode": qp.user_mode,
    }))
}

async fn list_batches(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let items = voucher_batches::Entity::find()
        .filter(voucher_batches::Column::RouterId.eq(router_id))
        .order_by_desc(voucher_batches::Column::Id)
        .all(&ctx.db)
        .await?;
    format::json(items)
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/routers/{router_id}")
        .add("/quick-prints", get(list_quick_prints).post(create_quick_print))
        .add(
            "/quick-prints/{qp_id}",
            put(update_quick_print).delete(delete_quick_print),
        )
        .add("/quick-prints/{qp_id}/generate", post(execute_quick_print))
        .add("/batches", get(list_batches))
}
