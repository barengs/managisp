use chrono::Utc;
use loco_rs::{controller::extractor::auth as auth_ext, prelude::*};
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, QueryFilter, QueryOrder, Set};
use serde::Deserialize;
use std::collections::HashMap;

use crate::{
    models::{app_settings, users, voucher_templates},
    seed::{
        DEFAULT_TEMPLATE_CSS, DEFAULT_TEMPLATE_HTML, SMALL_TEMPLATE_CSS, SMALL_TEMPLATE_HTML,
        THERMAL_TEMPLATE_CSS, THERMAL_TEMPLATE_HTML,
    },
};

#[derive(Deserialize)]
pub struct UpdateSettingsReq {
    pub theme: Option<String>,
    pub lang: Option<String>,
    pub qr_bt: Option<String>,
}

#[derive(Deserialize)]
pub struct UpdateTemplateReq {
    pub name: Option<String>,
    pub html_body: String,
    pub css_body: String,
}

async fn get_settings(
    _auth: auth_ext::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let rows = app_settings::Entity::find().all(&ctx.db).await?;
    let mut map: HashMap<String, String> = HashMap::new();
    for r in rows {
        map.insert(r.key, r.value);
    }
    format::json(map)
}

async fn update_settings(
    _auth: auth_ext::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateSettingsReq>,
) -> Result<Response> {
    let now = Utc::now().fixed_offset();
    for (k, val_opt) in [
        ("theme", body.theme),
        ("lang", body.lang),
        ("qr_bt", body.qr_bt),
    ] {
        if let Some(val) = val_opt {
            if let Some(existing) = app_settings::Entity::find()
                .filter(app_settings::Column::Key.eq(k))
                .one(&ctx.db)
                .await?
            {
                let mut am: app_settings::ActiveModel = existing.into_active_model();
                am.value = Set(val);
                am.updated_at = Set(now);
                am.update(&ctx.db).await?;
            } else {
                app_settings::ActiveModel {
                    key: Set(k.to_string()),
                    value: Set(val),
                    updated_at: Set(now),
                    ..Default::default()
                }
                .insert(&ctx.db)
                .await?;
            }
        }
    }
    get_settings(_auth, State(ctx)).await
}

async fn list_templates(
    _auth: auth_ext::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let items = voucher_templates::Entity::find()
        .order_by_asc(voucher_templates::Column::Id)
        .all(&ctx.db)
        .await?;
    format::json(items)
}

async fn update_template(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(slug): Path<String>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateTemplateReq>,
) -> Result<Response> {
    let tpl = voucher_templates::Entity::find()
        .filter(voucher_templates::Column::Slug.eq(&slug))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let mut am: voucher_templates::ActiveModel = tpl.into_active_model();
    if let Some(name) = body.name {
        am.name = Set(name);
    }
    am.html_body = Set(body.html_body);
    am.css_body = Set(body.css_body);
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn reset_template(
    _auth: auth_ext::JWTWithUser<users::Model>,
    Path(slug): Path<String>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let tpl = voucher_templates::Entity::find()
        .filter(voucher_templates::Column::Slug.eq(&slug))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let (html, css) = match slug.as_str() {
        "thermal" => (THERMAL_TEMPLATE_HTML, THERMAL_TEMPLATE_CSS),
        "small" => (SMALL_TEMPLATE_HTML, SMALL_TEMPLATE_CSS),
        _ => (DEFAULT_TEMPLATE_HTML, DEFAULT_TEMPLATE_CSS),
    };

    let mut am: voucher_templates::ActiveModel = tpl.into_active_model();
    am.html_body = Set(html.to_string());
    am.css_body = Set(css.to_string());
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api")
        .add("/settings", get(get_settings).put(update_settings))
        .add("/templates", get(list_templates))
        .add("/templates/{slug}", put(update_template))
        .add("/templates/{slug}/reset", post(reset_template))
}
