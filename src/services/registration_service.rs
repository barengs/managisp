use chrono::{NaiveDate, Utc};
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, ConnectionTrait, EntityTrait, IntoActiveModel, PaginatorTrait,
    QueryFilter, QueryOrder, Set, TransactionTrait,
};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

use crate::{
    models::{
        customer_registration_logs, customer_registrations, employees, ppp_secrets,
        registration_fee_settings, routers, users,
    },
    services::{
        finance_service::today_wib,
        registration_fee_service::{
            calculate_registration_fee, get_or_create_registration_fee_settings,
            record_registration_fee_for_secret, RecordRegistrationFeeInput,
        },
        router_conn::connect_router,
    },
};

pub const VALID_STATUSES: &[&str] = &[
    "registered",
    "survey",
    "assigned",
    "in_progress",
    "completed",
    "cancelled",
];

fn normalize_payment_mode(raw: Option<&str>, net_fee: i64) -> String {
    if net_fee <= 0 {
        return "free".to_string();
    }
    match raw.map(str::trim).map(str::to_lowercase).as_deref() {
        Some("invoice_unpaid") => "invoice_unpaid".to_string(),
        Some("free") => "free".to_string(),
        _ => "paid_now".to_string(),
    }
}

pub const PPPOE_USERNAME_PATTERN: &str = "{SEQ}{YYYY}{MM}{DD}_{NAMA}";
const PPPOE_USERNAME_MAX_LEN: usize = 48;

pub fn sanitize_pppoe_customer_name(raw: &str, space_mode: &str) -> String {
    let upper = raw.trim().to_ascii_uppercase();
    let compact = space_mode.trim().eq_ignore_ascii_case("compact");
    let mut out = String::with_capacity(upper.len());
    let mut prev_underscore = false;

    for ch in upper.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_underscore = false;
        } else if !compact && !out.is_empty() && !prev_underscore {
            out.push('_');
            prev_underscore = true;
        }
    }

    let cleaned = out.trim_matches('_').to_string();
    if cleaned.is_empty() {
        "PELANGGAN".to_string()
    } else {
        cleaned
    }
}

pub fn format_pppoe_username(
    seq: u64,
    seq_digits: i32,
    date_part: &str,
    raw_name: &str,
    space_mode: &str,
) -> (String, String) {
    let width = seq_digits.clamp(1, 6) as usize;
    let seq_str = format!("{seq:0width$}");
    let prefix = format!("{seq_str}{date_part}_");
    let max_name_len = PPPOE_USERNAME_MAX_LEN.saturating_sub(prefix.len()).max(4);
    let mut safe_name = sanitize_pppoe_customer_name(raw_name, space_mode);
    if safe_name.len() > max_name_len {
        safe_name.truncate(max_name_len);
        safe_name = safe_name.trim_end_matches('_').to_string();
        if safe_name.is_empty() {
            safe_name = "PELANGGAN"[..max_name_len.min("PELANGGAN".len())].to_string();
        }
    }
    (format!("{prefix}{safe_name}"), safe_name)
}

pub fn extract_pppoe_sequence(username: &str) -> Option<u64> {
    let trimmed = username.trim();
    let underscore_idx = trimmed.find('_')?;
    if underscore_idx < 9 {
        return None;
    }
    let prefix = &trimmed[..underscore_idx];
    if !prefix.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let date_part = &prefix[prefix.len() - 8..];
    if NaiveDate::parse_from_str(date_part, "%Y%m%d").is_err() {
        return None;
    }
    let seq_part = &prefix[..prefix.len() - 8];
    let seq = seq_part.parse::<u64>().ok()?;
    if seq == 0 {
        None
    } else {
        Some(seq)
    }
}

pub fn resolve_pppoe_date_part(date_opt: Option<&str>) -> Result<String> {
    let Some(raw) = date_opt.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(today_wib().format("%Y%m%d").to_string());
    };
    if let Ok(d) = NaiveDate::parse_from_str(raw, "%Y-%m-%d") {
        return Ok(d.format("%Y%m%d").to_string());
    }
    if raw.len() == 8 {
        if let Ok(d) = NaiveDate::parse_from_str(raw, "%Y%m%d") {
            return Ok(d.format("%Y%m%d").to_string());
        }
    }
    Err(Error::BadRequest(
        "Format tanggal harus YYYY-MM-DD atau YYYYMMDD".into(),
    ))
}

#[derive(Debug, Clone, Serialize)]
pub struct SuggestedPppoeUsernameDto {
    pub suggested_username: String,
    pub sequence: u64,
    pub date_part: String,
    pub sanitized_name: String,
    pub auto_enabled: bool,
    pub pattern: String,
}

async fn resolve_unique_pppoe_username_on_conn(
    conn: &impl ConnectionTrait,
    tenant_id: i32,
    settings: &registration_fee_settings::Model,
    customer_name: &str,
    date_part: &str,
) -> Result<SuggestedPppoeUsernameDto> {
    let router_ids: Vec<i32> = routers::Entity::find()
        .filter(routers::Column::TenantId.eq(tenant_id))
        .all(conn)
        .await?
        .into_iter()
        .map(|r| r.id)
        .collect();

    let mut used_upper: HashSet<String> = HashSet::new();
    let mut max_seq: u64 = 0;

    if !router_ids.is_empty() {
        let secret_rows = ppp_secrets::Entity::find()
            .filter(ppp_secrets::Column::RouterId.is_in(router_ids))
            .all(conn)
            .await?;
        for s in secret_rows {
            let uname = s.name.trim();
            if !uname.is_empty() {
                used_upper.insert(uname.to_ascii_uppercase());
                if let Some(seq) = extract_pppoe_sequence(uname) {
                    max_seq = max_seq.max(seq);
                }
            }
        }
    }

    let reg_rows = customer_registrations::Entity::find()
        .filter(customer_registrations::Column::TenantId.eq(tenant_id))
        .filter(customer_registrations::Column::Status.ne("cancelled"))
        .all(conn)
        .await?;
    for r in reg_rows {
        if let Some(uname) = r.desired_username.as_deref().map(str::trim).filter(|s| !s.is_empty())
        {
            used_upper.insert(uname.to_ascii_uppercase());
            if let Some(seq) = extract_pppoe_sequence(uname) {
                max_seq = max_seq.max(seq);
            }
        }
    }

    let configured_next = settings.pppoe_username_next_seq.max(1) as u64;
    let mut seq = (max_seq.saturating_add(1)).max(configured_next).max(1);
    let seq_digits = settings.pppoe_username_seq_digits.clamp(1, 6);
    let space_mode = if settings
        .pppoe_username_name_space_mode
        .trim()
        .eq_ignore_ascii_case("compact")
    {
        "compact"
    } else {
        "underscore"
    };

    let (suggested_username, sanitized_name) = loop {
        let (cand, sname) =
            format_pppoe_username(seq, seq_digits, date_part, customer_name, space_mode);
        if !used_upper.contains(&cand.to_ascii_uppercase()) {
            break (cand, sname);
        }
        seq = seq.saturating_add(1);
    };

    Ok(SuggestedPppoeUsernameDto {
        suggested_username,
        sequence: seq,
        date_part: date_part.to_string(),
        sanitized_name,
        auto_enabled: settings.pppoe_auto_username_enabled,
        pattern: PPPOE_USERNAME_PATTERN.to_string(),
    })
}

pub async fn resolve_next_pppoe_sequence(
    db: &DatabaseConnection,
    tenant_id: i32,
) -> Result<u64> {
    let settings = get_or_create_registration_fee_settings(db, tenant_id).await?;
    let date_part = today_wib().format("%Y%m%d").to_string();
    let res =
        resolve_unique_pppoe_username_on_conn(db, tenant_id, &settings, "NAMA", &date_part).await?;
    Ok(res.sequence)
}

pub async fn suggest_pppoe_username(
    db: &DatabaseConnection,
    tenant_id: i32,
    customer_name: &str,
    date_opt: Option<&str>,
) -> Result<SuggestedPppoeUsernameDto> {
    let settings = get_or_create_registration_fee_settings(db, tenant_id).await?;
    let date_part = resolve_pppoe_date_part(date_opt)?;
    resolve_unique_pppoe_username_on_conn(db, tenant_id, &settings, customer_name, &date_part).await
}

fn random_password() -> String {
    Uuid::new_v4().simple().to_string()[..10].to_string()
}

async fn write_log(
    db: &impl sea_orm::ConnectionTrait,
    tenant_id: i32,
    registration_id: i32,
    from_status: Option<&str>,
    to_status: &str,
    actor_user_id: Option<i32>,
    actor_name: &str,
    note: &str,
) -> Result<()> {
    customer_registration_logs::ActiveModel {
        tenant_id: Set(tenant_id),
        registration_id: Set(registration_id),
        from_status: Set(from_status.map(String::from)),
        to_status: Set(to_status.to_string()),
        actor_user_id: Set(actor_user_id),
        actor_name: Set(actor_name.to_string()),
        note: Set(note.trim().to_string()),
        created_at: Set(Utc::now().fixed_offset()),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(())
}

async fn next_registration_code(
    db: &impl sea_orm::ConnectionTrait,
    tenant_id: i32,
    period_ym_compact: &str,
) -> Result<String> {
    let prefix = format!("PSB-{period_ym_compact}-");
    let count = customer_registrations::Entity::find()
        .filter(customer_registrations::Column::TenantId.eq(tenant_id))
        .filter(customer_registrations::Column::RegistrationCode.starts_with(&prefix))
        .count(db)
        .await?;
    let mut seq = count + 1;
    loop {
        let code = format!("{prefix}{seq:04}");
        let exists = customer_registrations::Entity::find()
            .filter(customer_registrations::Column::TenantId.eq(tenant_id))
            .filter(customer_registrations::Column::RegistrationCode.eq(&code))
            .one(db)
            .await?;
        if exists.is_none() {
            return Ok(code);
        }
        seq += 1;
    }
}

#[derive(Debug, Serialize)]
pub struct TechnicianOptionDto {
    pub employee_id: i32,
    pub employee_code: String,
    pub full_name: String,
    pub position: String,
    pub user_id: Option<i32>,
    pub username: Option<String>,
}

pub async fn list_technician_options(
    db: &DatabaseConnection,
    tenant_id: i32,
) -> Result<Vec<TechnicianOptionDto>> {
    let emps = employees::Entity::find()
        .filter(employees::Column::TenantId.eq(tenant_id))
        .filter(employees::Column::EmploymentStatus.eq("active"))
        .order_by_asc(employees::Column::FullName)
        .all(db)
        .await?;
    let user_map: HashMap<i32, users::Model> = users::Entity::find()
        .filter(users::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?
        .into_iter()
        .map(|u| (u.id, u))
        .collect();

    Ok(emps
        .into_iter()
        .map(|e| {
            let u = e.user_id.and_then(|uid| user_map.get(&uid));
            TechnicianOptionDto {
                employee_id: e.id,
                employee_code: e.employee_code,
                full_name: e.full_name,
                position: e.position,
                user_id: e.user_id,
                username: u.map(|x| x.username.clone()),
            }
        })
        .collect())
}

#[derive(Debug, Serialize)]
pub struct CustomerRegistrationDto {
    #[serde(flatten)]
    pub registration: customer_registrations::Model,
    pub router_name: Option<String>,
    pub assigned_employee_name: Option<String>,
    pub assigned_employee_code: Option<String>,
    pub assigned_user_username: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct RegistrationSummaryDto {
    pub total: usize,
    pub registered: usize,
    pub survey: usize,
    pub assigned: usize,
    pub in_progress: usize,
    pub completed: usize,
    pub cancelled: usize,
}

#[derive(Debug, Serialize)]
pub struct RegistrationListResponse {
    pub summary: RegistrationSummaryDto,
    pub items: Vec<CustomerRegistrationDto>,
}

#[derive(Debug, Serialize)]
pub struct RegistrationDetailResponse {
    #[serde(flatten)]
    pub item: CustomerRegistrationDto,
    pub logs: Vec<customer_registration_logs::Model>,
}

pub struct RegistrationListFilter {
    pub status: Option<String>,
    pub assigned_employee_id: Option<i32>,
    pub mine: bool,
    pub current_user_id: i32,
    pub search: Option<String>,
}

pub async fn list_registrations(
    db: &DatabaseConnection,
    tenant_id: i32,
    filter: RegistrationListFilter,
) -> Result<RegistrationListResponse> {
    let all = customer_registrations::Entity::find()
        .filter(customer_registrations::Column::TenantId.eq(tenant_id))
        .order_by_desc(customer_registrations::Column::Id)
        .all(db)
        .await?;

    let router_map: HashMap<i32, String> = routers::Entity::find()
        .filter(routers::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?
        .into_iter()
        .map(|r| (r.id, r.hotspot_name))
        .collect();
    let emp_rows = employees::Entity::find()
        .filter(employees::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?;
    let my_emp_ids: std::collections::HashSet<i32> = emp_rows
        .iter()
        .filter(|e| e.user_id == Some(filter.current_user_id))
        .map(|e| e.id)
        .collect();
    let emp_map: HashMap<i32, employees::Model> =
        emp_rows.into_iter().map(|e| (e.id, e)).collect();
    let user_map: HashMap<i32, String> = users::Entity::find()
        .filter(users::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?
        .into_iter()
        .map(|u| (u.id, u.username))
        .collect();

    let mut summary = RegistrationSummaryDto {
        total: all.len(),
        registered: 0,
        survey: 0,
        assigned: 0,
        in_progress: 0,
        completed: 0,
        cancelled: 0,
    };
    for r in &all {
        match r.status.as_str() {
            "registered" => summary.registered += 1,
            "survey" => summary.survey += 1,
            "assigned" => summary.assigned += 1,
            "in_progress" => summary.in_progress += 1,
            "completed" => summary.completed += 1,
            "cancelled" => summary.cancelled += 1,
            _ => {}
        }
    }

    let status_f = filter
        .status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
        .map(str::to_lowercase);
    let search_q = filter
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);

    let items = all
        .into_iter()
        .filter(|r| {
            if let Some(ref sf) = status_f {
                if r.status != *sf {
                    return false;
                }
            }
            if let Some(eid) = filter.assigned_employee_id {
                if r.assigned_employee_id != Some(eid) {
                    return false;
                }
            }
            if filter.mine {
                let by_user = r.assigned_user_id == Some(filter.current_user_id);
                let by_emp = r
                    .assigned_employee_id
                    .is_some_and(|eid| my_emp_ids.contains(&eid));
                if !by_user && !by_emp {
                    return false;
                }
            }
            if let Some(ref sq) = search_q {
                let matched = r.customer_name.to_lowercase().contains(sq)
                    || r.registration_code.to_lowercase().contains(sq)
                    || r.phone.to_lowercase().contains(sq)
                    || r.address.to_lowercase().contains(sq)
                    || r.ppp_profile.to_lowercase().contains(sq);
                if !matched {
                    return false;
                }
            }
            true
        })
        .map(|r| {
            let emp = r.assigned_employee_id.and_then(|eid| emp_map.get(&eid));
            CustomerRegistrationDto {
                router_name: r.router_id.and_then(|rid| router_map.get(&rid).cloned()),
                assigned_employee_name: emp.map(|e| e.full_name.clone()),
                assigned_employee_code: emp.map(|e| e.employee_code.clone()),
                assigned_user_username: r
                    .assigned_user_id
                    .and_then(|uid| user_map.get(&uid).cloned()),
                registration: r,
            }
        })
        .collect();

    Ok(RegistrationListResponse { summary, items })
}

pub async fn get_registration_detail(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
) -> Result<RegistrationDetailResponse> {
    let reg = customer_registrations::Entity::find_by_id(id)
        .filter(customer_registrations::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    let router_name = match reg.router_id {
        Some(rid) => routers::Entity::find_by_id(rid)
            .filter(routers::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?
            .map(|r| r.hotspot_name),
        None => None,
    };
    let emp = match reg.assigned_employee_id {
        Some(eid) => employees::Entity::find_by_id(eid)
            .filter(employees::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?,
        None => None,
    };
    let uname = match reg.assigned_user_id {
        Some(uid) => users::Entity::find_by_id(uid)
            .filter(users::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?
            .map(|u| u.username),
        None => None,
    };
    let logs = customer_registration_logs::Entity::find()
        .filter(customer_registration_logs::Column::TenantId.eq(tenant_id))
        .filter(customer_registration_logs::Column::RegistrationId.eq(reg.id))
        .order_by_asc(customer_registration_logs::Column::Id)
        .all(db)
        .await?;

    Ok(RegistrationDetailResponse {
        item: CustomerRegistrationDto {
            router_name,
            assigned_employee_name: emp.as_ref().map(|e| e.full_name.clone()),
            assigned_employee_code: emp.as_ref().map(|e| e.employee_code.clone()),
            assigned_user_username: uname,
            registration: reg,
        },
        logs,
    })
}

pub struct CreateRegistrationInput {
    pub customer_name: String,
    pub phone: String,
    pub email: Option<String>,
    pub address: String,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub location_note: Option<String>,
    pub odp_info: Option<String>,
    pub router_id: Option<i32>,
    pub ppp_profile: String,
    pub desired_username: Option<String>,
    pub desired_password: Option<String>,
    pub service_type: Option<String>,
    pub registration_fee: Option<i64>,
    pub discount_amount: Option<i64>,
    pub discount_reason: Option<String>,
    pub payment_mode: Option<String>,
    pub scheduled_at: Option<String>,
    pub field_notes: Option<String>,
}

pub async fn create_registration(
    db: &DatabaseConnection,
    tenant_id: i32,
    input: CreateRegistrationInput,
    actor_user_id: Option<i32>,
    actor_name: &str,
) -> Result<customer_registrations::Model> {
    let cname = input.customer_name.trim();
    if cname.is_empty() {
        return Err(Error::BadRequest("Nama calon pelanggan wajib diisi".into()));
    }
    if let Some(rid) = input.router_id.filter(|&r| r > 0) {
        let r = routers::Entity::find_by_id(rid)
            .filter(routers::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?;
        if r.is_none() {
            return Err(Error::BadRequest("Router / POP tidak ditemukan".into()));
        }
    }

    let today = today_wib().format("%Y-%m-%d").to_string();
    let today_compact = today_wib().format("%Y%m%d").to_string();
    let ym_compact = today_wib().format("%Y%m").to_string();
    let settings = get_or_create_registration_fee_settings(db, tenant_id).await?;

    let (gross_fee, disc_amt, disc_reason) = if input.registration_fee.is_some() || input.discount_amount.is_some() {
        let g = input.registration_fee.unwrap_or(0).max(0);
        let d = input.discount_amount.unwrap_or(0).clamp(0, g);
        (g, d, input.discount_reason.filter(|s| !s.trim().is_empty()))
    } else if settings.is_enabled && settings.default_fee > 0 {
        let calc = calculate_registration_fee(
            settings.default_fee,
            &settings.discount_type,
            settings.discount_value,
            settings.max_discount_amount,
            settings.promo_name.as_deref(),
            settings.promo_start_date.as_deref(),
            settings.promo_end_date.as_deref(),
            &today,
        );
        (calc.gross_amount, calc.discount_amount, calc.promo_label)
    } else {
        (0, 0, None)
    };
    let net_fee = (gross_fee - disc_amt).max(0);
    let pay_mode = normalize_payment_mode(input.payment_mode.as_deref(), net_fee);

    let txn = db.begin().await?;
    let code = next_registration_code(&txn, tenant_id, &ym_compact).await?;
    let resolved_username = match input
        .desired_username
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
    {
        Some(manual) => Some(manual),
        None if settings.pppoe_auto_username_enabled => Some(
            resolve_unique_pppoe_username_on_conn(
                &txn,
                tenant_id,
                &settings,
                cname,
                &today_compact,
            )
            .await?
            .suggested_username,
        ),
        None => None,
    };
    let now = Utc::now().fixed_offset();

    let created = customer_registrations::ActiveModel {
        tenant_id: Set(tenant_id),
        registration_code: Set(code.clone()),
        customer_name: Set(cname.to_string()),
        phone: Set(input.phone.trim().to_string()),
        email: Set(input.email.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())),
        address: Set(input.address.trim().to_string()),
        latitude: Set(input.latitude),
        longitude: Set(input.longitude),
        location_note: Set(input.location_note.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())),
        odp_info: Set(input.odp_info.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())),
        router_id: Set(input.router_id.filter(|&r| r > 0)),
        ppp_profile: Set(input.ppp_profile.trim().to_string()),
        desired_username: Set(resolved_username),
        desired_password: Set(input.desired_password.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())),
        service_type: Set(input.service_type.unwrap_or_else(|| "pppoe".into())),
        registration_fee: Set(gross_fee),
        discount_amount: Set(disc_amt),
        discount_reason: Set(disc_reason),
        net_registration_fee: Set(net_fee),
        payment_mode: Set(pay_mode),
        scheduled_at: Set(input.scheduled_at.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())),
        field_notes: Set(input.field_notes.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())),
        status: Set("registered".to_string()),
        created_by_user_id: Set(actor_user_id),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&txn)
    .await?;

    write_log(
        &txn,
        tenant_id,
        created.id,
        None,
        "registered",
        actor_user_id,
        actor_name,
        &format!("Pendaftaran baru {code} dibuat"),
    )
    .await?;

    txn.commit().await?;
    Ok(created)
}

pub struct UpdateRegistrationInput {
    pub customer_name: Option<String>,
    pub phone: Option<String>,
    pub email: Option<Option<String>>,
    pub address: Option<String>,
    pub latitude: Option<Option<f64>>,
    pub longitude: Option<Option<f64>>,
    pub location_note: Option<Option<String>>,
    pub odp_info: Option<Option<String>>,
    pub router_id: Option<Option<i32>>,
    pub ppp_profile: Option<String>,
    pub desired_username: Option<Option<String>>,
    pub desired_password: Option<Option<String>>,
    pub registration_fee: Option<i64>,
    pub discount_amount: Option<i64>,
    pub discount_reason: Option<Option<String>>,
    pub payment_mode: Option<String>,
    pub scheduled_at: Option<Option<String>>,
    pub field_notes: Option<Option<String>>,
    pub ont_serial_number: Option<Option<String>>,
    pub cable_length_m: Option<Option<i32>>,
    pub odp_port: Option<Option<String>>,
}

pub async fn update_registration(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    input: UpdateRegistrationInput,
) -> Result<customer_registrations::Model> {
    let existing = customer_registrations::Entity::find_by_id(id)
        .filter(customer_registrations::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    if existing.status == "completed" || existing.status == "cancelled" {
        return Err(Error::BadRequest(format!(
            "Pendaftaran berstatus '{}' tidak dapat diedit",
            existing.status
        )));
    }

    if let Some(Some(rid)) = input.router_id {
        if routers::Entity::find_by_id(rid)
            .filter(routers::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?
            .is_none()
        {
            return Err(Error::BadRequest("Router / POP tidak ditemukan".into()));
        }
    }

    let next_gross = input.registration_fee.unwrap_or(existing.registration_fee).max(0);
    let next_disc = input.discount_amount.unwrap_or(existing.discount_amount).clamp(0, next_gross);
    let next_net = (next_gross - next_disc).max(0);
    let next_mode = normalize_payment_mode(
        input.payment_mode.as_deref().or(Some(&existing.payment_mode)),
        next_net,
    );

    let mut am: customer_registrations::ActiveModel = existing.into_active_model();
    if let Some(v) = input.customer_name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()) {
        am.customer_name = Set(v);
    }
    if let Some(v) = input.phone {
        am.phone = Set(v.trim().to_string());
    }
    if let Some(v) = input.email {
        am.email = Set(v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    }
    if let Some(v) = input.address {
        am.address = Set(v.trim().to_string());
    }
    if let Some(v) = input.latitude {
        am.latitude = Set(v);
    }
    if let Some(v) = input.longitude {
        am.longitude = Set(v);
    }
    if let Some(v) = input.location_note {
        am.location_note = Set(v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    }
    if let Some(v) = input.odp_info {
        am.odp_info = Set(v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    }
    if let Some(v) = input.router_id {
        am.router_id = Set(v.filter(|&r| r > 0));
    }
    if let Some(v) = input.ppp_profile {
        am.ppp_profile = Set(v.trim().to_string());
    }
    if let Some(v) = input.desired_username {
        am.desired_username = Set(v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    }
    if let Some(v) = input.desired_password {
        am.desired_password = Set(v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    }
    am.registration_fee = Set(next_gross);
    am.discount_amount = Set(next_disc);
    if let Some(v) = input.discount_reason {
        am.discount_reason = Set(v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    }
    am.net_registration_fee = Set(next_net);
    am.payment_mode = Set(next_mode);
    if let Some(v) = input.scheduled_at {
        am.scheduled_at = Set(v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    }
    if let Some(v) = input.field_notes {
        am.field_notes = Set(v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    }
    if let Some(v) = input.ont_serial_number {
        am.ont_serial_number = Set(v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    }
    if let Some(v) = input.cable_length_m {
        am.cable_length_m = Set(v.filter(|&m| m >= 0));
    }
    if let Some(v) = input.odp_port {
        am.odp_port = Set(v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    Ok(am.update(db).await?)
}

pub async fn assign_registration_technician(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    employee_id: Option<i32>,
    user_id: Option<i32>,
    scheduled_at: Option<String>,
    field_notes: Option<String>,
    actor_user_id: Option<i32>,
    actor_name: &str,
) -> Result<customer_registrations::Model> {
    let existing = customer_registrations::Entity::find_by_id(id)
        .filter(customer_registrations::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    if existing.status == "completed" || existing.status == "cancelled" {
        return Err(Error::BadRequest(format!(
            "Tidak dapat mendelegasikan pendaftaran berstatus '{}'",
            existing.status
        )));
    }

    let (resolved_emp_id, resolved_user_id, target_label) = if let Some(eid) = employee_id {
        let emp = employees::Entity::find_by_id(eid)
            .filter(employees::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?
            .ok_or_else(|| Error::BadRequest("Teknisi / karyawan tidak ditemukan".into()))?;
        let uid = emp.user_id.or(user_id);
        (Some(emp.id), uid, format!("{} ({})", emp.full_name, emp.employee_code))
    } else if let Some(uid) = user_id {
        let u = users::Entity::find_by_id(uid)
            .filter(users::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?
            .ok_or_else(|| Error::BadRequest("User teknisi tidak ditemukan".into()))?;
        let linked_emp = employees::Entity::find()
            .filter(employees::Column::TenantId.eq(tenant_id))
            .filter(employees::Column::UserId.eq(u.id))
            .one(db)
            .await?;
        (linked_emp.map(|e| e.id), Some(u.id), format!("@{}", u.username))
    } else {
        return Err(Error::BadRequest(
            "Pilih minimal satu teknisi (karyawan atau user)".into(),
        ));
    };

    let from_st = existing.status.clone();
    let sched_clean = scheduled_at.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let note_clean = field_notes.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());

    let txn = db.begin().await?;
    let mut am: customer_registrations::ActiveModel = existing.into_active_model();
    am.assigned_employee_id = Set(resolved_emp_id);
    am.assigned_user_id = Set(resolved_user_id);
    if sched_clean.is_some() {
        am.scheduled_at = Set(sched_clean.clone());
    }
    if note_clean.is_some() {
        am.field_notes = Set(note_clean.clone());
    }
    am.status = Set("assigned".to_string());
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&txn).await?;

    let mut log_note = format!("Ditugaskan ke {target_label}");
    if let Some(ref sc) = sched_clean {
        log_note.push_str(&format!(" • Jadwal: {sc}"));
    }
    if let Some(ref fn_txt) = note_clean {
        log_note.push_str(&format!(" — {fn_txt}"));
    }
    write_log(
        &txn,
        tenant_id,
        updated.id,
        Some(&from_st),
        "assigned",
        actor_user_id,
        actor_name,
        &log_note,
    )
    .await?;

    txn.commit().await?;
    Ok(updated)
}

pub async fn transition_registration_status(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    to_status: &str,
    note: Option<String>,
    cancel_reason: Option<String>,
    actor_user_id: Option<i32>,
    actor_name: &str,
) -> Result<customer_registrations::Model> {
    let target = to_status.trim().to_lowercase();
    if !VALID_STATUSES.contains(&target.as_str()) {
        return Err(Error::BadRequest(format!("Status '{target}' tidak valid")));
    }
    if target == "completed" {
        return Err(Error::BadRequest(
            "Gunakan endpoint aktivasi (/activate) untuk menyelesaikan & mengaktifkan PPPoE".into(),
        ));
    }

    let existing = customer_registrations::Entity::find_by_id(id)
        .filter(customer_registrations::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    if existing.status == "completed" {
        return Err(Error::BadRequest(
            "Pendaftaran yang sudah selesai & aktif tidak dapat diubah statusnya".into(),
        ));
    }
    if existing.status == "cancelled" {
        return Err(Error::BadRequest(
            "Pendaftaran yang sudah dibatalkan tidak dapat diubah statusnya".into(),
        ));
    }

    let reason_clean = cancel_reason
        .or_else(|| if target == "cancelled" { note.clone() } else { None })
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    if target == "cancelled" && reason_clean.is_none() {
        return Err(Error::BadRequest(
            "Alasan pembatalan wajib diisi saat membatalkan pendaftaran".into(),
        ));
    }

    let from_st = existing.status.clone();
    let txn = db.begin().await?;
    let mut am: customer_registrations::ActiveModel = existing.into_active_model();
    am.status = Set(target.clone());
    if target == "cancelled" {
        am.cancel_reason = Set(reason_clean.clone());
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&txn).await?;

    let log_note = if target == "cancelled" {
        format!("Dibatalkan: {}", reason_clean.unwrap_or_default())
    } else {
        note.unwrap_or_default()
    };
    write_log(
        &txn,
        tenant_id,
        updated.id,
        Some(&from_st),
        &target,
        actor_user_id,
        actor_name,
        &log_note,
    )
    .await?;

    txn.commit().await?;
    Ok(updated)
}

pub struct ActivateRegistrationInput {
    pub router_id: Option<i32>,
    pub ppp_profile: Option<String>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub ont_serial_number: Option<String>,
    pub cable_length_m: Option<i32>,
    pub odp_port: Option<String>,
    pub field_notes: Option<String>,
    pub payment_account_id: Option<i32>,
    pub payment_mode: Option<String>,
    pub sync_to_router: bool,
    pub entry_date: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct ActivateRegistrationResult {
    pub registration: customer_registrations::Model,
    pub ppp_secret_id: i32,
    pub ppp_username: String,
    pub sync_status: String,
    pub warning: Option<String>,
    pub invoice_id: Option<i32>,
    pub journal_entry_id: Option<i32>,
    pub journal_entry_number: Option<String>,
}

pub async fn activate_registration(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    input: ActivateRegistrationInput,
    actor_user_id: Option<i32>,
    actor_name: &str,
) -> Result<ActivateRegistrationResult> {
    let reg = customer_registrations::Entity::find_by_id(id)
        .filter(customer_registrations::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    if reg.status == "completed" || reg.ppp_secret_id.is_some() {
        return Err(Error::BadRequest(
            "Pendaftaran ini sudah diaktifkan sebelumnya (anti-dobel)".into(),
        ));
    }
    if reg.status == "cancelled" {
        return Err(Error::BadRequest(
            "Pendaftaran yang sudah dibatalkan tidak dapat diaktifkan".into(),
        ));
    }

    let router_id = input
        .router_id
        .filter(|&r| r > 0)
        .or(reg.router_id)
        .ok_or_else(|| Error::BadRequest("Router / POP wajib dipilih untuk aktivasi".into()))?;
    let _router = routers::Entity::find_by_id(router_id)
        .filter(routers::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or_else(|| Error::BadRequest("Router / POP tidak ditemukan".into()))?;

    let profile = input
        .ppp_profile
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            let p = reg.ppp_profile.trim();
            if p.is_empty() { None } else { Some(p) }
        })
        .ok_or_else(|| Error::BadRequest("Paket / profil PPPoE wajib diisi".into()))?
        .to_string();

    let username = match input
        .username
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .or_else(|| reg.desired_username.clone().filter(|s| !s.trim().is_empty()))
    {
        Some(u) => u,
        None => {
            suggest_pppoe_username(db, tenant_id, &reg.customer_name, input.entry_date.as_deref())
                .await?
                .suggested_username
        }
    };

    let password = input
        .password
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .or_else(|| reg.desired_password.clone().filter(|s| !s.trim().is_empty()))
        .unwrap_or_else(random_password);

    let dup_sec = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .filter(ppp_secrets::Column::Name.eq(&username))
        .one(db)
        .await?;
    if dup_sec.is_some() {
        return Err(Error::BadRequest(format!(
            "Username PPPoE '{username}' sudah terdaftar di router ini"
        )));
    }

    // Optional MikroTik sync (non-blocking if offline)
    let mut mikrotik_id: Option<String> = None;
    let mut sync_status = "pending_push".to_string();
    let mut last_synced = None;
    let mut warning: Option<String> = None;
    let now = Utc::now().fixed_offset();

    if input.sync_to_router {
        match connect_router(db, router_id).await {
            Ok((_r, mut cli)) => {
                let comment = format!("PSB {}", reg.registration_code);
                let args = vec![
                    ("name", username.as_str()),
                    ("password", password.as_str()),
                    ("service", reg.service_type.as_str()),
                    ("profile", profile.as_str()),
                    ("comment", comment.as_str()),
                ];
                if cli.comm("/ppp/secret/add", &args).await.is_ok() {
                    if let Ok(found) = cli.comm("/ppp/secret/print", &[("?name", &username)]).await {
                        mikrotik_id = found.first().and_then(|r| r.get(".id").cloned());
                    }
                    sync_status = "synced".to_string();
                    last_synced = Some(now);
                } else {
                    warning = Some("Gagal push ke MikroTik; secret tersimpan lokal dengan status pending_push.".into());
                }
            }
            Err(_) => {
                warning = Some("Router offline / tidak terjangkau; secret tersimpan lokal dengan status pending_push.".into());
            }
        }
    }

    let created_secret = ppp_secrets::ActiveModel {
        router_id: Set(router_id),
        mikrotik_id: Set(mikrotik_id),
        name: Set(username.clone()),
        password: Set(password),
        service: Set(reg.service_type.clone()),
        profile: Set(profile.clone()),
        remote_address: Set(String::new()),
        comment: Set(format!("PSB {}", reg.registration_code)),
        disabled: Set(false),
        nama_pengguna: Set(Some(reg.customer_name.clone())),
        alamat: Set(if reg.address.is_empty() { None } else { Some(reg.address.clone()) }),
        no_hp: Set(if reg.phone.is_empty() { None } else { Some(reg.phone.clone()) }),
        lat: Set(reg.latitude),
        lang: Set(reg.longitude),
        is_isolated: Set(false),
        auto_isolir_exempt: Set(false),
        is_free: Set(false),
        credit_balance: Set(0),
        sync_status: Set(sync_status.clone()),
        last_synced_at: Set(last_synced),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(db)
    .await?;

    // Reuse PR #14 registration fee journal service if fee > 0 and payment_mode != "free"
    let eff_mode = input
        .payment_mode
        .as_deref()
        .unwrap_or(&reg.payment_mode)
        .to_string();
    let mut invoice_id: Option<i32> = None;
    let mut journal_entry_id: Option<i32> = None;
    let mut journal_entry_number: Option<String> = None;

    if reg.registration_fee > 0 && eff_mode != "free" {
        let rf_res = record_registration_fee_for_secret(
            db,
            tenant_id,
            router_id,
            &created_secret,
            RecordRegistrationFeeInput {
                fee_amount: Some(reg.registration_fee),
                discount_type: if reg.discount_amount > 0 {
                    Some("fixed".into())
                } else {
                    Some("none".into())
                },
                discount_value: Some(reg.discount_amount),
                max_discount_amount: None,
                discount_reason: reg.discount_reason.clone(),
                payment_mode: Some(eff_mode.clone()),
                payment_account_id: input.payment_account_id,
                entry_date: input.entry_date,
                notes: Some(format!("PSB {}", reg.registration_code)),
            },
            actor_name,
        )
        .await?;
        invoice_id = rf_res.invoice_id;
        journal_entry_id = rf_res.journal_entry_id;
        journal_entry_number = rf_res.journal_entry_number;
    }

    let from_st = reg.status.clone();
    let mut am: customer_registrations::ActiveModel = reg.into_active_model();
    am.router_id = Set(Some(router_id));
    am.ppp_profile = Set(profile);
    am.desired_username = Set(Some(username.clone()));
    if let Some(sn) = input.ont_serial_number.filter(|s| !s.trim().is_empty()) {
        am.ont_serial_number = Set(Some(sn.trim().to_string()));
    }
    if let Some(len) = input.cable_length_m {
        am.cable_length_m = Set(Some(len.max(0)));
    }
    if let Some(port) = input.odp_port.filter(|s| !s.trim().is_empty()) {
        am.odp_port = Set(Some(port.trim().to_string()));
    }
    if let Some(fn_txt) = input.field_notes.filter(|s| !s.trim().is_empty()) {
        am.field_notes = Set(Some(fn_txt.trim().to_string()));
    }
    am.payment_mode = Set(eff_mode);
    am.status = Set("completed".to_string());
    am.ppp_secret_id = Set(Some(created_secret.id));
    am.invoice_id = Set(invoice_id);
    am.journal_entry_id = Set(journal_entry_id);
    am.completed_at = Set(Some(now));
    am.updated_at = Set(now);
    let updated = am.update(db).await?;

    let log_note = match &journal_entry_number {
        Some(jn) => format!("PPPoE '{username}' diaktifkan & selesai (Jurnal: {jn})"),
        None => format!("PPPoE '{username}' diaktifkan & selesai"),
    };
    write_log(
        db,
        tenant_id,
        updated.id,
        Some(&from_st),
        "completed",
        actor_user_id,
        actor_name,
        &log_note,
    )
    .await?;

    Ok(ActivateRegistrationResult {
        registration: updated,
        ppp_secret_id: created_secret.id,
        ppp_username: username,
        sync_status,
        warning,
        invoice_id,
        journal_entry_id,
        journal_entry_number,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{journal_lines, tenants};
    use crate::services::finance_service::ensure_default_coa_for_tenant;
    use migration::{Migrator, MigratorTrait};
    use sea_orm::Database;

    async fn setup_db() -> (DatabaseConnection, i32, i32, i32) {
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
        let r1 = routers::ActiveModel {
            tenant_id: Set(1),
            session_name: Set("r1".into()),
            hotspot_name: Set("POP 1".into()),
            host: Set("127.0.0.1".into()),
            port: Set(8728),
            api_user: Set("admin".into()),
            api_password_enc: Set("enc".into()),
            dns_name: Set("pop1.local".into()),
            use_ssl: Set(false),
            currency: Set("Rp".into()),
            auto_reload_sec: Set(10),
            traffic_iface: Set(1),
            idle_timeout_min: Set(10),
            live_report: Set(false),
            info_landing: Set("".into()),
            sync_interval_sec: Set(60),
            last_sync_status: Set("never".into()),
            device_role: Set("distribution".into()),
            location_name: Set("".into()),
            health_status: Set("unknown".into()),
            consecutive_failures: Set(0),
            last_uptime: Set("".into()),
            last_board_name: Set("".into()),
            last_ros_version: Set("".into()),
            hotspot_enabled: Set(true),
            created_at: Set(now),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();

        let u_tek = users::ActiveModel {
            tenant_id: Set(1),
            is_platform_admin: Set(false),
            pid: Set(Uuid::new_v4().to_string()),
            username: Set("tek01".into()),
            password_hash: Set("h".into()),
            role: Set("teknisi".into()),
            full_name: Set("Teknisi Satu".into()),
            phone: Set("0812".into()),
            active: Set(true),
            created_at: Set(now),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();

        let emp = employees::ActiveModel {
            tenant_id: Set(1),
            user_id: Set(Some(u_tek.id)),
            employee_code: Set("EMP-001".into()),
            full_name: Set("Teknisi Satu".into()),
            position: Set("Teknisi".into()),
            phone: Set("0812".into()),
            bank_name: Set("".into()),
            bank_account_number: Set("".into()),
            bank_account_holder: Set("".into()),
            employment_status: Set("active".into()),
            join_date: Set("2027-01-01".into()),
            base_salary: Set(2_000_000),
            transport_allowance: Set(0),
            meal_allowance: Set(0),
            position_allowance: Set(0),
            default_deduction: Set(0),
            notes: Set("".into()),
            created_at: Set(now),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();

        (db, r1.id, emp.id, u_tek.id)
    }

    #[tokio::test]
    async fn full_psb_lifecycle_assignment_mine_filter_activation_anti_dup_and_tenant_isolation() {
        let (db, rid, emp_id, tek_uid) = setup_db().await;

        let reg = create_registration(
            &db,
            1,
            CreateRegistrationInput {
                customer_name: "Pak Joko".into(),
                phone: "08123456789".into(),
                email: None,
                address: "Jl. Merdeka 10".into(),
                latitude: None,
                longitude: None,
                location_note: None,
                odp_info: Some("ODP-A1".into()),
                router_id: Some(rid),
                ppp_profile: "20Mb".into(),
                desired_username: Some("joko20".into()),
                desired_password: None,
                service_type: None,
                registration_fee: Some(250_000),
                discount_amount: Some(50_000),
                discount_reason: Some("Promo".into()),
                payment_mode: Some("paid_now".into()),
                scheduled_at: None,
                field_notes: None,
            },
            Some(tek_uid),
            "admin",
        )
        .await
        .unwrap();
        assert_eq!(reg.status, "registered");
        assert_eq!(reg.net_registration_fee, 200_000);
        assert!(reg.registration_code.starts_with("PSB-"));

        // Tenant 2 isolation
        assert!(get_registration_detail(&db, 2, reg.id).await.is_err());
        let t2_list = list_registrations(
            &db,
            2,
            RegistrationListFilter {
                status: None,
                assigned_employee_id: None,
                mine: false,
                current_user_id: tek_uid,
                search: None,
            },
        )
        .await
        .unwrap();
        assert!(t2_list.items.is_empty());

        // Transition to survey
        let r_surv = transition_registration_status(&db, 1, reg.id, "survey", Some("Cek tiang".into()), None, Some(tek_uid), "admin")
            .await
            .unwrap();
        assert_eq!(r_surv.status, "survey");

        // Assign technician (auto-syncs assigned_user_id from employee!)
        let r_ass = assign_registration_technician(&db, 1, reg.id, Some(emp_id), None, Some("2027-01-05 09:00".into()), Some("Bawa kabel 80m".into()), Some(tek_uid), "admin")
            .await
            .unwrap();
        assert_eq!(r_ass.status, "assigned");
        assert_eq!(r_ass.assigned_user_id, Some(tek_uid));

        // Filter mine=true returns task for tek_uid, empty for user 999
        let mine_ok = list_registrations(
            &db,
            1,
            RegistrationListFilter {
                status: None,
                assigned_employee_id: None,
                mine: true,
                current_user_id: tek_uid,
                search: None,
            },
        )
        .await
        .unwrap();
        assert_eq!(mine_ok.items.len(), 1);
        let mine_other = list_registrations(
            &db,
            1,
            RegistrationListFilter {
                status: None,
                assigned_employee_id: None,
                mine: true,
                current_user_id: 999,
                search: None,
            },
        )
        .await
        .unwrap();
        assert!(mine_other.items.is_empty());

        // Transition to in_progress
        transition_registration_status(&db, 1, reg.id, "in_progress", Some("Menarik kabel".into()), None, Some(tek_uid), "tek01")
            .await
            .unwrap();

        // Activate PPPoE offline -> creates secret + balanced registration fee journal!
        let act = activate_registration(
            &db,
            1,
            reg.id,
            ActivateRegistrationInput {
                router_id: Some(rid),
                ppp_profile: None,
                username: None,
                password: None,
                ont_serial_number: Some("ZTEGC12345".into()),
                cable_length_m: Some(75),
                odp_port: Some("Port 3".into()),
                field_notes: Some("Redaman -18dBm".into()),
                payment_account_id: None,
                payment_mode: None,
                sync_to_router: false,
                entry_date: Some("2027-01-05".into()),
            },
            Some(tek_uid),
            "tek01",
        )
        .await
        .unwrap();
        assert_eq!(act.registration.status, "completed");
        assert_eq!(act.ppp_username, "joko20");
        assert!(act.journal_entry_id.is_some());

        // Balanced journal check (200k cash + 50k disc = 250k rev)
        let lines = journal_lines::Entity::find()
            .filter(journal_lines::Column::JournalEntryId.eq(act.journal_entry_id.unwrap()))
            .all(&db)
            .await
            .unwrap();
        assert_eq!(lines.iter().map(|l| l.debit).sum::<i64>(), 250_000);
        assert_eq!(lines.iter().map(|l| l.credit).sum::<i64>(), 250_000);

        // Anti-dobel activation MUST fail
        assert!(activate_registration(
            &db,
            1,
            reg.id,
            ActivateRegistrationInput {
                router_id: Some(rid),
                ppp_profile: None,
                username: Some("joko20_dup".into()),
                password: None,
                ont_serial_number: None,
                cable_length_m: None,
                odp_port: None,
                field_notes: None,
                payment_account_id: None,
                payment_mode: None,
                sync_to_router: false,
                entry_date: None,
            },
            Some(tek_uid),
            "tek01",
        )
        .await
        .is_err());

        // Cancel requires reason
        let reg2 = create_registration(
            &db,
            1,
            CreateRegistrationInput {
                customer_name: "Bu Ani".into(),
                phone: "0899".into(),
                email: None,
                address: "Jl. Melati".into(),
                latitude: None,
                longitude: None,
                location_note: None,
                odp_info: None,
                router_id: None,
                ppp_profile: "10Mb".into(),
                desired_username: None,
                desired_password: None,
                service_type: None,
                registration_fee: Some(0),
                discount_amount: Some(0),
                discount_reason: None,
                payment_mode: Some("free".into()),
                scheduled_at: None,
                field_notes: None,
            },
            Some(tek_uid),
            "admin",
        )
        .await
        .unwrap();
        assert!(transition_registration_status(&db, 1, reg2.id, "cancelled", None, None, Some(tek_uid), "admin")
            .await
            .is_err());
        let cancelled = transition_registration_status(&db, 1, reg2.id, "cancelled", None, Some("Di luar jangkauan ODP".into()), Some(tek_uid), "admin")
            .await
            .unwrap();
        assert_eq!(cancelled.status, "cancelled");
        assert_eq!(cancelled.cancel_reason.as_deref(), Some("Di luar jangkauan ODP"));

        let detail = get_registration_detail(&db, 1, reg.id).await.unwrap();
        assert_eq!(detail.logs.len(), 5);
    }

    #[tokio::test]
    async fn auto_pppoe_username_format_sequence_detection_space_modes_collision_and_tenant_isolation() {
        use crate::services::registration_fee_service::{
            update_registration_fee_settings, UpdateRegistrationFeeSettingsInput,
        };

        // Pure formatting & sanitization checks
        let (u_exact, sname_exact) = format_pppoe_username(112, 3, "20270101", "NAMA", "underscore");
        assert_eq!(u_exact, "11220270101_NAMA");
        assert_eq!(sname_exact, "NAMA");

        let (u_pad, _) = format_pppoe_username(1, 3, "20270101", "Budi @ Santoso!!", "underscore");
        assert_eq!(u_pad, "00120270101_BUDI_SANTOSO");

        let (u_compact, _) = format_pppoe_username(12, 3, "20270101", "  Budi Santoso  ", "compact");
        assert_eq!(u_compact, "01220270101_BUDISANTOSO");

        let (u_grow, _) = format_pppoe_username(1234, 3, "20270101", "!!!", "underscore");
        assert_eq!(u_grow, "123420270101_PELANGGAN");

        assert_eq!(extract_pppoe_sequence("11120261231_ANDI"), Some(111));
        assert_eq!(extract_pppoe_sequence("00520270101_BUDI_SANTOSO"), Some(5));
        assert_eq!(extract_pppoe_sequence("123420270101_CHARLIE"), Some(1234));
        assert_eq!(extract_pppoe_sequence("joko20"), None);
        assert_eq!(extract_pppoe_sequence("9920279999_BADDATE"), None);

        let (db, router_id, _, _) = setup_db().await;
        let now = Utc::now().fixed_offset();

        // Tenant 2 router with a very high sequence must NOT pollute tenant 1!
        let r2 = routers::ActiveModel {
            tenant_id: Set(2),
            session_name: Set("T2-POP".into()),
            hotspot_name: Set("T2-ISP".into()),
            host: Set("10.0.0.2".into()),
            port: Set(8728),
            use_ssl: Set(false),
            api_user: Set("admin".into()),
            api_password_enc: Set("enc".into()),
            dns_name: Set("".into()),
            currency: Set("Rp".into()),
            auto_reload_sec: Set(0),
            traffic_iface: Set(0),
            idle_timeout_min: Set(10),
            live_report: Set(false),
            info_landing: Set("".into()),
            sync_interval_sec: Set(60),
            last_sync_status: Set("ok".into()),
            device_role: Set("pop".into()),
            location_name: Set("".into()),
            health_status: Set("online".into()),
            consecutive_failures: Set(0),
            last_uptime: Set("".into()),
            last_board_name: Set("".into()),
            last_ros_version: Set("".into()),
            hotspot_enabled: Set(false),
            created_at: Set(now),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();

        ppp_secrets::ActiveModel {
            router_id: Set(r2.id),
            mikrotik_id: Set(Some("*99".into())),
            name: Set("99920270101_TENANT_DUA".into()),
            password: Set("pw".into()),
            service: Set("pppoe".into()),
            profile: Set("20Mb".into()),
            remote_address: Set("".into()),
            comment: Set("".into()),
            disabled: Set(false),
            sync_status: Set("synced".into()),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();

        // Tenant 1 starts at 001 (isolated from tenant 2's 999)
        let s1 = suggest_pppoe_username(&db, 1, "Budi Santoso", Some("2027-01-01"))
            .await
            .unwrap();
        assert_eq!(s1.sequence, 1);
        assert_eq!(s1.suggested_username, "00120270101_BUDI_SANTOSO");

        // Configure starting sequence = 112 via settings
        update_registration_fee_settings(
            &db,
            1,
            UpdateRegistrationFeeSettingsInput {
                is_enabled: false,
                default_fee: 0,
                discount_type: "none".into(),
                discount_value: 0,
                max_discount_amount: None,
                promo_name: None,
                promo_start_date: None,
                promo_end_date: None,
                revenue_account_code: None,
                default_payment_account_id: None,
                pppoe_auto_username_enabled: Some(true),
                pppoe_username_seq_digits: Some(3),
                pppoe_username_next_seq: Some(112),
                pppoe_username_name_space_mode: Some("underscore".into()),
                notes: "".into(),
            },
        )
        .await
        .unwrap();

        let s112 = suggest_pppoe_username(&db, 1, "NAMA", Some("2027-01-01"))
            .await
            .unwrap();
        assert_eq!(s112.sequence, 112);
        assert_eq!(s112.suggested_username, "11220270101_NAMA");

        // Insert existing PPP secret 11520261231_ANDI -> resolver automatically advances to 116!
        ppp_secrets::ActiveModel {
            router_id: Set(router_id),
            mikrotik_id: Set(Some("*115".into())),
            name: Set("11520261231_ANDI".into()),
            password: Set("pw".into()),
            service: Set("pppoe".into()),
            profile: Set("20Mb".into()),
            remote_address: Set("".into()),
            comment: Set("".into()),
            disabled: Set(false),
            sync_status: Set("synced".into()),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();

        // create_registration auto-generates 116...
        let reg116 = create_registration(
            &db,
            1,
            CreateRegistrationInput {
                customer_name: "Siti Aminah".into(),
                phone: "0812".into(),
                email: None,
                address: "Jl. Kenanga".into(),
                latitude: None,
                longitude: None,
                location_note: None,
                odp_info: None,
                router_id: Some(router_id),
                ppp_profile: "20Mb".into(),
                desired_username: None,
                desired_password: None,
                service_type: None,
                registration_fee: Some(0),
                discount_amount: Some(0),
                discount_reason: None,
                payment_mode: Some("free".into()),
                scheduled_at: None,
                field_notes: None,
            },
            None,
            "admin",
        )
        .await
        .unwrap();
        let u116 = reg116.desired_username.clone().unwrap();
        assert!(u116.starts_with("116"), "expected seq 116, got {u116}");
        assert!(u116.ends_with("_SITI_AMINAH"), "expected _SITI_AMINAH, got {u116}");

        // Next suggestion sees non-cancelled registration 116 -> advances to 117!
        assert_eq!(resolve_next_pppoe_sequence(&db, 1).await.unwrap(), 117);

        // Collision check: pre-populate 11720270101_DEDI -> jumps cleanly to 118!
        ppp_secrets::ActiveModel {
            router_id: Set(router_id),
            mikrotik_id: Set(Some("*117".into())),
            name: Set("11720270101_DEDI".into()),
            password: Set("pw".into()),
            service: Set("pppoe".into()),
            profile: Set("20Mb".into()),
            remote_address: Set("".into()),
            comment: Set("".into()),
            disabled: Set(false),
            sync_status: Set("synced".into()),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();
        let s118 = suggest_pppoe_username(&db, 1, "Dedi", Some("2027-01-01"))
            .await
            .unwrap();
        assert_eq!(s118.sequence, 118);
        assert_eq!(s118.suggested_username, "11820270101_DEDI");

        // activate_registration when desired_username is None uses new format (NOT random slug)!
        let reg_empty = customer_registrations::ActiveModel {
            tenant_id: Set(1),
            registration_code: Set("PSB-TEST-ACT".into()),
            customer_name: Set("Rudi Hartono".into()),
            phone: Set("0855".into()),
            address: Set("Jl. Anggrek".into()),
            router_id: Set(Some(router_id)),
            ppp_profile: Set("20Mb".into()),
            desired_username: Set(None),
            service_type: Set("pppoe".into()),
            payment_mode: Set("free".into()),
            status: Set("in_progress".into()),
            created_at: Set(now),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();

        let act = activate_registration(
            &db,
            1,
            reg_empty.id,
            ActivateRegistrationInput {
                router_id: Some(router_id),
                ppp_profile: Some("20Mb".into()),
                username: None,
                password: Some("pw12345".into()),
                ont_serial_number: None,
                cable_length_m: None,
                odp_port: None,
                field_notes: None,
                payment_account_id: None,
                payment_mode: Some("free".into()),
                sync_to_router: false,
                entry_date: Some("2027-01-01".into()),
            },
            None,
            "admin",
        )
        .await
        .unwrap();
        assert_eq!(act.ppp_username, "11820270101_RUDI_HARTONO");
    }
}
