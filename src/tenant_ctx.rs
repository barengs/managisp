use axum::{
    extract::FromRequestParts,
    http::{request::Parts, StatusCode},
    Json,
};
use loco_rs::{
    app::AppContext,
    auth::jwt::JWT,
    controller::extractor::auth as auth_ext,
    Error, Result,
};
use sea_orm::{ColumnTrait, DatabaseConnection, EntityTrait, QueryFilter};

use crate::{
    models::{ppp_secrets, routers, subscription_plans, tenant_subscriptions, tenants, users},
    services::saas_service::{
        check_quota_for_resource, get_tenant_active_subscription, parse_plan_modules,
    },
};

#[derive(Clone, Debug)]
pub struct TenantAuth {
    pub user: users::Model,
    pub tenant: tenants::Model,
    pub subscription: Option<tenant_subscriptions::Model>,
    pub plan: Option<subscription_plans::Model>,
    pub enabled_modules: Vec<String>,
}

pub type AuthRejection = (StatusCode, Json<serde_json::Value>);

fn err_json(status: StatusCode, code: &str, msg: &str) -> AuthRejection {
    (
        status,
        Json(serde_json::json!({
            "error": msg,
            "code": code,
        })),
    )
}

impl FromRequestParts<AppContext> for TenantAuth {
    type Rejection = AuthRejection;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppContext,
    ) -> std::result::Result<Self, Self::Rejection> {
        let jwt = auth_ext::JWTWithUser::<users::Model>::from_request_parts(parts, state)
            .await
            .map_err(|_| {
                err_json(
                    StatusCode::UNAUTHORIZED,
                    "UNAUTHORIZED",
                    "Sesi login tidak valid atau telah berakhir.",
                )
            })?;

        if !jwt.user.active {
            return Err(err_json(
                StatusCode::FORBIDDEN,
                "USER_INACTIVE",
                "Akun pengguna sedang dinonaktifkan.",
            ));
        }

        let tenant = tenants::Entity::find_by_id(jwt.user.tenant_id)
            .one(&state.db)
            .await
            .map_err(|_| err_json(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", "Database error"))?
            .ok_or_else(|| {
                err_json(
                    StatusCode::FORBIDDEN,
                    "TENANT_NOT_FOUND",
                    "Data perusahaan (tenant) tidak ditemukan.",
                )
            })?;

        let (subscription, plan) = get_tenant_active_subscription(&state.db, tenant.id)
            .await
            .map_err(|_| err_json(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", "Database error"))?;

        let enabled_modules = plan
            .as_ref()
            .map(|p| parse_plan_modules(&p.enabled_modules))
            .unwrap_or_default();

        Ok(Self {
            user: jwt.user,
            tenant,
            subscription,
            plan,
            enabled_modules,
        })
    }
}

impl TenantAuth {
    pub fn tenant_id(&self) -> i32 {
        self.tenant.id
    }

    pub fn is_platform_admin(&self) -> bool {
        self.user.is_platform_admin
    }

    pub fn is_suspended(&self) -> bool {
        if self.user.is_platform_admin && self.tenant.id == 1 {
            return false;
        }
        self.tenant.status == "suspended"
            || self
                .subscription
                .as_ref()
                .is_some_and(|s| s.status == "suspended" || s.status == "cancelled")
    }

    pub fn require_active(&self) -> Result<()> {
        if self.is_suspended() {
            return Err(Error::BadRequest(
                "Langganan perusahaan sedang ditangguhkan (Suspended). Silakan lakukan perpanjangan di menu Langganan & Paket."
                    .into(),
            ));
        }
        Ok(())
    }

    pub fn has_module(&self, module_code: &str) -> bool {
        if self.user.is_platform_admin && self.tenant.id == 1 {
            return true;
        }
        self.enabled_modules.iter().any(|m| m == module_code)
    }

    pub fn require_module(&self, module_code: &str) -> Result<()> {
        self.require_active()?;
        if !self.has_module(module_code) {
            return Err(Error::BadRequest(format!(
                "Modul '{module_code}' tidak termasuk dalam paket langganan Anda saat ini. Silakan upgrade paket."
            )));
        }
        Ok(())
    }

    pub async fn check_quota(&self, db: &DatabaseConnection, resource: &str) -> Result<()> {
        self.require_active()?;
        if self.user.is_platform_admin && self.tenant.id == 1 {
            return Ok(());
        }
        check_quota_for_resource(db, self.tenant.id, self.plan.as_ref(), resource).await
    }

    pub async fn find_router(
        &self,
        db: &DatabaseConnection,
        router_id: i32,
    ) -> Result<routers::Model> {
        routers::Entity::find_by_id(router_id)
            .filter(routers::Column::TenantId.eq(self.tenant.id))
            .one(db)
            .await?
            .ok_or(Error::NotFound)
    }
}

#[derive(Clone, Debug)]
pub struct PlatformAdminAuth(pub TenantAuth);

impl FromRequestParts<AppContext> for PlatformAdminAuth {
    type Rejection = AuthRejection;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppContext,
    ) -> std::result::Result<Self, Self::Rejection> {
        let ta = TenantAuth::from_request_parts(parts, state).await?;
        if !ta.user.is_platform_admin {
            return Err(err_json(
                StatusCode::FORBIDDEN,
                "PLATFORM_ADMIN_ONLY",
                "Hanya Super Admin Platform yang dapat mengakses resource ini.",
            ));
        }
        Ok(Self(ta))
    }
}

#[derive(Clone, Debug)]
pub struct ClientAuth {
    pub secret: ppp_secrets::Model,
    pub router: routers::Model,
    pub tenant: tenants::Model,
}

impl FromRequestParts<AppContext> for ClientAuth {
    type Rejection = AuthRejection;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppContext,
    ) -> std::result::Result<Self, Self::Rejection> {
        let auth_header = parts
            .headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.strip_prefix("Bearer "))
            .map(str::trim)
            .ok_or_else(|| {
                err_json(
                    StatusCode::UNAUTHORIZED,
                    "UNAUTHORIZED",
                    "Token login pelanggan tidak ditemukan.",
                )
            })?;

        let jwt_cfg = state
            .config
            .auth
            .as_ref()
            .and_then(|a| a.jwt.as_ref())
            .ok_or_else(|| err_json(StatusCode::INTERNAL_SERVER_ERROR, "AUTH_CONFIG", "Konfigurasi auth tidak valid"))?;

        let token_data = JWT::new(&jwt_cfg.secret)
            .validate(auth_header)
            .map_err(|_| {
                err_json(
                    StatusCode::UNAUTHORIZED,
                    "UNAUTHORIZED",
                    "Sesi login pelanggan tidak valid atau telah berakhir.",
                )
            })?;

        let secret_id: i32 = token_data
            .claims
            .pid
            .strip_prefix("client:")
            .and_then(|s| s.parse::<i32>().ok())
            .ok_or_else(|| {
                err_json(
                    StatusCode::FORBIDDEN,
                    "CLIENT_ONLY",
                    "Halaman ini khusus untuk akun pelanggan PPPoE.",
                )
            })?;

        let secret = ppp_secrets::Entity::find_by_id(secret_id)
            .filter(ppp_secrets::Column::SyncStatus.ne("pending_delete"))
            .one(&state.db)
            .await
            .map_err(|_| err_json(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", "Database error"))?
            .ok_or_else(|| {
                err_json(
                    StatusCode::UNAUTHORIZED,
                    "CLIENT_NOT_FOUND",
                    "Data pelanggan tidak ditemukan atau sudah dihapus.",
                )
            })?;

        let router = routers::Entity::find_by_id(secret.router_id)
            .one(&state.db)
            .await
            .map_err(|_| err_json(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", "Database error"))?
            .ok_or_else(|| {
                err_json(StatusCode::FORBIDDEN, "ROUTER_NOT_FOUND", "Data router pelanggan tidak ditemukan.")
            })?;

        let tenant = tenants::Entity::find_by_id(router.tenant_id)
            .one(&state.db)
            .await
            .map_err(|_| err_json(StatusCode::INTERNAL_SERVER_ERROR, "DB_ERROR", "Database error"))?
            .ok_or_else(|| {
                err_json(StatusCode::FORBIDDEN, "TENANT_NOT_FOUND", "Data perusahaan tidak ditemukan.")
            })?;

        Ok(Self {
            secret,
            router,
            tenant,
        })
    }
}
