use async_trait::async_trait;
use axum::{Extension, Router as AxumRouter};
use loco_rs::{
    app::{AppContext, Hooks, Initializer},
    bgworker::Queue,
    boot::{create_app, BootResult, StartMode},
    config::Config,
    controller::AppRoutes,
    environment::Environment,
    task::Tasks,
    Result,
};
use migration::Migrator;
use std::path::Path;

use crate::{
    controllers, seed,
    services::{
        activity_log_service::{activity_log_middleware, ActivityLogConfig},
        finance_service::spawn_auto_invoice_loop, isolir_service::spawn_auto_isolir_loop,
        noc_monitor_service::spawn_noc_monitor_loop,
        recurring_service::spawn_auto_recurring_expense_loop,
        saas_service::spawn_saas_subscription_loop, sync_service::spawn_auto_sync_loop,
        telemetry::TelemetryHub,
    },
};

pub struct App;

#[async_trait]
impl Hooks for App {
    fn app_name() -> &'static str {
        env!("CARGO_CRATE_NAME")
    }

    fn app_version() -> String {
        env!("CARGO_PKG_VERSION").to_string()
    }

    async fn boot(
        mode: StartMode,
        environment: &Environment,
        config: Config,
    ) -> Result<BootResult> {
        create_app::<Self, Migrator>(mode, environment, config).await
    }

    async fn initializers(_ctx: &AppContext) -> Result<Vec<Box<dyn Initializer>>> {
        Ok(vec![])
    }

    fn routes(_ctx: &AppContext) -> AppRoutes {
        AppRoutes::with_default_routes()
            .add_route(controllers::auth::routes())
            .add_route(controllers::routers::routes())
            .add_route(controllers::settings::routes())
            .add_route(controllers::hotspot::routes())
            .add_route(controllers::quick_print::routes())
            .add_route(controllers::network_system::routes())
            .add_route(controllers::reports::routes())
            .add_route(controllers::finance::routes())
            .add_route(controllers::payroll::routes())
            .add_route(controllers::printers::routes())
            .add_route(controllers::registrations::routes())
            .add_route(controllers::olt::routes())
            .add_route(controllers::vlan::routes())
            .add_route(controllers::noc::routes())
            .add_route(controllers::rbac::routes())
            .add_route(controllers::notification::routes())
            .add_route(controllers::saas::routes())
            .add_route(controllers::activity_logs::routes())
            .add_route(controllers::customer_portal::routes())
            .add_route(controllers::ws::routes())
    }

    async fn after_routes(router: AxumRouter, ctx: &AppContext) -> Result<AxumRouter> {
        let hub = TelemetryHub::new();
        let jwt_secret = ctx
            .config
            .auth
            .as_ref()
            .and_then(|a| a.jwt.as_ref())
            .map(|j| j.secret.clone())
            .unwrap_or_default();
        let act_cfg = ActivityLogConfig {
            db: ctx.db.clone(),
            jwt_secret,
        };
        Ok(router
            .layer(axum::middleware::from_fn(activity_log_middleware))
            .layer(Extension(act_cfg))
            .layer(Extension(hub)))
    }

    async fn before_run(ctx: &AppContext) -> Result<()> {
        seed::ensure_initial_data(&ctx.db).await?;
        spawn_auto_sync_loop(ctx.db.clone());
        spawn_auto_isolir_loop(ctx.db.clone());
        spawn_auto_invoice_loop(ctx.db.clone());
        spawn_auto_recurring_expense_loop(ctx.db.clone());
        spawn_saas_subscription_loop(ctx.db.clone());
        spawn_noc_monitor_loop(ctx.db.clone());
        Ok(())
    }

    async fn connect_workers(_ctx: &AppContext, _queue: &Queue) -> Result<()> {
        Ok(())
    }

    fn register_tasks(_tasks: &mut Tasks) {}

    async fn truncate(_ctx: &AppContext) -> Result<()> {
        Ok(())
    }

    async fn seed(_ctx: &AppContext, _base: &Path) -> Result<()> {
        Ok(())
    }
}
