use axum::extract::Path;
use loco_rs::prelude::*;
use serde::Deserialize;

use crate::{
    services::printer_service::{
        create_printer, delete_printer, list_printers, print_receipt_tcp, print_test_tcp,
        set_default_printer, sync_all_printers, sync_single_printer, update_printer,
        BrowserPrinterSyncReport, EscPosReceiptData, UpsertPrinterInput,
    },
    tenant_ctx::TenantAuth,
};

#[derive(Deserialize)]
pub struct SyncAllPayload {
    pub browser_reports: Option<Vec<BrowserPrinterSyncReport>>,
}

#[derive(Deserialize)]
pub struct PrintReceiptPayload {
    pub payment_id: Option<i32>,
    pub receipt: Option<EscPosReceiptData>,
}

async fn list_printers_handler(auth: TenantAuth, State(ctx): State<AppContext>) -> Result<Response> {
    auth.require_active()?;
    let rows = list_printers(&ctx.db, auth.tenant_id()).await?;
    format::json(rows)
}

async fn create_printer_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<UpsertPrinterInput>,
) -> Result<Response> {
    auth.require_active()?;
    let created = create_printer(&ctx.db, auth.tenant_id(), body).await?;
    format::json(created)
}

async fn update_printer_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpsertPrinterInput>,
) -> Result<Response> {
    auth.require_active()?;
    let updated = update_printer(&ctx.db, auth.tenant_id(), id, body).await?;
    format::json(updated)
}

async fn delete_printer_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    delete_printer(&ctx.db, auth.tenant_id(), id).await?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn set_default_printer_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let updated = set_default_printer(&ctx.db, auth.tenant_id(), id).await?;
    format::json(updated)
}

async fn sync_printer_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    body: axum::body::Bytes,
) -> Result<Response> {
    auth.require_active()?;
    let report: Option<BrowserPrinterSyncReport> = if body.is_empty() {
        None
    } else {
        serde_json::from_slice(&body).ok()
    };
    let updated = sync_single_printer(&ctx.db, auth.tenant_id(), id, report).await?;
    format::json(updated)
}

async fn sync_all_printers_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    body: axum::body::Bytes,
) -> Result<Response> {
    auth.require_active()?;
    let reports: Vec<BrowserPrinterSyncReport> = if body.is_empty() {
        Vec::new()
    } else {
        serde_json::from_slice::<SyncAllPayload>(&body)
            .ok()
            .and_then(|p| p.browser_reports)
            .unwrap_or_default()
    };
    let rows = sync_all_printers(&ctx.db, auth.tenant_id(), reports).await?;
    format::json(rows)
}

async fn print_test_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let res = print_test_tcp(&ctx.db, auth.tenant_id(), id).await?;
    format::json(res)
}

async fn print_receipt_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<PrintReceiptPayload>,
) -> Result<Response> {
    auth.require_active()?;
    let res = print_receipt_tcp(
        &ctx.db,
        auth.tenant_id(),
        id,
        body.payment_id,
        body.receipt,
    )
    .await?;
    format::json(res)
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api")
        .add("/printers", get(list_printers_handler).post(create_printer_handler))
        .add("/printers/sync-all", post(sync_all_printers_handler))
        .add("/printers/{id}", put(update_printer_handler).delete(delete_printer_handler))
        .add("/printers/{id}/set-default", post(set_default_printer_handler))
        .add("/printers/{id}/sync", post(sync_printer_handler))
        .add("/printers/{id}/print-test", post(print_test_handler))
        .add("/printers/{id}/print-receipt", post(print_receipt_handler))
}
