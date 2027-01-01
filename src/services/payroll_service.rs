use chrono::{NaiveDate, Utc};
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, PaginatorTrait, QueryFilter,
    QueryOrder, Set, TransactionTrait,
};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

use crate::{
    models::{employees, finance_accounts, journal_entries, payroll_records, users},
    services::{
        finance_service::{
            check_period_open, ensure_default_coa_for_tenant, get_account_by_code,
            period_key_from_date, post_journal_in_txn, today_wib, void_journal_in_txn,
            JournalLineInput, PostJournalRequest, CODE_EXP_SALARY, CODE_SALARY_PAYABLE,
        },
        recurring_service::validate_period_key,
    },
};

pub fn last_day_of_period(period_ym: &str) -> Result<String> {
    let pk = validate_period_key(period_ym)?;
    let year: i32 = pk[0..4]
        .parse()
        .map_err(|_| Error::BadRequest("Format tahun periode tidak valid".into()))?;
    let month: u32 = pk[5..7]
        .parse()
        .map_err(|_| Error::BadRequest("Format bulan periode tidak valid".into()))?;
    let (next_year, next_month) = if month == 12 {
        (year + 1, 1)
    } else {
        (year, month + 1)
    };
    let next_first = NaiveDate::from_ymd_opt(next_year, next_month, 1)
        .ok_or_else(|| Error::BadRequest("Periode tidak valid".into()))?;
    let last = next_first
        .pred_opt()
        .ok_or_else(|| Error::BadRequest("Tanggal akhir periode tidak valid".into()))?;
    Ok(last.format("%Y-%m-%d").to_string())
}

pub fn compute_salary_totals(
    base: i64,
    transport: i64,
    meal: i64,
    position: i64,
    overtime_bonus: i64,
    deductions: i64,
) -> (i64, i64) {
    let gross = base
        .max(0)
        .saturating_add(transport.max(0))
        .saturating_add(meal.max(0))
        .saturating_add(position.max(0))
        .saturating_add(overtime_bonus.max(0));
    let net = gross.saturating_sub(deductions.max(0)).max(0);
    (gross, net)
}

pub struct CreateEmployeeInput {
    pub user_id: Option<i32>,
    pub employee_code: String,
    pub full_name: String,
    pub position: String,
    pub department: Option<String>,
    pub phone: String,
    pub bank_name: String,
    pub bank_account_number: String,
    pub bank_account_holder: String,
    pub employment_status: String,
    pub join_date: String,
    pub base_salary: i64,
    pub transport_allowance: i64,
    pub meal_allowance: i64,
    pub position_allowance: i64,
    pub default_deduction: i64,
    pub payment_account_id: Option<i32>,
    pub notes: String,
}

pub struct UpdateEmployeeInput {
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

#[derive(Debug, Serialize)]
pub struct EmployeeDto {
    #[serde(flatten)]
    pub employee: employees::Model,
    pub linked_user_username: Option<String>,
    pub linked_user_name: Option<String>,
    pub linked_user_role: Option<String>,
    pub linked_user_active: Option<bool>,
}

#[derive(Debug, Serialize)]
pub struct LinkableUserDto {
    pub id: i32,
    pub username: String,
    pub full_name: String,
    pub role: String,
    pub phone: String,
    pub active: bool,
    pub linked_employee_id: Option<i32>,
    pub linked_employee_code: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ImportUsersResult {
    pub created_count: usize,
    pub skipped_count: usize,
    pub created_codes: Vec<String>,
}

pub async fn validate_unique_employee_user_link(
    db: &DatabaseConnection,
    tenant_id: i32,
    user_id: i32,
    exclude_employee_id: Option<i32>,
) -> Result<users::Model> {
    let user = users::Entity::find_by_id(user_id)
        .filter(users::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or_else(|| {
            Error::BadRequest("Akun user login tidak ditemukan pada perusahaan ini".into())
        })?;

    let dup = employees::Entity::find()
        .filter(employees::Column::TenantId.eq(tenant_id))
        .filter(employees::Column::UserId.eq(user_id))
        .one(db)
        .await?;
    if let Some(other) = dup {
        if exclude_employee_id != Some(other.id) {
            return Err(Error::BadRequest(format!(
                "Akun user '@{}' sudah tertaut ke karyawan {} ({})",
                user.username, other.full_name, other.employee_code
            )));
        }
    }
    Ok(user)
}

pub async fn generate_next_employee_code(db: &DatabaseConnection, tenant_id: i32) -> Result<String> {
    let existing: HashSet<String> = employees::Entity::find()
        .filter(employees::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?
        .into_iter()
        .map(|e| e.employee_code.to_uppercase())
        .collect();
    let mut seq = existing.len() + 1;
    loop {
        let code = format!("EMP-{seq:03}");
        if !existing.contains(&code) {
            return Ok(code);
        }
        seq += 1;
    }
}

pub fn default_position_from_role(role: &str) -> &'static str {
    match role.trim().to_lowercase().as_str() {
        "admin" => "Admin",
        "kasir" => "Kasir / Billing",
        "noc" => "NOC",
        "teknisi" => "Teknisi",
        _ => "Staf",
    }
}

pub async fn list_linkable_users(
    db: &DatabaseConnection,
    tenant_id: i32,
) -> Result<Vec<LinkableUserDto>> {
    let user_rows = users::Entity::find()
        .filter(users::Column::TenantId.eq(tenant_id))
        .order_by_asc(users::Column::Username)
        .all(db)
        .await?;
    let emp_rows = employees::Entity::find()
        .filter(employees::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?;
    let mut by_uid: HashMap<i32, (i32, String)> = HashMap::new();
    for e in emp_rows {
        if let Some(uid) = e.user_id {
            by_uid.insert(uid, (e.id, e.employee_code));
        }
    }
    Ok(user_rows
        .into_iter()
        .map(|u| {
            let link = by_uid.get(&u.id);
            LinkableUserDto {
                id: u.id,
                username: u.username,
                full_name: u.full_name,
                role: u.role,
                phone: u.phone,
                active: u.active,
                linked_employee_id: link.map(|x| x.0),
                linked_employee_code: link.map(|x| x.1.clone()),
            }
        })
        .collect())
}

pub async fn import_users_as_employees(
    db: &DatabaseConnection,
    tenant_id: i32,
    user_ids: Vec<i32>,
    default_position: Option<String>,
    default_base_salary: Option<i64>,
) -> Result<ImportUsersResult> {
    let mut created_count = 0usize;
    let mut skipped_count = 0usize;
    let mut created_codes = Vec::new();
    let seen_ids: HashSet<i32> = user_ids.into_iter().collect();

    for uid in seen_ids {
        let Some(u) = users::Entity::find_by_id(uid)
            .filter(users::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?
        else {
            skipped_count += 1;
            continue;
        };
        let already = employees::Entity::find()
            .filter(employees::Column::TenantId.eq(tenant_id))
            .filter(employees::Column::UserId.eq(u.id))
            .one(db)
            .await?;
        if already.is_some() {
            skipped_count += 1;
            continue;
        }
        let code = generate_next_employee_code(db, tenant_id).await?;
        let display_name = if u.full_name.trim().is_empty() {
            u.username.clone()
        } else {
            u.full_name.clone()
        };
        let pos = default_position
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| default_position_from_role(&u.role))
            .to_string();
        let created = create_employee(
            db,
            tenant_id,
            CreateEmployeeInput {
                user_id: Some(u.id),
                employee_code: code.clone(),
                full_name: display_name,
                position: pos,
                department: None,
                phone: u.phone,
                bank_name: String::new(),
                bank_account_number: String::new(),
                bank_account_holder: String::new(),
                employment_status: if u.active { "active".into() } else { "inactive".into() },
                join_date: today_wib().format("%Y-%m-%d").to_string(),
                base_salary: default_base_salary.unwrap_or(0).max(0),
                transport_allowance: 0,
                meal_allowance: 0,
                position_allowance: 0,
                default_deduction: 0,
                payment_account_id: None,
                notes: format!("Diimpor dari akun user @{}", u.username),
            },
        )
        .await?;
        created_codes.push(created.employee_code);
        created_count += 1;
    }

    Ok(ImportUsersResult {
        created_count,
        skipped_count,
        created_codes,
    })
}

pub async fn get_my_payroll_slips(
    db: &DatabaseConnection,
    tenant_id: i32,
    user_id: i32,
) -> Result<Vec<PayrollRecordDto>> {
    let Some(emp) = employees::Entity::find()
        .filter(employees::Column::TenantId.eq(tenant_id))
        .filter(employees::Column::UserId.eq(user_id))
        .one(db)
        .await?
    else {
        return Ok(Vec::new());
    };

    let recs = payroll_records::Entity::find()
        .filter(payroll_records::Column::TenantId.eq(tenant_id))
        .filter(payroll_records::Column::EmployeeId.eq(emp.id))
        .filter(payroll_records::Column::Status.eq("paid"))
        .order_by_desc(payroll_records::Column::PeriodYm)
        .order_by_desc(payroll_records::Column::Id)
        .all(db)
        .await?;

    let acc_map: HashMap<i32, finance_accounts::Model> = finance_accounts::Entity::find()
        .filter(finance_accounts::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?
        .into_iter()
        .map(|a| (a.id, a))
        .collect();
    let jrn_ids: Vec<i32> = recs
        .iter()
        .flat_map(|r| [r.journal_entry_id, r.accrual_journal_entry_id])
        .flatten()
        .collect();
    let jrn_map: HashMap<i32, String> = if jrn_ids.is_empty() {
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

    Ok(recs
        .into_iter()
        .map(|r| {
            let pay_acc = r.payment_account_id.and_then(|aid| acc_map.get(&aid));
            PayrollRecordDto {
                id: r.id,
                employee_id: r.employee_id,
                employee_code: emp.employee_code.clone(),
                full_name: emp.full_name.clone(),
                position: emp.position.clone(),
                department: emp.department.clone(),
                bank_name: emp.bank_name.clone(),
                bank_account_number: emp.bank_account_number.clone(),
                bank_account_holder: emp.bank_account_holder.clone(),
                period_ym: r.period_ym,
                base_salary: r.base_salary,
                transport_allowance: r.transport_allowance,
                meal_allowance: r.meal_allowance,
                position_allowance: r.position_allowance,
                overtime_bonus: r.overtime_bonus,
                deductions_total: r.deductions_total,
                gross_salary: r.gross_salary,
                net_salary: r.net_salary,
                status: r.status,
                approved_at: r.approved_at.map(|d| d.to_rfc3339()),
                accrual_journal_entry_id: r.accrual_journal_entry_id,
                accrual_journal_entry_number: r
                    .accrual_journal_entry_id
                    .and_then(|jid| jrn_map.get(&jid).cloned()),
                paid_at: r.paid_at.map(|d| d.to_rfc3339()),
                payment_date: r.payment_date,
                payment_account_id: r.payment_account_id,
                payment_account_code: pay_acc.map(|a| a.code.clone()),
                payment_account_name: pay_acc.map(|a| a.name.clone()),
                journal_entry_id: r.journal_entry_id,
                journal_entry_number: r.journal_entry_id.and_then(|jid| jrn_map.get(&jid).cloned()),
                notes: r.notes,
            }
        })
        .collect())
}

pub async fn list_employees(
    db: &DatabaseConnection,
    tenant_id: i32,
    status_filter: Option<&str>,
    search: Option<&str>,
) -> Result<Vec<EmployeeDto>> {
    let mut q = employees::Entity::find()
        .filter(employees::Column::TenantId.eq(tenant_id))
        .order_by_asc(employees::Column::FullName)
        .order_by_asc(employees::Column::Id);
    if let Some(st) = status_filter
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
    {
        q = q.filter(employees::Column::EmploymentStatus.eq(st));
    }
    let rows = q.all(db).await?;
    let user_map: HashMap<i32, users::Model> = users::Entity::find()
        .filter(users::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?
        .into_iter()
        .map(|u| (u.id, u))
        .collect();
    let sq = search
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);
    Ok(rows
        .into_iter()
        .filter(|e| {
            let Some(ref q) = sq else {
                return true;
            };
            let u = e.user_id.and_then(|uid| user_map.get(&uid));
            e.full_name.to_lowercase().contains(q)
                || e.employee_code.to_lowercase().contains(q)
                || e.position.to_lowercase().contains(q)
                || e.department.as_deref().unwrap_or("").to_lowercase().contains(q)
                || e.phone.to_lowercase().contains(q)
                || u.is_some_and(|x| x.username.to_lowercase().contains(q))
        })
        .map(|e| {
            let u = e.user_id.and_then(|uid| user_map.get(&uid));
            EmployeeDto {
                linked_user_username: u.map(|x| x.username.clone()),
                linked_user_name: u.map(|x| x.full_name.clone()),
                linked_user_role: u.map(|x| x.role.clone()),
                linked_user_active: u.map(|x| x.active),
                employee: e,
            }
        })
        .collect())
}

pub async fn create_employee(
    db: &DatabaseConnection,
    tenant_id: i32,
    input: CreateEmployeeInput,
) -> Result<employees::Model> {
    let code = input.employee_code.trim().to_uppercase();
    let name = input.full_name.trim();
    if code.is_empty() {
        return Err(Error::BadRequest("Kode / NIK karyawan wajib diisi".into()));
    }
    if name.is_empty() {
        return Err(Error::BadRequest("Nama lengkap karyawan wajib diisi".into()));
    }
    let dup = employees::Entity::find()
        .filter(employees::Column::TenantId.eq(tenant_id))
        .filter(employees::Column::EmployeeCode.eq(&code))
        .one(db)
        .await?;
    if dup.is_some() {
        return Err(Error::BadRequest(format!(
            "Kode karyawan '{code}' sudah terdaftar"
        )));
    }
    let status = if input.employment_status.trim().eq_ignore_ascii_case("inactive") {
        "inactive".to_string()
    } else {
        "active".to_string()
    };
    if let Some(uid) = input.user_id {
        let _ = validate_unique_employee_user_link(db, tenant_id, uid, None).await?;
    }
    if let Some(pid) = input.payment_account_id {
        let acc = finance_accounts::Entity::find_by_id(pid)
            .filter(finance_accounts::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?;
        if acc.is_none() {
            return Err(Error::BadRequest("Akun kas/bank default tidak ditemukan".into()));
        }
    }
    let now = Utc::now().fixed_offset();
    let created = employees::ActiveModel {
        tenant_id: Set(tenant_id),
        user_id: Set(input.user_id),
        employee_code: Set(code),
        full_name: Set(name.to_string()),
        position: Set(if input.position.trim().is_empty() {
            "Teknisi".into()
        } else {
            input.position.trim().to_string()
        }),
        department: Set(input.department.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())),
        phone: Set(input.phone.trim().to_string()),
        bank_name: Set(input.bank_name.trim().to_string()),
        bank_account_number: Set(input.bank_account_number.trim().to_string()),
        bank_account_holder: Set(input.bank_account_holder.trim().to_string()),
        employment_status: Set(status),
        join_date: Set(input.join_date.trim().to_string()),
        base_salary: Set(input.base_salary.max(0)),
        transport_allowance: Set(input.transport_allowance.max(0)),
        meal_allowance: Set(input.meal_allowance.max(0)),
        position_allowance: Set(input.position_allowance.max(0)),
        default_deduction: Set(input.default_deduction.max(0)),
        payment_account_id: Set(input.payment_account_id),
        notes: Set(input.notes.trim().to_string()),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(created)
}

pub async fn update_employee(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    input: UpdateEmployeeInput,
) -> Result<employees::Model> {
    let existing = employees::Entity::find_by_id(id)
        .filter(employees::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    if let Some(ref raw_code) = input.employee_code {
        let code = raw_code.trim().to_uppercase();
        if !code.is_empty() && code != existing.employee_code {
            let dup = employees::Entity::find()
                .filter(employees::Column::TenantId.eq(tenant_id))
                .filter(employees::Column::EmployeeCode.eq(&code))
                .one(db)
                .await?;
            if dup.is_some() {
                return Err(Error::BadRequest(format!(
                    "Kode karyawan '{code}' sudah digunakan"
                )));
            }
        }
    }

    if let Some(Some(uid)) = input.user_id {
        let _ = validate_unique_employee_user_link(db, tenant_id, uid, Some(existing.id)).await?;
    }

    if let Some(Some(pid)) = input.payment_account_id {
        let acc = finance_accounts::Entity::find_by_id(pid)
            .filter(finance_accounts::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?;
        if acc.is_none() {
            return Err(Error::BadRequest("Akun kas/bank default tidak ditemukan".into()));
        }
    }

    let mut am: employees::ActiveModel = existing.into_active_model();
    if let Some(u) = input.user_id {
        am.user_id = Set(u);
    }
    if let Some(c) = input.employee_code.map(|s| s.trim().to_uppercase()).filter(|s| !s.is_empty()) {
        am.employee_code = Set(c);
    }
    if let Some(n) = input.full_name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        am.full_name = Set(n);
    }
    if let Some(p) = input.position.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        am.position = Set(p);
    }
    if let Some(d) = input.department {
        am.department = Set(d.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    }
    if let Some(ph) = input.phone {
        am.phone = Set(ph.trim().to_string());
    }
    if let Some(bn) = input.bank_name {
        am.bank_name = Set(bn.trim().to_string());
    }
    if let Some(ba) = input.bank_account_number {
        am.bank_account_number = Set(ba.trim().to_string());
    }
    if let Some(bh) = input.bank_account_holder {
        am.bank_account_holder = Set(bh.trim().to_string());
    }
    if let Some(st) = input.employment_status {
        am.employment_status = Set(if st.trim().eq_ignore_ascii_case("inactive") {
            "inactive".into()
        } else {
            "active".into()
        });
    }
    if let Some(jd) = input.join_date {
        am.join_date = Set(jd.trim().to_string());
    }
    if let Some(v) = input.base_salary {
        am.base_salary = Set(v.max(0));
    }
    if let Some(v) = input.transport_allowance {
        am.transport_allowance = Set(v.max(0));
    }
    if let Some(v) = input.meal_allowance {
        am.meal_allowance = Set(v.max(0));
    }
    if let Some(v) = input.position_allowance {
        am.position_allowance = Set(v.max(0));
    }
    if let Some(v) = input.default_deduction {
        am.default_deduction = Set(v.max(0));
    }
    if let Some(pid) = input.payment_account_id {
        am.payment_account_id = Set(pid);
    }
    if let Some(notes) = input.notes {
        am.notes = Set(notes.trim().to_string());
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    Ok(am.update(db).await?)
}

pub async fn toggle_employee_status(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
) -> Result<employees::Model> {
    let existing = employees::Entity::find_by_id(id)
        .filter(employees::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;
    let next = if existing.employment_status == "active" {
        "inactive"
    } else {
        "active"
    };
    let mut am: employees::ActiveModel = existing.into_active_model();
    am.employment_status = Set(next.to_string());
    am.updated_at = Set(Utc::now().fixed_offset());
    Ok(am.update(db).await?)
}

pub async fn delete_employee(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
) -> Result<()> {
    let existing = employees::Entity::find_by_id(id)
        .filter(employees::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;
    let paid_cnt = payroll_records::Entity::find()
        .filter(payroll_records::Column::TenantId.eq(tenant_id))
        .filter(payroll_records::Column::EmployeeId.eq(existing.id))
        .filter(payroll_records::Column::Status.is_in(["approved", "paid"]))
        .count(db)
        .await?;
    if paid_cnt > 0 {
        return Err(Error::BadRequest(
            "Karyawan sudah memiliki riwayat payroll diakui/dibayar dan tidak dapat dihapus. Ubah status menjadi Nonaktif.".into(),
        ));
    }
    // Clean up any draft/void records first so FK Restrict succeeds cleanly
    payroll_records::Entity::delete_many()
        .filter(payroll_records::Column::TenantId.eq(tenant_id))
        .filter(payroll_records::Column::EmployeeId.eq(existing.id))
        .exec(db)
        .await?;
    employees::Entity::delete_by_id(existing.id).exec(db).await?;
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct PayrollRecordDto {
    pub id: i32,
    pub employee_id: i32,
    pub employee_code: String,
    pub full_name: String,
    pub position: String,
    pub department: Option<String>,
    pub bank_name: String,
    pub bank_account_number: String,
    pub bank_account_holder: String,
    pub period_ym: String,
    pub base_salary: i64,
    pub transport_allowance: i64,
    pub meal_allowance: i64,
    pub position_allowance: i64,
    pub overtime_bonus: i64,
    pub deductions_total: i64,
    pub gross_salary: i64,
    pub net_salary: i64,
    pub status: String,
    pub approved_at: Option<String>,
    pub accrual_journal_entry_id: Option<i32>,
    pub accrual_journal_entry_number: Option<String>,
    pub paid_at: Option<String>,
    pub payment_date: Option<String>,
    pub payment_account_id: Option<i32>,
    pub payment_account_code: Option<String>,
    pub payment_account_name: Option<String>,
    pub journal_entry_id: Option<i32>,
    pub journal_entry_number: Option<String>,
    pub notes: String,
}

#[derive(Debug, Serialize)]
pub struct PayrollSummaryDto {
    pub period_ym: String,
    pub active_employees: usize,
    pub draft_count: usize,
    pub draft_total: i64,
    pub approved_count: usize,
    pub approved_total: i64,
    pub paid_count: usize,
    pub paid_total: i64,
    pub void_count: usize,
    pub total_expense_month: i64,
}

#[derive(Debug, Serialize)]
pub struct PayrollOverviewResponse {
    pub period_ym: String,
    pub summary: PayrollSummaryDto,
    pub records: Vec<PayrollRecordDto>,
}

pub async fn get_payroll_overview(
    db: &DatabaseConnection,
    tenant_id: i32,
    period_ym: &str,
) -> Result<PayrollOverviewResponse> {
    let pk = validate_period_key(period_ym)?;
    let emps = employees::Entity::find()
        .filter(employees::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?;
    let active_employees = emps
        .iter()
        .filter(|e| e.employment_status == "active")
        .count();
    let emp_map: HashMap<i32, employees::Model> =
        emps.into_iter().map(|e| (e.id, e)).collect();

    let recs = payroll_records::Entity::find()
        .filter(payroll_records::Column::TenantId.eq(tenant_id))
        .filter(payroll_records::Column::PeriodYm.eq(&pk))
        .order_by_asc(payroll_records::Column::Id)
        .all(db)
        .await?;

    let acc_map: HashMap<i32, finance_accounts::Model> = finance_accounts::Entity::find()
        .filter(finance_accounts::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?
        .into_iter()
        .map(|a| (a.id, a))
        .collect();

    let jrn_ids: Vec<i32> = recs
        .iter()
        .flat_map(|r| [r.journal_entry_id, r.accrual_journal_entry_id])
        .flatten()
        .collect();
    let jrn_map: HashMap<i32, String> = if jrn_ids.is_empty() {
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

    let mut draft_count = 0usize;
    let mut draft_total = 0i64;
    let mut approved_count = 0usize;
    let mut approved_total = 0i64;
    let mut paid_count = 0usize;
    let mut paid_total = 0i64;
    let mut void_count = 0usize;

    let mut records = Vec::with_capacity(recs.len());
    for r in recs {
        match r.status.as_str() {
            "draft" => {
                draft_count += 1;
                draft_total += r.net_salary;
            }
            "approved" => {
                approved_count += 1;
                approved_total += r.net_salary;
            }
            "paid" => {
                paid_count += 1;
                paid_total += r.net_salary;
            }
            "void" => void_count += 1,
            _ => {}
        }
        let emp = emp_map.get(&r.employee_id);
        let pay_acc = r.payment_account_id.and_then(|aid| acc_map.get(&aid));
        records.push(PayrollRecordDto {
            id: r.id,
            employee_id: r.employee_id,
            employee_code: emp.map(|e| e.employee_code.clone()).unwrap_or_default(),
            full_name: emp.map(|e| e.full_name.clone()).unwrap_or_default(),
            position: emp.map(|e| e.position.clone()).unwrap_or_default(),
            department: emp.and_then(|e| e.department.clone()),
            bank_name: emp.map(|e| e.bank_name.clone()).unwrap_or_default(),
            bank_account_number: emp.map(|e| e.bank_account_number.clone()).unwrap_or_default(),
            bank_account_holder: emp.map(|e| e.bank_account_holder.clone()).unwrap_or_default(),
            period_ym: r.period_ym,
            base_salary: r.base_salary,
            transport_allowance: r.transport_allowance,
            meal_allowance: r.meal_allowance,
            position_allowance: r.position_allowance,
            overtime_bonus: r.overtime_bonus,
            deductions_total: r.deductions_total,
            gross_salary: r.gross_salary,
            net_salary: r.net_salary,
            status: r.status,
            approved_at: r.approved_at.map(|d| d.to_rfc3339()),
            accrual_journal_entry_id: r.accrual_journal_entry_id,
            accrual_journal_entry_number: r
                .accrual_journal_entry_id
                .and_then(|jid| jrn_map.get(&jid).cloned()),
            paid_at: r.paid_at.map(|d| d.to_rfc3339()),
            payment_date: r.payment_date,
            payment_account_id: r.payment_account_id,
            payment_account_code: pay_acc.map(|a| a.code.clone()),
            payment_account_name: pay_acc.map(|a| a.name.clone()),
            journal_entry_id: r.journal_entry_id,
            journal_entry_number: r.journal_entry_id.and_then(|jid| jrn_map.get(&jid).cloned()),
            notes: r.notes,
        });
    }

    Ok(PayrollOverviewResponse {
        period_ym: pk.clone(),
        summary: PayrollSummaryDto {
            period_ym: pk,
            active_employees,
            draft_count,
            draft_total,
            approved_count,
            approved_total,
            paid_count,
            paid_total,
            void_count,
            total_expense_month: draft_total + approved_total + paid_total,
        },
        records,
    })
}

#[derive(Debug, Serialize)]
pub struct GeneratePayrollReport {
    pub period_ym: String,
    pub created_count: usize,
    pub skipped_count: usize,
}

pub async fn generate_payroll(
    db: &DatabaseConnection,
    tenant_id: i32,
    period_ym: &str,
) -> Result<GeneratePayrollReport> {
    let pk = validate_period_key(period_ym)?;
    let txn = db.begin().await?;
    check_period_open(&txn, tenant_id, &pk).await?;

    let active_emps = employees::Entity::find()
        .filter(employees::Column::TenantId.eq(tenant_id))
        .filter(employees::Column::EmploymentStatus.eq("active"))
        .order_by_asc(employees::Column::Id)
        .all(&txn)
        .await?;

    let existing_active: HashSet<i32> = payroll_records::Entity::find()
        .filter(payroll_records::Column::TenantId.eq(tenant_id))
        .filter(payroll_records::Column::PeriodYm.eq(&pk))
        .filter(payroll_records::Column::Status.ne("void"))
        .all(&txn)
        .await?
        .into_iter()
        .map(|r| r.employee_id)
        .collect();

    let now = Utc::now().fixed_offset();
    let mut created_count = 0usize;
    let mut skipped_count = 0usize;

    for e in active_emps {
        if existing_active.contains(&e.id) {
            skipped_count += 1;
            continue;
        }
        let (gross, net) = compute_salary_totals(
            e.base_salary,
            e.transport_allowance,
            e.meal_allowance,
            e.position_allowance,
            0,
            e.default_deduction,
        );
        payroll_records::ActiveModel {
            tenant_id: Set(tenant_id),
            employee_id: Set(e.id),
            period_ym: Set(pk.clone()),
            base_salary: Set(e.base_salary),
            transport_allowance: Set(e.transport_allowance),
            meal_allowance: Set(e.meal_allowance),
            position_allowance: Set(e.position_allowance),
            overtime_bonus: Set(0),
            deductions_total: Set(e.default_deduction),
            gross_salary: Set(gross),
            net_salary: Set(net),
            status: Set("draft".to_string()),
            approved_at: Set(None),
            accrual_journal_entry_id: Set(None),
            paid_at: Set(None),
            payment_date: Set(None),
            payment_account_id: Set(e.payment_account_id),
            journal_entry_id: Set(None),
            notes: Set(String::new()),
            created_at: Set(now),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&txn)
        .await?;
        created_count += 1;
    }

    txn.commit().await?;
    Ok(GeneratePayrollReport {
        period_ym: pk,
        created_count,
        skipped_count,
    })
}

pub async fn update_payroll_draft(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    overtime_bonus: Option<i64>,
    deductions_total: Option<i64>,
    notes: Option<String>,
) -> Result<payroll_records::Model> {
    let existing = payroll_records::Entity::find_by_id(id)
        .filter(payroll_records::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;
    if existing.status != "draft" {
        return Err(Error::BadRequest(
            "Hanya payroll berstatus draft yang dapat diubah".into(),
        ));
    }
    let next_ot = overtime_bonus.unwrap_or(existing.overtime_bonus).max(0);
    let next_ded = deductions_total.unwrap_or(existing.deductions_total).max(0);
    let (gross, net) = compute_salary_totals(
        existing.base_salary,
        existing.transport_allowance,
        existing.meal_allowance,
        existing.position_allowance,
        next_ot,
        next_ded,
    );
    let mut am: payroll_records::ActiveModel = existing.into_active_model();
    am.overtime_bonus = Set(next_ot);
    am.deductions_total = Set(next_ded);
    am.gross_salary = Set(gross);
    am.net_salary = Set(net);
    if let Some(n) = notes {
        am.notes = Set(n.trim().to_string());
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    Ok(am.update(db).await?)
}

#[derive(Debug, Serialize)]
pub struct ApprovePayrollResult {
    pub record: payroll_records::Model,
    pub accrual_journal_entry_number: Option<String>,
}

pub async fn approve_payroll(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    approved_by: &str,
) -> Result<ApprovePayrollResult> {
    ensure_default_coa_for_tenant(db, tenant_id).await?;
    let txn = db.begin().await?;
    let rec = payroll_records::Entity::find_by_id(id)
        .filter(payroll_records::Column::TenantId.eq(tenant_id))
        .one(&txn)
        .await?
        .ok_or(Error::NotFound)?;
    if rec.status != "draft" {
        return Err(Error::BadRequest(format!(
            "Hanya payroll berstatus 'draft' yang dapat disetujui (status saat ini: '{}')",
            rec.status
        )));
    }
    if rec.net_salary <= 0 {
        return Err(Error::BadRequest(
            "Gaji bersih (net salary) harus lebih dari Rp 0 untuk disetujui & diakui sebagai beban"
                .into(),
        ));
    }

    check_period_open(&txn, tenant_id, &rec.period_ym).await?;
    let accrual_date = last_day_of_period(&rec.period_ym)?;

    let salary_acc = get_account_by_code(&txn, tenant_id, CODE_EXP_SALARY).await?;
    let payable_acc = get_account_by_code(&txn, tenant_id, CODE_SALARY_PAYABLE).await?;
    let emp = employees::Entity::find_by_id(rec.employee_id)
        .filter(employees::Column::TenantId.eq(tenant_id))
        .one(&txn)
        .await?;
    let emp_label = emp
        .as_ref()
        .map(|e| format!("{} ({})", e.full_name, e.employee_code))
        .unwrap_or_else(|| format!("Karyawan #{}", rec.employee_id));

    let desc = format!("Akrual beban gaji {} periode {}", emp_label, rec.period_ym);
    let acc_jrn = post_journal_in_txn(
        &txn,
        PostJournalRequest {
            tenant_id,
            router_id: None,
            entry_date: accrual_date,
            description: desc.clone(),
            source_type: "payroll_accrual".to_string(),
            source_id: Some(rec.id),
            transaction_type_code: Some("GAJI".to_string()),
            attachment_filename: None,
            created_by: approved_by.to_string(),
            lines: vec![
                JournalLineInput {
                    account_id: salary_acc.id,
                    debit: rec.net_salary,
                    credit: 0,
                    memo: desc.clone(),
                },
                JournalLineInput {
                    account_id: payable_acc.id,
                    debit: 0,
                    credit: rec.net_salary,
                    memo: desc,
                },
            ],
        },
    )
    .await?;

    let now = Utc::now().fixed_offset();
    let mut am: payroll_records::ActiveModel = rec.into_active_model();
    am.status = Set("approved".to_string());
    am.approved_at = Set(Some(now));
    am.accrual_journal_entry_id = Set(Some(acc_jrn.id));
    am.updated_at = Set(now);
    let updated = am.update(&txn).await?;

    txn.commit().await?;
    Ok(ApprovePayrollResult {
        record: updated,
        accrual_journal_entry_number: Some(acc_jrn.entry_number),
    })
}

#[derive(Debug, Serialize)]
pub struct BatchApprovePayrollResult {
    pub period_ym: String,
    pub approved_count: usize,
    pub total_approved: i64,
    pub skipped_count: usize,
}

pub async fn approve_payroll_batch(
    db: &DatabaseConnection,
    tenant_id: i32,
    period_ym: &str,
    approved_by: &str,
) -> Result<BatchApprovePayrollResult> {
    let pk = validate_period_key(period_ym)?;
    let drafts = payroll_records::Entity::find()
        .filter(payroll_records::Column::TenantId.eq(tenant_id))
        .filter(payroll_records::Column::PeriodYm.eq(&pk))
        .filter(payroll_records::Column::Status.eq("draft"))
        .order_by_asc(payroll_records::Column::Id)
        .all(db)
        .await?;

    let mut approved_count = 0usize;
    let mut total_approved = 0i64;
    let mut skipped_count = 0usize;

    for d in drafts {
        if d.net_salary <= 0 {
            skipped_count += 1;
            continue;
        }
        let res = approve_payroll(db, tenant_id, d.id, approved_by).await?;
        approved_count += 1;
        total_approved += res.record.net_salary;
    }

    Ok(BatchApprovePayrollResult {
        period_ym: pk,
        approved_count,
        total_approved,
        skipped_count,
    })
}

#[derive(Debug, Serialize)]
pub struct PayPayrollResult {
    pub record: payroll_records::Model,
    pub journal_entry_number: Option<String>,
    pub accrual_journal_entry_number: Option<String>,
}

pub async fn pay_payroll(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    payment_account_id: Option<i32>,
    payment_date_opt: Option<String>,
    paid_by: &str,
) -> Result<PayPayrollResult> {
    ensure_default_coa_for_tenant(db, tenant_id).await?;
    let txn = db.begin().await?;
    let rec = payroll_records::Entity::find_by_id(id)
        .filter(payroll_records::Column::TenantId.eq(tenant_id))
        .one(&txn)
        .await?
        .ok_or(Error::NotFound)?;
    if rec.status != "draft" && rec.status != "approved" {
        return Err(Error::BadRequest(format!(
            "Payroll sudah berstatus '{}', tidak dapat dibayar ulang",
            rec.status
        )));
    }
    if rec.net_salary <= 0 {
        return Err(Error::BadRequest(
            "Gaji bersih (net salary) harus lebih dari Rp 0 untuk dibayarkan".into(),
        ));
    }

    let payment_date = payment_date_opt
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| today_wib().format("%Y-%m-%d").to_string());
    let payment_ym = period_key_from_date(&payment_date)?;

    let cash_acc_id = match payment_account_id.or(rec.payment_account_id) {
        Some(aid) => {
            let acc = finance_accounts::Entity::find_by_id(aid)
                .filter(finance_accounts::Column::TenantId.eq(tenant_id))
                .one(&txn)
                .await?
                .ok_or_else(|| Error::BadRequest("Akun kas/bank pembayaran tidak ditemukan".into()))?;
            if acc.is_header {
                return Err(Error::BadRequest("Akun kas/bank tidak boleh akun header".into()));
            }
            acc.id
        }
        None => get_account_by_code(&txn, tenant_id, "1103").await?.id,
    };

    let emp = employees::Entity::find_by_id(rec.employee_id)
        .filter(employees::Column::TenantId.eq(tenant_id))
        .one(&txn)
        .await?;
    let emp_label = emp
        .as_ref()
        .map(|e| format!("{} ({})", e.full_name, e.employee_code))
        .unwrap_or_else(|| format!("Karyawan #{}", rec.employee_id));

    let now = Utc::now().fixed_offset();
    let mut accrual_jrn_id = rec.accrual_journal_entry_id;
    let mut accrual_jrn_number: Option<String> = None;
    let mut approved_at_val = rec.approved_at;

    let pay_jrn = if rec.status == "approved" {
        // Already accrued -> settle 2103 Hutang Gaji Karyawan -> Kas/Bank on payment_date
        check_period_open(&txn, tenant_id, &payment_ym).await?;
        let payable_acc = get_account_by_code(&txn, tenant_id, CODE_SALARY_PAYABLE).await?;
        if let Some(aid) = accrual_jrn_id {
            accrual_jrn_number = journal_entries::Entity::find_by_id(aid)
                .filter(journal_entries::Column::TenantId.eq(tenant_id))
                .one(&txn)
                .await?
                .map(|j| j.entry_number);
        }
        let desc = format!("Pelunasan hutang gaji {} periode {}", emp_label, rec.period_ym);
        post_journal_in_txn(
            &txn,
            PostJournalRequest {
                tenant_id,
                router_id: None,
                entry_date: payment_date.clone(),
                description: desc.clone(),
                source_type: "payroll".to_string(),
                source_id: Some(rec.id),
                transaction_type_code: Some("GAJI".to_string()),
                attachment_filename: None,
                created_by: paid_by.to_string(),
                lines: vec![
                    JournalLineInput {
                        account_id: payable_acc.id,
                        debit: rec.net_salary,
                        credit: 0,
                        memo: desc.clone(),
                    },
                    JournalLineInput {
                        account_id: cash_acc_id,
                        debit: 0,
                        credit: rec.net_salary,
                        memo: desc,
                    },
                ],
            },
        )
        .await?
    } else if payment_ym != rec.period_ym {
        // Draft paid in a different month -> atomic 2-step accrual + settlement!
        check_period_open(&txn, tenant_id, &rec.period_ym).await?;
        check_period_open(&txn, tenant_id, &payment_ym).await?;
        let salary_acc = get_account_by_code(&txn, tenant_id, CODE_EXP_SALARY).await?;
        let payable_acc = get_account_by_code(&txn, tenant_id, CODE_SALARY_PAYABLE).await?;
        let accrual_date = last_day_of_period(&rec.period_ym)?;

        let acc_desc = format!("Akrual beban gaji {} periode {}", emp_label, rec.period_ym);
        let acc_jrn = post_journal_in_txn(
            &txn,
            PostJournalRequest {
                tenant_id,
                router_id: None,
                entry_date: accrual_date,
                description: acc_desc.clone(),
                source_type: "payroll_accrual".to_string(),
                source_id: Some(rec.id),
                transaction_type_code: Some("GAJI".to_string()),
                attachment_filename: None,
                created_by: paid_by.to_string(),
                lines: vec![
                    JournalLineInput {
                        account_id: salary_acc.id,
                        debit: rec.net_salary,
                        credit: 0,
                        memo: acc_desc.clone(),
                    },
                    JournalLineInput {
                        account_id: payable_acc.id,
                        debit: 0,
                        credit: rec.net_salary,
                        memo: acc_desc,
                    },
                ],
            },
        )
        .await?;
        accrual_jrn_id = Some(acc_jrn.id);
        accrual_jrn_number = Some(acc_jrn.entry_number);
        approved_at_val = Some(now);

        let pay_desc = format!("Pelunasan hutang gaji {} periode {}", emp_label, rec.period_ym);
        post_journal_in_txn(
            &txn,
            PostJournalRequest {
                tenant_id,
                router_id: None,
                entry_date: payment_date.clone(),
                description: pay_desc.clone(),
                source_type: "payroll".to_string(),
                source_id: Some(rec.id),
                transaction_type_code: Some("GAJI".to_string()),
                attachment_filename: None,
                created_by: paid_by.to_string(),
                lines: vec![
                    JournalLineInput {
                        account_id: payable_acc.id,
                        debit: rec.net_salary,
                        credit: 0,
                        memo: pay_desc.clone(),
                    },
                    JournalLineInput {
                        account_id: cash_acc_id,
                        debit: 0,
                        credit: rec.net_salary,
                        memo: pay_desc,
                    },
                ],
            },
        )
        .await?
    } else {
        // Draft paid in the same month -> single direct journal Dr 5104 / Cr Kas/Bank
        check_period_open(&txn, tenant_id, &rec.period_ym).await?;
        let salary_acc = get_account_by_code(&txn, tenant_id, CODE_EXP_SALARY).await?;
        let desc = format!("Pembayaran gaji {} periode {}", emp_label, rec.period_ym);
        post_journal_in_txn(
            &txn,
            PostJournalRequest {
                tenant_id,
                router_id: None,
                entry_date: payment_date.clone(),
                description: desc.clone(),
                source_type: "payroll".to_string(),
                source_id: Some(rec.id),
                transaction_type_code: Some("GAJI".to_string()),
                attachment_filename: None,
                created_by: paid_by.to_string(),
                lines: vec![
                    JournalLineInput {
                        account_id: salary_acc.id,
                        debit: rec.net_salary,
                        credit: 0,
                        memo: desc.clone(),
                    },
                    JournalLineInput {
                        account_id: cash_acc_id,
                        debit: 0,
                        credit: rec.net_salary,
                        memo: desc,
                    },
                ],
            },
        )
        .await?
    };

    let mut am: payroll_records::ActiveModel = rec.into_active_model();
    am.status = Set("paid".to_string());
    am.approved_at = Set(approved_at_val);
    am.accrual_journal_entry_id = Set(accrual_jrn_id);
    am.paid_at = Set(Some(now));
    am.payment_date = Set(Some(payment_date));
    am.payment_account_id = Set(Some(cash_acc_id));
    am.journal_entry_id = Set(Some(pay_jrn.id));
    am.updated_at = Set(now);
    let updated = am.update(&txn).await?;

    txn.commit().await?;
    Ok(PayPayrollResult {
        record: updated,
        journal_entry_number: Some(pay_jrn.entry_number),
        accrual_journal_entry_number: accrual_jrn_number,
    })
}

#[derive(Debug, Serialize)]
pub struct BatchPayPayrollResult {
    pub period_ym: String,
    pub paid_count: usize,
    pub total_paid: i64,
    pub skipped_count: usize,
}

pub async fn pay_payroll_batch(
    db: &DatabaseConnection,
    tenant_id: i32,
    period_ym: &str,
    payment_account_id: Option<i32>,
    payment_date_opt: Option<String>,
    paid_by: &str,
) -> Result<BatchPayPayrollResult> {
    let pk = validate_period_key(period_ym)?;
    let targets = payroll_records::Entity::find()
        .filter(payroll_records::Column::TenantId.eq(tenant_id))
        .filter(payroll_records::Column::PeriodYm.eq(&pk))
        .filter(payroll_records::Column::Status.is_in(["draft", "approved"]))
        .order_by_asc(payroll_records::Column::Id)
        .all(db)
        .await?;

    let mut paid_count = 0usize;
    let mut total_paid = 0i64;
    let mut skipped_count = 0usize;

    for d in targets {
        if d.net_salary <= 0 {
            skipped_count += 1;
            continue;
        }
        let res = pay_payroll(
            db,
            tenant_id,
            d.id,
            payment_account_id,
            payment_date_opt.clone(),
            paid_by,
        )
        .await?;
        paid_count += 1;
        total_paid += res.record.net_salary;
    }

    Ok(BatchPayPayrollResult {
        period_ym: pk,
        paid_count,
        total_paid,
        skipped_count,
    })
}

pub async fn void_payroll(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    voided_by: &str,
    reason: &str,
) -> Result<payroll_records::Model> {
    let txn = db.begin().await?;
    let rec = payroll_records::Entity::find_by_id(id)
        .filter(payroll_records::Column::TenantId.eq(tenant_id))
        .one(&txn)
        .await?
        .ok_or(Error::NotFound)?;

    if rec.status == "void" {
        return Err(Error::BadRequest("Payroll sudah berstatus void".into()));
    }

    let clean_reason = if reason.trim().is_empty() {
        "Koreksi"
    } else {
        reason.trim()
    };

    if rec.status == "approved" {
        check_period_open(&txn, tenant_id, &rec.period_ym).await?;
        if let Some(aid) = rec.accrual_journal_entry_id {
            void_journal_in_txn(
                &txn,
                tenant_id,
                aid,
                voided_by,
                &format!("Void akrual payroll #{} ({})", rec.id, clean_reason),
            )
            .await?;
        }
    } else if rec.status == "paid" {
        if let Some(ref pd) = rec.payment_date {
            if let Ok(pay_ym) = period_key_from_date(pd) {
                check_period_open(&txn, tenant_id, &pay_ym).await?;
            }
        }
        if let Some(jid) = rec.journal_entry_id {
            void_journal_in_txn(
                &txn,
                tenant_id,
                jid,
                voided_by,
                &format!("Void pelunasan payroll #{} ({})", rec.id, clean_reason),
            )
            .await?;
        }
        if let Some(aid) = rec.accrual_journal_entry_id {
            check_period_open(&txn, tenant_id, &rec.period_ym).await?;
            void_journal_in_txn(
                &txn,
                tenant_id,
                aid,
                voided_by,
                &format!("Void akrual payroll #{} ({})", rec.id, clean_reason),
            )
            .await?;
        } else {
            check_period_open(&txn, tenant_id, &rec.period_ym).await?;
        }
    }

    let mut am: payroll_records::ActiveModel = rec.into_active_model();
    am.status = Set("void".to_string());
    am.updated_at = Set(Utc::now().fixed_offset());
    if !reason.trim().is_empty() {
        let cur = am.notes.as_ref().clone();
        am.notes = Set(if cur.is_empty() {
            format!("VOID: {}", reason.trim())
        } else {
            format!("{cur} | VOID: {}", reason.trim())
        });
    }
    let updated = am.update(&txn).await?;
    txn.commit().await?;
    Ok(updated)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{accounting_periods, journal_lines, tenants};
    use migration::{Migrator, MigratorTrait};
    use sea_orm::Database;

    async fn setup_db() -> (DatabaseConnection, i32) {
        let db = Database::connect("sqlite::memory:").await.unwrap();
        Migrator::up(&db, None).await.unwrap();
        let now = Utc::now().fixed_offset();
        for (tid, code) in [(1, "t1"), (2, "t2")] {
            if tenants::Entity::find_by_id(tid).one(&db).await.unwrap().is_none() {
                tenants::ActiveModel {
                    id: Set(tid),
                    company_code: Set(code.into()),
                    company_name: Set(format!("ISP {tid}")),
                    status: Set("active".into()),
                    created_at: Set(now),
                    updated_at: Set(now),
                    ..Default::default()
                }
                .insert(&db)
                .await
                .unwrap();
            }
        }
        ensure_default_coa_for_tenant(&db, 1).await.unwrap();
        let bank_id = finance_accounts::Entity::find()
            .filter(finance_accounts::Column::TenantId.eq(1))
            .filter(finance_accounts::Column::Code.eq("1103"))
            .one(&db)
            .await
            .unwrap()
            .unwrap()
            .id;
        (db, bank_id)
    }

    #[tokio::test]
    async fn full_payroll_lifecycle_anti_dup_coa_5104_period_lock_void_reversal_and_tenant_isolation() {
        let (db, bank_id) = setup_db().await;

        let e1 = create_employee(
            &db,
            1,
            CreateEmployeeInput {
                user_id: None,
                employee_code: "EMP-001".into(),
                full_name: "Andi Teknisi".into(),
                position: "Teknisi".into(),
                department: Some("Lapangan".into()),
                phone: "0812345".into(),
                bank_name: "BRI".into(),
                bank_account_number: "1234567890".into(),
                bank_account_holder: "Andi".into(),
                employment_status: "active".into(),
                join_date: "2026-01-01".into(),
                base_salary: 2_500_000,
                transport_allowance: 300_000,
                meal_allowance: 200_000,
                position_allowance: 0,
                default_deduction: 100_000,
                payment_account_id: Some(bank_id),
                notes: "".into(),
            },
        )
        .await
        .unwrap();

        // Tenant 2 isolation
        assert!(list_employees(&db, 2, None, None).await.unwrap().is_empty());
        assert!(delete_employee(&db, 2, e1.id).await.is_err());

        // Generate payroll idempotently
        let g1 = generate_payroll(&db, 1, "2027-01").await.unwrap();
        assert_eq!((g1.created_count, g1.skipped_count), (1, 0));
        let g2 = generate_payroll(&db, 1, "2027-01").await.unwrap();
        assert_eq!((g2.created_count, g2.skipped_count), (0, 1));

        // Update draft (add overtime 250k)
        let ov = get_payroll_overview(&db, 1, "2027-01").await.unwrap();
        let rec_id = ov.records[0].id;
        assert_eq!(ov.records[0].net_salary, 2_900_000);
        let upd = update_payroll_draft(&db, 1, rec_id, Some(250_000), Some(150_000), Some("Lembur gangguan".into()))
            .await
            .unwrap();
        assert_eq!(upd.gross_salary, 3_250_000);
        assert_eq!(upd.net_salary, 3_100_000);

        // Pay payroll -> balanced journal Dr 5104 / Cr 1103
        let paid = pay_payroll(&db, 1, rec_id, Some(bank_id), Some("2027-01-25".into()), "admin")
            .await
            .unwrap();
        assert_eq!(paid.record.status, "paid");
        let jid = paid.record.journal_entry_id.unwrap();
        let jlines = journal_lines::Entity::find()
            .filter(journal_lines::Column::JournalEntryId.eq(jid))
            .all(&db)
            .await
            .unwrap();
        assert_eq!(jlines.iter().map(|l| l.debit).sum::<i64>(), 3_100_000);
        assert_eq!(jlines.iter().map(|l| l.credit).sum::<i64>(), 3_100_000);
        let salary_acc_id = finance_accounts::Entity::find()
            .filter(finance_accounts::Column::TenantId.eq(1))
            .filter(finance_accounts::Column::Code.eq(CODE_EXP_SALARY))
            .one(&db)
            .await
            .unwrap()
            .unwrap()
            .id;
        assert!(jlines.iter().any(|l| l.account_id == salary_acc_id && l.debit == 3_100_000));

        // Cannot delete employee with paid payroll
        assert!(delete_employee(&db, 1, e1.id).await.is_err());

        // Cannot pay twice
        assert!(pay_payroll(&db, 1, rec_id, Some(bank_id), None, "admin").await.is_err());

        // Void paid payroll -> creates reversal journal!
        let voided = void_payroll(&db, 1, rec_id, "admin", "Salah nominal").await.unwrap();
        assert_eq!(voided.status, "void");
        let rev = journal_entries::Entity::find()
            .filter(journal_entries::Column::ReversedEntryId.eq(jid))
            .one(&db)
            .await
            .unwrap();
        assert!(rev.is_some());

        // After voiding, partial unique index allows re-generating for same month!
        let g3 = generate_payroll(&db, 1, "2027-01").await.unwrap();
        assert_eq!(g3.created_count, 1);

        // Closed period blocks payroll generation & payment
        accounting_periods::ActiveModel {
            tenant_id: Set(1),
            period_key: Set("2026-12".into()),
            is_closed: Set(true),
            closed_by: Set(Some("admin".into())),
            closed_at: Set(Some(Utc::now().fixed_offset())),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();
        assert!(generate_payroll(&db, 1, "2026-12").await.is_err());
    }

    #[tokio::test]
    async fn links_users_uniquely_imports_idempotently_and_scopes_my_slips_to_paid_own_records() {
        let (db, bank_id) = setup_db().await;
        let now = Utc::now().fixed_offset();

        let mk_user = |tid: i32, uname: &str, role: &str| users::ActiveModel {
            tenant_id: Set(tid),
            is_platform_admin: Set(false),
            pid: Set(uuid::Uuid::new_v4().to_string()),
            username: Set(uname.into()),
            password_hash: Set("h".into()),
            role: Set(role.into()),
            full_name: Set(format!("User {uname}")),
            phone: Set("0811".into()),
            active: Set(true),
            created_at: Set(now),
            updated_at: Set(now),
            ..Default::default()
        };
        let u1 = mk_user(1, "budi_tek", "teknisi").insert(&db).await.unwrap();
        let u2 = mk_user(1, "siti_kasir", "kasir").insert(&db).await.unwrap();
        let u_other_tenant = mk_user(2, "other_t2", "teknisi").insert(&db).await.unwrap();

        // Cross-tenant link MUST fail
        assert!(create_employee(
            &db,
            1,
            CreateEmployeeInput {
                user_id: Some(u_other_tenant.id),
                employee_code: "EMP-999".into(),
                full_name: "Cross".into(),
                position: "Teknisi".into(),
                department: None,
                phone: "".into(),
                bank_name: "".into(),
                bank_account_number: "".into(),
                bank_account_holder: "".into(),
                employment_status: "active".into(),
                join_date: "2027-01-01".into(),
                base_salary: 1_000_000,
                transport_allowance: 0,
                meal_allowance: 0,
                position_allowance: 0,
                default_deduction: 0,
                payment_account_id: None,
                notes: "".into(),
            },
        )
        .await
        .is_err());

        // Import u1 & u2 idempotently
        let imp1 = import_users_as_employees(&db, 1, vec![u1.id, u2.id, u_other_tenant.id], None, Some(2_000_000))
            .await
            .unwrap();
        assert_eq!(imp1.created_count, 2);
        assert_eq!(imp1.skipped_count, 1);

        let imp2 = import_users_as_employees(&db, 1, vec![u1.id, u2.id], None, Some(2_000_000))
            .await
            .unwrap();
        assert_eq!(imp2.created_count, 0);
        assert_eq!(imp2.skipped_count, 2);

        // Duplicate user link on another employee MUST fail
        assert!(create_employee(
            &db,
            1,
            CreateEmployeeInput {
                user_id: Some(u1.id),
                employee_code: "EMP-DUP".into(),
                full_name: "Dup".into(),
                position: "Teknisi".into(),
                department: None,
                phone: "".into(),
                bank_name: "".into(),
                bank_account_number: "".into(),
                bank_account_holder: "".into(),
                employment_status: "active".into(),
                join_date: "2027-01-01".into(),
                base_salary: 1_000_000,
                transport_allowance: 0,
                meal_allowance: 0,
                position_allowance: 0,
                default_deduction: 0,
                payment_account_id: None,
                notes: "".into(),
            },
        )
        .await
        .is_err());

        // Generate payroll -> drafts NOT visible in my-slips
        generate_payroll(&db, 1, "2027-01").await.unwrap();
        assert!(get_my_payroll_slips(&db, 1, u1.id).await.unwrap().is_empty());

        // Pay only u1's payroll -> u1 sees 1 paid slip, u2 sees 0!
        let ov = get_payroll_overview(&db, 1, "2027-01").await.unwrap();
        let u1_emp_id = list_employees(&db, 1, None, None)
            .await
            .unwrap()
            .into_iter()
            .find(|e| e.employee.user_id == Some(u1.id))
            .unwrap()
            .employee
            .id;
        let u1_rec_id = ov.records.iter().find(|r| r.employee_id == u1_emp_id).unwrap().id;
        pay_payroll(&db, 1, u1_rec_id, Some(bank_id), Some("2027-01-25".into()), "admin")
            .await
            .unwrap();

        let slips_u1 = get_my_payroll_slips(&db, 1, u1.id).await.unwrap();
        assert_eq!(slips_u1.len(), 1);
        assert_eq!(slips_u1[0].status, "paid");
        assert!(get_my_payroll_slips(&db, 1, u2.id).await.unwrap().is_empty());
        assert!(get_my_payroll_slips(&db, 2, u1.id).await.unwrap().is_empty());
    }

    #[tokio::test]
    async fn accrual_two_step_cross_month_direct_pay_anti_dup_and_void_reversals() {
        use crate::services::finance_service::{get_balance_sheet, get_profit_and_loss};

        let (db, bank_id) = setup_db().await;

        // Leap year & month-end helper checks
        assert_eq!(last_day_of_period("2026-12").unwrap(), "2026-12-31");
        assert_eq!(last_day_of_period("2024-02").unwrap(), "2024-02-29");
        assert_eq!(last_day_of_period("2027-02").unwrap(), "2027-02-28");
        assert_eq!(last_day_of_period("2027-04").unwrap(), "2027-04-30");

        let e1 = create_employee(
            &db,
            1,
            CreateEmployeeInput {
                user_id: None,
                employee_code: "EMP-A01".into(),
                full_name: "Budi Akrual".into(),
                position: "Teknisi".into(),
                department: Some("NOC".into()),
                phone: "0812".into(),
                bank_name: "BCA".into(),
                bank_account_number: "9988".into(),
                bank_account_holder: "Budi".into(),
                employment_status: "active".into(),
                join_date: "2026-01-01".into(),
                base_salary: 3_000_000,
                transport_allowance: 500_000,
                meal_allowance: 0,
                position_allowance: 0,
                default_deduction: 0,
                payment_account_id: Some(bank_id),
                notes: "".into(),
            },
        )
        .await
        .unwrap();

        let e2 = create_employee(
            &db,
            1,
            CreateEmployeeInput {
                user_id: None,
                employee_code: "EMP-A02".into(),
                full_name: "Sari Direct".into(),
                position: "Admin".into(),
                department: Some("Finance".into()),
                phone: "0813".into(),
                bank_name: "BRI".into(),
                bank_account_number: "7766".into(),
                bank_account_holder: "Sari".into(),
                employment_status: "active".into(),
                join_date: "2026-01-01".into(),
                base_salary: 2_000_000,
                transport_allowance: 0,
                meal_allowance: 0,
                position_allowance: 0,
                default_deduction: 0,
                payment_account_id: Some(bank_id),
                notes: "".into(),
            },
        )
        .await
        .unwrap();

        let salary_acc_id = finance_accounts::Entity::find()
            .filter(finance_accounts::Column::TenantId.eq(1))
            .filter(finance_accounts::Column::Code.eq(CODE_EXP_SALARY))
            .one(&db)
            .await
            .unwrap()
            .unwrap()
            .id;
        let payable_acc_id = finance_accounts::Entity::find()
            .filter(finance_accounts::Column::TenantId.eq(1))
            .filter(finance_accounts::Column::Code.eq(CODE_SALARY_PAYABLE))
            .one(&db)
            .await
            .unwrap()
            .unwrap()
            .id;

        // 1) Generate payroll for Dec 2026
        let gen1 = generate_payroll(&db, 1, "2026-12").await.unwrap();
        assert_eq!(gen1.created_count, 2);

        let ov = get_payroll_overview(&db, 1, "2026-12").await.unwrap();
        let rec1_id = ov.records.iter().find(|r| r.employee_id == e1.id).unwrap().id;
        let rec2_id = ov.records.iter().find(|r| r.employee_id == e2.id).unwrap().id;

        // 2) Approve rec1 (2-step accrual): dated 2026-12-31, Dr 5104 / Cr 2103
        let app = approve_payroll(&db, 1, rec1_id, "admin").await.unwrap();
        assert_eq!(app.record.status, "approved");
        assert!(app.record.approved_at.is_some());
        let acc_jrn_id = app.record.accrual_journal_entry_id.unwrap();
        let acc_jrn = journal_entries::Entity::find_by_id(acc_jrn_id)
            .one(&db)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(acc_jrn.entry_date, "2026-12-31");
        let acc_lines = journal_lines::Entity::find()
            .filter(journal_lines::Column::JournalEntryId.eq(acc_jrn_id))
            .all(&db)
            .await
            .unwrap();
        assert!(acc_lines.iter().any(|l| l.account_id == salary_acc_id && l.debit == 3_500_000));
        assert!(acc_lines.iter().any(|l| l.account_id == payable_acc_id && l.credit == 3_500_000));

        // Anti-dup: generate_payroll must skip approved records too!
        let gen2 = generate_payroll(&db, 1, "2026-12").await.unwrap();
        assert_eq!((gen2.created_count, gen2.skipped_count), (0, 2));

        // Check overview summary reflects approved count & total
        let ov_after_app = get_payroll_overview(&db, 1, "2026-12").await.unwrap();
        assert_eq!(ov_after_app.summary.draft_count, 1);
        assert_eq!(ov_after_app.summary.approved_count, 1);
        assert_eq!(ov_after_app.summary.approved_total, 3_500_000);
        assert_eq!(ov_after_app.summary.total_expense_month, 5_500_000);

        // Balance sheet as of 2026-12-31 shows 2103 Hutang Gaji = 3,500,000
        let bs_dec = get_balance_sheet(&db, 1, None, "2026-12-31".into()).await.unwrap();
        let liab_dec = bs_dec
            .liabilities
            .iter()
            .find(|r| r.code == CODE_SALARY_PAYABLE)
            .map(|r| r.balance)
            .unwrap_or(0);
        assert_eq!(liab_dec, 3_500_000);

        // 3) Pay approved rec1 on 2027-01-02 -> Dr 2103 / Cr 1103 (no duplicate expense!)
        let paid1 = pay_payroll(
            &db,
            1,
            rec1_id,
            Some(bank_id),
            Some("2027-01-02".into()),
            "admin",
        )
        .await
        .unwrap();
        assert_eq!(paid1.record.status, "paid");
        assert_eq!(paid1.record.payment_date.as_deref(), Some("2027-01-02"));
        assert!(paid1.accrual_journal_entry_number.is_some());
        let pay1_jrn_id = paid1.record.journal_entry_id.unwrap();
        let pay1_lines = journal_lines::Entity::find()
            .filter(journal_lines::Column::JournalEntryId.eq(pay1_jrn_id))
            .all(&db)
            .await
            .unwrap();
        assert!(pay1_lines.iter().any(|l| l.account_id == payable_acc_id && l.debit == 3_500_000));
        assert!(pay1_lines.iter().any(|l| l.account_id == bank_id && l.credit == 3_500_000));

        // 4) Pay draft rec2 directly across months (2026-12 -> 2027-01-03) -> atomic 2 journals!
        let paid2 = pay_payroll(
            &db,
            1,
            rec2_id,
            Some(bank_id),
            Some("2027-01-03".into()),
            "admin",
        )
        .await
        .unwrap();
        assert_eq!(paid2.record.status, "paid");
        assert!(paid2.record.accrual_journal_entry_id.is_some());
        assert!(paid2.record.journal_entry_id.is_some());
        assert!(paid2.accrual_journal_entry_number.is_some());
        assert!(paid2.journal_entry_number.is_some());
        let acc2_jrn = journal_entries::Entity::find_by_id(paid2.record.accrual_journal_entry_id.unwrap())
            .one(&db)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(acc2_jrn.entry_date, "2026-12-31");

        // Verify P&L Dec 2026 = 5,500,000 expense, P&L Jan 2027 = 0 expense, BS 2103 on Jan 2027 = 0!
        let pnl_dec = get_profit_and_loss(&db, 1, None, "2026-12-01".into(), "2026-12-31".into())
            .await
            .unwrap();
        assert_eq!(pnl_dec.total_expense, 5_500_000);
        let pnl_jan = get_profit_and_loss(&db, 1, None, "2027-01-01".into(), "2027-01-31".into())
            .await
            .unwrap();
        assert_eq!(pnl_jan.total_expense, 0);
        let bs_jan = get_balance_sheet(&db, 1, None, "2027-01-31".into()).await.unwrap();
        let liab_jan = bs_jan
            .liabilities
            .iter()
            .find(|r| r.code == CODE_SALARY_PAYABLE)
            .map(|r| r.balance)
            .unwrap_or(0);
        assert_eq!(liab_jan, 0);

        // 5) Void paid cross-month rec2 -> reverses BOTH accrual and settlement journals!
        let v2 = void_payroll(&db, 1, rec2_id, "admin", "Batal transfer").await.unwrap();
        assert_eq!(v2.status, "void");
        let rev_count = journal_entries::Entity::find()
            .filter(journal_entries::Column::ReversedEntryId.is_in([
                paid2.record.journal_entry_id.unwrap(),
                paid2.record.accrual_journal_entry_id.unwrap(),
            ]))
            .count(&db)
            .await
            .unwrap();
        assert_eq!(rev_count, 2);

        // 6) Approve & void an approved record for Feb 2027 -> reverses accrual journal + respects period lock
        generate_payroll(&db, 1, "2027-02").await.unwrap();
        let ov_feb = get_payroll_overview(&db, 1, "2027-02").await.unwrap();
        let feb_rec_id = ov_feb.records[0].id;
        let feb_app = approve_payroll(&db, 1, feb_rec_id, "admin").await.unwrap();
        let feb_acc_jid = feb_app.record.accrual_journal_entry_id.unwrap();
        let feb_void = void_payroll(&db, 1, feb_rec_id, "admin", "Salah data").await.unwrap();
        assert_eq!(feb_void.status, "void");
        assert!(journal_entries::Entity::find()
            .filter(journal_entries::Column::ReversedEntryId.eq(feb_acc_jid))
            .one(&db)
            .await
            .unwrap()
            .is_some());

        // Period lock blocks approve
        generate_payroll(&db, 1, "2027-03").await.unwrap();
        let ov_mar = get_payroll_overview(&db, 1, "2027-03").await.unwrap();
        let mar_rec_id = ov_mar.records[0].id;
        accounting_periods::ActiveModel {
            tenant_id: Set(1),
            period_key: Set("2027-03".into()),
            is_closed: Set(true),
            closed_by: Set(Some("admin".into())),
            closed_at: Set(Some(Utc::now().fixed_offset())),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();
        assert!(approve_payroll(&db, 1, mar_rec_id, "admin").await.is_err());
    }
}
