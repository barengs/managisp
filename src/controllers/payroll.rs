use axum::extract::{Path, Query};
use loco_rs::prelude::*;
use serde::Deserialize;

use crate::{
    services::{
        finance_service::today_wib,
        payroll_service::{
            approve_payroll, approve_payroll_batch, create_employee, delete_employee,
            generate_payroll, get_my_payroll_slips, get_payroll_overview,
            import_users_as_employees, list_employees, list_linkable_users, pay_payroll,
            pay_payroll_batch, toggle_employee_status, update_employee, update_payroll_draft,
            void_payroll, CreateEmployeeInput, UpdateEmployeeInput,
        },
    },
    tenant_ctx::TenantAuth,
};

#[derive(Deserialize)]
pub struct EmployeeQuery {
    pub status: Option<String>,
    pub search: Option<String>,
}

#[derive(Deserialize)]
pub struct CreateEmployeePayload {
    pub user_id: Option<i32>,
    pub employee_code: String,
    pub full_name: String,
    pub position: Option<String>,
    pub department: Option<String>,
    pub phone: Option<String>,
    pub bank_name: Option<String>,
    pub bank_account_number: Option<String>,
    pub bank_account_holder: Option<String>,
    pub employment_status: Option<String>,
    pub join_date: Option<String>,
    pub base_salary: Option<i64>,
    pub transport_allowance: Option<i64>,
    pub meal_allowance: Option<i64>,
    pub position_allowance: Option<i64>,
    pub default_deduction: Option<i64>,
    pub payment_account_id: Option<i32>,
    pub notes: Option<String>,
}

#[derive(Deserialize)]
pub struct UpdateEmployeePayload {
    pub user_id: Option<Option<i32>>,
    pub employee_code: Option<String>,
    pub full_name: Option<String>,
    pub position: Option<String>,
    pub department: Option<Option<String>>,
    pub phone: Option<String>,
    pub bank_name: Option<String>,
    pub bank_account_number: Option<String>,
    pub bank_account_holder: Option<String>,
    pub employment_status: Option<String>,
    pub join_date: Option<String>,
    pub base_salary: Option<i64>,
    pub transport_allowance: Option<i64>,
    pub meal_allowance: Option<i64>,
    pub position_allowance: Option<i64>,
    pub default_deduction: Option<i64>,
    pub payment_account_id: Option<Option<i32>>,
    pub notes: Option<String>,
}

#[derive(Deserialize)]
pub struct PeriodQuery {
    pub period_ym: Option<String>,
}

#[derive(Deserialize)]
pub struct GeneratePayrollPayload {
    pub period_ym: String,
}

#[derive(Deserialize)]
pub struct UpdatePayrollDraftPayload {
    pub overtime_bonus: Option<i64>,
    pub deductions_total: Option<i64>,
    pub notes: Option<String>,
}

#[derive(Deserialize)]
pub struct BatchApprovePayrollPayload {
    pub period_ym: String,
}

#[derive(Deserialize)]
pub struct PayPayrollPayload {
    pub payment_account_id: Option<i32>,
    pub payment_date: Option<String>,
    pub paid_date: Option<String>, // backward-compat alias
}

#[derive(Deserialize)]
pub struct BatchPayPayrollPayload {
    pub period_ym: String,
    pub payment_account_id: Option<i32>,
    pub payment_date: Option<String>,
    pub paid_date: Option<String>, // backward-compat alias
}

#[derive(Deserialize)]
pub struct VoidPayrollPayload {
    pub reason: Option<String>,
}

#[derive(Deserialize)]
pub struct ImportUsersPayload {
    pub user_ids: Vec<i32>,
    pub default_position: Option<String>,
    pub default_base_salary: Option<i64>,
}

async fn list_employees_handler(
    auth: TenantAuth,
    Query(q): Query<EmployeeQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let rows = list_employees(
        &ctx.db,
        auth.tenant_id(),
        q.status.as_deref(),
        q.search.as_deref(),
    )
    .await?;
    format::json(rows)
}

async fn create_employee_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<CreateEmployeePayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let created = create_employee(
        &ctx.db,
        auth.tenant_id(),
        CreateEmployeeInput {
            user_id: body.user_id,
            employee_code: body.employee_code,
            full_name: body.full_name,
            position: body.position.unwrap_or_else(|| "Teknisi".into()),
            department: body.department,
            phone: body.phone.unwrap_or_default(),
            bank_name: body.bank_name.unwrap_or_default(),
            bank_account_number: body.bank_account_number.unwrap_or_default(),
            bank_account_holder: body.bank_account_holder.unwrap_or_default(),
            employment_status: body.employment_status.unwrap_or_else(|| "active".into()),
            join_date: body.join_date.unwrap_or_default(),
            base_salary: body.base_salary.unwrap_or(0),
            transport_allowance: body.transport_allowance.unwrap_or(0),
            meal_allowance: body.meal_allowance.unwrap_or(0),
            position_allowance: body.position_allowance.unwrap_or(0),
            default_deduction: body.default_deduction.unwrap_or(0),
            payment_account_id: body.payment_account_id,
            notes: body.notes.unwrap_or_default(),
        },
    )
    .await?;
    format::json(created)
}

async fn update_employee_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateEmployeePayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let updated = update_employee(
        &ctx.db,
        auth.tenant_id(),
        id,
        UpdateEmployeeInput {
            user_id: body.user_id,
            employee_code: body.employee_code,
            full_name: body.full_name,
            position: body.position,
            department: body.department,
            phone: body.phone,
            bank_name: body.bank_name,
            bank_account_number: body.bank_account_number,
            bank_account_holder: body.bank_account_holder,
            employment_status: body.employment_status,
            join_date: body.join_date,
            base_salary: body.base_salary,
            transport_allowance: body.transport_allowance,
            meal_allowance: body.meal_allowance,
            position_allowance: body.position_allowance,
            default_deduction: body.default_deduction,
            payment_account_id: body.payment_account_id,
            notes: body.notes,
        },
    )
    .await?;
    format::json(updated)
}

async fn toggle_employee_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let updated = toggle_employee_status(&ctx.db, auth.tenant_id(), id).await?;
    format::json(updated)
}

async fn delete_employee_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    delete_employee(&ctx.db, auth.tenant_id(), id).await?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn list_payroll_records_handler(
    auth: TenantAuth,
    Query(q): Query<PeriodQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let pk = q
        .period_ym
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| today_wib().format("%Y-%m").to_string());
    let ov = get_payroll_overview(&ctx.db, auth.tenant_id(), &pk).await?;
    format::json(ov)
}

async fn generate_payroll_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<GeneratePayrollPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let rep = generate_payroll(&ctx.db, auth.tenant_id(), &body.period_ym).await?;
    format::json(rep)
}

async fn update_payroll_draft_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdatePayrollDraftPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let updated = update_payroll_draft(
        &ctx.db,
        auth.tenant_id(),
        id,
        body.overtime_bonus,
        body.deductions_total,
        body.notes,
    )
    .await?;
    format::json(updated)
}

async fn approve_payroll_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let res = approve_payroll(&ctx.db, auth.tenant_id(), id, &auth.user.username).await?;
    format::json(res)
}

async fn approve_payroll_batch_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<BatchApprovePayrollPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let res =
        approve_payroll_batch(&ctx.db, auth.tenant_id(), &body.period_ym, &auth.user.username)
            .await?;
    format::json(res)
}

async fn pay_payroll_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<PayPayrollPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let res = pay_payroll(
        &ctx.db,
        auth.tenant_id(),
        id,
        body.payment_account_id,
        body.payment_date.or(body.paid_date),
        &auth.user.username,
    )
    .await?;
    format::json(res)
}

async fn pay_payroll_batch_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<BatchPayPayrollPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let res = pay_payroll_batch(
        &ctx.db,
        auth.tenant_id(),
        &body.period_ym,
        body.payment_account_id,
        body.payment_date.or(body.paid_date),
        &auth.user.username,
    )
    .await?;
    format::json(res)
}

async fn void_payroll_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<VoidPayrollPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let reason = body.reason.unwrap_or_else(|| "Koreksi admin".into());
    let updated = void_payroll(&ctx.db, auth.tenant_id(), id, &auth.user.username, &reason).await?;
    format::json(updated)
}

async fn list_linkable_users_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let rows = list_linkable_users(&ctx.db, auth.tenant_id()).await?;
    format::json(rows)
}

async fn import_users_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<ImportUsersPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let res = import_users_as_employees(
        &ctx.db,
        auth.tenant_id(),
        body.user_ids,
        body.default_position,
        body.default_base_salary,
    )
    .await?;
    format::json(res)
}

async fn my_slips_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    // Any logged-in employee can view ONLY their own paid slips (strictly scoped by tenant_id & user.id)
    auth.require_active()?;
    let rows = get_my_payroll_slips(&ctx.db, auth.tenant_id(), auth.user.id).await?;
    format::json(rows)
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api")
        .add("/payroll/employees", get(list_employees_handler).post(create_employee_handler))
        .add("/payroll/employees/import-users", post(import_users_handler))
        .add("/payroll/employees/{id}", put(update_employee_handler).delete(delete_employee_handler))
        .add("/payroll/employees/{id}/toggle", post(toggle_employee_handler))
        .add("/payroll/linkable-users", get(list_linkable_users_handler))
        .add("/payroll/my-slips", get(my_slips_handler))
        .add("/payroll/records", get(list_payroll_records_handler))
        .add("/payroll/generate", post(generate_payroll_handler))
        .add("/payroll/records/{id}", put(update_payroll_draft_handler))
        .add("/payroll/records/{id}/approve", post(approve_payroll_handler))
        .add("/payroll/approve-batch", post(approve_payroll_batch_handler))
        .add("/payroll/records/{id}/pay", post(pay_payroll_handler))
        .add("/payroll/pay-batch", post(pay_payroll_batch_handler))
        .add("/payroll/records/{id}/void", post(void_payroll_handler))
}
