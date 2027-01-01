use chrono::{Duration as ChronoDuration, Utc};
use loco_rs::{hash, prelude::*};
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, PaginatorTrait, QueryFilter,
    QueryOrder, Set, TransactionTrait,
};
use serde::Serialize;
use std::time::Duration;
use uuid::Uuid;

use crate::models::{
    app_settings, notification_settings, olt_devices, platform_payment_settings, ppp_secrets,
    routers, subscription_invoices, subscription_plans, tenant_subscriptions, tenants, users,
    voucher_templates,
};

#[derive(Debug, Clone, Serialize)]
pub struct PlanModuleMeta {
    pub code: &'static str,
    pub label: &'static str,
    pub description: &'static str,
}

pub const ALL_PLAN_MODULES: &[PlanModuleMeta] = &[
    PlanModuleMeta {
        code: "hotspot",
        label: "Hotspot & Voucher",
        description: "Hotspot Users, Profiles, Quick Print, Voucher Batches & Sales Report",
    },
    PlanModuleMeta {
        code: "pppoe",
        label: "PPP & Pelanggan",
        description: "PPP Secrets, Profile PPPoE, Peta Pelanggan & Cek Status Publik",
    },
    PlanModuleMeta {
        code: "auto_isolir",
        label: "Auto Isolir PPPoE",
        description: "Pemutusan & pemulihan otomatis pelanggan PPPoE jatuh tempo",
    },
    PlanModuleMeta {
        code: "finance",
        label: "Keuangan & Akuntansi",
        description: "Invoice Bulanan, Saldo Pelanggan, Double-Entry COA, Jurnal & Neraca",
    },
    PlanModuleMeta {
        code: "olt",
        label: "OLT Multi-Vendor",
        description: "Integrasi 8 merk OLT (ZTE, Huawei, VSol, HSGQ, C-DATA, dll) & ONU",
    },
    PlanModuleMeta {
        code: "vlan",
        label: "Monitoring VLAN",
        description: "Monitoring Interface VLAN, Bridge Table & Switch Lapangan",
    },
    PlanModuleMeta {
        code: "notifications",
        label: "Notifikasi WA & Telegram",
        description: "Pengiriman tagihan, pembayaran & isolir via Telegram Bot & WA Gateway",
    },
    PlanModuleMeta {
        code: "rbac",
        label: "User, Role Matrix & Menu",
        description: "Manajemen staf (Kasir, NOC, Teknisi) dan hak akses Role Matrix",
    },
    PlanModuleMeta {
        code: "custom_domain",
        label: "Subdomain & Custom Domain",
        description: "Akses portal ISP menggunakan subdomain atau domain pribadi",
    },
];

pub fn menu_required_module(menu_code: &str) -> Option<&'static str> {
    match menu_code {
        "r_users" | "r_profiles" | "r_quick_print" | "r_vouchers" | "r_reports" => Some("hotspot"),
        "r_ppp" | "registrations" => Some("pppoe"),
        "r_auto_isolir" => Some("auto_isolir"),
        "finance" | "finance_reports" | "finance_types" | "finance_coa" | "finance_mapping"
        | "payroll" | "r_finance" => Some("finance"),
        "olts" | "r_olts" => Some("olt"),
        "vlans" | "r_vlans" => Some("vlan"),
        "notifications" => Some("notifications"),
        "rbac" => Some("rbac"),
        _ => None,
    }
}

pub fn parse_plan_modules(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw).unwrap_or_default()
}

pub fn normalize_company_code(raw: &str) -> Result<String> {
    let cleaned: String = raw
        .trim()
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_whitespace() || c == '_' { '-' } else { c })
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect();
    let trimmed = cleaned.trim_matches('-').to_string();
    if trimmed.len() < 2 || trimmed.len() > 32 {
        return Err(Error::BadRequest(
            "Kode perusahaan harus 2-32 karakter (huruf kecil, angka, tanda hubung)".into(),
        ));
    }
    if matches!(
        trimmed.as_str(),
        "api" | "www" | "admin" | "platform" | "static" | "assets" | "root" | "localhost"
    ) {
        return Err(Error::BadRequest(format!(
            "Kode perusahaan '{trimmed}' tidak dapat digunakan (reserved)"
        )));
    }
    Ok(trimmed)
}

pub fn normalize_host_header(raw: &str) -> String {
    let first = raw.split(',').next().unwrap_or(raw).trim();
    // Strip port if present (ignoring IPv6 brackets for simplicity)
    let without_port = if let Some((h, p)) = first.rsplit_once(':') {
        if p.chars().all(|c| c.is_ascii_digit()) {
            h
        } else {
            first
        }
    } else {
        first
    };
    without_port.trim().to_ascii_lowercase()
}

/// Computes EMVCo QRIS CRC16-CCITT (poly 0x1021, init 0xFFFF).
pub fn crc16_ccitt(data: &[u8]) -> u16 {
    let mut crc: u16 = 0xFFFF;
    for &b in data {
        crc ^= (b as u16) << 8;
        for _ in 0..8 {
            if crc & 0x8000 != 0 {
                crc = (crc << 1) ^ 0x1021;
            } else {
                crc <<= 1;
            }
        }
    }
    crc
}

/// Converts a static EMVCo QRIS merchant string into a dynamic QRIS string with exact IDR amount in Tag 54.
pub fn build_dynamic_qris(static_qris: &str, amount_idr: i64) -> Option<String> {
    let raw = static_qris.trim();
    if raw.len() < 20 || !raw.starts_with("0002") || amount_idr <= 0 {
        return None;
    }

    let bytes = raw.as_bytes();
    let mut pos = 0usize;
    let mut tags: Vec<(String, String)> = Vec::new();

    while pos + 4 <= bytes.len() {
        let tag = std::str::from_utf8(&bytes[pos..pos + 2]).ok()?.to_string();
        let len_str = std::str::from_utf8(&bytes[pos + 2..pos + 4]).ok()?;
        let len: usize = len_str.parse().ok()?;
        pos += 4;
        if pos + len > bytes.len() {
            return None;
        }
        let val = std::str::from_utf8(&bytes[pos..pos + len]).ok()?.to_string();
        pos += len;
        if tag == "63" {
            continue; // Recomputed at end
        }
        if tag == "54" {
            continue; // Replaced with exact amount
        }
        tags.push((tag, val));
    }

    if tags.is_empty() {
        return None;
    }

    // Set Point of Initiation Method (01) -> 12 (dynamic)
    let mut has_01 = false;
    for (t, v) in &mut tags {
        if t == "01" {
            *v = "12".to_string();
            has_01 = true;
        }
    }
    if !has_01 {
        tags.insert(1.min(tags.len()), ("01".to_string(), "12".to_string()));
    }

    let amt_str = amount_idr.to_string();
    // Insert tag 54 right before tag 58 (Country Code) if present, else before end
    let insert_idx = tags
        .iter()
        .position(|(t, _)| t == "58" || t == "59")
        .unwrap_or(tags.len());
    tags.insert(insert_idx, ("54".to_string(), amt_str));

    let mut payload = String::new();
    for (t, v) in &tags {
        payload.push_str(&format!("{t}{:02}{v}", v.len()));
    }
    payload.push_str("6304");
    let crc = crc16_ccitt(payload.as_bytes());
    payload.push_str(&format!("{crc:04X}"));
    Some(payload)
}

pub async fn get_or_create_platform_settings(
    db: &DatabaseConnection,
) -> Result<platform_payment_settings::Model> {
    if let Some(cfg) = platform_payment_settings::Entity::find().one(db).await? {
        return Ok(cfg);
    }
    let now = Utc::now().fixed_offset();
    let inserted = platform_payment_settings::ActiveModel {
        bank_name: Set("Bank BCA".to_string()),
        bank_account_no: Set(String::new()),
        bank_account_name: Set("Admin ManagISP".to_string()),
        qris_merchant_name: Set("ManagISP SaaS".to_string()),
        qris_static_string: Set(String::new()),
        qris_image_filename: Set(None),
        payment_instructions: Set(
            "Silakan transfer ke rekening di atas atau scan QRIS sesuai nominal tagihan, lalu unggah bukti bayar."
                .to_string(),
        ),
        grace_days: Set(3),
        trial_days: Set(14),
        base_domain: Set(String::new()),
        allow_self_register: Set(true),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(inserted)
}

pub async fn resolve_tenant_from_host_or_code(
    db: &DatabaseConnection,
    host_raw: Option<&str>,
    code_raw: Option<&str>,
) -> Result<(Option<tenants::Model>, platform_payment_settings::Model)> {
    let settings = get_or_create_platform_settings(db).await?;

    if let Some(code) = code_raw.map(str::trim).filter(|s| !s.is_empty()) {
        let norm = code.to_ascii_lowercase();
        let t = tenants::Entity::find()
            .filter(tenants::Column::CompanyCode.eq(norm))
            .one(db)
            .await?;
        return Ok((t, settings));
    }

    if let Some(host_val) = host_raw {
        let host = normalize_host_header(host_val);
        if !host.is_empty()
            && host != "localhost"
            && host != "127.0.0.1"
            && host.parse::<std::net::IpAddr>().is_err()
        {
            // 1. Exact custom domain match
            if let Some(t) = tenants::Entity::find()
                .filter(tenants::Column::CustomDomain.eq(&host))
                .one(db)
                .await?
            {
                return Ok((Some(t), settings));
            }

            // 2. Subdomain match against configured base_domain (or *.localhost)
            let base = settings.base_domain.trim().to_ascii_lowercase();
            let sub_opt = if !base.is_empty() {
                host.strip_suffix(&format!(".{base}"))
                    .map(|s| s.to_string())
            } else if let Some(prefix) = host.strip_suffix(".localhost") {
                Some(prefix.to_string())
            } else {
                let parts: Vec<&str> = host.split('.').collect();
                if parts.len() >= 3 && parts[0] != "www" {
                    Some(parts[0].to_string())
                } else {
                    None
                }
            };

            if let Some(sub) = sub_opt.filter(|s| !s.is_empty() && !s.contains('.') && s != "www") {
                if let Some(t) = tenants::Entity::find()
                    .filter(tenants::Column::Subdomain.eq(&sub))
                    .one(db)
                    .await?
                {
                    return Ok((Some(t), settings));
                }
            }
        }
    }

    Ok((None, settings))
}

#[derive(Debug, Clone, Serialize)]
pub struct TenantUsage {
    pub routers_count: i64,
    pub ppp_secrets_count: i64,
    pub olts_count: i64,
    pub staff_users_count: i64,
}

pub async fn get_tenant_usage(db: &DatabaseConnection, tenant_id: i32) -> Result<TenantUsage> {
    let router_rows = routers::Entity::find()
        .filter(routers::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?;
    let router_ids: Vec<i32> = router_rows.iter().map(|r| r.id).collect();
    let routers_count = router_rows.len() as i64;

    let ppp_secrets_count = if router_ids.is_empty() {
        0
    } else {
        ppp_secrets::Entity::find()
            .filter(ppp_secrets::Column::RouterId.is_in(router_ids))
            .filter(ppp_secrets::Column::SyncStatus.ne("pending_delete"))
            .count(db)
            .await? as i64
    };

    let olts_count = olt_devices::Entity::find()
        .filter(olt_devices::Column::TenantId.eq(tenant_id))
        .count(db)
        .await? as i64;

    let staff_users_count = users::Entity::find()
        .filter(users::Column::TenantId.eq(tenant_id))
        .count(db)
        .await? as i64;

    Ok(TenantUsage {
        routers_count,
        ppp_secrets_count,
        olts_count,
        staff_users_count,
    })
}

pub async fn get_tenant_active_subscription(
    db: &DatabaseConnection,
    tenant_id: i32,
) -> Result<(
    Option<tenant_subscriptions::Model>,
    Option<subscription_plans::Model>,
)> {
    let sub = tenant_subscriptions::Entity::find()
        .filter(tenant_subscriptions::Column::TenantId.eq(tenant_id))
        .order_by_desc(tenant_subscriptions::Column::Id)
        .one(db)
        .await?;

    let plan = match &sub {
        Some(s) => subscription_plans::Entity::find_by_id(s.plan_id).one(db).await?,
        None => None,
    };

    Ok((sub, plan))
}

pub async fn check_quota_for_resource(
    db: &DatabaseConnection,
    tenant_id: i32,
    plan: Option<&subscription_plans::Model>,
    resource: &str,
) -> Result<()> {
    let Some(p) = plan else {
        return Ok(());
    };
    let usage = get_tenant_usage(db, tenant_id).await?;
    let (limit, current, label) = match resource {
        "router" => (p.max_routers, usage.routers_count, "Router MikroTik"),
        "ppp" => (p.max_ppp_secrets, usage.ppp_secrets_count, "Pelanggan PPPoE"),
        "olt" => (p.max_olts, usage.olts_count, "Perangkat OLT"),
        "staff" => (p.max_staff_users, usage.staff_users_count, "Akun Staf / User"),
        _ => return Ok(()),
    };
    if limit >= 0 && current >= limit as i64 {
        return Err(Error::BadRequest(format!(
            "Kuota {label} pada paket '{}' sudah penuh ({current}/{limit}). Silakan upgrade paket langganan di menu Langganan & Paket.",
            p.name
        )));
    }
    Ok(())
}

/// Seeds isolated per-tenant defaults (voucher templates, app settings, COA, trx types, RBAC, notifications).
pub async fn seed_tenant_defaults(db: &DatabaseConnection, tenant_id: i32) -> Result<()> {
    let now = Utc::now().fixed_offset();

    for (k, v) in [("theme", "dark"), ("lang", "id"), ("qr_bt", "disable")] {
        let exists = app_settings::Entity::find()
            .filter(app_settings::Column::TenantId.eq(tenant_id))
            .filter(app_settings::Column::Key.eq(k))
            .one(db)
            .await?;
        if exists.is_none() {
            app_settings::ActiveModel {
                tenant_id: Set(tenant_id),
                key: Set(k.to_string()),
                value: Set(v.to_string()),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?;
        }
    }

    let tpl_defaults = [
        (
            "default",
            "Default Voucher",
            crate::seed::DEFAULT_TEMPLATE_HTML,
            crate::seed::DEFAULT_TEMPLATE_CSS,
        ),
        (
            "thermal",
            "Thermal 58mm",
            crate::seed::THERMAL_TEMPLATE_HTML,
            crate::seed::THERMAL_TEMPLATE_CSS,
        ),
        (
            "small",
            "Compact Small",
            crate::seed::SMALL_TEMPLATE_HTML,
            crate::seed::SMALL_TEMPLATE_CSS,
        ),
    ];
    for (slug, name, html, css) in tpl_defaults {
        let exists = voucher_templates::Entity::find()
            .filter(voucher_templates::Column::TenantId.eq(tenant_id))
            .filter(voucher_templates::Column::Slug.eq(slug))
            .one(db)
            .await?;
        if exists.is_none() {
            voucher_templates::ActiveModel {
                tenant_id: Set(tenant_id),
                slug: Set(slug.to_string()),
                name: Set(name.to_string()),
                html_body: Set(html.to_string()),
                css_body: Set(css.to_string()),
                is_default: Set(true),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?;
        }
    }

    crate::services::finance_service::ensure_default_transaction_types_for_tenant(db, tenant_id)
        .await?;
    crate::services::rbac_service::ensure_default_rbac_for_tenant(db, tenant_id).await?;

    let notif_exists = notification_settings::Entity::find()
        .filter(notification_settings::Column::TenantId.eq(tenant_id))
        .filter(notification_settings::Column::RouterId.is_null())
        .one(db)
        .await?;
    if notif_exists.is_none() {
        notification_settings::ActiveModel {
            tenant_id: Set(tenant_id),
            router_id: Set(None),
            telegram_enabled: Set(false),
            telegram_bot_token_enc: Set(String::new()),
            telegram_default_chat_id: Set(String::new()),
            telegram_parse_mode: Set("HTML".to_string()),
            wa_enabled: Set(false),
            wa_provider: Set("waha".to_string()),
            wa_base_url: Set("http://127.0.0.1:3000".to_string()),
            wa_session_name: Set("default".to_string()),
            wa_api_key_enc: Set(String::new()),
            wa_delay_sec: Set(6),
            notify_on_invoice: Set(true),
            notify_on_payment: Set(true),
            notify_on_isolir: Set(true),
            notify_on_olt_los: Set(true),
            template_invoice: Set(crate::services::notification_service::DEFAULT_TEMPLATE_INVOICE.to_string()),
            template_payment: Set(crate::services::notification_service::DEFAULT_TEMPLATE_PAYMENT.to_string()),
            template_isolir: Set(crate::services::notification_service::DEFAULT_TEMPLATE_ISOLIR.to_string()),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(db)
        .await?;
    }

    Ok(())
}

pub fn validate_password_strength(pw: &str) -> Result<()> {
    if pw.chars().count() < 8 {
        return Err(Error::BadRequest("Password minimal 8 karakter".into()));
    }
    if !pw.chars().any(|c| c.is_ascii_uppercase()) {
        return Err(Error::BadRequest(
            "Password harus mengandung minimal 1 huruf besar (A-Z)".into(),
        ));
    }
    if !pw.chars().any(|c| c.is_ascii_lowercase()) {
        return Err(Error::BadRequest(
            "Password harus mengandung minimal 1 huruf kecil (a-z)".into(),
        ));
    }
    if !pw.chars().any(|c| c.is_ascii_digit()) {
        return Err(Error::BadRequest(
            "Password harus mengandung minimal 1 angka (0-9)".into(),
        ));
    }
    if !pw.chars().any(|c| !c.is_alphanumeric() && !c.is_whitespace()) {
        return Err(Error::BadRequest(
            "Password harus mengandung minimal 1 karakter simbol (contoh: !@#$%^&*)".into(),
        ));
    }
    Ok(())
}

pub fn validate_password_with_confirm(pw: &str, confirm: Option<&str>) -> Result<()> {
    validate_password_strength(pw)?;
    if let Some(c) = confirm {
        if c != pw {
            return Err(Error::BadRequest(
                "Konfirmasi password tidak cocok dengan password".into(),
            ));
        }
    }
    Ok(())
}

pub struct ProvisionTenantInput {
    pub company_code: String,
    pub company_name: String,
    pub subdomain: Option<String>,
    pub custom_domain: Option<String>,
    pub owner_name: String,
    pub email: String,
    pub phone: String,
    pub address: String,
    pub admin_username: String,
    pub admin_password: String,
    pub plan_id: Option<i32>,
    pub initial_status: String, // "trial" | "active"
    pub period_days: Option<i32>,
}

pub async fn provision_tenant(
    db: &DatabaseConnection,
    input: ProvisionTenantInput,
) -> Result<(tenants::Model, users::Model, tenant_subscriptions::Model)> {
    let code = normalize_company_code(&input.company_code)?;
    if input.company_name.trim().is_empty() {
        return Err(Error::BadRequest("Nama perusahaan ISP wajib diisi".into()));
    }
    if input.admin_username.trim().len() < 3 {
        return Err(Error::BadRequest(
            "Username minimal 3 karakter".into(),
        ));
    }
    validate_password_strength(&input.admin_password)?;

    if tenants::Entity::find()
        .filter(tenants::Column::CompanyCode.eq(&code))
        .one(db)
        .await?
        .is_some()
    {
        return Err(Error::BadRequest(format!(
            "Kode perusahaan '{code}' sudah digunakan"
        )));
    }

    let subdomain = input
        .subdomain
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| normalize_company_code(s))
        .transpose()?;
    if let Some(ref sub) = subdomain {
        if tenants::Entity::find()
            .filter(tenants::Column::Subdomain.eq(sub))
            .one(db)
            .await?
            .is_some()
        {
            return Err(Error::BadRequest(format!(
                "Subdomain '{sub}' sudah digunakan oleh tenant lain"
            )));
        }
    }

    let custom_domain = input
        .custom_domain
        .as_deref()
        .map(normalize_host_header)
        .filter(|s| !s.is_empty());
    if let Some(ref dom) = custom_domain {
        if tenants::Entity::find()
            .filter(tenants::Column::CustomDomain.eq(dom))
            .one(db)
            .await?
            .is_some()
        {
            return Err(Error::BadRequest(format!(
                "Custom domain '{dom}' sudah digunakan oleh tenant lain"
            )));
        }
    }

    let plat_cfg = get_or_create_platform_settings(db).await?;
    let plan = if let Some(pid) = input.plan_id {
        subscription_plans::Entity::find_by_id(pid)
            .one(db)
            .await?
            .ok_or_else(|| Error::BadRequest("Paket langganan tidak ditemukan".into()))?
    } else {
        subscription_plans::Entity::find()
            .filter(subscription_plans::Column::IsActive.eq(true))
            .order_by_asc(subscription_plans::Column::SortOrder)
            .one(db)
            .await?
            .ok_or_else(|| Error::BadRequest("Belum ada paket langganan aktif".into()))?
    };

    let now = Utc::now().fixed_offset();
    let is_trial = input.initial_status != "active";
    let days = input
        .period_days
        .unwrap_or_else(|| if is_trial { plan.trial_days.max(plat_cfg.trial_days).max(1) } else { 30 })
        .max(1) as i64;
    let period_end = now + ChronoDuration::days(days);
    let pw_hash = hash::hash_password(&input.admin_password)?;

    let txn = db.begin().await?;

    let tenant = tenants::ActiveModel {
        company_code: Set(code),
        company_name: Set(input.company_name.trim().to_string()),
        subdomain: Set(subdomain),
        custom_domain: Set(custom_domain),
        owner_name: Set(input.owner_name.trim().to_string()),
        email: Set(input.email.trim().to_string()),
        phone: Set(input.phone.trim().to_string()),
        address: Set(input.address.trim().to_string()),
        status: Set(if is_trial { "trial" } else { "active" }.to_string()),
        trial_ends_at: Set(if is_trial { Some(period_end) } else { None }),
        suspended_reason: Set(None),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&txn)
    .await?;

    let sub = tenant_subscriptions::ActiveModel {
        tenant_id: Set(tenant.id),
        plan_id: Set(plan.id),
        billing_cycle: Set(if is_trial { "trial" } else { "monthly" }.to_string()),
        status: Set(if is_trial { "trialing" } else { "active" }.to_string()),
        started_at: Set(now),
        current_period_start: Set(now),
        current_period_end: Set(period_end),
        grace_until: Set(None),
        auto_renew: Set(true),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&txn)
    .await?;

    let user = users::ActiveModel {
        tenant_id: Set(tenant.id),
        is_platform_admin: Set(false),
        pid: Set(Uuid::new_v4().to_string()),
        username: Set(input.admin_username.trim().to_string()),
        password_hash: Set(pw_hash),
        role: Set("admin".to_string()),
        full_name: Set(if input.owner_name.trim().is_empty() {
            input.company_name.trim().to_string()
        } else {
            input.owner_name.trim().to_string()
        }),
        phone: Set(input.phone.trim().to_string()),
        active: Set(true),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&txn)
    .await?;

    txn.commit().await?;

    seed_tenant_defaults(db, tenant.id).await?;

    Ok((tenant, user, sub))
}

pub async fn create_subscription_invoice(
    db: &DatabaseConnection,
    tenant_id: i32,
    plan_id: i32,
    billing_cycle: &str,
    payment_method: &str,
    payer_notes: &str,
) -> Result<subscription_invoices::Model> {
    let plan = subscription_plans::Entity::find_by_id(plan_id)
        .one(db)
        .await?
        .ok_or_else(|| Error::BadRequest("Paket langganan tidak ditemukan".into()))?;
    let plat_cfg = get_or_create_platform_settings(db).await?;
    let (sub_opt, _) = get_tenant_active_subscription(db, tenant_id).await?;

    let cycle = if billing_cycle == "yearly" {
        "yearly"
    } else {
        "monthly"
    };
    let amount = if cycle == "yearly" {
        plan.price_yearly
    } else {
        plan.price_monthly
    };
    if amount <= 0 {
        return Err(Error::BadRequest(
            "Nominal harga paket tidak valid untuk dibuat tagihan".into(),
        ));
    }

    let method = match payment_method {
        "transfer" | "qris" | "mix" => payment_method,
        _ => "mix",
    };

    let now = Utc::now().fixed_offset();
    let count = subscription_invoices::Entity::find().count(db).await? + 1;
    let inv_num = format!(
        "SAAS-{}-{:04}-{}",
        now.format("%Y%m"),
        count,
        tenant_id
    );
    let due_date = (now + ChronoDuration::days(3)).format("%Y-%m-%d").to_string();
    let qris_payload = if !plat_cfg.qris_static_string.trim().is_empty() {
        build_dynamic_qris(&plat_cfg.qris_static_string, amount)
    } else {
        None
    };

    let inv = subscription_invoices::ActiveModel {
        tenant_id: Set(tenant_id),
        subscription_id: Set(sub_opt.map(|s| s.id)),
        plan_id: Set(plan.id),
        invoice_number: Set(inv_num),
        billing_cycle: Set(cycle.to_string()),
        amount: Set(amount),
        payment_method: Set(method.to_string()),
        qris_payload: Set(qris_payload),
        payment_reference: Set(None),
        status: Set("unpaid".to_string()),
        due_date: Set(due_date),
        paid_at: Set(None),
        proof_filename: Set(None),
        payer_notes: Set(payer_notes.trim().to_string()),
        admin_notes: Set(String::new()),
        verified_by: Set(None),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(db)
    .await?;

    Ok(inv)
}

pub async fn approve_subscription_invoice(
    db: &DatabaseConnection,
    invoice_id: i32,
    verified_by: &str,
    admin_notes: &str,
) -> Result<(subscription_invoices::Model, tenant_subscriptions::Model)> {
    let inv = subscription_invoices::Entity::find_by_id(invoice_id)
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;
    if inv.status == "paid" {
        return Err(Error::BadRequest("Tagihan ini sudah berstatus lunas".into()));
    }
    if inv.status == "void" {
        return Err(Error::BadRequest("Tagihan sudah dibatalkan (void)".into()));
    }

    let now = Utc::now().fixed_offset();
    let days: i64 = if inv.billing_cycle == "yearly" { 365 } else { 30 };

    let txn = db.begin().await?;

    let mut inv_am: subscription_invoices::ActiveModel = inv.clone().into_active_model();
    inv_am.status = Set("paid".to_string());
    inv_am.paid_at = Set(Some(now));
    inv_am.verified_by = Set(Some(verified_by.to_string()));
    if !admin_notes.trim().is_empty() {
        inv_am.admin_notes = Set(admin_notes.trim().to_string());
    }
    inv_am.updated_at = Set(now);
    let saved_inv = inv_am.update(&txn).await?;

    let existing_sub = tenant_subscriptions::Entity::find()
        .filter(tenant_subscriptions::Column::TenantId.eq(inv.tenant_id))
        .order_by_desc(tenant_subscriptions::Column::Id)
        .one(&txn)
        .await?;

    let saved_sub = if let Some(sub) = existing_sub {
        // Extend from current_period_end if still in the future and same/paid cycle, else from now
        let base_start = if sub.current_period_end > now && sub.status == "active" {
            sub.current_period_end
        } else {
            now
        };
        let new_end = base_start + ChronoDuration::days(days);
        let mut s_am: tenant_subscriptions::ActiveModel = sub.into_active_model();
        s_am.plan_id = Set(inv.plan_id);
        s_am.billing_cycle = Set(inv.billing_cycle.clone());
        s_am.status = Set("active".to_string());
        s_am.current_period_start = Set(now);
        s_am.current_period_end = Set(new_end);
        s_am.grace_until = Set(None);
        s_am.updated_at = Set(now);
        s_am.update(&txn).await?
    } else {
        let new_end = now + ChronoDuration::days(days);
        tenant_subscriptions::ActiveModel {
            tenant_id: Set(inv.tenant_id),
            plan_id: Set(inv.plan_id),
            billing_cycle: Set(inv.billing_cycle.clone()),
            status: Set("active".to_string()),
            started_at: Set(now),
            current_period_start: Set(now),
            current_period_end: Set(new_end),
            grace_until: Set(None),
            auto_renew: Set(true),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(&txn)
        .await?
    };

    if let Some(t) = tenants::Entity::find_by_id(inv.tenant_id).one(&txn).await? {
        let mut t_am: tenants::ActiveModel = t.into_active_model();
        t_am.status = Set("active".to_string());
        t_am.suspended_reason = Set(None);
        t_am.updated_at = Set(now);
        t_am.update(&txn).await?;
    }

    txn.commit().await?;
    Ok((saved_inv, saved_sub))
}

/// Checks overdue tenant subscriptions and transitions them through grace_period -> suspended.
pub async fn run_saas_subscription_sweep(db: &DatabaseConnection) -> Result<usize> {
    let plat_cfg = get_or_create_platform_settings(db).await?;
    let grace_days = plat_cfg.grace_days.max(0) as i64;
    let now = Utc::now().fixed_offset();
    let all_tenants = tenants::Entity::find().all(db).await?;
    let mut updated = 0usize;

    for t in all_tenants {
        if t.id == 1 && t.company_code == "default" {
            continue;
        }
        let Some(sub) = tenant_subscriptions::Entity::find()
            .filter(tenant_subscriptions::Column::TenantId.eq(t.id))
            .order_by_desc(tenant_subscriptions::Column::Id)
            .one(db)
            .await?
        else {
            continue;
        };

        if sub.current_period_end < now && sub.status != "suspended" && sub.status != "cancelled" {
            let grace_deadline = sub
                .grace_until
                .unwrap_or_else(|| sub.current_period_end + ChronoDuration::days(grace_days));

            if now >= grace_deadline {
                let mut s_am: tenant_subscriptions::ActiveModel = sub.into_active_model();
                s_am.status = Set("suspended".to_string());
                s_am.updated_at = Set(now);
                s_am.update(db).await?;

                let mut t_am: tenants::ActiveModel = t.into_active_model();
                t_am.status = Set("suspended".to_string());
                t_am.suspended_reason =
                    Set(Some("Masa berlangganan / trial telah berakhir".to_string()));
                t_am.updated_at = Set(now);
                t_am.update(db).await?;
                updated += 1;
            } else if sub.status != "past_due" {
                let mut s_am: tenant_subscriptions::ActiveModel = sub.into_active_model();
                s_am.status = Set("past_due".to_string());
                s_am.grace_until = Set(Some(grace_deadline));
                s_am.updated_at = Set(now);
                s_am.update(db).await?;

                let mut t_am: tenants::ActiveModel = t.into_active_model();
                t_am.status = Set("grace".to_string());
                t_am.updated_at = Set(now);
                t_am.update(db).await?;
                updated += 1;
            }
        }
    }
    Ok(updated)
}

pub fn spawn_saas_subscription_loop(db: DatabaseConnection) {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(3600));
        loop {
            ticker.tick().await;
            let _ = run_saas_subscription_sweep(&db).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_valid_dynamic_qris_with_crc16() {
        // Minimal valid EMVCo QRIS sample
        let mai = "0010ID.CO.BRI.01189360000200001234560215000012345678901";
        let base_no_crc = format!(
            "00020101021126{:02}{mai}5204541153033605802ID5912MANAGISP NET6007JAKARTA",
            mai.len()
        );
        let crc = crc16_ccitt(format!("{base_no_crc}6304").as_bytes());
        let static_qris = format!("{base_no_crc}6304{crc:04X}");

        let dyn_qris = build_dynamic_qris(&static_qris, 175_000).expect("dynamic qris");
        assert!(dyn_qris.contains("010212"));
        assert!(dyn_qris.contains("5406175000"));
        assert!(dyn_qris.len() > static_qris.len());
        // Verify CRC at tail
        let (body, tail_crc) = dyn_qris.split_at(dyn_qris.len() - 4);
        assert_eq!(format!("{:04X}", crc16_ccitt(body.as_bytes())), tail_crc);
    }

    #[test]
    fn normalizes_company_codes_and_hosts() {
        assert_eq!(normalize_company_code("Sabalink_Net!").unwrap(), "sabalink-net");
        assert!(normalize_company_code("api").is_err());
        assert_eq!(normalize_host_header("Sabalink.ManagISP.id:5150"), "sabalink.managisp.id");
    }

    #[test]
    fn validates_standard_password_strength_and_confirm() {
        assert!(validate_password_strength("Abc1!xyz").is_ok());
        assert!(validate_password_with_confirm("Abc1!xyz", Some("Abc1!xyz")).is_ok());
        assert!(validate_password_with_confirm("Abc1!xyz", None).is_ok());
        assert!(validate_password_with_confirm("Abc1!xyz", Some("Abc1!xyZ")).is_err());

        assert!(validate_password_strength("Ab1!").is_err()); // < 8 chars
        assert!(validate_password_strength("abcdef1!").is_err()); // no uppercase
        assert!(validate_password_strength("ABCDEF1!").is_err()); // no lowercase
        assert!(validate_password_strength("Abcdefg!").is_err()); // no digit
        assert!(validate_password_strength("Abcdef12").is_err()); // no symbol
        assert!(validate_password_strength("Abcdef 12").is_err()); // space is not a symbol
    }
}
