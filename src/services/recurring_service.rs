use chrono::{Datelike, NaiveDate, Utc};
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set,
    TransactionTrait,
};
use serde::Serialize;
use std::collections::HashMap;

use crate::{
    models::{
        finance_accounts, journal_entries, recurring_expense_logs, recurring_expenses, routers,
        tenants,
    },
    services::finance_service::{
        check_period_open, ensure_default_coa_for_tenant, period_key_from_date,
        post_journal_in_txn, today_wib, JournalLineInput, PostJournalRequest, CODE_PREPAID_EXPENSE,
    },
};

pub fn validate_period_key(pk: &str) -> Result<String> {
    let trimmed = pk.trim();
    if trimmed.len() != 7 || trimmed.as_bytes().get(4) != Some(&b'-') {
        return Err(Error::BadRequest(
            "Format periode harus YYYY-MM (contoh: 2026-12)".into(),
        ));
    }
    let year: i32 = trimmed[..4]
        .parse()
        .map_err(|_| Error::BadRequest("Tahun periode tidak valid".into()))?;
    let month: u32 = trimmed[5..7]
        .parse()
        .map_err(|_| Error::BadRequest("Bulan periode tidak valid".into()))?;
    if !(2000..=2100).contains(&year) || !(1..=12).contains(&month) {
        return Err(Error::BadRequest("Periode di luar rentang valid".into()));
    }
    Ok(trimmed.to_string())
}

pub fn add_months_period_key(period_key: &str, add_months: i32) -> Result<String> {
    let pk = validate_period_key(period_key)?;
    let year: i32 = pk[..4].parse().unwrap();
    let month: i32 = pk[5..7].parse().unwrap();
    let total = year * 12 + (month - 1) + add_months;
    let ny = total.div_euclid(12);
    let nm = total.rem_euclid(12) + 1;
    Ok(format!("{ny:04}-{nm:02}"))
}

pub fn months_between_inclusive(start_pk: &str, target_pk: &str) -> Option<i32> {
    if start_pk.len() != 7 || target_pk.len() != 7 {
        return None;
    }
    let sy: i32 = start_pk[..4].parse().ok()?;
    let sm: i32 = start_pk[5..7].parse().ok()?;
    let ty: i32 = target_pk[..4].parse().ok()?;
    let tm: i32 = target_pk[5..7].parse().ok()?;
    Some((ty - sy) * 12 + (tm - sm))
}

pub fn last_day_of_month(year: i32, month: u32) -> u32 {
    let (ny, nm) = if month == 12 { (year + 1, 1) } else { (year, month + 1) };
    NaiveDate::from_ymd_opt(ny, nm, 1)
        .and_then(|d| d.pred_opt())
        .map(|d| d.day())
        .unwrap_or(28)
}

pub fn clamped_due_date_for_period(period_key: &str, due_day: i32) -> Result<String> {
    let pk = validate_period_key(period_key)?;
    let year: i32 = pk[..4].parse().unwrap();
    let month: u32 = pk[5..7].parse().unwrap();
    let max_day = last_day_of_month(year, month) as i32;
    let day = due_day.clamp(1, max_day);
    Ok(format!("{year:04}-{month:02}-{day:02}"))
}

/// Computes exact-Rupiah monthly amortization amount for month index `0..total_months`.
/// The final month absorbs any integer division remainder so the sum equals `total_amount` exactly.
pub fn prepaid_amount_for_month_index(total_amount: i64, total_months: i32, month_idx: i32) -> i64 {
    if total_months <= 0 || total_amount <= 0 {
        return 0;
    }
    let base = total_amount / i64::from(total_months);
    if month_idx == total_months - 1 {
        total_amount - base * i64::from(total_months - 1)
    } else {
        base
    }
}

pub fn is_active_for_period(rec: &recurring_expenses::Model, period_key: &str) -> bool {
    if !rec.active {
        return false;
    }
    if period_key < rec.start_period.as_str() {
        return false;
    }
    if let Some(ref end_p) = rec.end_period.as_ref().filter(|s| !s.is_empty()) {
        if period_key > end_p.as_str() {
            return false;
        }
    }
    true
}

pub fn suggested_amount_for_period(rec: &recurring_expenses::Model, period_key: &str) -> i64 {
    if rec.pattern == "prepaid" {
        if let (Some(total_amt), Some(total_m)) = (rec.total_amount, rec.total_months) {
            if let Some(idx) = months_between_inclusive(&rec.start_period, period_key) {
                if (0..total_m).contains(&idx) {
                    return prepaid_amount_for_month_index(total_amt, total_m, idx);
                }
            }
        }
    }
    rec.default_amount
}

#[derive(Debug, Serialize)]
pub struct RecurringExpenseItemDto {
    pub id: i32,
    pub router_id: Option<i32>,
    pub name: String,
    pub pattern: String,
    pub expense_account_id: i32,
    pub expense_account_code: String,
    pub expense_account_name: String,
    pub payment_account_id: i32,
    pub payment_account_code: String,
    pub payment_account_name: String,
    pub prepaid_account_id: Option<i32>,
    pub prepaid_account_code: Option<String>,
    pub prepaid_account_name: Option<String>,
    pub default_amount: i64,
    pub total_amount: Option<i64>,
    pub total_months: Option<i32>,
    pub initial_journal_entry_id: Option<i32>,
    pub due_day: i32,
    pub start_period: String,
    pub end_period: Option<String>,
    pub execution_mode: String,
    pub notes: String,
    pub active: bool,
    pub created_by: String,
    // Computed for selected period
    pub is_due_in_period: bool,
    pub due_date_in_period: String,
    pub suggested_amount: i64,
    pub period_status: String, // "not_due" | "pending" | "posted" | "skipped"
    pub period_log_id: Option<i32>,
    pub period_actual_amount: Option<i64>,
    pub period_entry_date: Option<String>,
    pub period_journal_entry_id: Option<i32>,
    pub period_journal_number: Option<String>,
    pub period_notes: Option<String>,
    pub period_executed_by: Option<String>,
    // Prepaid amortization progress
    pub amortized_months: i64,
    pub amortized_amount: i64,
    pub remaining_prepaid_amount: i64,
}

#[derive(Debug, Serialize)]
pub struct RecurringExpenseSummaryDto {
    pub period_key: String,
    pub total_templates: usize,
    pub active_templates: usize,
    pub due_count: usize,
    pub posted_count: usize,
    pub pending_count: usize,
    pub skipped_count: usize,
    pub scheduled_monthly_total: i64,
    pub posted_total: i64,
    pub pending_total: i64,
}

#[derive(Debug, Serialize)]
pub struct RecurringOverviewResponse {
    pub period_key: String,
    pub summary: RecurringExpenseSummaryDto,
    pub items: Vec<RecurringExpenseItemDto>,
}

pub async fn get_recurring_overview(
    db: &DatabaseConnection,
    tenant_id: i32,
    period_key: &str,
    router_id_opt: Option<i32>,
) -> Result<RecurringOverviewResponse> {
    let pk = validate_period_key(period_key)?;
    ensure_default_coa_for_tenant(db, tenant_id).await?;

    let accounts: HashMap<i32, finance_accounts::Model> = finance_accounts::Entity::find()
        .filter(finance_accounts::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?
        .into_iter()
        .map(|a| (a.id, a))
        .collect();

    let mut q = recurring_expenses::Entity::find()
        .filter(recurring_expenses::Column::TenantId.eq(tenant_id))
        .order_by_asc(recurring_expenses::Column::DueDay)
        .order_by_asc(recurring_expenses::Column::Name);
    if let Some(rid) = router_id_opt {
        q = q.filter(recurring_expenses::Column::RouterId.eq(rid));
    }
    let templates = q.all(db).await?;
    let template_ids: Vec<i32> = templates.iter().map(|t| t.id).collect();

    let all_logs = if template_ids.is_empty() {
        Vec::new()
    } else {
        recurring_expense_logs::Entity::find()
            .filter(recurring_expense_logs::Column::TenantId.eq(tenant_id))
            .filter(recurring_expense_logs::Column::RecurringExpenseId.is_in(template_ids))
            .all(db)
            .await?
    };

    let jrn_ids: Vec<i32> = all_logs
        .iter()
        .filter_map(|l| l.journal_entry_id)
        .collect();
    let jrn_numbers: HashMap<i32, String> = if jrn_ids.is_empty() {
        HashMap::new()
    } else {
        journal_entries::Entity::find()
            .filter(journal_entries::Column::TenantId.eq(tenant_id))
            .filter(journal_entries::Column::Id.is_in(jrn_ids))
            .all(db)
            .await?
            .into_iter()
            .map(|j| (j.id, j.entry_number))
            .collect()
    };

    let mut period_log_map: HashMap<i32, recurring_expense_logs::Model> = HashMap::new();
    let mut amort_months_map: HashMap<i32, i64> = HashMap::new();
    let mut amort_amount_map: HashMap<i32, i64> = HashMap::new();

    for l in all_logs {
        if l.status == "posted" {
            *amort_months_map.entry(l.recurring_expense_id).or_insert(0) += 1;
            *amort_amount_map.entry(l.recurring_expense_id).or_insert(0) += l.amount;
        }
        if l.period_key == pk {
            period_log_map.insert(l.recurring_expense_id, l);
        }
    }

    let mut active_templates = 0usize;
    let mut due_count = 0usize;
    let mut posted_count = 0usize;
    let mut pending_count = 0usize;
    let mut skipped_count = 0usize;
    let mut scheduled_monthly_total = 0i64;
    let mut posted_total = 0i64;
    let mut pending_total = 0i64;

    let mut items = Vec::with_capacity(templates.len());
    for t in &templates {
        if t.active {
            active_templates += 1;
        }
        let is_due = is_active_for_period(t, &pk);
        let suggested = suggested_amount_for_period(t, &pk);
        let due_date_in_period = clamped_due_date_for_period(&pk, t.due_day)?;
        let log_opt = period_log_map.get(&t.id);

        let period_status = if let Some(l) = log_opt {
            l.status.clone()
        } else if is_due {
            "pending".to_string()
        } else {
            "not_due".to_string()
        };

        if is_due || log_opt.is_some() {
            due_count += 1;
            scheduled_monthly_total += suggested;
            match period_status.as_str() {
                "posted" => {
                    posted_count += 1;
                    posted_total += log_opt.map(|l| l.amount).unwrap_or(0);
                }
                "skipped" => {
                    skipped_count += 1;
                }
                "pending" => {
                    pending_count += 1;
                    pending_total += suggested;
                }
                _ => {}
            }
        }

        let exp_acc = accounts.get(&t.expense_account_id);
        let pay_acc = accounts.get(&t.payment_account_id);
        let pre_acc = t.prepaid_account_id.and_then(|id| accounts.get(&id));
        let amort_m = amort_months_map.get(&t.id).copied().unwrap_or(0);
        let amort_amt = amort_amount_map.get(&t.id).copied().unwrap_or(0);
        let remaining_prepaid = if t.pattern == "prepaid" {
            (t.total_amount.unwrap_or(0) - amort_amt).max(0)
        } else {
            0
        };

        items.push(RecurringExpenseItemDto {
            id: t.id,
            router_id: t.router_id,
            name: t.name.clone(),
            pattern: t.pattern.clone(),
            expense_account_id: t.expense_account_id,
            expense_account_code: exp_acc.map(|a| a.code.clone()).unwrap_or_default(),
            expense_account_name: exp_acc.map(|a| a.name.clone()).unwrap_or_default(),
            payment_account_id: t.payment_account_id,
            payment_account_code: pay_acc.map(|a| a.code.clone()).unwrap_or_default(),
            payment_account_name: pay_acc.map(|a| a.name.clone()).unwrap_or_default(),
            prepaid_account_id: t.prepaid_account_id,
            prepaid_account_code: pre_acc.map(|a| a.code.clone()),
            prepaid_account_name: pre_acc.map(|a| a.name.clone()),
            default_amount: t.default_amount,
            total_amount: t.total_amount,
            total_months: t.total_months,
            initial_journal_entry_id: t.initial_journal_entry_id,
            due_day: t.due_day,
            start_period: t.start_period.clone(),
            end_period: t.end_period.clone(),
            execution_mode: t.execution_mode.clone(),
            notes: t.notes.clone(),
            active: t.active,
            created_by: t.created_by.clone(),
            is_due_in_period: is_due,
            due_date_in_period,
            suggested_amount: suggested,
            period_status,
            period_log_id: log_opt.map(|l| l.id),
            period_actual_amount: log_opt.map(|l| l.amount),
            period_entry_date: log_opt.map(|l| l.entry_date.clone()),
            period_journal_entry_id: log_opt.and_then(|l| l.journal_entry_id),
            period_journal_number: log_opt
                .and_then(|l| l.journal_entry_id)
                .and_then(|jid| jrn_numbers.get(&jid).cloned()),
            period_notes: log_opt.map(|l| l.notes.clone()),
            period_executed_by: log_opt.map(|l| l.executed_by.clone()),
            amortized_months: amort_m,
            amortized_amount: amort_amt,
            remaining_prepaid_amount: remaining_prepaid,
        });
    }

    Ok(RecurringOverviewResponse {
        period_key: pk.clone(),
        summary: RecurringExpenseSummaryDto {
            period_key: pk,
            total_templates: templates.len(),
            active_templates,
            due_count,
            posted_count,
            pending_count,
            skipped_count,
            scheduled_monthly_total,
            posted_total,
            pending_total,
        },
        items,
    })
}

pub struct CreateRecurringExpenseInput {
    pub router_id: Option<i32>,
    pub name: String,
    pub pattern: String, // "fixed" | "variable" | "prepaid"
    pub expense_account_id: i32,
    pub payment_account_id: i32,
    pub prepaid_account_id: Option<i32>,
    pub default_amount: i64,
    pub total_amount: Option<i64>,
    pub total_months: Option<i32>,
    pub post_initial_payment: bool,
    pub initial_entry_date: Option<String>,
    pub due_day: i32,
    pub start_period: String,
    pub end_period: Option<String>,
    pub execution_mode: String, // "manual" | "auto"
    pub notes: String,
    pub created_by: String,
}

pub async fn create_recurring_expense(
    db: &DatabaseConnection,
    tenant_id: i32,
    input: CreateRecurringExpenseInput,
) -> Result<recurring_expenses::Model> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(Error::BadRequest("Nama beban berulang wajib diisi".into()));
    }
    let pattern = input.pattern.trim().to_lowercase();
    if !matches!(pattern.as_str(), "fixed" | "variable" | "prepaid") {
        return Err(Error::BadRequest(
            "Pola beban harus fixed, variable, atau prepaid".into(),
        ));
    }
    let exec_mode = if pattern == "variable" {
        "manual".to_string()
    } else if input.execution_mode.trim().to_lowercase() == "auto" {
        "auto".to_string()
    } else {
        "manual".to_string()
    };

    let start_period = validate_period_key(&input.start_period)?;
    let due_day = input.due_day.clamp(1, 31);

    ensure_default_coa_for_tenant(db, tenant_id).await?;

    // Validate tenant ownership of COA accounts
    let exp_acc = finance_accounts::Entity::find_by_id(input.expense_account_id)
        .filter(finance_accounts::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or_else(|| Error::BadRequest("Akun beban tidak ditemukan".into()))?;
    if exp_acc.is_header {
        return Err(Error::BadRequest("Akun beban tidak boleh berupa akun header".into()));
    }
    let pay_acc = finance_accounts::Entity::find_by_id(input.payment_account_id)
        .filter(finance_accounts::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or_else(|| Error::BadRequest("Akun kas/bank pembayar tidak ditemukan".into()))?;
    if pay_acc.is_header {
        return Err(Error::BadRequest("Akun kas/bank tidak boleh berupa akun header".into()));
    }

    let (default_amount, total_amount, total_months, end_period, prepaid_acc_id) =
        if pattern == "prepaid" {
            let t_amt = input.total_amount.unwrap_or(0);
            let t_months = input.total_months.unwrap_or(0);
            if t_amt <= 0 {
                return Err(Error::BadRequest(
                    "Total pembayaran di muka harus lebih dari 0".into(),
                ));
            }
            if !(1..=120).contains(&t_months) {
                return Err(Error::BadRequest(
                    "Durasi amortisasi harus antara 1 sampai 120 bulan".into(),
                ));
            }
            let pre_acc = if let Some(pid) = input.prepaid_account_id {
                finance_accounts::Entity::find_by_id(pid)
                    .filter(finance_accounts::Column::TenantId.eq(tenant_id))
                    .one(db)
                    .await?
                    .ok_or_else(|| Error::BadRequest("Akun biaya dibayar di muka tidak ditemukan".into()))?
            } else {
                finance_accounts::Entity::find()
                    .filter(finance_accounts::Column::TenantId.eq(tenant_id))
                    .filter(finance_accounts::Column::Code.eq(CODE_PREPAID_EXPENSE))
                    .one(db)
                    .await?
                    .ok_or_else(|| Error::BadRequest("Akun COA 1105 Biaya Dibayar di Muka tidak ditemukan".into()))?
            };
            let computed_end = add_months_period_key(&start_period, t_months - 1)?;
            let monthly = t_amt / i64::from(t_months);
            (
                monthly,
                Some(t_amt),
                Some(t_months),
                Some(computed_end),
                Some(pre_acc.id),
            )
        } else {
            if pattern == "fixed" && input.default_amount <= 0 {
                return Err(Error::BadRequest(
                    "Nominal default beban rutin tetap harus lebih dari 0".into(),
                ));
            }
            if input.default_amount < 0 {
                return Err(Error::BadRequest("Nominal default tidak boleh negatif".into()));
            }
            let end_p = match input.end_period.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(ep) => {
                    let v = validate_period_key(ep)?;
                    if v < start_period {
                        return Err(Error::BadRequest(
                            "Periode selesai tidak boleh sebelum periode mulai".into(),
                        ));
                    }
                    Some(v)
                }
                None => None,
            };
            (input.default_amount, None, None, end_p, None)
        };

    let txn = db.begin().await?;
    let now = Utc::now().fixed_offset();

    let mut initial_journal_entry_id: Option<i32> = None;
    if pattern == "prepaid" && input.post_initial_payment {
        let entry_date = input
            .initial_entry_date
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| today_wib().format("%Y-%m-%d").to_string());
        let pkey = period_key_from_date(&entry_date)?;
        check_period_open(&txn, tenant_id, &pkey).await?;
        let pre_id = prepaid_acc_id.unwrap();
        let t_amt = total_amount.unwrap();
        let desc = format!(
            "Pembayaran di muka: {} ({} bulan)",
            name,
            total_months.unwrap()
        );
        let jrn = post_journal_in_txn(
            &txn,
            PostJournalRequest {
                tenant_id,
                router_id: input.router_id,
                entry_date,
                description: desc.clone(),
                source_type: "prepaid_initial".to_string(),
                source_id: None,
                transaction_type_code: None,
                attachment_filename: None,
                created_by: input.created_by.clone(),
                lines: vec![
                    JournalLineInput {
                        account_id: pre_id,
                        debit: t_amt,
                        credit: 0,
                        memo: desc.clone(),
                    },
                    JournalLineInput {
                        account_id: input.payment_account_id,
                        debit: 0,
                        credit: t_amt,
                        memo: desc,
                    },
                ],
            },
        )
        .await?;
        initial_journal_entry_id = Some(jrn.id);
    }

    let created = recurring_expenses::ActiveModel {
        tenant_id: Set(tenant_id),
        router_id: Set(input.router_id),
        name: Set(name.to_string()),
        pattern: Set(pattern),
        expense_account_id: Set(input.expense_account_id),
        payment_account_id: Set(input.payment_account_id),
        prepaid_account_id: Set(prepaid_acc_id),
        default_amount: Set(default_amount),
        total_amount: Set(total_amount),
        total_months: Set(total_months),
        initial_journal_entry_id: Set(initial_journal_entry_id),
        due_day: Set(due_day),
        start_period: Set(start_period),
        end_period: Set(end_period),
        execution_mode: Set(exec_mode),
        notes: Set(input.notes.trim().to_string()),
        active: Set(true),
        created_by: Set(input.created_by),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&txn)
    .await?;

    // Back-link initial prepaid journal source_id -> recurring_expenses.id
    if let Some(jid) = initial_journal_entry_id {
        if let Some(jrn) = journal_entries::Entity::find_by_id(jid).one(&txn).await? {
            let mut jam: journal_entries::ActiveModel = jrn.into_active_model();
            jam.source_id = Set(Some(created.id));
            jam.update(&txn).await?;
        }
    }

    txn.commit().await?;
    Ok(created)
}

pub struct UpdateRecurringExpenseInput {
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

pub async fn update_recurring_expense(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    input: UpdateRecurringExpenseInput,
) -> Result<recurring_expenses::Model> {
    let existing = recurring_expenses::Entity::find_by_id(id)
        .filter(recurring_expenses::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    let pattern = existing.pattern.clone();
    let mut am: recurring_expenses::ActiveModel = existing.into_active_model();
    if let Some(rid_opt) = input.router_id {
        am.router_id = Set(rid_opt);
    }
    if let Some(n) = input.name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        am.name = Set(n);
    }
    if let Some(eid) = input.expense_account_id {
        let _ = finance_accounts::Entity::find_by_id(eid)
            .filter(finance_accounts::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?
            .ok_or_else(|| Error::BadRequest("Akun beban tidak ditemukan".into()))?;
        am.expense_account_id = Set(eid);
    }
    if let Some(pid) = input.payment_account_id {
        let _ = finance_accounts::Entity::find_by_id(pid)
            .filter(finance_accounts::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?
            .ok_or_else(|| Error::BadRequest("Akun kas/bank tidak ditemukan".into()))?;
        am.payment_account_id = Set(pid);
    }
    if let Some(amt) = input.default_amount {
        if pattern != "prepaid" {
            if amt < 0 || (pattern == "fixed" && amt == 0) {
                return Err(Error::BadRequest("Nominal default tidak valid".into()));
            }
            am.default_amount = Set(amt);
        }
    }
    if let Some(dd) = input.due_day {
        am.due_day = Set(dd.clamp(1, 31));
    }
    if let Some(ep_opt) = input.end_period {
        if pattern != "prepaid" {
            let clean = match ep_opt.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(ep) => Some(validate_period_key(ep)?),
                None => None,
            };
            am.end_period = Set(clean);
        }
    }
    if let Some(em) = input.execution_mode {
        if pattern == "variable" {
            am.execution_mode = Set("manual".to_string());
        } else {
            am.execution_mode = Set(if em.trim().to_lowercase() == "auto" {
                "auto".to_string()
            } else {
                "manual".to_string()
            });
        }
    }
    if let Some(notes) = input.notes {
        am.notes = Set(notes.trim().to_string());
    }
    if let Some(active) = input.active {
        am.active = Set(active);
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(db).await?;
    Ok(updated)
}

pub async fn delete_recurring_expense(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
) -> Result<()> {
    let existing = recurring_expenses::Entity::find_by_id(id)
        .filter(recurring_expenses::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;
    recurring_expenses::Entity::delete_by_id(existing.id)
        .exec(db)
        .await?;
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct ExecuteRecurringResult {
    pub log: recurring_expense_logs::Model,
    pub journal_entry_number: Option<String>,
}

pub async fn post_recurring_expense_for_period(
    db: &DatabaseConnection,
    tenant_id: i32,
    recurring_id: i32,
    period_key: &str,
    amount_override: Option<i64>,
    entry_date_override: Option<String>,
    notes_override: Option<String>,
    executed_by: &str,
) -> Result<ExecuteRecurringResult> {
    let pk = validate_period_key(period_key)?;
    let txn = db.begin().await?;

    let rec = recurring_expenses::Entity::find_by_id(recurring_id)
        .filter(recurring_expenses::Column::TenantId.eq(tenant_id))
        .one(&txn)
        .await?
        .ok_or(Error::NotFound)?;

    // Anti-duplicate guard (also enforced by DB UNIQUE index on (recurring_expense_id, period_key))
    if let Some(existing) = recurring_expense_logs::Entity::find()
        .filter(recurring_expense_logs::Column::RecurringExpenseId.eq(rec.id))
        .filter(recurring_expense_logs::Column::PeriodKey.eq(&pk))
        .one(&txn)
        .await?
    {
        return Err(Error::BadRequest(format!(
            "Beban '{}' untuk periode {} sudah berstatus '{}'. Tidak dapat diposting ulang.",
            rec.name, pk, existing.status
        )));
    }

    // Respect closed accounting period
    check_period_open(&txn, tenant_id, &pk).await?;

    let entry_date = entry_date_override
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| {
            let today = today_wib().format("%Y-%m-%d").to_string();
            if today.starts_with(&pk) {
                today
            } else {
                clamped_due_date_for_period(&pk, rec.due_day).unwrap_or_else(|_| format!("{pk}-01"))
            }
        });
    let entry_period = period_key_from_date(&entry_date)?;
    check_period_open(&txn, tenant_id, &entry_period).await?;

    let amount = amount_override
        .filter(|&a| a > 0)
        .unwrap_or_else(|| suggested_amount_for_period(&rec, &pk));
    if amount <= 0 {
        return Err(Error::BadRequest(
            "Nominal beban harus lebih besar dari Rp 0".into(),
        ));
    }

    let credit_account_id = if rec.pattern == "prepaid" {
        rec.prepaid_account_id.ok_or_else(|| {
            Error::BadRequest("Akun biaya dibayar di muka (1105) belum terpasang".into())
        })?
    } else {
        rec.payment_account_id
    };

    let source_type = if rec.pattern == "prepaid" {
        "prepaid_amortization".to_string()
    } else {
        "recurring_expense".to_string()
    };

    let extra_note = notes_override
        .unwrap_or_else(|| rec.notes.clone())
        .trim()
        .to_string();
    let desc = if rec.pattern == "prepaid" {
        let idx_lbl = months_between_inclusive(&rec.start_period, &pk)
            .map(|i| format!(" (bln {}/{})", i + 1, rec.total_months.unwrap_or(1)))
            .unwrap_or_default();
        if extra_note.is_empty() {
            format!("Amortisasi {}: {}{}", pk, rec.name, idx_lbl)
        } else {
            format!("Amortisasi {}: {}{} — {}", pk, rec.name, idx_lbl, extra_note)
        }
    } else if extra_note.is_empty() {
        format!("Beban rutin {}: {}", pk, rec.name)
    } else {
        format!("Beban rutin {}: {} — {}", pk, rec.name, extra_note)
    };

    let jrn = post_journal_in_txn(
        &txn,
        PostJournalRequest {
            tenant_id,
            router_id: rec.router_id,
            entry_date: entry_date.clone(),
            description: desc.clone(),
            source_type,
            source_id: Some(rec.id),
            transaction_type_code: None,
            attachment_filename: None,
            created_by: executed_by.to_string(),
            lines: vec![
                JournalLineInput {
                    account_id: rec.expense_account_id,
                    debit: amount,
                    credit: 0,
                    memo: desc.clone(),
                },
                JournalLineInput {
                    account_id: credit_account_id,
                    debit: 0,
                    credit: amount,
                    memo: desc,
                },
            ],
        },
    )
    .await?;

    let now = Utc::now().fixed_offset();
    let log = recurring_expense_logs::ActiveModel {
        tenant_id: Set(tenant_id),
        recurring_expense_id: Set(rec.id),
        period_key: Set(pk),
        status: Set("posted".to_string()),
        amount: Set(amount),
        entry_date: Set(entry_date),
        journal_entry_id: Set(Some(jrn.id)),
        notes: Set(extra_note),
        executed_by: Set(executed_by.to_string()),
        executed_at: Set(now),
        ..Default::default()
    }
    .insert(&txn)
    .await?;

    txn.commit().await?;
    Ok(ExecuteRecurringResult {
        log,
        journal_entry_number: Some(jrn.entry_number),
    })
}

pub async fn skip_recurring_expense_for_period(
    db: &DatabaseConnection,
    tenant_id: i32,
    recurring_id: i32,
    period_key: &str,
    notes: Option<String>,
    executed_by: &str,
) -> Result<recurring_expense_logs::Model> {
    let pk = validate_period_key(period_key)?;
    let txn = db.begin().await?;

    let rec = recurring_expenses::Entity::find_by_id(recurring_id)
        .filter(recurring_expenses::Column::TenantId.eq(tenant_id))
        .one(&txn)
        .await?
        .ok_or(Error::NotFound)?;

    check_period_open(&txn, tenant_id, &pk).await?;

    if let Some(existing) = recurring_expense_logs::Entity::find()
        .filter(recurring_expense_logs::Column::RecurringExpenseId.eq(rec.id))
        .filter(recurring_expense_logs::Column::PeriodKey.eq(&pk))
        .one(&txn)
        .await?
    {
        return Err(Error::BadRequest(format!(
            "Beban '{}' periode {} sudah berstatus '{}'",
            rec.name, pk, existing.status
        )));
    }

    let now = Utc::now().fixed_offset();
    let log = recurring_expense_logs::ActiveModel {
        tenant_id: Set(tenant_id),
        recurring_expense_id: Set(rec.id),
        period_key: Set(pk),
        status: Set("skipped".to_string()),
        amount: Set(0),
        entry_date: Set(today_wib().format("%Y-%m-%d").to_string()),
        journal_entry_id: Set(None),
        notes: Set(notes.unwrap_or_default().trim().to_string()),
        executed_by: Set(executed_by.to_string()),
        executed_at: Set(now),
        ..Default::default()
    }
    .insert(&txn)
    .await?;

    txn.commit().await?;
    Ok(log)
}

pub async fn unskip_recurring_expense_for_period(
    db: &DatabaseConnection,
    tenant_id: i32,
    recurring_id: i32,
    period_key: &str,
) -> Result<()> {
    let pk = validate_period_key(period_key)?;
    let rec = recurring_expenses::Entity::find_by_id(recurring_id)
        .filter(recurring_expenses::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    let Some(existing) = recurring_expense_logs::Entity::find()
        .filter(recurring_expense_logs::Column::RecurringExpenseId.eq(rec.id))
        .filter(recurring_expense_logs::Column::PeriodKey.eq(&pk))
        .one(db)
        .await?
    else {
        return Err(Error::NotFound);
    };

    if existing.status != "skipped" {
        return Err(Error::BadRequest(
            "Hanya status 'skipped' yang dapat dibatalkan. Untuk jurnal terposting gunakan Void Jurnal.".into(),
        ));
    }

    recurring_expense_logs::Entity::delete_by_id(existing.id)
        .exec(db)
        .await?;
    Ok(())
}

pub async fn run_auto_recurring_expenses_tick(db: &DatabaseConnection) -> usize {
    let wib = today_wib();
    let current_pk = wib.format("%Y-%m").to_string();
    let current_day = wib.day() as i32;
    let max_day = last_day_of_month(wib.year(), wib.month()) as i32;

    let Ok(items) = recurring_expenses::Entity::find()
        .filter(recurring_expenses::Column::Active.eq(true))
        .filter(recurring_expenses::Column::ExecutionMode.eq("auto"))
        .filter(recurring_expenses::Column::Pattern.ne("variable"))
        .all(db)
        .await
    else {
        return 0;
    };

    let mut posted_count = 0usize;
    for rec in items {
        if !is_active_for_period(&rec, &current_pk) {
            continue;
        }
        let target_day = rec.due_day.clamp(1, max_day);
        if current_day < target_day {
            continue;
        }
        // Skip suspended non-root tenants
        if let Ok(Some(t)) = tenants::Entity::find_by_id(rec.tenant_id).one(db).await {
            if t.status == "suspended" && t.id != 1 {
                continue;
            }
        }
        if let Some(rid) = rec.router_id {
            if routers::Entity::find_by_id(rid)
                .filter(routers::Column::TenantId.eq(rec.tenant_id))
                .one(db)
                .await
                .ok()
                .flatten()
                .is_none()
            {
                continue;
            }
        }
        if post_recurring_expense_for_period(
            db,
            rec.tenant_id,
            rec.id,
            &current_pk,
            None,
            None,
            None,
            "auto-recurring",
        )
        .await
        .is_ok()
        {
            posted_count += 1;
        }
    }
    posted_count
}

pub fn spawn_auto_recurring_expense_loop(db: DatabaseConnection) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(3600));
        interval.tick().await;
        loop {
            interval.tick().await;
            let _ = run_auto_recurring_expenses_tick(&db).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::accounting_periods;
    use migration::{Migrator, MigratorTrait};
    use sea_orm::Database;

    async fn setup_test_db() -> DatabaseConnection {
        let db = Database::connect("sqlite::memory:").await.unwrap();
        Migrator::up(&db, None).await.unwrap();
        // Ensure tenants 1 & 2 exist for FK/scoping tests
        let now = Utc::now().fixed_offset();
        if tenants::Entity::find_by_id(1).one(&db).await.unwrap().is_none() {
            tenants::ActiveModel {
                id: Set(1),
                company_code: Set("t1".into()),
                company_name: Set("Tenant 1".into()),
                status: Set("active".into()),
                created_at: Set(now),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(&db)
            .await
            .unwrap();
        }
        tenants::ActiveModel {
            id: Set(2),
            company_code: Set("t2".into()),
            company_name: Set("Tenant 2".into()),
            status: Set("active".into()),
            created_at: Set(now),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();
        ensure_default_coa_for_tenant(&db, 1).await.unwrap();
        db
    }

    async fn acc_id(db: &DatabaseConnection, tenant_id: i32, code: &str) -> i32 {
        finance_accounts::Entity::find()
            .filter(finance_accounts::Column::TenantId.eq(tenant_id))
            .filter(finance_accounts::Column::Code.eq(code))
            .one(db)
            .await
            .unwrap()
            .unwrap()
            .id
    }

    #[test]
    fn prepaid_amortization_distributes_exact_rupiah_remainder_in_last_month() {
        let total = 10_000_000i64;
        let months = 12;
        let sum: i64 = (0..months)
            .map(|i| prepaid_amount_for_month_index(total, months, i))
            .sum();
        assert_eq!(sum, total);
        assert_eq!(prepaid_amount_for_month_index(total, months, 0), 833_333);
        assert_eq!(prepaid_amount_for_month_index(total, months, 11), 833_337);
    }

    #[test]
    fn clamps_due_day_for_short_months() {
        assert_eq!(clamped_due_date_for_period("2026-02", 31).unwrap(), "2026-02-28");
        assert_eq!(clamped_due_date_for_period("2024-02", 31).unwrap(), "2024-02-29");
        assert_eq!(clamped_due_date_for_period("2026-04", 31).unwrap(), "2026-04-30");
    }

    #[tokio::test]
    async fn prevents_duplicate_posting_respects_closed_period_and_isolates_tenants() {
        let db = setup_test_db().await;
        let exp_id = acc_id(&db, 1, "5101").await;
        let cash_id = acc_id(&db, 1, "1101").await;

        let rec = create_recurring_expense(
            &db,
            1,
            CreateRecurringExpenseInput {
                router_id: None,
                name: "Bandwidth Upstream".into(),
                pattern: "fixed".into(),
                expense_account_id: exp_id,
                payment_account_id: cash_id,
                prepaid_account_id: None,
                default_amount: 1_500_000,
                total_amount: None,
                total_months: None,
                post_initial_payment: false,
                initial_entry_date: None,
                due_day: 10,
                start_period: "2026-11".into(),
                end_period: None,
                execution_mode: "manual".into(),
                notes: "Astinet".into(),
                created_by: "admin".into(),
            },
        )
        .await
        .unwrap();

        // First post succeeds
        let res1 = post_recurring_expense_for_period(&db, 1, rec.id, "2026-12", None, None, None, "admin")
            .await
            .unwrap();
        assert_eq!(res1.log.status, "posted");
        assert_eq!(res1.log.amount, 1_500_000);

        // Second post in same month MUST fail (anti-dobel)
        assert!(post_recurring_expense_for_period(&db, 1, rec.id, "2026-12", None, None, None, "admin")
            .await
            .is_err());

        // Tenant 2 MUST NOT see or execute Tenant 1's recurring expense
        // (Query directly via recurring_expenses/logs to avoid re-seeding SQLite legacy single-column unique finance_accounts.code)
        let t2_rows = recurring_expenses::Entity::find()
            .filter(recurring_expenses::Column::TenantId.eq(2))
            .all(&db)
            .await
            .unwrap();
        assert!(t2_rows.is_empty());
        assert!(post_recurring_expense_for_period(&db, 2, rec.id, "2027-01", None, None, None, "admin")
            .await
            .is_err());
        assert!(skip_recurring_expense_for_period(&db, 2, rec.id, "2027-01", None, "admin")
            .await
            .is_err());
        assert!(delete_recurring_expense(&db, 2, rec.id).await.is_err());

        // Closed period MUST block posting & skipping
        accounting_periods::ActiveModel {
            tenant_id: Set(1),
            period_key: Set("2026-11".into()),
            is_closed: Set(true),
            closed_by: Set(Some("admin".into())),
            closed_at: Set(Some(Utc::now().fixed_offset())),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();
        assert!(post_recurring_expense_for_period(&db, 1, rec.id, "2026-11", None, None, None, "admin")
            .await
            .is_err());
        assert!(skip_recurring_expense_for_period(&db, 1, rec.id, "2026-11", None, "admin")
            .await
            .is_err());
    }

    #[tokio::test]
    async fn amortizes_prepaid_expense_down_to_zero_balance() {
        let db = setup_test_db().await;
        let exp_id = acc_id(&db, 1, "5102").await;
        let cash_id = acc_id(&db, 1, "1103").await;
        let pre_id = acc_id(&db, 1, CODE_PREPAID_EXPENSE).await;

        let rec = create_recurring_expense(
            &db,
            1,
            CreateRecurringExpenseInput {
                router_id: None,
                name: "Sewa BTS 3 Bulan".into(),
                pattern: "prepaid".into(),
                expense_account_id: exp_id,
                payment_account_id: cash_id,
                prepaid_account_id: Some(pre_id),
                default_amount: 0,
                total_amount: Some(1_000_000),
                total_months: Some(3),
                post_initial_payment: true,
                initial_entry_date: Some("2026-10-01".into()),
                due_day: 1,
                start_period: "2026-10".into(),
                end_period: None,
                execution_mode: "auto".into(),
                notes: "Sewa".into(),
                created_by: "admin".into(),
            },
        )
        .await
        .unwrap();
        assert!(rec.initial_journal_entry_id.is_some());
        assert_eq!(rec.end_period.as_deref(), Some("2026-12"));

        let p1 = post_recurring_expense_for_period(&db, 1, rec.id, "2026-10", None, None, None, "admin").await.unwrap();
        let p2 = post_recurring_expense_for_period(&db, 1, rec.id, "2026-11", None, None, None, "admin").await.unwrap();
        let p3 = post_recurring_expense_for_period(&db, 1, rec.id, "2026-12", None, None, None, "admin").await.unwrap();

        assert_eq!(p1.log.amount, 333_333);
        assert_eq!(p2.log.amount, 333_333);
        assert_eq!(p3.log.amount, 333_334);
        assert_eq!(p1.log.amount + p2.log.amount + p3.log.amount, 1_000_000);

        let ov = get_recurring_overview(&db, 1, "2026-12", None).await.unwrap();
        let item = ov.items.iter().find(|i| i.id == rec.id).unwrap();
        assert_eq!(item.amortized_months, 3);
        assert_eq!(item.amortized_amount, 1_000_000);
        assert_eq!(item.remaining_prepaid_amount, 0);
    }
}
