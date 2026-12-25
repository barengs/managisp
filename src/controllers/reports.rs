use chrono::Utc;
use loco_rs::prelude::*;
use sea_orm::{ColumnTrait, EntityTrait, QueryFilter, QueryOrder};
use serde::Deserialize;
use std::collections::BTreeMap;

use crate::{
    crypto::decrypt_secret,
    mikrotik::RouterosClient,
    models::{hotspot_vouchers, routers, sales_records},
    services::{router_conn::connect_router, sync_service::sync_sales_scripts},
    tenant_ctx::TenantAuth,
};

#[derive(Deserialize)]
pub struct SalesQuery {
    pub day: Option<String>,
    pub month: Option<String>,
    pub prefix: Option<String>,
}

async fn sync_sales(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let (_router, mut cli) = connect_router(&ctx.db, router_id).await?;
    let inserted = sync_sales_scripts(&ctx.db, router_id, &mut cli).await?;
    format::json(serde_json::json!({ "synced": inserted }))
}

async fn list_sales(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<SalesQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let mut query = sales_records::Entity::find()
        .filter(sales_records::Column::RouterId.eq(router_id));

    if let Some(day) = q.day.as_deref().filter(|s| !s.is_empty()) {
        query = query.filter(sales_records::Column::SaleDate.eq(day));
    } else if let Some(month) = q.month.as_deref().filter(|s| !s.is_empty()) {
        query = query.filter(sales_records::Column::MonthKey.eq(month));
    }

    let mut rows = query
        .order_by_desc(sales_records::Column::Id)
        .all(&ctx.db)
        .await?;

    if let Some(prefix) = q.prefix.as_deref().filter(|s| !s.is_empty()) {
        rows.retain(|r| r.username.starts_with(prefix));
    }

    let total_amount: f64 = rows.iter().map(|r| r.price).sum();
    format::json(serde_json::json!({
        "count": rows.len(),
        "total_amount": total_amount,
        "records": rows,
    }))
}

async fn resume_report(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    Query(q): Query<SalesQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let month_key = q.month.unwrap_or_else(|| {
        Utc::now().format("%b%Y").to_string().to_lowercase()
    });
    let rows = sales_records::Entity::find()
        .filter(sales_records::Column::RouterId.eq(router_id))
        .filter(sales_records::Column::MonthKey.eq(&month_key))
        .all(&ctx.db)
        .await?;

    let mut daily: BTreeMap<String, (usize, f64)> = BTreeMap::new();
    let mut total_vouchers = 0usize;
    let mut total_income = 0.0f64;

    for r in rows {
        let entry = daily.entry(r.sale_date.clone()).or_insert((0, 0.0));
        entry.0 += 1;
        entry.1 += r.price;
        total_vouchers += 1;
        total_income += r.price;
    }

    let series: Vec<serde_json::Value> = daily
        .into_iter()
        .map(|(date, (count, amount))| {
            serde_json::json!({
                "date": date,
                "count": count,
                "amount": amount,
            })
        })
        .collect();

    format::json(serde_json::json!({
        "month_key": month_key,
        "total_vouchers": total_vouchers,
        "total_income": total_income,
        "daily": series,
    }))
}

async fn live_income(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let now = Utc::now();
    let today_key = now.format("%b/%d/%Y").to_string().to_lowercase();
    let month_key = now.format("%b%Y").to_string().to_lowercase();

    let rows = sales_records::Entity::find()
        .filter(sales_records::Column::RouterId.eq(router_id))
        .filter(sales_records::Column::MonthKey.eq(&month_key))
        .all(&ctx.db)
        .await?;

    let mut today_count = 0usize;
    let mut today_income = 0.0f64;
    let mut month_count = 0usize;
    let mut month_income = 0.0f64;

    for r in rows {
        month_count += 1;
        month_income += r.price;
        if r.sale_date.eq_ignore_ascii_case(&today_key) {
            today_count += 1;
            today_income += r.price;
        }
    }

    format::json(serde_json::json!({
        "today_count": today_count,
        "today_income": today_income,
        "month_count": month_count,
        "month_income": month_income,
    }))
}

async fn delete_sale_record(
    auth: TenantAuth,
    Path((router_id, sale_id)): Path<(i32, i32)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("hotspot")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let res = sales_records::Entity::delete_many()
        .filter(sales_records::Column::Id.eq(sale_id))
        .filter(sales_records::Column::RouterId.eq(router_id))
        .exec(&ctx.db)
        .await?;
    if res.rows_affected == 0 {
        return not_found();
    }
    format::json(serde_json::json!({ "deleted": true }))
}

/// Public endpoint replacing `status/status.php`: checks local DB cache first, then falls back to MikroTik.
async fn public_voucher_status(
    Path((session_name, username)): Path<(String, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let router = routers::Entity::find()
        .filter(routers::Column::SessionName.eq(&session_name))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    if let Some(cached) = hotspot_vouchers::Entity::find()
        .filter(hotspot_vouchers::Column::RouterId.eq(router.id))
        .filter(hotspot_vouchers::Column::Name.eq(&username))
        .one(&ctx.db)
        .await?
    {
        if cached.comment.len() >= 10
            && cached.comment.as_bytes().get(3) == Some(&b'/')
            && cached.comment.as_bytes().get(6) == Some(&b'/')
        {
            return format::json(serde_json::json!({
                "hotspot_name": router.hotspot_name,
                "username": username,
                "status": cached.comment,
                "source": "db_cache",
            }));
        }
    }

    let password = decrypt_secret(&router.api_password_enc).map_err(|_| Error::InternalServerError)?;
    let mut cli = RouterosClient::connect(
        &router.host,
        router.port as u16,
        router.use_ssl,
        &router.api_user,
        &password,
    )
    .await
    .map_err(|e| Error::BadRequest(e.to_string()))?;

    let users = cli
        .comm("/ip/hotspot/user/print", &[("?name", &username)])
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?;

    let comment = users
        .first()
        .and_then(|u| u.get("comment"))
        .cloned()
        .unwrap_or_default();

    let expired_info = if comment.len() >= 10
        && comment.as_bytes().get(3) == Some(&b'/')
        && comment.as_bytes().get(6) == Some(&b'/')
    {
        comment
    } else {
        cli.comm("/system/scheduler/print", &[("?name", &username)])
            .await
            .ok()
            .and_then(|rows| rows.first().and_then(|r| r.get("next-run").cloned()))
            .unwrap_or(comment)
    };

    format::json(serde_json::json!({
        "hotspot_name": router.hotspot_name,
        "username": username,
        "status": expired_info,
        "source": "mikrotik",
    }))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api")
        .add("/routers/{router_id}/reports/sync", post(sync_sales))
        .add("/routers/{router_id}/reports/sales", get(list_sales))
        .add("/routers/{router_id}/reports/sales/{sale_id}", delete(delete_sale_record))
        .add("/routers/{router_id}/reports/resume", get(resume_report))
        .add("/routers/{router_id}/reports/live", get(live_income))
        .add("/public/status/{session_name}/{username}", get(public_voucher_status))
}
