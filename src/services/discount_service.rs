use chrono::Utc;
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, ConnectionTrait, DatabaseTransaction, EntityTrait,
    IntoActiveModel, QueryFilter, QueryOrder, Set,
};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

use crate::{
    models::{customer_discounts, ppp_profiles, ppp_secrets, routers},
    services::recurring_service::validate_period_key,
};

pub fn calculate_discount_amount(
    discount_type: &str,
    discount_value: i64,
    max_discount_amount: Option<i64>,
    gross_amount: i64,
) -> i64 {
    if gross_amount <= 0 || discount_value <= 0 {
        return 0;
    }
    let raw = if discount_type == "percent" {
        let pct = discount_value.clamp(0, 100);
        let computed = gross_amount.saturating_mul(pct) / 100;
        match max_discount_amount {
            Some(cap) if cap > 0 => computed.min(cap),
            _ => computed,
        }
    } else {
        discount_value
    };
    // Allow up to 100% discount (net invoice = Rp 0, settled automatically without stray Rp 1 AR)
    raw.clamp(0, gross_amount)
}

pub fn periods_overlap(
    a_start: &str,
    a_end: Option<&str>,
    b_start: &str,
    b_end: Option<&str>,
) -> bool {
    let a_end_eff = a_end.filter(|s| !s.trim().is_empty()).unwrap_or("9999-12");
    let b_end_eff = b_end.filter(|s| !s.trim().is_empty()).unwrap_or("9999-12");
    a_start <= b_end_eff && b_start <= a_end_eff
}

pub fn is_discount_eligible_for_period(d: &customer_discounts::Model, period_key: &str) -> bool {
    if !d.is_active {
        return false;
    }
    if period_key < d.start_period.as_str() {
        return false;
    }
    if let Some(ref end_p) = d.end_period.as_ref().filter(|s| !s.trim().is_empty()) {
        if period_key > end_p.as_str() {
            return false;
        }
    }
    if let Some(max_c) = d.max_cycles {
        if d.used_cycles >= max_c {
            return false;
        }
    }
    true
}

pub fn compute_discount_status_label(d: &customer_discounts::Model, period_key: &str) -> String {
    if !d.is_active {
        return "nonaktif".to_string();
    }
    if let Some(max_c) = d.max_cycles {
        if d.used_cycles >= max_c {
            return "kuota_habis".to_string();
        }
    }
    if let Some(ref end_p) = d.end_period.as_ref().filter(|s| !s.trim().is_empty()) {
        if period_key > end_p.as_str() {
            return "kedaluwarsa".to_string();
        }
    }
    if period_key < d.start_period.as_str() {
        return "terjadwal".to_string();
    }
    "aktif".to_string()
}

#[derive(Debug, Clone, Serialize)]
pub struct ResolvedCustomerDiscount {
    pub discount_id: i32,
    pub name: String,
    pub discount_type: String,
    pub discount_value: i64,
    pub max_discount_amount: Option<i64>,
    pub discount_amount: i64,
    pub start_period: String,
    pub end_period: Option<String>,
    pub max_cycles: Option<i32>,
    pub used_cycles: i32,
}

#[derive(Debug, Clone, Serialize)]
pub struct ActiveDiscountSummaryDto {
    pub id: i32,
    pub name: String,
    pub discount_type: String,
    pub discount_value: i64,
    pub max_discount_amount: Option<i64>,
    pub start_period: String,
    pub end_period: Option<String>,
    pub max_cycles: Option<i32>,
    pub used_cycles: i32,
}

pub async fn resolve_active_customer_discount_conn<C: ConnectionTrait>(
    conn: &C,
    tenant_id: i32,
    ppp_secret_id: i32,
    period_key: &str,
    gross_amount: i64,
) -> Result<Option<ResolvedCustomerDiscount>> {
    let candidates = customer_discounts::Entity::find()
        .filter(customer_discounts::Column::TenantId.eq(tenant_id))
        .filter(customer_discounts::Column::PppSecretId.eq(ppp_secret_id))
        .filter(customer_discounts::Column::IsActive.eq(true))
        .order_by_desc(customer_discounts::Column::StartPeriod)
        .order_by_desc(customer_discounts::Column::Id)
        .all(conn)
        .await?;

    let chosen = candidates
        .into_iter()
        .find(|d| is_discount_eligible_for_period(d, period_key));

    let Some(d) = chosen else {
        return Ok(None);
    };

    let discount_amount =
        calculate_discount_amount(&d.discount_type, d.discount_value, d.max_discount_amount, gross_amount);

    Ok(Some(ResolvedCustomerDiscount {
        discount_id: d.id,
        name: d.name,
        discount_type: d.discount_type,
        discount_value: d.discount_value,
        max_discount_amount: d.max_discount_amount,
        discount_amount,
        start_period: d.start_period,
        end_period: d.end_period,
        max_cycles: d.max_cycles,
        used_cycles: d.used_cycles,
    }))
}

pub async fn resolve_active_customer_discount(
    db: &DatabaseConnection,
    tenant_id: i32,
    ppp_secret_id: i32,
    period_key: &str,
    gross_amount: i64,
) -> Result<Option<ResolvedCustomerDiscount>> {
    resolve_active_customer_discount_conn(db, tenant_id, ppp_secret_id, period_key, gross_amount).await
}

pub async fn increment_discount_used_cycles_in_txn(
    txn: &DatabaseTransaction,
    tenant_id: i32,
    discount_id: i32,
) -> Result<()> {
    if let Some(d) = customer_discounts::Entity::find_by_id(discount_id)
        .filter(customer_discounts::Column::TenantId.eq(tenant_id))
        .one(txn)
        .await?
    {
        let next_used = d.used_cycles.saturating_add(1);
        let mut am: customer_discounts::ActiveModel = d.into_active_model();
        am.used_cycles = Set(next_used);
        am.updated_at = Set(Utc::now().fixed_offset());
        am.update(txn).await?;
    }
    Ok(())
}

pub async fn decrement_discount_used_cycles_in_txn(
    txn: &DatabaseTransaction,
    tenant_id: i32,
    discount_id: i32,
) -> Result<()> {
    if let Some(d) = customer_discounts::Entity::find_by_id(discount_id)
        .filter(customer_discounts::Column::TenantId.eq(tenant_id))
        .one(txn)
        .await?
    {
        let next_used = d.used_cycles.saturating_sub(1);
        let mut am: customer_discounts::ActiveModel = d.into_active_model();
        am.used_cycles = Set(next_used);
        am.updated_at = Set(Utc::now().fixed_offset());
        am.update(txn).await?;
    }
    Ok(())
}

pub async fn get_active_discount_map_for_router(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id: i32,
    period_key: &str,
) -> Result<HashMap<i32, ActiveDiscountSummaryDto>> {
    let secrets: Vec<i32> = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .all(db)
        .await?
        .into_iter()
        .map(|s| s.id)
        .collect();
    if secrets.is_empty() {
        return Ok(HashMap::new());
    }
    let discounts = customer_discounts::Entity::find()
        .filter(customer_discounts::Column::TenantId.eq(tenant_id))
        .filter(customer_discounts::Column::PppSecretId.is_in(secrets))
        .filter(customer_discounts::Column::IsActive.eq(true))
        .order_by_desc(customer_discounts::Column::StartPeriod)
        .order_by_desc(customer_discounts::Column::Id)
        .all(db)
        .await?;

    let mut map = HashMap::new();
    for d in discounts {
        if !is_discount_eligible_for_period(&d, period_key) {
            continue;
        }
        map.entry(d.ppp_secret_id).or_insert_with(|| ActiveDiscountSummaryDto {
            id: d.id,
            name: d.name,
            discount_type: d.discount_type,
            discount_value: d.discount_value,
            max_discount_amount: d.max_discount_amount,
            start_period: d.start_period,
            end_period: d.end_period,
            max_cycles: d.max_cycles,
            used_cycles: d.used_cycles,
        });
    }
    Ok(map)
}

#[derive(Debug, Serialize)]
pub struct CustomerDiscountDto {
    pub id: i32,
    pub ppp_secret_id: i32,
    pub secret_name: String,
    pub customer_name: Option<String>,
    pub router_id: i32,
    pub router_name: String,
    pub profile: String,
    pub base_price: i64,
    pub name: String,
    pub discount_type: String,
    pub discount_value: i64,
    pub max_discount_amount: Option<i64>,
    pub start_period: String,
    pub end_period: Option<String>,
    pub max_cycles: Option<i32>,
    pub used_cycles: i32,
    pub is_active: bool,
    pub notes: String,
    pub created_by: String,
    pub status_label: String, // "aktif" | "terjadwal" | "kedaluwarsa" | "kuota_habis" | "nonaktif"
    pub estimated_amount: i64,
}

#[derive(Debug, Serialize)]
pub struct CustomerDiscountSummaryDto {
    pub period_key: String,
    pub total_rules: usize,
    pub active_rules: usize,
    pub active_customers: usize,
    pub expired_rules: usize,
    pub estimated_monthly_discount: i64,
}

#[derive(Debug, Serialize)]
pub struct CustomerDiscountListResponse {
    pub period_key: String,
    pub summary: CustomerDiscountSummaryDto,
    pub items: Vec<CustomerDiscountDto>,
}

pub struct DiscountListFilter {
    pub router_id: Option<i32>,
    pub ppp_secret_id: Option<i32>,
    pub status: Option<String>, // "all" | "active" | "expired" | "inactive" | "scheduled"
    pub period_key: String,
    pub search: Option<String>,
}

pub async fn list_customer_discounts(
    db: &DatabaseConnection,
    tenant_id: i32,
    filter: DiscountListFilter,
) -> Result<CustomerDiscountListResponse> {
    let pk = validate_period_key(&filter.period_key)?;

    let mut router_q = routers::Entity::find().filter(routers::Column::TenantId.eq(tenant_id));
    if let Some(rid) = filter.router_id {
        router_q = router_q.filter(routers::Column::Id.eq(rid));
    }
    let tenant_routers = router_q.all(db).await?;
    let router_ids: Vec<i32> = tenant_routers.iter().map(|r| r.id).collect();
    let router_map: HashMap<i32, routers::Model> =
        tenant_routers.into_iter().map(|r| (r.id, r)).collect();

    if router_ids.is_empty() {
        return Ok(CustomerDiscountListResponse {
            period_key: pk.clone(),
            summary: CustomerDiscountSummaryDto {
                period_key: pk,
                total_rules: 0,
                active_rules: 0,
                active_customers: 0,
                expired_rules: 0,
                estimated_monthly_discount: 0,
            },
            items: Vec::new(),
        });
    }

    let mut secret_q = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.is_in(router_ids.clone()));
    if let Some(sid) = filter.ppp_secret_id {
        secret_q = secret_q.filter(ppp_secrets::Column::Id.eq(sid));
    }
    let secrets = secret_q.all(db).await?;
    let secret_ids: Vec<i32> = secrets.iter().map(|s| s.id).collect();
    let secret_map: HashMap<i32, ppp_secrets::Model> =
        secrets.into_iter().map(|s| (s.id, s)).collect();

    if secret_ids.is_empty() {
        return Ok(CustomerDiscountListResponse {
            period_key: pk.clone(),
            summary: CustomerDiscountSummaryDto {
                period_key: pk,
                total_rules: 0,
                active_rules: 0,
                active_customers: 0,
                expired_rules: 0,
                estimated_monthly_discount: 0,
            },
            items: Vec::new(),
        });
    }

    let profs = ppp_profiles::Entity::find()
        .filter(ppp_profiles::Column::RouterId.is_in(router_ids))
        .all(db)
        .await?;
    let mut prof_price_map: HashMap<(i32, String), i64> = HashMap::new();
    for p in profs {
        if let Some(price) = p.monthly_price.filter(|&v| v > 0) {
            prof_price_map.insert((p.router_id, p.name.trim().to_lowercase()), price);
        }
    }

    let all_rows = customer_discounts::Entity::find()
        .filter(customer_discounts::Column::TenantId.eq(tenant_id))
        .filter(customer_discounts::Column::PppSecretId.is_in(secret_ids))
        .order_by_desc(customer_discounts::Column::IsActive)
        .order_by_desc(customer_discounts::Column::StartPeriod)
        .order_by_desc(customer_discounts::Column::Id)
        .all(db)
        .await?;

    let mut active_rules = 0usize;
    let mut expired_rules = 0usize;
    let mut active_customers_set = HashSet::new();
    let mut estimated_monthly_discount = 0i64;
    let mut all_dtos = Vec::with_capacity(all_rows.len());

    for d in all_rows {
        let Some(sec) = secret_map.get(&d.ppp_secret_id) else {
            continue;
        };
        let r_name = router_map
            .get(&sec.router_id)
            .map(|r| r.hotspot_name.clone())
            .unwrap_or_default();
        let display_profile = if sec.is_isolated {
            sec.original_profile.as_deref().unwrap_or(&sec.profile)
        } else {
            &sec.profile
        };
        let base_price = sec
            .monthly_price
            .filter(|&v| v > 0)
            .or_else(|| {
                prof_price_map
                    .get(&(sec.router_id, display_profile.trim().to_lowercase()))
                    .copied()
            })
            .unwrap_or(0);
        let status_label = compute_discount_status_label(&d, &pk);
        let est = if status_label == "aktif" && base_price > 0 {
            calculate_discount_amount(&d.discount_type, d.discount_value, d.max_discount_amount, base_price)
        } else if status_label == "aktif" && d.discount_type == "fixed" {
            d.discount_value
        } else {
            0
        };

        if status_label == "aktif" {
            active_rules += 1;
            active_customers_set.insert(d.ppp_secret_id);
            estimated_monthly_discount += est;
        } else if status_label == "kedaluwarsa" || status_label == "kuota_habis" {
            expired_rules += 1;
        }

        all_dtos.push(CustomerDiscountDto {
            id: d.id,
            ppp_secret_id: d.ppp_secret_id,
            secret_name: sec.name.clone(),
            customer_name: sec.nama_pengguna.clone(),
            router_id: sec.router_id,
            router_name: r_name,
            profile: display_profile.to_string(),
            base_price,
            name: d.name,
            discount_type: d.discount_type,
            discount_value: d.discount_value,
            max_discount_amount: d.max_discount_amount,
            start_period: d.start_period,
            end_period: d.end_period,
            max_cycles: d.max_cycles,
            used_cycles: d.used_cycles,
            is_active: d.is_active,
            notes: d.notes,
            created_by: d.created_by,
            status_label,
            estimated_amount: est,
        });
    }

    let total_rules = all_dtos.len();
    let status_f = filter
        .status
        .as_deref()
        .map(str::trim)
        .map(str::to_lowercase)
        .unwrap_or_else(|| "all".into());
    let search_q = filter
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);

    let items: Vec<CustomerDiscountDto> = all_dtos
        .into_iter()
        .filter(|d| match status_f.as_str() {
            "active" | "aktif" => d.status_label == "aktif",
            "scheduled" | "terjadwal" => d.status_label == "terjadwal",
            "expired" | "kedaluwarsa" => {
                d.status_label == "kedaluwarsa" || d.status_label == "kuota_habis"
            }
            "inactive" | "nonaktif" => d.status_label == "nonaktif",
            _ => true,
        })
        .filter(|d| {
            let Some(ref q) = search_q else {
                return true;
            };
            d.secret_name.to_lowercase().contains(q)
                || d.customer_name
                    .as_deref()
                    .unwrap_or("")
                    .to_lowercase()
                    .contains(q)
                || d.name.to_lowercase().contains(q)
                || d.profile.to_lowercase().contains(q)
                || d.router_name.to_lowercase().contains(q)
        })
        .collect();

    Ok(CustomerDiscountListResponse {
        period_key: pk.clone(),
        summary: CustomerDiscountSummaryDto {
            period_key: pk,
            total_rules,
            active_rules,
            active_customers: active_customers_set.len(),
            expired_rules,
            estimated_monthly_discount,
        },
        items,
    })
}

pub struct CreateCustomerDiscountInput {
    pub ppp_secret_id: i32,
    pub name: String,
    pub discount_type: String,
    pub discount_value: i64,
    pub max_discount_amount: Option<i64>,
    pub start_period: String,
    pub end_period: Option<String>,
    pub max_cycles: Option<i32>,
    pub is_active: bool,
    pub notes: String,
    pub created_by: String,
}

async fn validate_discount_fields(
    discount_type: &str,
    discount_value: i64,
    max_discount_amount: Option<i64>,
    start_period: &str,
    end_period: Option<&str>,
    max_cycles: Option<i32>,
) -> Result<(String, String, Option<String>, Option<i64>, Option<i32>)> {
    let dt = discount_type.trim().to_lowercase();
    if dt != "fixed" && dt != "percent" {
        return Err(Error::BadRequest(
            "Tipe diskon harus 'fixed' atau 'percent'".into(),
        ));
    }
    if dt == "percent" && !(1..=100).contains(&discount_value) {
        return Err(Error::BadRequest(
            "Nilai diskon persentase harus antara 1 sampai 100".into(),
        ));
    }
    if dt == "fixed" && discount_value <= 0 {
        return Err(Error::BadRequest(
            "Nominal diskon tetap harus lebih dari Rp 0".into(),
        ));
    }
    let cap = if dt == "percent" {
        match max_discount_amount {
            Some(c) if c > 0 => Some(c),
            Some(c) if c < 0 => {
                return Err(Error::BadRequest(
                    "Batas maksimum diskon tidak boleh negatif".into(),
                ))
            }
            _ => None,
        }
    } else {
        None
    };

    let sp = validate_period_key(start_period)?;
    let ep = match end_period.map(str::trim).filter(|s| !s.is_empty()) {
        Some(v) => {
            let valid_ep = validate_period_key(v)?;
            if valid_ep < sp {
                return Err(Error::BadRequest(
                    "Periode selesai tidak boleh sebelum periode mulai".into(),
                ));
            }
            Some(valid_ep)
        }
        None => None,
    };

    let mc = match max_cycles {
        Some(m) if m >= 1 => Some(m),
        Some(_) => {
            return Err(Error::BadRequest(
                "Batas siklus tagihan minimal 1 bulan".into(),
            ))
        }
        None => None,
    };

    Ok((dt, sp, ep, cap, mc))
}

async fn ensure_no_overlap(
    db: &DatabaseConnection,
    tenant_id: i32,
    ppp_secret_id: i32,
    start_period: &str,
    end_period: Option<&str>,
    exclude_id: Option<i32>,
) -> Result<()> {
    let existing = customer_discounts::Entity::find()
        .filter(customer_discounts::Column::TenantId.eq(tenant_id))
        .filter(customer_discounts::Column::PppSecretId.eq(ppp_secret_id))
        .filter(customer_discounts::Column::IsActive.eq(true))
        .all(db)
        .await?;

    for other in existing {
        if exclude_id == Some(other.id) {
            continue;
        }
        // Ignore already exhausted cycle quotas
        if other.max_cycles.is_some_and(|m| other.used_cycles >= m) {
            continue;
        }
        if periods_overlap(start_period, end_period, &other.start_period, other.end_period.as_deref()) {
            let other_range = format!(
                "{} s/d {}",
                other.start_period,
                other.end_period.as_deref().unwrap_or("tanpa batas")
            );
            return Err(Error::BadRequest(format!(
                "Periode bertabrakan dengan diskon aktif '{}' ({other_range}). Nonaktifkan atau sesuaikan periodenya terlebih dahulu.",
                other.name
            )));
        }
    }
    Ok(())
}

async fn ensure_secret_belongs_to_tenant(
    db: &DatabaseConnection,
    tenant_id: i32,
    ppp_secret_id: i32,
) -> Result<ppp_secrets::Model> {
    let secret = ppp_secrets::Entity::find_by_id(ppp_secret_id)
        .one(db)
        .await?
        .ok_or_else(|| Error::BadRequest("Pelanggan PPPoE tidak ditemukan".into()))?;
    let router = routers::Entity::find_by_id(secret.router_id)
        .filter(routers::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?;
    if router.is_none() {
        return Err(Error::NotFound);
    }
    Ok(secret)
}

pub async fn create_customer_discount(
    db: &DatabaseConnection,
    tenant_id: i32,
    input: CreateCustomerDiscountInput,
) -> Result<customer_discounts::Model> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(Error::BadRequest("Nama / alasan diskon wajib diisi".into()));
    }
    let _ = ensure_secret_belongs_to_tenant(db, tenant_id, input.ppp_secret_id).await?;
    let (dt, sp, ep, cap, mc) = validate_discount_fields(
        &input.discount_type,
        input.discount_value,
        input.max_discount_amount,
        &input.start_period,
        input.end_period.as_deref(),
        input.max_cycles,
    )
    .await?;

    if input.is_active {
        ensure_no_overlap(db, tenant_id, input.ppp_secret_id, &sp, ep.as_deref(), None).await?;
    }

    let now = Utc::now().fixed_offset();
    let created = customer_discounts::ActiveModel {
        tenant_id: Set(tenant_id),
        ppp_secret_id: Set(input.ppp_secret_id),
        name: Set(name.to_string()),
        discount_type: Set(dt),
        discount_value: Set(input.discount_value),
        max_discount_amount: Set(cap),
        start_period: Set(sp),
        end_period: Set(ep),
        max_cycles: Set(mc),
        used_cycles: Set(0),
        is_active: Set(input.is_active),
        notes: Set(input.notes.trim().to_string()),
        created_by: Set(input.created_by),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(created)
}

pub struct UpdateCustomerDiscountInput {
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

pub async fn update_customer_discount(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    input: UpdateCustomerDiscountInput,
) -> Result<customer_discounts::Model> {
    let existing = customer_discounts::Entity::find_by_id(id)
        .filter(customer_discounts::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    let name = input
        .name
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| existing.name.clone());
    let next_type = input.discount_type.unwrap_or_else(|| existing.discount_type.clone());
    let next_val = input.discount_value.unwrap_or(existing.discount_value);
    let next_cap = input.max_discount_amount.unwrap_or(existing.max_discount_amount);
    let next_sp = input.start_period.unwrap_or_else(|| existing.start_period.clone());
    let next_ep = input.end_period.unwrap_or_else(|| existing.end_period.clone());
    let next_mc = input.max_cycles.unwrap_or(existing.max_cycles);
    let next_active = input.is_active.unwrap_or(existing.is_active);
    let next_notes = input
        .notes
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| existing.notes.clone());

    let (dt, sp, ep, cap, mc) = validate_discount_fields(
        &next_type,
        next_val,
        next_cap,
        &next_sp,
        next_ep.as_deref(),
        next_mc,
    )
    .await?;

    if next_active && mc.is_none_or(|m| existing.used_cycles < m) {
        ensure_no_overlap(
            db,
            tenant_id,
            existing.ppp_secret_id,
            &sp,
            ep.as_deref(),
            Some(existing.id),
        )
        .await?;
    }

    let mut am: customer_discounts::ActiveModel = existing.into_active_model();
    am.name = Set(name);
    am.discount_type = Set(dt);
    am.discount_value = Set(next_val);
    am.max_discount_amount = Set(cap);
    am.start_period = Set(sp);
    am.end_period = Set(ep);
    am.max_cycles = Set(mc);
    am.is_active = Set(next_active);
    am.notes = Set(next_notes);
    am.updated_at = Set(Utc::now().fixed_offset());
    Ok(am.update(db).await?)
}

pub async fn toggle_customer_discount(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
) -> Result<customer_discounts::Model> {
    let existing = customer_discounts::Entity::find_by_id(id)
        .filter(customer_discounts::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    let next_active = !existing.is_active;
    if next_active && existing.max_cycles.is_none_or(|m| existing.used_cycles < m) {
        ensure_no_overlap(
            db,
            tenant_id,
            existing.ppp_secret_id,
            &existing.start_period,
            existing.end_period.as_deref(),
            Some(existing.id),
        )
        .await?;
    }

    let mut am: customer_discounts::ActiveModel = existing.into_active_model();
    am.is_active = Set(next_active);
    am.updated_at = Set(Utc::now().fixed_offset());
    Ok(am.update(db).await?)
}

pub async fn delete_customer_discount(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
) -> Result<()> {
    let existing = customer_discounts::Entity::find_by_id(id)
        .filter(customer_discounts::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;
    customer_discounts::Entity::delete_by_id(existing.id)
        .exec(db)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{customer_invoices, finance_accounts, journal_lines, tenants};
    use crate::services::finance_service::{
        ensure_default_coa_for_tenant, generate_invoices_for_router, void_invoice,
        CODE_REV_DISCOUNT,
    };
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

        let s1 = ppp_secrets::ActiveModel {
            router_id: Set(r1.id),
            mikrotik_id: Set(Some("*1".into())),
            name: Set("budi01".into()),
            password: Set("pw".into()),
            service: Set("pppoe".into()),
            profile: Set("20Mb".into()),
            remote_address: Set("".into()),
            comment: Set("".into()),
            disabled: Set(false),
            sync_status: Set("synced".into()),
            monthly_price: Set(Some(200_000)),
            billing_cycle_day: Set(Some(10)),
            is_isolated: Set(false),
            auto_isolir_exempt: Set(false),
            is_free: Set(false),
            credit_balance: Set(0),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();

        let s2 = ppp_secrets::ActiveModel {
            router_id: Set(r1.id),
            mikrotik_id: Set(Some("*2".into())),
            name: Set("siti02".into()),
            password: Set("pw".into()),
            service: Set("pppoe".into()),
            profile: Set("20Mb".into()),
            remote_address: Set("".into()),
            comment: Set("".into()),
            disabled: Set(false),
            sync_status: Set("synced".into()),
            monthly_price: Set(Some(200_000)),
            billing_cycle_day: Set(Some(10)),
            is_isolated: Set(false),
            auto_isolir_exempt: Set(false),
            is_free: Set(false),
            credit_balance: Set(0),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&db)
        .await
        .unwrap();

        (db, r1.id, s1.id, s2.id)
    }

    #[test]
    fn calculates_fixed_percent_capped_and_clamped_discounts() {
        assert_eq!(calculate_discount_amount("fixed", 50_000, None, 200_000), 50_000);
        // Clamped to gross so net invoice is exactly Rp 0 (never negative)
        assert_eq!(calculate_discount_amount("fixed", 250_000, None, 200_000), 200_000);
        assert_eq!(calculate_discount_amount("percent", 25, None, 200_000), 50_000);
        // Percent capped by max_discount_amount
        assert_eq!(calculate_discount_amount("percent", 50, Some(60_000), 200_000), 60_000);
        // Full 100% discount equals full gross amount (no stray Rp 1 receivable)
        assert_eq!(calculate_discount_amount("percent", 100, None, 100_000), 100_000);
        assert_eq!(calculate_discount_amount("fixed", -100, None, 100_000), 0);
    }

    #[test]
    fn detects_period_overlaps_accurately() {
        assert!(periods_overlap("2027-01", Some("2027-03"), "2027-03", Some("2027-06")));
        assert!(!periods_overlap("2027-01", Some("2027-03"), "2027-04", Some("2027-06")));
        assert!(periods_overlap("2027-01", None, "2028-05", Some("2028-06")));
        assert!(!periods_overlap("2027-05", None, "2027-01", Some("2027-04")));
    }

    #[tokio::test]
    async fn prevents_overlap_enforces_tenant_isolation_and_integrates_with_billing_and_coa_4104() {
        let (db, router_id, s1_id, s2_id) = setup_db().await;

        // Create fixed discount for s1: Rp 50.000, 2027-01 s/d 2027-03, max 2 cycles
        let d1 = create_customer_discount(
            &db,
            1,
            CreateCustomerDiscountInput {
                ppp_secret_id: s1_id,
                name: "Promo Pasang Baru".into(),
                discount_type: "fixed".into(),
                discount_value: 50_000,
                max_discount_amount: None,
                start_period: "2027-01".into(),
                end_period: Some("2027-03".into()),
                max_cycles: Some(2),
                is_active: true,
                notes: "Promo awal".into(),
                created_by: "admin".into(),
            },
        )
        .await
        .unwrap();

        // Overlapping active discount for same customer MUST fail
        assert!(create_customer_discount(
            &db,
            1,
            CreateCustomerDiscountInput {
                ppp_secret_id: s1_id,
                name: "Dobel Promo".into(),
                discount_type: "percent".into(),
                discount_value: 10,
                max_discount_amount: None,
                start_period: "2027-02".into(),
                end_period: Some("2027-04".into()),
                max_cycles: None,
                is_active: true,
                notes: "".into(),
                created_by: "admin".into(),
            },
        )
        .await
        .is_err());

        // Tenant 2 isolation: cannot access or mutate tenant 1's discount or customer
        assert!(toggle_customer_discount(&db, 2, d1.id).await.is_err());
        assert!(delete_customer_discount(&db, 2, d1.id).await.is_err());
        assert!(create_customer_discount(
            &db,
            2,
            CreateCustomerDiscountInput {
                ppp_secret_id: s1_id,
                name: "Cross Tenant".into(),
                discount_type: "fixed".into(),
                discount_value: 10_000,
                max_discount_amount: None,
                start_period: "2027-05".into(),
                end_period: None,
                max_cycles: None,
                is_active: true,
                notes: "".into(),
                created_by: "admin".into(),
            },
        )
        .await
        .is_err());

        // Generate percent discount capped for s2: 50%, cap Rp 60.000
        let d2 = create_customer_discount(
            &db,
            1,
            CreateCustomerDiscountInput {
                ppp_secret_id: s2_id,
                name: "Kompensasi Gangguan".into(),
                discount_type: "percent".into(),
                discount_value: 50,
                max_discount_amount: Some(60_000),
                start_period: "2027-01".into(),
                end_period: Some("2027-02".into()),
                max_cycles: None,
                is_active: true,
                notes: "".into(),
                created_by: "admin".into(),
            },
        )
        .await
        .unwrap();

        // Generate invoices for 2027-01
        let rep1 = generate_invoices_for_router(&db, router_id, Some("2027-01".into()), None, "admin")
            .await
            .unwrap();
        assert_eq!(rep1.generated_count, 2);
        // s1 net = 150.000, s2 net = 140.000 => total net billed = 290.000
        assert_eq!(rep1.total_billed, 290_000);

        let inv_s1 = customer_invoices::Entity::find()
            .filter(customer_invoices::Column::PppSecretId.eq(s1_id))
            .filter(customer_invoices::Column::PeriodKey.eq("2027-01"))
            .one(&db)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(inv_s1.gross_amount, 200_000);
        assert_eq!(inv_s1.discount_amount, 50_000);
        assert_eq!(inv_s1.amount, 150_000);
        assert_eq!(inv_s1.customer_discount_id, Some(d1.id));

        // Verify balanced COA 4104 journal line for s1 invoice
        let disc_acc = finance_accounts::Entity::find()
            .filter(finance_accounts::Column::TenantId.eq(1))
            .filter(finance_accounts::Column::Code.eq(CODE_REV_DISCOUNT))
            .one(&db)
            .await
            .unwrap()
            .unwrap();
        let j_lines = journal_lines::Entity::find()
            .filter(journal_lines::Column::JournalEntryId.eq(inv_s1.journal_entry_id.unwrap()))
            .all(&db)
            .await
            .unwrap();
        let sum_d: i64 = j_lines.iter().map(|l| l.debit).sum();
        let sum_c: i64 = j_lines.iter().map(|l| l.credit).sum();
        assert_eq!(sum_d, 200_000);
        assert_eq!(sum_c, 200_000);
        assert!(j_lines.iter().any(|l| l.account_id == disc_acc.id && l.debit == 50_000));

        // Re-running generate for 2027-01 MUST be idempotent (used_cycles stays 1)
        let rep1_again =
            generate_invoices_for_router(&db, router_id, Some("2027-01".into()), None, "admin")
                .await
                .unwrap();
        assert_eq!(rep1_again.generated_count, 0);
        assert_eq!(rep1_again.skipped_existing, 2);
        let d1_after = customer_discounts::Entity::find_by_id(d1.id)
            .one(&db)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(d1_after.used_cycles, 1);

        // Generate 2027-02 -> d1 reaches max_cycles=2
        generate_invoices_for_router(&db, router_id, Some("2027-02".into()), None, "admin")
            .await
            .unwrap();
        let d1_exhausted = customer_discounts::Entity::find_by_id(d1.id)
            .one(&db)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(d1_exhausted.used_cycles, 2);

        // Generate 2027-03 -> d1 exhausted, d2 ended -> NO discounts applied!
        let rep3 = generate_invoices_for_router(&db, router_id, Some("2027-03".into()), None, "admin")
            .await
            .unwrap();
        assert_eq!(rep3.total_billed, 400_000);

        // Voiding 2027-01 invoice for s1 rolls back used_cycles safely (2 -> 1)
        void_invoice(&db, 1, inv_s1.id, "admin", "Batal test").await.unwrap();
        let d1_rolled = customer_discounts::Entity::find_by_id(d1.id)
            .one(&db)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(d1_rolled.used_cycles, 1);

        // Confirm d2 tracked 2 cycles
        let d2_after = customer_discounts::Entity::find_by_id(d2.id)
            .one(&db)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(d2_after.used_cycles, 2);
    }

    #[tokio::test]
    async fn full_100_percent_discount_creates_zero_ar_and_paid_invoice() {
        let (db, router_id, s1_id, _) = setup_db().await;

        // Apply 100% discount on s1 (200_000 monthly price)
        create_customer_discount(
            &db,
            1,
            CreateCustomerDiscountInput {
                ppp_secret_id: s1_id,
                name: "Promo Gratis 100%".into(),
                discount_type: "percent".into(),
                discount_value: 100,
                max_discount_amount: None,
                start_period: "2027-01".into(),
                end_period: Some("2027-01".into()),
                max_cycles: Some(1),
                is_active: true,
                notes: "Kompensasi penuh".into(),
                created_by: "admin".into(),
            },
        )
        .await
        .unwrap();

        generate_invoices_for_router(&db, router_id, Some("2027-01".into()), None, "admin")
            .await
            .unwrap();

        let inv = customer_invoices::Entity::find()
            .filter(customer_invoices::Column::PppSecretId.eq(s1_id))
            .filter(customer_invoices::Column::PeriodKey.eq("2027-01"))
            .one(&db)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(inv.gross_amount, 200_000);
        assert_eq!(inv.discount_amount, 200_000);
        assert_eq!(inv.amount, 0);
        assert_eq!(inv.status, "paid");

        // Journal must be Dr 4104 (200_000) / Cr 4101 (200_000) with NO 1201 AR line!
        let ar_acc = finance_accounts::Entity::find()
            .filter(finance_accounts::Column::TenantId.eq(1))
            .filter(finance_accounts::Column::Code.eq(crate::services::finance_service::CODE_AR_PPPOE))
            .one(&db)
            .await
            .unwrap()
            .unwrap();
        let disc_acc = finance_accounts::Entity::find()
            .filter(finance_accounts::Column::TenantId.eq(1))
            .filter(finance_accounts::Column::Code.eq(CODE_REV_DISCOUNT))
            .one(&db)
            .await
            .unwrap()
            .unwrap();
        let lines = journal_lines::Entity::find()
            .filter(journal_lines::Column::JournalEntryId.eq(inv.journal_entry_id.unwrap()))
            .all(&db)
            .await
            .unwrap();
        assert_eq!(lines.len(), 2);
        assert!(!lines.iter().any(|l| l.account_id == ar_acc.id));
        assert!(lines.iter().any(|l| l.account_id == disc_acc.id && l.debit == 200_000));
        assert_eq!(lines.iter().map(|l| l.debit).sum::<i64>(), 200_000);
        assert_eq!(lines.iter().map(|l| l.credit).sum::<i64>(), 200_000);
    }
}
