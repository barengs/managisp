use axum::http::StatusCode;
use chrono::Utc;
use loco_rs::{auth::jwt::JWT, controller::extractor::auth as auth_ext, hash, prelude::*};
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, PaginatorTrait, QueryFilter, Set};
use serde::{Deserialize, Serialize};
use serde_json::Map;

use crate::{
    models::users,
    seed,
    services::rbac_service::get_effective_menu_permissions,
};

#[derive(Deserialize)]
pub struct LoginReq {
    pub username: String,
    pub password: String,
}

#[derive(Serialize)]
pub struct LoginRes {
    pub token: String,
    pub username: String,
    pub role: String,
}

#[derive(Deserialize)]
pub struct UpdateAdminReq {
    pub current_password: String,
    pub new_username: String,
    pub new_password: Option<String>,
}

async fn login(State(ctx): State<AppContext>, Json(body): Json<LoginReq>) -> Result<Response> {
    if users::Entity::find().count(&ctx.db).await? == 0 {
        seed::ensure_initial_data(&ctx.db).await?;
    }

    let invalid_login = || {
        Ok((
            StatusCode::UNAUTHORIZED,
            axum::Json(serde_json::json!({ "error": "Username atau password salah" })),
        )
            .into_response())
    };

    let Some(user) = users::Entity::find()
        .filter(users::Column::Username.eq(body.username.trim()))
        .one(&ctx.db)
        .await?
    else {
        return invalid_login();
    };

    if !hash::verify_password(&body.password, &user.password_hash) {
        return invalid_login();
    }
    if !user.active {
        return Ok((
            StatusCode::FORBIDDEN,
            axum::Json(serde_json::json!({ "error": "Akun pengguna sedang dinonaktifkan. Hubungi Administrator." })),
        )
            .into_response());
    }

    let jwt_cfg = ctx
        .config
        .auth
        .as_ref()
        .and_then(|a| a.jwt.as_ref())
        .ok_or_else(|| Error::InternalServerError)?;

    let token = JWT::new(&jwt_cfg.secret)
        .generate_token(jwt_cfg.expiration, user.pid.clone(), Map::new())
        .map_err(|_| Error::InternalServerError)?;

    format::json(LoginRes {
        token,
        username: user.username,
        role: user.role,
    })
}

async fn me(
    auth: auth_ext::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let permissions = get_effective_menu_permissions(&ctx.db, &auth.user.role).await?;
    format::json(serde_json::json!({
        "pid": auth.user.pid,
        "username": auth.user.username,
        "full_name": auth.user.full_name,
        "phone": auth.user.phone,
        "role": auth.user.role,
        "active": auth.user.active,
        "permissions": permissions,
    }))
}

async fn change_credentials(
    auth: auth_ext::JWTWithUser<users::Model>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateAdminReq>,
) -> Result<Response> {
    if !hash::verify_password(&body.current_password, &auth.user.password_hash) {
        return unauthorized("Current password is incorrect");
    }

    let mut am: users::ActiveModel = auth.user.into_active_model();
    let new_user = body.new_username.trim().to_string();
    if new_user.is_empty() {
        return bad_request("Username cannot be empty");
    }
    am.username = Set(new_user.clone());
    if let Some(new_pass) = body.new_password.as_deref() {
        if !new_pass.is_empty() {
            am.password_hash = Set(hash::hash_password(new_pass)?);
        }
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;

    format::json(serde_json::json!({
        "username": updated.username,
        "role": updated.role,
    }))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/auth")
        .add("/login", post(login))
        .add("/me", get(me))
        .add("/credentials", post(change_credentials))
}
