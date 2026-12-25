use chrono::Utc;
use loco_rs::prelude::*;
use rand::Rng;
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set};
use serde::Deserialize;

use crate::{
    mikrotik::format::generate_voucher_credentials,
    models::{hotspot_profiles, hotspot_vouchers, quick_prints},
    services::router_conn::connect_router,
    tenant_ctx::TenantAuth,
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

async fn get_local_profile_meta(
    db: &DatabaseConnection,
    router_id: i32,
    profile_name: &str,
) -> Result<(String, f64, f64, bool)> {
    let prof = hotspot_profiles::Entity::find()
        .filter(hotspot_profiles::Column::RouterId.eq(router_id))
        .filter(hotspot_profiles::Column::Name.eq(profile_name))
        .one(db)
        .await?;
    Ok(prof
        .map(|p| {
            (
                p.validity,
                p.price,
                p.selling_price,
                p.lock_user.eq_ignore_ascii_case("Enable"),
            )
        })
        .unwrap_or_default())
}

async fn list_quick_prints(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let items = quick_prints::Entity::find()
        .filter(quick_prints::Column::RouterId.eq(router_id))
        .order_by_asc(quick_prints::Column::Id)
        .all(&ctx.db)
        .await?;
    format::json(items)
}

async fn create_quick_print(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<QuickPrintPayload>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (validity, price, selling_price, lock_user) =
        get_local_profile_meta(&ctx.db, router_id, &body.profile_name).await?;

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
        validity: Set(validity),
        price: Set(price),
        selling_price: Set(selling_price),
        lock_user: Set(lock_user),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(created)
}

async fn update_quick_print(
    auth: TenantAuth,
    Path((router_id, qp_id)): Path<(i32, i32)>,
    State(ctx): State<AppContext>,
    Json(body): Json<QuickPrintPayload>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = quick_prints::Entity::find_by_id(qp_id)
        .filter(quick_prints::Column::RouterId.eq(router_id))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let (validity, price, selling_price, lock_user) =
        get_local_profile_meta(&ctx.db, router_id, &body.profile_name).await?;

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
    am.validity = Set(validity);
    am.price = Set(price);
    am.selling_price = Set(selling_price);
    am.lock_user = Set(lock_user);
    am.updated_at = Set(Utc::now().fixed_offset());

    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn delete_quick_print(
    auth: TenantAuth,
    Path((router_id, qp_id)): Path<(i32, i32)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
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
    auth: TenantAuth,
    Path((router_id, qp_id)): Path<(i32, i32)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let qp = quick_prints::Entity::find_by_id(qp_id)
        .filter(quick_prints::Column::RouterId.eq(router_id))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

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

    let mut mikrotik_id = None;
    let mut sync_status = "pending_push".to_string();
    let mut last_synced = None;
    let now = Utc::now().fixed_offset();

    if let Ok((_router, mut cli)) = connect_router(&ctx.db, router_id).await {
        if cli
            .comm(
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
            .is_ok()
        {
            if let Ok(found) = cli.comm("/ip/hotspot/user/print", &[("?name", &username)]).await {
                mikrotik_id = found.first().and_then(|r| r.get(".id").cloned());
            }
            sync_status = "synced".to_string();
            last_synced = Some(now);
        }
    }

    hotspot_vouchers::ActiveModel {
        router_id: Set(router_id),
        mikrotik_id: Set(mikrotik_id),
        server: Set(qp.server_name),
        name: Set(username.clone()),
        password: Set(password.clone()),
        profile: Set(qp.profile_name.clone()),
        mac_address: Set(String::new()),
        uptime: Set("0s".into()),
        bytes_in: Set(0),
        bytes_out: Set(0),
        limit_uptime: Set(if qp.time_limit == "0" { String::new() } else { qp.time_limit.clone() }),
        limit_bytes_total: Set(qp.data_limit_bytes),
        comment: Set(commt.clone()),
        disabled: Set(false),
        sync_status: Set(sync_status.clone()),
        last_synced_at: Set(last_synced),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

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
        "sync_status": sync_status,
    }))
}

async fn list_batches(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let items = crate::models::voucher_batches::Entity::find()
        .filter(crate::models::voucher_batches::Column::RouterId.eq(router_id))
        .order_by_desc(crate::models::voucher_batches::Column::Id)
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
