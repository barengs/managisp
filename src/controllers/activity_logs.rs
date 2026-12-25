use axum::http::StatusCode;
use chrono::{Duration, Utc};
use loco_rs::prelude::*;
use sea_orm::{ColumnTrait, EntityTrait, QueryFilter, QueryOrder, QuerySelect};
use serde::Deserialize;

use crate::{models::user_activity_logs, tenant_ctx::TenantAuth};

#[derive(Deserialize)]
pub struct ActivityLogsQuery {
    pub search: Option<String>,
    pub module: Option<String>,
    pub method: Option<String>,
    pub status: Option<String>,
    pub limit: Option<u64>,
    pub all_tenants: Option<bool>,
}

#[derive(Deserialize)]
pub struct CleanupQuery {
    pub days: Option<i64>,
}

async fn list_activity_logs(
    auth: TenantAuth,
    Query(q): Query<ActivityLogsQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let limit = q.limit.unwrap_or(200).clamp(1, 1000);
    let mut query = user_activity_logs::Entity::find();

    let see_all = auth.is_platform_admin() && q.all_tenants.unwrap_or(false);
    if !see_all {
        query = query.filter(user_activity_logs::Column::TenantId.eq(auth.tenant_id()));
    }

    if let Some(m) = q.module.as_deref().map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
        query = query.filter(user_activity_logs::Column::Module.eq(m));
    }
    if let Some(mt) = q.method.as_deref().map(str::trim).filter(|s| !s.is_empty() && *s != "all") {
        query = query.filter(user_activity_logs::Column::Method.eq(mt.to_uppercase()));
    }

    let rows = query
        .order_by_desc(user_activity_logs::Column::CreatedAt)
        .limit(limit)
        .all(&ctx.db)
        .await?;

    let search = q
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);
    let status_filter = q.status.as_deref().map(str::trim).unwrap_or("all");

    let filtered: Vec<user_activity_logs::Model> = rows
        .into_iter()
        .filter(|r| {
            if status_filter == "ok" && !(200..300).contains(&r.status_code) {
                return false;
            }
            if status_filter == "error" && (200..300).contains(&r.status_code) {
                return false;
            }
            if let Some(ref sf) = search {
                let ip = r.ip_address.as_deref().unwrap_or("").to_lowercase();
                if !r.username.to_lowercase().contains(sf)
                    && !r.role.to_lowercase().contains(sf)
                    && !r.module.to_lowercase().contains(sf)
                    && !r.action.to_lowercase().contains(sf)
                    && !r.description.to_lowercase().contains(sf)
                    && !r.path.to_lowercase().contains(sf)
                    && !ip.contains(sf)
                {
                    return false;
                }
            }
            true
        })
        .collect();

    format::json(filtered)
}

async fn cleanup_activity_logs(
    auth: TenantAuth,
    Query(q): Query<CleanupQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    if auth.user.role != "admin" && !auth.is_platform_admin() {
        return Ok((
            StatusCode::FORBIDDEN,
            axum::Json(serde_json::json!({
                "error": "Hanya Administrator yang dapat membersihkan log aktivitas."
            })),
        )
            .into_response());
    }
    let days = q.days.unwrap_or(90).clamp(0, 3650);
    let cutoff = Utc::now().fixed_offset() - Duration::days(days);
    let res = if days == 0 {
        user_activity_logs::Entity::delete_many()
            .filter(user_activity_logs::Column::TenantId.eq(auth.tenant_id()))
            .exec(&ctx.db)
            .await?
    } else {
        user_activity_logs::Entity::delete_many()
            .filter(user_activity_logs::Column::TenantId.eq(auth.tenant_id()))
            .filter(user_activity_logs::Column::CreatedAt.lt(cutoff))
            .exec(&ctx.db)
            .await?
    };

    format::json(serde_json::json!({
        "deleted": res.rows_affected,
        "older_than_days": days,
    }))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/activity-logs")
        .add("/", get(list_activity_logs))
        .add("/cleanup", delete(cleanup_activity_logs))
}
