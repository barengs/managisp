use axum::http::{HeaderMap, StatusCode};
use chrono::Utc;
use loco_rs::{auth::jwt::JWT, hash, prelude::*};
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, PaginatorTrait, QueryFilter, Set};
use serde::{Deserialize, Serialize};
use serde_json::Map;

use crate::{
    models::{ppp_secrets, routers, tenants, users},
    seed,
    services::{
        rbac_service::get_effective_menu_permissions_for_tenant,
        saas_service::{
            get_or_create_platform_settings, get_tenant_usage, parse_plan_modules, provision_tenant,
            resolve_tenant_from_host_or_code, validate_password_with_confirm, ProvisionTenantInput,
        },
    },
    tenant_ctx::TenantAuth,
};

#[derive(Deserialize)]
pub struct LoginReq {
    pub company_code: Option<String>,
    pub username: String,
    pub password: String,
}

#[derive(Deserialize)]
pub struct RegisterTenantReq {
    pub company_code: String,
    pub company_name: String,
    pub subdomain: Option<String>,
    pub owner_name: String,
    pub email: String,
    pub phone: String,
    pub address: Option<String>,
    pub username: String,
    pub password: String,
    pub confirm_password: Option<String>,
    pub plan_id: Option<i32>,
}

#[derive(Serialize)]
pub struct LoginRes {
    pub token: String,
    pub username: String,
    pub role: String,
    pub account_type: String,
    pub company_code: String,
    pub is_platform_admin: bool,
}

#[derive(Deserialize)]
pub struct UpdateAdminReq {
    pub current_password: String,
    pub new_username: String,
    pub new_password: Option<String>,
    pub confirm_password: Option<String>,
}

fn header_host(headers: &HeaderMap) -> Option<&str> {
    headers
        .get("x-forwarded-host")
        .or_else(|| headers.get(axum::http::header::HOST))
        .and_then(|v| v.to_str().ok())
}

async fn login(
    headers: HeaderMap,
    State(ctx): State<AppContext>,
    Json(body): Json<LoginReq>,
) -> Result<Response> {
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

    let explicit_code = body
        .company_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let (resolved_tenant, _) =
        resolve_tenant_from_host_or_code(&ctx.db, header_host(&headers), explicit_code).await?;

    let target_tenant: Option<tenants::Model> = if explicit_code.is_some() {
        if resolved_tenant.is_none() {
            return Ok((
                StatusCode::UNAUTHORIZED,
                axum::Json(serde_json::json!({ "error": "Kode perusahaan tidak terdaftar" })),
            )
                .into_response());
        }
        resolved_tenant
    } else {
        resolved_tenant
    };

    let uname = body.username.trim();
    let user_opt = if let Some(ref t) = target_tenant {
        users::Entity::find()
            .filter(users::Column::TenantId.eq(t.id))
            .filter(users::Column::Username.eq(uname))
            .one(&ctx.db)
            .await?
    } else {
        let candidates = users::Entity::find()
            .filter(users::Column::Username.eq(uname))
            .all(&ctx.db)
            .await?;
        if candidates.len() > 1 {
            return Ok((
                StatusCode::UNAUTHORIZED,
                axum::Json(serde_json::json!({
                    "error": "Username dimiliki oleh beberapa perusahaan. Masukkan Kode Perusahaan Anda."
                })),
            )
                .into_response());
        }
        candidates.into_iter().next()
    };

    let jwt_cfg = ctx
        .config
        .auth
        .as_ref()
        .and_then(|a| a.jwt.as_ref())
        .ok_or_else(|| Error::InternalServerError)?;

    if let Some(user) = user_opt {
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

        let tenant = tenants::Entity::find_by_id(user.tenant_id)
            .one(&ctx.db)
            .await?
            .ok_or(Error::BadRequest("Tenant tidak ditemukan".into()))?;

        let token = JWT::new(&jwt_cfg.secret)
            .generate_token(jwt_cfg.expiration, user.pid.clone(), Map::new())
            .map_err(|_| Error::InternalServerError)?;

        let ip_addr = crate::services::activity_log_service::extract_client_ip(&headers);
        crate::services::activity_log_service::record_activity(
            &ctx.db,
            user.tenant_id,
            Some(user.id),
            &user.username,
            &user.role,
            "AUTH",
            "auth",
            "login",
            "/api/auth/login",
            200,
            "Login berhasil ke sistem",
            ip_addr,
        )
        .await;

        return format::json(LoginRes {
            token,
            username: user.username,
            role: user.role,
            account_type: "admin".to_string(),
            company_code: tenant.company_code,
            is_platform_admin: user.is_platform_admin,
        });
    }

    // Fallback: authenticate PPPoE client on the same login page
    let secrets = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::Name.eq(uname))
        .filter(ppp_secrets::Column::SyncStatus.ne("pending_delete"))
        .all(&ctx.db)
        .await?;

    let mut matched_clients: Vec<(ppp_secrets::Model, routers::Model, tenants::Model)> = Vec::new();
    for s in secrets {
        let Some(r) = routers::Entity::find_by_id(s.router_id).one(&ctx.db).await? else {
            continue;
        };
        if let Some(ref t) = target_tenant {
            if r.tenant_id != t.id {
                continue;
            }
        }
        let Some(t) = tenants::Entity::find_by_id(r.tenant_id).one(&ctx.db).await? else {
            continue;
        };
        matched_clients.push((s, r, t));
    }

    if matched_clients.is_empty() {
        return invalid_login();
    }
    if matched_clients.len() > 1 {
        return Ok((
            StatusCode::UNAUTHORIZED,
            axum::Json(serde_json::json!({
                "error": "Username pelanggan dimiliki oleh beberapa perusahaan. Masukkan Kode Perusahaan Anda."
            })),
        )
            .into_response());
    }

    let (secret, router, tenant) = matched_clients.into_iter().next().unwrap();
    if secret.password.is_empty() || secret.password != body.password {
        return invalid_login();
    }

    let mut claims = Map::new();
    claims.insert("kind".to_string(), serde_json::json!("client"));
    claims.insert("secret_id".to_string(), serde_json::json!(secret.id));
    claims.insert("tenant_id".to_string(), serde_json::json!(tenant.id));
    claims.insert("router_id".to_string(), serde_json::json!(router.id));

    let token = JWT::new(&jwt_cfg.secret)
        .generate_token(jwt_cfg.expiration, format!("client:{}", secret.id), claims)
        .map_err(|_| Error::InternalServerError)?;

    let ip_addr = crate::services::activity_log_service::extract_client_ip(&headers);
    crate::services::activity_log_service::record_activity(
        &ctx.db,
        tenant.id,
        None,
        &secret.name,
        "client",
        "AUTH",
        "auth",
        "client_login",
        "/api/auth/login",
        200,
        "Login pelanggan PPPoE berhasil",
        ip_addr,
    )
    .await;

    format::json(LoginRes {
        token,
        username: secret.name,
        role: "client".to_string(),
        account_type: "client".to_string(),
        company_code: tenant.company_code,
        is_platform_admin: false,
    })
}

async fn register(
    State(ctx): State<AppContext>,
    Json(body): Json<RegisterTenantReq>,
) -> Result<Response> {
    let plat_cfg = get_or_create_platform_settings(&ctx.db).await?;
    if !plat_cfg.allow_self_register {
        return bad_request("Pendaftaran mandiri saat ini ditutup. Hubungi Administrator Platform.");
    }

    if let Err(Error::BadRequest(msg)) =
        validate_password_with_confirm(&body.password, body.confirm_password.as_deref())
    {
        return bad_request(msg);
    }

    let (tenant, user, _sub) = provision_tenant(
        &ctx.db,
        ProvisionTenantInput {
            company_code: body.company_code,
            company_name: body.company_name,
            subdomain: body.subdomain,
            custom_domain: None,
            owner_name: body.owner_name,
            email: body.email,
            phone: body.phone,
            address: body.address.unwrap_or_default(),
            admin_username: body.username,
            admin_password: body.password,
            plan_id: body.plan_id,
            initial_status: "trial".to_string(),
            period_days: None,
        },
    )
    .await?;

    let jwt_cfg = ctx
        .config
        .auth
        .as_ref()
        .and_then(|a| a.jwt.as_ref())
        .ok_or_else(|| Error::InternalServerError)?;

    let token = JWT::new(&jwt_cfg.secret)
        .generate_token(jwt_cfg.expiration, user.pid.clone(), Map::new())
        .map_err(|_| Error::InternalServerError)?;

    crate::services::activity_log_service::record_activity(
        &ctx.db,
        user.tenant_id,
        Some(user.id),
        &user.username,
        &user.role,
        "AUTH",
        "auth",
        "register",
        "/api/auth/register",
        200,
        "Registrasi tenant baru berhasil",
        None,
    )
    .await;

    format::json(LoginRes {
        token,
        username: user.username,
        role: user.role,
        account_type: "admin".to_string(),
        company_code: tenant.company_code,
        is_platform_admin: user.is_platform_admin,
    })
}

async fn me(auth: TenantAuth, State(ctx): State<AppContext>) -> Result<Response> {
    let permissions =
        get_effective_menu_permissions_for_tenant(&ctx.db, auth.tenant.id, &auth.user.role).await?;
    let usage = get_tenant_usage(&ctx.db, auth.tenant.id).await?;
    let plan_dto = auth.plan.as_ref().map(|p| {
        serde_json::json!({
            "id": p.id,
            "code": p.code,
            "name": p.name,
            "description": p.description,
            "price_monthly": p.price_monthly,
            "price_yearly": p.price_yearly,
            "max_routers": p.max_routers,
            "max_ppp_secrets": p.max_ppp_secrets,
            "max_olts": p.max_olts,
            "max_staff_users": p.max_staff_users,
            "enabled_modules": parse_plan_modules(&p.enabled_modules),
        })
    });

    format::json(serde_json::json!({
        "pid": auth.user.pid,
        "username": auth.user.username,
        "full_name": auth.user.full_name,
        "phone": auth.user.phone,
        "role": auth.user.role,
        "active": auth.user.active,
        "is_platform_admin": auth.user.is_platform_admin,
        "is_suspended": auth.is_suspended(),
        "tenant": auth.tenant,
        "subscription": auth.subscription,
        "plan": plan_dto,
        "enabled_modules": auth.enabled_modules,
        "usage": usage,
        "permissions": permissions,
    }))
}

async fn change_credentials(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateAdminReq>,
) -> Result<Response> {
    if !hash::verify_password(&body.current_password, &auth.user.password_hash) {
        return unauthorized("Current password is incorrect");
    }

    let tid = auth.user.tenant_id;
    let uid = auth.user.id;
    let new_user = body.new_username.trim().to_string();
    if new_user.is_empty() {
        return bad_request("Username cannot be empty");
    }
    let dup = users::Entity::find()
        .filter(users::Column::TenantId.eq(tid))
        .filter(users::Column::Username.eq(&new_user))
        .filter(users::Column::Id.ne(uid))
        .one(&ctx.db)
        .await?;
    if dup.is_some() {
        return bad_request("Username sudah digunakan di perusahaan ini");
    }

    let mut am: users::ActiveModel = auth.user.into_active_model();
    am.username = Set(new_user.clone());
    match body.new_password.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(_) => {
            let new_pass = body.new_password.as_deref().unwrap_or_default();
            if let Err(Error::BadRequest(msg)) =
                validate_password_with_confirm(new_pass, body.confirm_password.as_deref())
            {
                return bad_request(msg);
            }
            am.password_hash = Set(hash::hash_password(new_pass)?);
        }
        None => {
            if body
                .confirm_password
                .as_deref()
                .is_some_and(|c| !c.trim().is_empty())
            {
                return bad_request("Password baru harus diisi jika konfirmasi password diisi");
            }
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
        .add("/register", post(register))
        .add("/me", get(me))
        .add("/credentials", post(change_credentials))
}
