use axum::{extract::Multipart, http::StatusCode};
use chrono::Utc;
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, PaginatorTrait, QueryFilter,
    QueryOrder, Set,
};
use serde::Deserialize;
use std::{collections::HashMap, path::PathBuf};
use uuid::Uuid;

use crate::{
    models::{
        accounting_periods, customer_invoices, customer_payments, finance_accounts,
        journal_entries, journal_lines, ppp_profiles, ppp_secrets, transaction_types,
    },
    services::discount_service::{
        create_customer_discount, delete_customer_discount, list_customer_discounts,
        resolve_active_customer_discount, toggle_customer_discount, update_customer_discount,
        CreateCustomerDiscountInput, DiscountListFilter, UpdateCustomerDiscountInput,
    },
    services::finance_service::{
        create_single_invoice_for_customer, ensure_default_coa_for_tenant,
        ensure_default_transaction_types_for_tenant, generate_invoices_for_router,
        get_balance_sheet, get_cash_flow_statement, get_cash_summary,
        get_customer_billing_overview, get_financial_statistics, get_general_ledger,
        get_general_ledger_detail, get_profit_and_loss, get_trial_balance, post_journal,
        post_journal_by_code, record_customer_payment, sync_hotspot_sales_to_ledger, today_wib,
        update_manual_journal, void_invoice, void_journal, JournalLineInput, PostJournalRequest,
        RecordPaymentInput, UpdateManualJournalInput,
    },
    services::recurring_service::{
        create_recurring_expense, delete_recurring_expense, get_recurring_overview,
        post_recurring_expense_for_period, skip_recurring_expense_for_period,
        unskip_recurring_expense_for_period, update_recurring_expense,
        CreateRecurringExpenseInput, UpdateRecurringExpenseInput,
    },
    services::registration_fee_service::{
        get_or_create_registration_fee_settings, record_registration_fee_for_secret,
        update_registration_fee_settings, RecordRegistrationFeeInput,
        UpdateRegistrationFeeSettingsInput,
    },
    tenant_ctx::TenantAuth,
};

fn bad_request(msg: impl Into<String>) -> Result<Response> {
    Ok((
        StatusCode::BAD_REQUEST,
        axum::Json(serde_json::json!({ "error": msg.into() })),
    )
        .into_response())
}

#[derive(Deserialize)]
pub struct CreateAccountPayload {
    pub parent_id: Option<i32>,
    pub code: String,
    pub name: String,
    pub account_type: String,
    pub is_header: Option<bool>,
    pub is_cash_bank: Option<bool>,
    pub active: Option<bool>,
}

#[derive(Deserialize)]
pub struct TransactionTypePayload {
    pub code: String,
    pub name: String,
    pub category: String, // "income" | "expense" | "transfer" | "adjustment"
    pub debit_account_id: i32,
    pub credit_account_id: i32,
    pub description_template: Option<String>,
    pub active: Option<bool>,
}

#[derive(Deserialize)]
pub struct JournalLinePayload {
    pub account_id: i32,
    pub debit: i64,
    pub credit: i64,
    pub memo: Option<String>,
}

#[derive(Deserialize)]
pub struct CreateJournalPayload {
    pub router_id: Option<i32>,
    pub entry_date: String,
    pub description: Option<String>,
    pub mode: Option<String>, // "by_code" | "manual_income" | "manual_expense" | "cash_transfer" | "custom"
    pub transaction_code: Option<String>,
    pub cash_account_id: Option<i32>,
    pub target_account_id: Option<i32>,
    pub amount: Option<i64>,
    pub attachment_filename: Option<String>,
    pub lines: Option<Vec<JournalLinePayload>>,
}

#[derive(Deserialize)]
pub struct VoidPayload {
    pub reason: Option<String>,
}

#[derive(Deserialize)]
pub struct ReportFilterQuery {
    pub router_id: Option<i32>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub as_of_date: Option<String>,
    pub account_id: Option<i32>,
    pub period_key: Option<String>,
    pub source_type: Option<String>,
    pub status: Option<String>,
    pub search: Option<String>,
    pub months: Option<i32>,
}

#[derive(Deserialize)]
pub struct RecurringCreatePayload {
    pub router_id: Option<i32>,
    pub name: String,
    pub pattern: String,
    pub expense_account_id: i32,
    pub payment_account_id: i32,
    pub prepaid_account_id: Option<i32>,
    pub default_amount: Option<i64>,
    pub total_amount: Option<i64>,
    pub total_months: Option<i32>,
    pub post_initial_payment: Option<bool>,
    pub initial_entry_date: Option<String>,
    pub due_day: Option<i32>,
    pub start_period: String,
    pub end_period: Option<String>,
    pub execution_mode: Option<String>,
    pub notes: Option<String>,
}

#[derive(Deserialize)]
pub struct RecurringUpdatePayload {
    pub router_id: Option<Option<i32>>,
    pub name: Option<String>,
    pub expense_account_id: Option<i32>,
    pub payment_account_id: Option<i32>,
    pub default_amount: Option<i64>,
    pub due_day: Option<i32>,
    pub end_period: Option<Option<String>>,
    pub execution_mode: Option<String>,
    pub notes: Option<String>,
    pub active: Option<bool>,
}

#[derive(Deserialize)]
pub struct RecurringExecutePayload {
    pub period_key: String,
    pub amount: Option<i64>,
    pub entry_date: Option<String>,
    pub notes: Option<String>,
}

#[derive(Deserialize)]
pub struct CustomerDiscountQuery {
    pub router_id: Option<i32>,
    pub ppp_secret_id: Option<i32>,
    pub status: Option<String>,
    pub period_key: Option<String>,
    pub search: Option<String>,
    pub gross_amount: Option<i64>,
}

#[derive(Deserialize)]
pub struct CreateCustomerDiscountPayload {
    pub ppp_secret_id: i32,
    pub name: String,
    pub discount_type: String,
    pub discount_value: i64,
    pub max_discount_amount: Option<i64>,
    pub start_period: String,
    pub end_period: Option<String>,
    pub max_cycles: Option<i32>,
    pub is_active: Option<bool>,
    pub notes: Option<String>,
}

#[derive(Deserialize)]
pub struct UpdateCustomerDiscountPayload {
    pub name: Option<String>,
    pub discount_type: Option<String>,
    pub discount_value: Option<i64>,
    pub max_discount_amount: Option<Option<i64>>,
    pub start_period: Option<String>,
    pub end_period: Option<Option<String>>,
    pub max_cycles: Option<Option<i32>>,
    pub is_active: Option<bool>,
    pub notes: Option<String>,
}

#[derive(Deserialize)]
pub struct RegistrationFeeSettingsPayload {
    pub is_enabled: bool,
    pub default_fee: i64,
    pub discount_type: String,
    pub discount_value: i64,
    pub max_discount_amount: Option<i64>,
    pub promo_name: Option<String>,
    pub promo_start_date: Option<String>,
    pub promo_end_date: Option<String>,
    pub revenue_account_code: Option<String>,
    pub default_payment_account_id: Option<i32>,
    pub pppoe_auto_username_enabled: Option<bool>,
    pub pppoe_username_seq_digits: Option<i32>,
    pub pppoe_username_next_seq: Option<i32>,
    pub pppoe_username_name_space_mode: Option<String>,
    pub notes: Option<String>,
}

#[derive(Deserialize)]
pub struct ManualRegistrationFeePayload {
    pub ppp_secret_id: i32,
    pub fee_amount: Option<i64>,
    pub discount_type: Option<String>,
    pub discount_value: Option<i64>,
    pub max_discount_amount: Option<i64>,
    pub discount_reason: Option<String>,
    pub payment_mode: Option<String>,
    pub payment_account_id: Option<i32>,
    pub entry_date: Option<String>,
    pub notes: Option<String>,
}

#[derive(Deserialize)]
pub struct UpdateJournalPayload {
    pub entry_date: Option<String>,
    pub description: Option<String>,
    pub mode: Option<String>,
    pub transaction_code: Option<String>,
    pub cash_account_id: Option<i32>,
    pub target_account_id: Option<i32>,
    pub amount: Option<i64>,
    pub attachment_filename: Option<Option<String>>,
    pub lines: Option<Vec<JournalLinePayload>>,
}

#[derive(Deserialize)]
pub struct GenerateInvoicesPayload {
    pub period_key: Option<String>,
    pub default_amount: Option<i64>,
}

#[derive(Deserialize)]
pub struct CreateSingleInvoicePayload {
    pub ppp_secret_id: i32,
    pub period_key: Option<String>,
    pub due_date: Option<String>,
    pub amount: Option<i64>,
    pub discount_amount: Option<i64>,
    pub notes: Option<String>,
}

#[derive(Deserialize)]
pub struct RecordPaymentPayload {
    pub ppp_secret_id: i32,
    pub invoice_id: Option<i32>,
    pub amount: i64,
    pub discount_amount: Option<i64>,
    pub use_credit_balance: Option<bool>,
    pub payment_method: Option<String>,
    pub cash_account_id: Option<i32>,
    pub months: Option<i32>,
    pub notes: Option<String>,
    pub attachment_filename: Option<String>,
}

#[derive(Deserialize)]
pub struct ToggleFreePayload {
    pub is_free: bool,
}

#[derive(Deserialize)]
pub struct SyncHotspotFinancePayload {
    pub cash_account_id: Option<i32>,
}

#[derive(Deserialize)]
pub struct UpdateTariffPayload {
    pub monthly_price: Option<i64>,
}

async fn list_accounts(auth: TenantAuth, State(ctx): State<AppContext>) -> Result<Response> {
    auth.require_module("finance")?;
    let tid = auth.tenant_id();
    ensure_default_coa_for_tenant(&ctx.db, tid).await?;
    let rows = finance_accounts::Entity::find()
        .filter(finance_accounts::Column::TenantId.eq(tid))
        .order_by_asc(finance_accounts::Column::Code)
        .all(&ctx.db)
        .await?;
    format::json(rows)
}

async fn create_account(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<CreateAccountPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let tid = auth.tenant_id();
    let code = body.code.trim().to_string();
    let name = body.name.trim().to_string();
    if code.is_empty() || name.is_empty() {
        return bad_request("Kode dan nama akun wajib diisi");
    }
    let acc_type = body.account_type.as_str();
    let normal_balance = match acc_type {
        "asset" | "expense" => "debit",
        "liability" | "equity" | "revenue" => "credit",
        _ => return bad_request("Tipe akun harus asset/liability/equity/revenue/expense"),
    };

    let is_header = body.is_header.unwrap_or(false);
    let level = if let Some(pid) = body.parent_id {
        let parent = finance_accounts::Entity::find_by_id(pid)
            .filter(finance_accounts::Column::TenantId.eq(tid))
            .one(&ctx.db)
            .await?
            .ok_or_else(|| Error::BadRequest("Akun induk (parent COA) tidak ditemukan".into()))?;
        if parent.account_type != acc_type {
            return bad_request("Tipe akun anak harus sama dengan tipe akun induknya");
        }
        parent.level + 1
    } else {
        1
    };

    let created = finance_accounts::ActiveModel {
        tenant_id: Set(tid),
        parent_id: Set(body.parent_id),
        level: Set(level),
        code: Set(code),
        name: Set(name),
        account_type: Set(acc_type.to_string()),
        normal_balance: Set(normal_balance.to_string()),
        is_header: Set(is_header),
        is_cash_bank: Set(!is_header && body.is_cash_bank.unwrap_or(false) && acc_type == "asset"),
        is_system: Set(false),
        active: Set(body.active.unwrap_or(true)),
        created_at: Set(Utc::now().fixed_offset()),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(created)
}

async fn update_account(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<CreateAccountPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let tid = auth.tenant_id();
    let existing = finance_accounts::Entity::find_by_id(id)
        .filter(finance_accounts::Column::TenantId.eq(tid))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let code = body.code.trim().to_string();
    let name = body.name.trim().to_string();
    if code.is_empty() || name.is_empty() {
        return bad_request("Kode dan nama akun wajib diisi");
    }
    let acc_type = body.account_type.as_str();
    let normal_balance = match acc_type {
        "asset" | "expense" => "debit",
        "liability" | "equity" | "revenue" => "credit",
        _ => return bad_request("Tipe akun harus asset/liability/equity/revenue/expense"),
    };

    let is_system = existing.is_system;
    let prev_parent = existing.parent_id;
    let prev_level = existing.level;
    let prev_code = existing.code.clone();
    let prev_type = existing.account_type.clone();
    let prev_norm = existing.normal_balance.clone();
    let prev_header = existing.is_header;
    let prev_cash = existing.is_cash_bank;

    let (next_parent, next_level, next_header) = if !is_system {
        let mut lvl = 1;
        if let Some(pid) = body.parent_id {
            if pid == id {
                return bad_request("Akun tidak boleh menjadi induk bagi dirinya sendiri");
            }
            let all_accs: HashMap<i32, finance_accounts::Model> = finance_accounts::Entity::find()
                .filter(finance_accounts::Column::TenantId.eq(tid))
                .all(&ctx.db)
                .await?
                .into_iter()
                .map(|a| (a.id, a))
                .collect();
            let parent = all_accs
                .get(&pid)
                .ok_or_else(|| Error::BadRequest("Akun induk (parent COA) tidak ditemukan".into()))?;
            if parent.account_type != acc_type {
                return bad_request("Tipe akun anak harus sama dengan tipe akun induknya");
            }
            // Cycle guard
            let mut cursor = parent.parent_id;
            while let Some(anc) = cursor {
                if anc == id {
                    return bad_request("Hirarki melingkar (cyclic parent) tidak diperbolehkan");
                }
                cursor = all_accs.get(&anc).and_then(|a| a.parent_id);
            }
            lvl = parent.level + 1;
        }
        (body.parent_id, lvl, body.is_header.unwrap_or(prev_header))
    } else {
        (prev_parent, prev_level, prev_header)
    };

    let mut am: finance_accounts::ActiveModel = existing.into_active_model();
    am.name = Set(name);
    if !is_system {
        am.parent_id = Set(next_parent);
        am.level = Set(next_level);
        am.code = Set(code);
        am.account_type = Set(acc_type.to_string());
        am.normal_balance = Set(normal_balance.to_string());
        am.is_header = Set(next_header);
        am.is_cash_bank = Set(!next_header && body.is_cash_bank.unwrap_or(prev_cash) && acc_type == "asset");
    } else {
        am.code = Set(prev_code);
        am.account_type = Set(prev_type);
        am.normal_balance = Set(prev_norm);
        am.is_header = Set(prev_header);
        am.is_cash_bank = Set(prev_cash);
    }
    if let Some(act) = body.active {
        am.active = Set(act);
    }
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn delete_account(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let tid = auth.tenant_id();
    let existing = finance_accounts::Entity::find_by_id(id)
        .filter(finance_accounts::Column::TenantId.eq(tid))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    if existing.is_system {
        return bad_request("Akun sistem bawaan tidak boleh dihapus");
    }
    let child_count = finance_accounts::Entity::find()
        .filter(finance_accounts::Column::TenantId.eq(tid))
        .filter(finance_accounts::Column::ParentId.eq(id))
        .count(&ctx.db)
        .await?;
    if child_count > 0 {
        return bad_request("Akun induk masih memiliki sub-akun di bawahnya; hapus sub-akun terlebih dahulu");
    }
    let used_in_lines = journal_lines::Entity::find()
        .filter(journal_lines::Column::AccountId.eq(id))
        .count(&ctx.db)
        .await?;
    if used_in_lines > 0 {
        return bad_request("Akun sudah dipakai pada jurnal; nonaktifkan saja jika tidak dipakai lagi");
    }
    let used_in_trx = transaction_types::Entity::find()
        .filter(transaction_types::Column::TenantId.eq(tid))
        .filter(
            sea_orm::Condition::any()
                .add(transaction_types::Column::DebitAccountId.eq(id))
                .add(transaction_types::Column::CreditAccountId.eq(id)),
        )
        .count(&ctx.db)
        .await?;
    if used_in_trx > 0 {
        return bad_request("Akun masih terhubung pada mapping Jenis Transaksi");
    }
    finance_accounts::Entity::delete_by_id(id).exec(&ctx.db).await?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn list_transaction_types(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let tid = auth.tenant_id();
    ensure_default_transaction_types_for_tenant(&ctx.db, tid).await?;
    let types = transaction_types::Entity::find()
        .filter(transaction_types::Column::TenantId.eq(tid))
        .order_by_asc(transaction_types::Column::Code)
        .all(&ctx.db)
        .await?;
    let accs: HashMap<i32, finance_accounts::Model> = finance_accounts::Entity::find()
        .filter(finance_accounts::Column::TenantId.eq(tid))
        .all(&ctx.db)
        .await?
        .into_iter()
        .map(|a| (a.id, a))
        .collect();

    let out: Vec<serde_json::Value> = types
        .into_iter()
        .map(|t| {
            let d = accs.get(&t.debit_account_id);
            let c = accs.get(&t.credit_account_id);
            serde_json::json!({
                "id": t.id,
                "code": t.code,
                "name": t.name,
                "category": t.category,
                "debit_account_id": t.debit_account_id,
                "debit_account_code": d.map(|a| a.code.as_str()).unwrap_or(""),
                "debit_account_name": d.map(|a| a.name.as_str()).unwrap_or(""),
                "credit_account_id": t.credit_account_id,
                "credit_account_code": c.map(|a| a.code.as_str()).unwrap_or(""),
                "credit_account_name": c.map(|a| a.name.as_str()).unwrap_or(""),
                "description_template": t.description_template,
                "active": t.active,
            })
        })
        .collect();
    format::json(out)
}

async fn create_transaction_type(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<TransactionTypePayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let tid = auth.tenant_id();
    let code = body.code.trim().to_uppercase();
    let name = body.name.trim().to_string();
    if code.is_empty() || name.is_empty() {
        return bad_request("Kode dan nama jenis transaksi wajib diisi");
    }
    if body.debit_account_id == body.credit_account_id {
        return bad_request("Akun COA Debit dan Kredit tidak boleh sama");
    }
    let deb_acc = finance_accounts::Entity::find_by_id(body.debit_account_id)
        .filter(finance_accounts::Column::TenantId.eq(tid))
        .one(&ctx.db)
        .await?
        .ok_or_else(|| Error::BadRequest("Akun COA Debit tidak ditemukan".into()))?;
    let cred_acc = finance_accounts::Entity::find_by_id(body.credit_account_id)
        .filter(finance_accounts::Column::TenantId.eq(tid))
        .one(&ctx.db)
        .await?
        .ok_or_else(|| Error::BadRequest("Akun COA Kredit tidak ditemukan".into()))?;
    if deb_acc.is_header || cred_acc.is_header {
        return bad_request("Akun Induk (Header) tidak dapat dipakai pada mapping transaksi; pilih akun detail.");
    }

    let category = match body.category.as_str() {
        "income" | "expense" | "transfer" | "adjustment" => body.category,
        _ => return bad_request("Kategori harus income/expense/transfer/adjustment"),
    };
    let now = Utc::now().fixed_offset();
    let created = transaction_types::ActiveModel {
        tenant_id: Set(tid),
        code: Set(code),
        name: Set(name),
        category: Set(category),
        debit_account_id: Set(body.debit_account_id),
        credit_account_id: Set(body.credit_account_id),
        description_template: Set(body.description_template.unwrap_or_default()),
        active: Set(body.active.unwrap_or(true)),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(created)
}

async fn update_transaction_type(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<TransactionTypePayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let tid = auth.tenant_id();
    let existing = transaction_types::Entity::find_by_id(id)
        .filter(transaction_types::Column::TenantId.eq(tid))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let code = body.code.trim().to_uppercase();
    let name = body.name.trim().to_string();
    if code.is_empty() || name.is_empty() {
        return bad_request("Kode dan nama jenis transaksi wajib diisi");
    }
    if body.debit_account_id == body.credit_account_id {
        return bad_request("Akun COA Debit dan Kredit tidak boleh sama");
    }
    let deb_acc = finance_accounts::Entity::find_by_id(body.debit_account_id)
        .filter(finance_accounts::Column::TenantId.eq(tid))
        .one(&ctx.db)
        .await?
        .ok_or_else(|| Error::BadRequest("Akun COA Debit tidak ditemukan".into()))?;
    let cred_acc = finance_accounts::Entity::find_by_id(body.credit_account_id)
        .filter(finance_accounts::Column::TenantId.eq(tid))
        .one(&ctx.db)
        .await?
        .ok_or_else(|| Error::BadRequest("Akun COA Kredit tidak ditemukan".into()))?;
    if deb_acc.is_header || cred_acc.is_header {
        return bad_request("Akun Induk (Header) tidak dapat dipakai pada mapping transaksi; pilih akun detail.");
    }

    let category = match body.category.as_str() {
        "income" | "expense" | "transfer" | "adjustment" => body.category,
        _ => return bad_request("Kategori harus income/expense/transfer/adjustment"),
    };

    let mut am: transaction_types::ActiveModel = existing.into_active_model();
    am.code = Set(code);
    am.name = Set(name);
    am.category = Set(category);
    am.debit_account_id = Set(body.debit_account_id);
    am.credit_account_id = Set(body.credit_account_id);
    am.description_template = Set(body.description_template.unwrap_or_default());
    if let Some(act) = body.active {
        am.active = Set(act);
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;

    format::json(updated)
}

async fn delete_transaction_type(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _existing = transaction_types::Entity::find_by_id(id)
        .filter(transaction_types::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    transaction_types::Entity::delete_by_id(id).exec(&ctx.db).await?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn list_journals(
    auth: TenantAuth,
    Query(q): Query<ReportFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let tid = auth.tenant_id();
    ensure_default_coa_for_tenant(&ctx.db, tid).await?;
    let mut query = journal_entries::Entity::find()
        .filter(journal_entries::Column::TenantId.eq(tid))
        .order_by_desc(journal_entries::Column::EntryDate)
        .order_by_desc(journal_entries::Column::Id);

    if let Some(rid) = q.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
        query = query.filter(journal_entries::Column::RouterId.eq(rid));
    }
    if let Some(ref sd) = q.start_date.filter(|s| !s.is_empty()) {
        query = query.filter(journal_entries::Column::EntryDate.gte(sd.as_str()));
    }
    if let Some(ref ed) = q.end_date.filter(|s| !s.is_empty()) {
        query = query.filter(journal_entries::Column::EntryDate.lte(ed.as_str()));
    }
    if let Some(ref pk) = q.period_key.filter(|s| !s.is_empty()) {
        query = query.filter(journal_entries::Column::PeriodKey.eq(pk.as_str()));
    }
    if let Some(ref st) = q.source_type.filter(|s| !s.is_empty() && s.as_str() != "all") {
        query = query.filter(journal_entries::Column::SourceType.eq(st.as_str()));
    }
    if let Some(ref status) = q.status.filter(|s| !s.is_empty() && s.as_str() != "all") {
        query = query.filter(journal_entries::Column::Status.eq(status.as_str()));
    }

    let entries = query.all(&ctx.db).await?;
    let entry_ids: Vec<i32> = entries.iter().map(|e| e.id).collect();
    let accounts: HashMap<i32, finance_accounts::Model> = finance_accounts::Entity::find()
        .filter(finance_accounts::Column::TenantId.eq(tid))
        .all(&ctx.db)
        .await?
        .into_iter()
        .map(|a| (a.id, a))
        .collect();
    let all_lines = if entry_ids.is_empty() {
        Vec::new()
    } else {
        journal_lines::Entity::find()
            .filter(journal_lines::Column::JournalEntryId.is_in(entry_ids))
            .order_by_asc(journal_lines::Column::Id)
            .all(&ctx.db)
            .await?
    };
    let mut line_map: HashMap<i32, Vec<serde_json::Value>> = HashMap::new();
    let mut line_text_map: HashMap<i32, String> = HashMap::new();

    for l in all_lines {
        let acc = accounts.get(&l.account_id);
        let acc_code = acc.map(|a| a.code.as_str()).unwrap_or("");
        let acc_name = acc.map(|a| a.name.as_str()).unwrap_or("");
        line_text_map
            .entry(l.journal_entry_id)
            .or_default()
            .push_str(&format!(" {} {} {}", acc_code, acc_name, l.memo));
        line_map.entry(l.journal_entry_id).or_default().push(serde_json::json!({
            "id": l.id,
            "account_id": l.account_id,
            "account_code": acc_code,
            "account_name": acc_name,
            "debit": l.debit,
            "credit": l.credit,
            "memo": l.memo,
        }));
    }

    let search_q = q
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);

    let out: Vec<serde_json::Value> = entries
        .into_iter()
        .filter(|e| {
            let Some(ref sq) = search_q else {
                return true;
            };
            let line_txt = line_text_map.get(&e.id).map(String::as_str).unwrap_or("");
            e.entry_number.to_lowercase().contains(sq)
                || e.description.to_lowercase().contains(sq)
                || e.created_by.to_lowercase().contains(sq)
                || e.source_type.to_lowercase().contains(sq)
                || e.transaction_type_code
                    .as_deref()
                    .unwrap_or("")
                    .to_lowercase()
                    .contains(sq)
                || line_txt.to_lowercase().contains(sq)
        })
        .map(|e| {
            let lines = line_map.remove(&e.id).unwrap_or_default();
            let total_debit: i64 = lines
                .iter()
                .filter_map(|v| v.get("debit").and_then(|x| x.as_i64()))
                .sum();
            serde_json::json!({
                "id": e.id,
                "entry_number": e.entry_number,
                "router_id": e.router_id,
                "entry_date": e.entry_date,
                "period_key": e.period_key,
                "description": e.description,
                "source_type": e.source_type,
                "source_id": e.source_id,
                "transaction_type_code": e.transaction_type_code,
                "status": e.status,
                "reversed_entry_id": e.reversed_entry_id,
                "attachment_filename": e.attachment_filename,
                "created_by": e.created_by,
                "voided_by": e.voided_by,
                "void_reason": e.void_reason,
                "voided_at": e.voided_at,
                "created_at": e.created_at,
                "total_amount": total_debit,
                "lines": lines,
            })
        })
        .collect();

    format::json(out)
}

async fn create_journal(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<CreateJournalPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let tid = auth.tenant_id();
    if let Some(rid) = body.router_id.filter(|&r| r > 0) {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let mode = body.mode.unwrap_or_else(|| {
        if body.transaction_code.as_deref().is_some_and(|c| !c.trim().is_empty()) {
            "by_code".into()
        } else {
            "custom".into()
        }
    });

    if mode == "by_code" {
        let trx_code = body
            .transaction_code
            .filter(|c| !c.trim().is_empty())
            .ok_or_else(|| Error::BadRequest("Kode transaksi wajib dipilih".into()))?;
        let amt = body.amount.unwrap_or(0);
        let desc = body.description.unwrap_or_default();
        let entry = post_journal_by_code(
            &ctx.db,
            tid,
            body.router_id,
            body.entry_date,
            &trx_code,
            amt,
            &desc,
            body.attachment_filename,
            &auth.user.username,
        )
        .await?;
        return format::json(entry);
    }

    let description = body.description.unwrap_or_default();
    let lines: Vec<JournalLineInput> = if mode == "custom" {
        body.lines
            .unwrap_or_default()
            .into_iter()
            .map(|l| JournalLineInput {
                account_id: l.account_id,
                debit: l.debit,
                credit: l.credit,
                memo: l.memo.unwrap_or_default(),
            })
            .collect()
    } else {
        let amt = body.amount.unwrap_or(0);
        if amt <= 0 {
            return bad_request("Nominal transaksi harus lebih dari 0");
        }
        let cash_id = body
            .cash_account_id
            .ok_or_else(|| Error::BadRequest("Akun kas/bank wajib dipilih".into()))?;
        let target_id = body
            .target_account_id
            .ok_or_else(|| Error::BadRequest("Akun kategori/tujuan wajib dipilih".into()))?;

        match mode.as_str() {
            "manual_income" => vec![
                JournalLineInput {
                    account_id: cash_id,
                    debit: amt,
                    credit: 0,
                    memo: description.clone(),
                },
                JournalLineInput {
                    account_id: target_id,
                    debit: 0,
                    credit: amt,
                    memo: description.clone(),
                },
            ],
            "manual_expense" => vec![
                JournalLineInput {
                    account_id: target_id,
                    debit: amt,
                    credit: 0,
                    memo: description.clone(),
                },
                JournalLineInput {
                    account_id: cash_id,
                    debit: 0,
                    credit: amt,
                    memo: description.clone(),
                },
            ],
            "cash_transfer" => vec![
                JournalLineInput {
                    account_id: target_id,
                    debit: amt,
                    credit: 0,
                    memo: format!("Transfer masuk: {}", description),
                },
                JournalLineInput {
                    account_id: cash_id,
                    debit: 0,
                    credit: amt,
                    memo: format!("Transfer keluar: {}", description),
                },
            ],
            _ => return bad_request("Mode transaksi tidak dikenal"),
        }
    };

    let entry = post_journal(
        &ctx.db,
        PostJournalRequest {
            tenant_id: tid,
            router_id: body.router_id,
            entry_date: body.entry_date,
            description,
            source_type: mode,
            source_id: None,
            transaction_type_code: None,
            attachment_filename: body.attachment_filename,
            created_by: auth.user.username,
            lines,
        },
    )
    .await?;

    format::json(entry)
}

async fn update_journal_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateJournalPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let tid = auth.tenant_id();
    let description = body.description.clone().unwrap_or_default();

    let (lines_opt, next_source, next_code) = match body.mode.as_deref() {
        Some("by_code") => {
            let code = body
                .transaction_code
                .as_deref()
                .map(str::trim)
                .map(str::to_uppercase)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| Error::BadRequest("Kode transaksi wajib dipilih".into()))?;
            let amt = body.amount.unwrap_or(0);
            if amt <= 0 {
                return bad_request("Nominal transaksi harus lebih dari 0");
            }
            let trx = transaction_types::Entity::find()
                .filter(transaction_types::Column::TenantId.eq(tid))
                .filter(transaction_types::Column::Code.eq(&code))
                .one(&ctx.db)
                .await?
                .ok_or_else(|| Error::BadRequest(format!("Kode transaksi '{code}' tidak ditemukan")))?;
            let memo = if description.trim().is_empty() {
                trx.description_template.clone()
            } else {
                description.clone()
            };
            (
                Some(vec![
                    JournalLineInput {
                        account_id: trx.debit_account_id,
                        debit: amt,
                        credit: 0,
                        memo: memo.clone(),
                    },
                    JournalLineInput {
                        account_id: trx.credit_account_id,
                        debit: 0,
                        credit: amt,
                        memo,
                    },
                ]),
                Some(format!("trx_{}", trx.category)),
                Some(trx.code),
            )
        }
        Some(mode @ ("manual_income" | "manual_expense" | "cash_transfer")) => {
            let amt = body.amount.unwrap_or(0);
            if amt <= 0 {
                return bad_request("Nominal transaksi harus lebih dari 0");
            }
            let cash_id = body
                .cash_account_id
                .ok_or_else(|| Error::BadRequest("Akun kas/bank wajib dipilih".into()))?;
            let target_id = body
                .target_account_id
                .ok_or_else(|| Error::BadRequest("Akun kategori/tujuan wajib dipilih".into()))?;
            let lines = match mode {
                "manual_income" => vec![
                    JournalLineInput { account_id: cash_id, debit: amt, credit: 0, memo: description.clone() },
                    JournalLineInput { account_id: target_id, debit: 0, credit: amt, memo: description.clone() },
                ],
                "manual_expense" => vec![
                    JournalLineInput { account_id: target_id, debit: amt, credit: 0, memo: description.clone() },
                    JournalLineInput { account_id: cash_id, debit: 0, credit: amt, memo: description.clone() },
                ],
                _ => vec![
                    JournalLineInput { account_id: target_id, debit: amt, credit: 0, memo: format!("Transfer masuk: {}", description) },
                    JournalLineInput { account_id: cash_id, debit: 0, credit: amt, memo: format!("Transfer keluar: {}", description) },
                ],
            };
            (Some(lines), Some(mode.to_string()), None)
        }
        Some("custom") => {
            let lines = body.lines.map(|ls| {
                ls.into_iter()
                    .map(|l| JournalLineInput {
                        account_id: l.account_id,
                        debit: l.debit,
                        credit: l.credit,
                        memo: l.memo.unwrap_or_default(),
                    })
                    .collect()
            });
            (lines, Some("custom".to_string()), None)
        }
        _ => (
            body.lines.map(|ls| {
                ls.into_iter()
                    .map(|l| JournalLineInput {
                        account_id: l.account_id,
                        debit: l.debit,
                        credit: l.credit,
                        memo: l.memo.unwrap_or_default(),
                    })
                    .collect()
            }),
            None,
            None,
        ),
    };

    let updated = update_manual_journal(
        &ctx.db,
        tid,
        id,
        UpdateManualJournalInput {
            entry_date: body.entry_date,
            description: body.description,
            attachment_filename: body.attachment_filename,
            lines: lines_opt,
            transaction_type_code: next_code,
            source_type: next_source,
        },
        &auth.user.username,
    )
    .await?;
    format::json(updated)
}

async fn void_journal_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<VoidPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let reason = body.reason.unwrap_or_else(|| "Koreksi admin".to_string());
    let rev = void_journal(&ctx.db, auth.tenant_id(), id, &auth.user.username, &reason).await?;
    format::json(rev)
}

async fn upload_attachment(
    auth: TenantAuth,
    mut multipart: Multipart,
) -> Result<Response> {
    auth.require_active()?;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?
    {
        if field.name() == Some("file") {
            let bytes = field
                .bytes()
                .await
                .map_err(|e| Error::BadRequest(e.to_string()))?;
            if bytes.len() > 5 * 1024 * 1024 {
                return bad_request("Ukuran file bukti maksimal 5MB");
            }
            let is_png = bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]);
            let is_jpg = bytes.starts_with(&[0xFF, 0xD8, 0xFF]);
            let is_pdf = bytes.starts_with(b"%PDF");
            if !is_png && !is_jpg && !is_pdf {
                return bad_request("Hanya format PNG, JPEG, atau PDF yang diizinkan");
            }
            let ext = if is_png {
                "png"
            } else if is_jpg {
                "jpg"
            } else {
                "pdf"
            };
            let filename = format!("bukti-{}.{ext}", Uuid::new_v4().simple());
            let dir = PathBuf::from("uploads");
            tokio::fs::create_dir_all(&dir).await?;
            tokio::fs::write(dir.join(&filename), &bytes).await?;

            return format::json(serde_json::json!({
                "uploaded": true,
                "filename": filename,
                "url": format!("/api/uploads/{filename}"),
            }));
        }
    }
    bad_request("Field multipart 'file' tidak ditemukan")
}

async fn list_periods(auth: TenantAuth, State(ctx): State<AppContext>) -> Result<Response> {
    auth.require_module("finance")?;
    let rows = accounting_periods::Entity::find()
        .filter(accounting_periods::Column::TenantId.eq(auth.tenant_id()))
        .order_by_desc(accounting_periods::Column::PeriodKey)
        .all(&ctx.db)
        .await?;
    format::json(rows)
}

async fn toggle_close_period(
    auth: TenantAuth,
    Path(period_key): Path<String>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    if period_key.len() != 7 {
        return bad_request("Format periode harus YYYY-MM");
    }
    let tid = auth.tenant_id();
    let now = Utc::now().fixed_offset();
    if let Some(existing) = accounting_periods::Entity::find()
        .filter(accounting_periods::Column::TenantId.eq(tid))
        .filter(accounting_periods::Column::PeriodKey.eq(&period_key))
        .one(&ctx.db)
        .await?
    {
        let next = !existing.is_closed;
        let mut am: accounting_periods::ActiveModel = existing.into_active_model();
        am.is_closed = Set(next);
        am.closed_by = Set(if next { Some(auth.user.username) } else { None });
        am.closed_at = Set(if next { Some(now) } else { None });
        let updated = am.update(&ctx.db).await?;
        format::json(updated)
    } else {
        let created = accounting_periods::ActiveModel {
            tenant_id: Set(tid),
            period_key: Set(period_key),
            is_closed: Set(true),
            closed_by: Set(Some(auth.user.username)),
            closed_at: Set(Some(now)),
            ..Default::default()
        }
        .insert(&ctx.db)
        .await?;
        format::json(created)
    }
}

async fn report_pnl(
    auth: TenantAuth,
    Query(q): Query<ReportFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    if let Some(rid) = q.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let wib = today_wib();
    let start = q
        .start_date
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{}-01", wib.format("%Y-%m")));
    let end = q
        .end_date
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| wib.format("%Y-%m-%d").to_string());
    let report = get_profit_and_loss(&ctx.db, auth.tenant_id(), q.router_id, start, end).await?;
    format::json(report)
}

async fn report_balance_sheet(
    auth: TenantAuth,
    Query(q): Query<ReportFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    if let Some(rid) = q.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let as_of = q
        .as_of_date
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| today_wib().format("%Y-%m-%d").to_string());
    let report = get_balance_sheet(&ctx.db, auth.tenant_id(), q.router_id, as_of).await?;
    format::json(report)
}

async fn report_cashflow(
    auth: TenantAuth,
    Query(q): Query<ReportFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    if let Some(rid) = q.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let report = get_cash_summary(&ctx.db, auth.tenant_id(), q.router_id, q.start_date, q.end_date).await?;
    format::json(report)
}

async fn report_ledger(
    auth: TenantAuth,
    Query(q): Query<ReportFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    if let Some(rid) = q.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let acc_id = q
        .account_id
        .ok_or_else(|| Error::BadRequest("account_id wajib dipilih".into()))?;
    let rows = get_general_ledger(&ctx.db, auth.tenant_id(), acc_id, q.router_id, q.start_date, q.end_date).await?;
    format::json(rows)
}

async fn report_ledger_detail(
    auth: TenantAuth,
    Query(q): Query<ReportFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    if let Some(rid) = q.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let acc_id = q
        .account_id
        .ok_or_else(|| Error::BadRequest("account_id wajib dipilih".into()))?;
    let report = get_general_ledger_detail(
        &ctx.db,
        auth.tenant_id(),
        acc_id,
        q.router_id,
        q.start_date,
        q.end_date,
    )
    .await?;
    format::json(report)
}

async fn report_trial_balance(
    auth: TenantAuth,
    Query(q): Query<ReportFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    if let Some(rid) = q.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let wib = today_wib();
    let start = q
        .start_date
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{}-01", wib.format("%Y-%m")));
    let end = q
        .end_date
        .or(q.as_of_date)
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| wib.format("%Y-%m-%d").to_string());
    let report = get_trial_balance(&ctx.db, auth.tenant_id(), q.router_id, start, end).await?;
    format::json(report)
}

async fn report_cashflow_statement(
    auth: TenantAuth,
    Query(q): Query<ReportFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    if let Some(rid) = q.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let wib = today_wib();
    let start = q
        .start_date
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{}-01", wib.format("%Y-%m")));
    let end = q
        .end_date
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| wib.format("%Y-%m-%d").to_string());
    let report =
        get_cash_flow_statement(&ctx.db, auth.tenant_id(), q.router_id, start, end).await?;
    format::json(report)
}

async fn report_statistics(
    auth: TenantAuth,
    Query(q): Query<ReportFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    if let Some(rid) = q.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let wib = today_wib();
    let start = q
        .start_date
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{}-01", wib.format("%Y-%m")));
    let end = q
        .end_date
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| wib.format("%Y-%m-%d").to_string());
    let months = q.months.unwrap_or(6);
    let report =
        get_financial_statistics(&ctx.db, auth.tenant_id(), q.router_id, start, end, months)
            .await?;
    format::json(report)
}

async fn list_recurring_expenses_handler(
    auth: TenantAuth,
    Query(q): Query<ReportFilterQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    if let Some(rid) = q.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let pk = q
        .period_key
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| today_wib().format("%Y-%m").to_string());
    let res = get_recurring_overview(&ctx.db, auth.tenant_id(), &pk, q.router_id).await?;
    format::json(res)
}

async fn create_recurring_expense_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<RecurringCreatePayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    if let Some(rid) = body.router_id.filter(|&r| r > 0) {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let created = create_recurring_expense(
        &ctx.db,
        auth.tenant_id(),
        CreateRecurringExpenseInput {
            router_id: body.router_id.filter(|&r| r > 0),
            name: body.name,
            pattern: body.pattern,
            expense_account_id: body.expense_account_id,
            payment_account_id: body.payment_account_id,
            prepaid_account_id: body.prepaid_account_id,
            default_amount: body.default_amount.unwrap_or(0),
            total_amount: body.total_amount,
            total_months: body.total_months,
            post_initial_payment: body.post_initial_payment.unwrap_or(true),
            initial_entry_date: body.initial_entry_date,
            due_day: body.due_day.unwrap_or(1),
            start_period: body.start_period,
            end_period: body.end_period,
            execution_mode: body.execution_mode.unwrap_or_else(|| "manual".into()),
            notes: body.notes.unwrap_or_default(),
            created_by: auth.user.username,
        },
    )
    .await?;
    format::json(created)
}

async fn update_recurring_expense_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<RecurringUpdatePayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    if let Some(Some(rid)) = body.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let updated = update_recurring_expense(
        &ctx.db,
        auth.tenant_id(),
        id,
        UpdateRecurringExpenseInput {
            router_id: body.router_id,
            name: body.name,
            expense_account_id: body.expense_account_id,
            payment_account_id: body.payment_account_id,
            default_amount: body.default_amount,
            due_day: body.due_day,
            end_period: body.end_period,
            execution_mode: body.execution_mode,
            notes: body.notes,
            active: body.active,
        },
    )
    .await?;
    format::json(updated)
}

async fn delete_recurring_expense_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    delete_recurring_expense(&ctx.db, auth.tenant_id(), id).await?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn post_recurring_expense_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<RecurringExecutePayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let res = post_recurring_expense_for_period(
        &ctx.db,
        auth.tenant_id(),
        id,
        &body.period_key,
        body.amount,
        body.entry_date,
        body.notes,
        &auth.user.username,
    )
    .await?;
    format::json(res)
}

async fn skip_recurring_expense_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<RecurringExecutePayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let log = skip_recurring_expense_for_period(
        &ctx.db,
        auth.tenant_id(),
        id,
        &body.period_key,
        body.notes,
        &auth.user.username,
    )
    .await?;
    format::json(log)
}

async fn unskip_recurring_expense_handler(
    auth: TenantAuth,
    Path((id, period_key)): Path<(i32, String)>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    unskip_recurring_expense_for_period(&ctx.db, auth.tenant_id(), id, &period_key).await?;
    format::json(serde_json::json!({ "unskipped": true }))
}

async fn list_customer_discounts_handler(
    auth: TenantAuth,
    Query(q): Query<CustomerDiscountQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    if let Some(rid) = q.router_id {
        let _ = auth.find_router(&ctx.db, rid).await?;
    }
    let pk = q
        .period_key
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| today_wib().format("%Y-%m").to_string());
    let res = list_customer_discounts(
        &ctx.db,
        auth.tenant_id(),
        DiscountListFilter {
            router_id: q.router_id,
            ppp_secret_id: q.ppp_secret_id,
            status: q.status,
            period_key: pk,
            search: q.search,
        },
    )
    .await?;
    format::json(res)
}

async fn resolve_customer_discount_handler(
    auth: TenantAuth,
    Query(q): Query<CustomerDiscountQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let sid = q
        .ppp_secret_id
        .ok_or_else(|| Error::BadRequest("ppp_secret_id wajib diisi".into()))?;
    let pk = q
        .period_key
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| today_wib().format("%Y-%m").to_string());
    let gross = q.gross_amount.unwrap_or(0);
    let res = resolve_active_customer_discount(&ctx.db, auth.tenant_id(), sid, &pk, gross).await?;
    format::json(serde_json::json!({ "discount": res }))
}

async fn create_customer_discount_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<CreateCustomerDiscountPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let created = create_customer_discount(
        &ctx.db,
        auth.tenant_id(),
        CreateCustomerDiscountInput {
            ppp_secret_id: body.ppp_secret_id,
            name: body.name,
            discount_type: body.discount_type,
            discount_value: body.discount_value,
            max_discount_amount: body.max_discount_amount,
            start_period: body.start_period,
            end_period: body.end_period,
            max_cycles: body.max_cycles,
            is_active: body.is_active.unwrap_or(true),
            notes: body.notes.unwrap_or_default(),
            created_by: auth.user.username,
        },
    )
    .await?;
    format::json(created)
}

async fn update_customer_discount_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateCustomerDiscountPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let updated = update_customer_discount(
        &ctx.db,
        auth.tenant_id(),
        id,
        UpdateCustomerDiscountInput {
            name: body.name,
            discount_type: body.discount_type,
            discount_value: body.discount_value,
            max_discount_amount: body.max_discount_amount,
            start_period: body.start_period,
            end_period: body.end_period,
            max_cycles: body.max_cycles,
            is_active: body.is_active,
            notes: body.notes,
        },
    )
    .await?;
    format::json(updated)
}

async fn toggle_customer_discount_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let updated = toggle_customer_discount(&ctx.db, auth.tenant_id(), id).await?;
    format::json(updated)
}

async fn delete_customer_discount_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    delete_customer_discount(&ctx.db, auth.tenant_id(), id).await?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn get_registration_fee_settings_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let st = get_or_create_registration_fee_settings(&ctx.db, auth.tenant_id()).await?;
    format::json(st)
}

async fn put_registration_fee_settings_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<RegistrationFeeSettingsPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let updated = update_registration_fee_settings(
        &ctx.db,
        auth.tenant_id(),
        UpdateRegistrationFeeSettingsInput {
            is_enabled: body.is_enabled,
            default_fee: body.default_fee,
            discount_type: body.discount_type,
            discount_value: body.discount_value,
            max_discount_amount: body.max_discount_amount,
            promo_name: body.promo_name,
            promo_start_date: body.promo_start_date,
            promo_end_date: body.promo_end_date,
            revenue_account_code: body.revenue_account_code,
            default_payment_account_id: body.default_payment_account_id,
            pppoe_auto_username_enabled: body.pppoe_auto_username_enabled,
            pppoe_username_seq_digits: body.pppoe_username_seq_digits,
            pppoe_username_next_seq: body.pppoe_username_next_seq,
            pppoe_username_name_space_mode: body.pppoe_username_name_space_mode,
            notes: body.notes.unwrap_or_default(),
        },
    )
    .await?;
    format::json(updated)
}

async fn post_manual_registration_fee_handler(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<ManualRegistrationFeePayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let secret = ppp_secrets::Entity::find_by_id(body.ppp_secret_id)
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let res = record_registration_fee_for_secret(
        &ctx.db,
        auth.tenant_id(),
        router_id,
        &secret,
        RecordRegistrationFeeInput {
            fee_amount: body.fee_amount,
            discount_type: body.discount_type,
            discount_value: body.discount_value,
            max_discount_amount: body.max_discount_amount,
            discount_reason: body.discount_reason,
            payment_mode: body.payment_mode,
            payment_account_id: body.payment_account_id,
            entry_date: body.entry_date,
            notes: body.notes,
        },
        &auth.user.username,
    )
    .await?;
    format::json(res)
}

async fn list_finance_customers(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let rows = get_customer_billing_overview(&ctx.db, router_id).await?;
    format::json(rows)
}

async fn update_customer_tariff(
    auth: TenantAuth,
    Path((router_id, secret_id)): Path<(i32, i32)>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateTariffPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = ppp_secrets::Entity::find_by_id(secret_id)
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let mut am: ppp_secrets::ActiveModel = existing.into_active_model();
    am.monthly_price = Set(body.monthly_price);
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(serde_json::json!({ "id": updated.id, "monthly_price": updated.monthly_price }))
}

async fn update_customer_free_status(
    auth: TenantAuth,
    Path((router_id, secret_id)): Path<(i32, i32)>,
    State(ctx): State<AppContext>,
    Json(body): Json<ToggleFreePayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = ppp_secrets::Entity::find_by_id(secret_id)
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let mut am: ppp_secrets::ActiveModel = existing.into_active_model();
    am.is_free = Set(body.is_free);
    if body.is_free {
        am.auto_isolir_exempt = Set(true);
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(serde_json::json!({
        "id": updated.id,
        "is_free": updated.is_free,
        "auto_isolir_exempt": updated.auto_isolir_exempt,
    }))
}

async fn list_finance_packages(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let profiles = ppp_profiles::Entity::find()
        .filter(ppp_profiles::Column::RouterId.eq(router_id))
        .filter(ppp_profiles::Column::SyncStatus.ne("pending_delete"))
        .order_by_asc(ppp_profiles::Column::Name)
        .all(&ctx.db)
        .await?;
    let secrets = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .filter(ppp_secrets::Column::SyncStatus.ne("pending_delete"))
        .all(&ctx.db)
        .await?;

    let mut counts: HashMap<String, usize> = HashMap::new();
    for s in secrets {
        let pkg = if s.is_isolated {
            s.original_profile.unwrap_or(s.profile)
        } else {
            s.profile
        };
        *counts.entry(pkg).or_default() += 1;
    }

    let out: Vec<serde_json::Value> = profiles
        .into_iter()
        .map(|p| {
            let subscriber_count = counts.get(&p.name).copied().unwrap_or(0);
            serde_json::json!({
                "id": p.id,
                "name": p.name,
                "rate_limit": p.rate_limit,
                "monthly_price": p.monthly_price,
                "subscriber_count": subscriber_count,
            })
        })
        .collect();
    format::json(out)
}

async fn update_package_price(
    auth: TenantAuth,
    Path((router_id, profile_id)): Path<(i32, i32)>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateTariffPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let existing = ppp_profiles::Entity::find_by_id(profile_id)
        .filter(ppp_profiles::Column::RouterId.eq(router_id))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let mut am: ppp_profiles::ActiveModel = existing.into_active_model();
    am.monthly_price = Set(body.monthly_price.filter(|&p| p > 0));
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(serde_json::json!({
        "id": updated.id,
        "name": updated.name,
        "monthly_price": updated.monthly_price,
    }))
}

async fn list_invoices(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let rows = customer_invoices::Entity::find()
        .filter(customer_invoices::Column::RouterId.eq(router_id))
        .order_by_desc(customer_invoices::Column::PeriodKey)
        .order_by_desc(customer_invoices::Column::Id)
        .all(&ctx.db)
        .await?;
    let secrets = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .all(&ctx.db)
        .await?;
    let prof_map: HashMap<i32, String> = secrets
        .into_iter()
        .map(|s| {
            let pkg = if s.is_isolated {
                s.original_profile.unwrap_or(s.profile)
            } else {
                s.profile
            };
            (s.id, pkg)
        })
        .collect();

    let out: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|inv| {
            let profile = prof_map.get(&inv.ppp_secret_id).cloned().unwrap_or_default();
            serde_json::json!({
                "id": inv.id,
                "router_id": inv.router_id,
                "ppp_secret_id": inv.ppp_secret_id,
                "secret_name": inv.secret_name,
                "profile": profile,
                "invoice_number": inv.invoice_number,
                "period_key": inv.period_key,
                "due_date": inv.due_date,
                "gross_amount": if inv.gross_amount > 0 { inv.gross_amount } else { inv.amount },
                "discount_amount": inv.discount_amount,
                "amount": inv.amount,
                "paid_amount": inv.paid_amount,
                "status": inv.status,
                "notes": inv.notes,
                "customer_discount_id": inv.customer_discount_id,
                "created_at": inv.created_at,
            })
        })
        .collect();
    format::json(out)
}

async fn create_single_invoice(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<CreateSingleInvoicePayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let inv = create_single_invoice_for_customer(
        &ctx.db,
        router_id,
        body.ppp_secret_id,
        body.period_key,
        body.due_date,
        body.amount,
        body.discount_amount,
        body.notes,
        &auth.user.username,
    )
    .await?;
    format::json(inv)
}

async fn generate_invoices(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<GenerateInvoicesPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let res = generate_invoices_for_router(
        &ctx.db,
        router_id,
        body.period_key,
        body.default_amount,
        &auth.user.username,
    )
    .await?;
    format::json(res)
}

async fn void_invoice_handler(
    auth: TenantAuth,
    Path((router_id, invoice_id)): Path<(i32, i32)>,
    State(ctx): State<AppContext>,
    Json(body): Json<VoidPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let reason = body.reason.unwrap_or_else(|| "Pembatalan tagihan".to_string());
    void_invoice(&ctx.db, auth.tenant_id(), invoice_id, &auth.user.username, &reason).await?;
    format::json(serde_json::json!({ "voided": true }))
}

async fn list_payments(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let rows = customer_payments::Entity::find()
        .filter(customer_payments::Column::RouterId.eq(router_id))
        .order_by_desc(customer_payments::Column::PaidAt)
        .all(&ctx.db)
        .await?;
    format::json(rows)
}

async fn create_payment(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<RecordPaymentPayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let res = record_customer_payment(
        &ctx.db,
        router_id,
        RecordPaymentInput {
            ppp_secret_id: body.ppp_secret_id,
            invoice_id: body.invoice_id,
            amount: body.amount,
            discount_amount: body.discount_amount.unwrap_or(0),
            use_credit_balance: body.use_credit_balance.unwrap_or(false),
            payment_method: body.payment_method.unwrap_or_else(|| "cash".into()),
            cash_account_id: body.cash_account_id,
            months: body.months,
            notes: body.notes.unwrap_or_default(),
            attachment_filename: body.attachment_filename,
            received_by: auth.user.username,
        },
    )
    .await?;
    format::json(res)
}

async fn sync_hotspot_finance(
    auth: TenantAuth,
    Path(router_id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<SyncHotspotFinancePayload>,
) -> Result<Response> {
    auth.require_module("finance")?;
    let _ = auth.find_router(&ctx.db, router_id).await?;
    let res = sync_hotspot_sales_to_ledger(
        &ctx.db,
        router_id,
        body.cash_account_id,
        &auth.user.username,
    )
    .await?;
    format::json(res)
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api")
        .add("/finance/accounts", get(list_accounts).post(create_account))
        .add("/finance/accounts/{id}", put(update_account).delete(delete_account))
        .add("/finance/transaction-types", get(list_transaction_types).post(create_transaction_type))
        .add("/finance/transaction-types/{id}", put(update_transaction_type).delete(delete_transaction_type))
        .add("/finance/journals", get(list_journals).post(create_journal))
        .add("/finance/journals/{id}", put(update_journal_handler))
        .add("/finance/journals/{id}/void", post(void_journal_handler))
        .add("/finance/attachments", post(upload_attachment))
        .add("/finance/periods", get(list_periods))
        .add("/finance/periods/{period_key}/toggle-close", post(toggle_close_period))
        .add("/finance/reports/pnl", get(report_pnl))
        .add("/finance/reports/balance-sheet", get(report_balance_sheet))
        .add("/finance/reports/cashflow", get(report_cashflow))
        .add("/finance/reports/cashflow-statement", get(report_cashflow_statement))
        .add("/finance/reports/trial-balance", get(report_trial_balance))
        .add("/finance/reports/ledger", get(report_ledger))
        .add("/finance/reports/ledger-detail", get(report_ledger_detail))
        .add("/finance/reports/statistics", get(report_statistics))
        .add(
            "/finance/recurring",
            get(list_recurring_expenses_handler).post(create_recurring_expense_handler),
        )
        .add(
            "/finance/recurring/{id}",
            put(update_recurring_expense_handler).delete(delete_recurring_expense_handler),
        )
        .add("/finance/recurring/{id}/post", post(post_recurring_expense_handler))
        .add("/finance/recurring/{id}/skip", post(skip_recurring_expense_handler))
        .add(
            "/finance/recurring/{id}/skip/{period_key}",
            delete(unskip_recurring_expense_handler),
        )
        .add(
            "/finance/customer-discounts",
            get(list_customer_discounts_handler).post(create_customer_discount_handler),
        )
        .add(
            "/finance/customer-discounts/resolve",
            get(resolve_customer_discount_handler),
        )
        .add(
            "/finance/customer-discounts/{id}",
            put(update_customer_discount_handler).delete(delete_customer_discount_handler),
        )
        .add(
            "/finance/customer-discounts/{id}/toggle",
            post(toggle_customer_discount_handler),
        )
        .add(
            "/finance/registration-fee-settings",
            get(get_registration_fee_settings_handler).put(put_registration_fee_settings_handler),
        )
        .add(
            "/routers/{router_id}/finance/registration-fee",
            post(post_manual_registration_fee_handler),
        )
        .add("/routers/{router_id}/finance/customers", get(list_finance_customers))
        .add("/routers/{router_id}/finance/customers/{secret_id}/tariff", put(update_customer_tariff))
        .add("/routers/{router_id}/finance/customers/{secret_id}/free", put(update_customer_free_status))
        .add("/routers/{router_id}/finance/packages", get(list_finance_packages))
        .add("/routers/{router_id}/finance/packages/{profile_id}/price", put(update_package_price))
        .add("/routers/{router_id}/finance/invoices", get(list_invoices).post(create_single_invoice))
        .add("/routers/{router_id}/finance/invoices/generate", post(generate_invoices))
        .add("/routers/{router_id}/finance/invoices/{id}/void", post(void_invoice_handler))
        .add("/routers/{router_id}/finance/payments", get(list_payments).post(create_payment))
        .add("/routers/{router_id}/finance/sync-hotspot", post(sync_hotspot_finance))
}
