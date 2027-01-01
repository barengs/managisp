use chrono::Utc;
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, PaginatorTrait, QueryFilter,
    Set, TransactionTrait,
};
use serde::Serialize;

use crate::{
    models::{
        customer_invoices, finance_accounts, ppp_secrets, registration_fee_settings,
    },
    services::finance_service::{
        check_period_open, ensure_default_coa_for_tenant, get_account_by_code,
        period_key_from_date, post_journal_in_txn, today_wib, unique_doc_number,
        JournalLineInput, PostJournalRequest, CODE_AR_PPPOE, CODE_REV_DISCOUNT, CODE_REV_INSTALL,
    },
};

pub fn validate_opt_ymd(val: Option<&str>, field_label: &str) -> Result<Option<String>> {
    let Some(raw) = val.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    chrono::NaiveDate::parse_from_str(raw, "%Y-%m-%d")
        .map_err(|_| Error::BadRequest(format!("Format {field_label} harus YYYY-MM-DD")))?;
    Ok(Some(raw.to_string()))
}

#[derive(Debug, Clone, Serialize)]
pub struct RegistrationFeeCalc {
    pub gross_amount: i64,
    pub discount_amount: i64,
    pub net_amount: i64,
    pub promo_applied: bool,
    pub promo_active_for_date: bool,
    pub promo_label: Option<String>,
}

pub fn calculate_registration_fee(
    gross_amount: i64,
    discount_type: &str,
    discount_value: i64,
    max_discount_amount: Option<i64>,
    promo_name: Option<&str>,
    promo_start_date: Option<&str>,
    promo_end_date: Option<&str>,
    reg_date: &str,
) -> RegistrationFeeCalc {
    let gross = gross_amount.max(0);
    let dt = discount_type.trim().to_lowercase();
    let start_ok = promo_start_date
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .is_none_or(|sd| reg_date >= sd);
    let end_ok = promo_end_date
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .is_none_or(|ed| reg_date <= ed);
    let promo_active_for_date = start_ok && end_ok;

    let raw_disc = if !promo_active_for_date || gross == 0 || discount_value <= 0 {
        0
    } else if dt == "percent" {
        let pct = discount_value.clamp(0, 100);
        let computed = gross.saturating_mul(pct) / 100;
        match max_discount_amount {
            Some(cap) if cap > 0 => computed.min(cap),
            _ => computed,
        }
    } else if dt == "fixed" {
        discount_value
    } else {
        0
    };

    let discount_amount = raw_disc.clamp(0, gross);
    let net_amount = gross - discount_amount;
    let promo_applied = discount_amount > 0;
    let promo_label = if promo_applied {
        promo_name
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
    } else {
        None
    };

    RegistrationFeeCalc {
        gross_amount: gross,
        discount_amount,
        net_amount,
        promo_applied,
        promo_active_for_date,
        promo_label,
    }
}

pub async fn get_or_create_registration_fee_settings(
    db: &DatabaseConnection,
    tenant_id: i32,
) -> Result<registration_fee_settings::Model> {
    if let Some(existing) = registration_fee_settings::Entity::find()
        .filter(registration_fee_settings::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
    {
        return Ok(existing);
    }
    let now = Utc::now().fixed_offset();
    let created = registration_fee_settings::ActiveModel {
        tenant_id: Set(tenant_id),
        is_enabled: Set(false),
        default_fee: Set(0),
        discount_type: Set("none".to_string()),
        discount_value: Set(0),
        max_discount_amount: Set(None),
        promo_name: Set(None),
        promo_start_date: Set(None),
        promo_end_date: Set(None),
        revenue_account_code: Set(CODE_REV_INSTALL.to_string()),
        default_payment_account_id: Set(None),
        pppoe_auto_username_enabled: Set(true),
        pppoe_username_seq_digits: Set(3),
        pppoe_username_next_seq: Set(1),
        pppoe_username_name_space_mode: Set("underscore".to_string()),
        notes: Set(String::new()),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(db)
    .await?;
    Ok(created)
}

pub struct UpdateRegistrationFeeSettingsInput {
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
    pub notes: String,
}

pub async fn update_registration_fee_settings(
    db: &DatabaseConnection,
    tenant_id: i32,
    input: UpdateRegistrationFeeSettingsInput,
) -> Result<registration_fee_settings::Model> {
    ensure_default_coa_for_tenant(db, tenant_id).await?;
    if input.default_fee < 0 {
        return Err(Error::BadRequest("Biaya pendaftaran tidak boleh negatif".into()));
    }
    let dt = input.discount_type.trim().to_lowercase();
    if !matches!(dt.as_str(), "none" | "fixed" | "percent") {
        return Err(Error::BadRequest(
            "Tipe diskon harus 'none', 'fixed', atau 'percent'".into(),
        ));
    }
    if dt == "percent" && !(0..=100).contains(&input.discount_value) {
        return Err(Error::BadRequest(
            "Persentase diskon harus antara 0 sampai 100".into(),
        ));
    }
    if dt == "fixed" && input.discount_value < 0 {
        return Err(Error::BadRequest("Nominal diskon tidak boleh negatif".into()));
    }
    let cap = if dt == "percent" {
        match input.max_discount_amount {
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

    let start_d = validate_opt_ymd(input.promo_start_date.as_deref(), "tanggal mulai promo")?;
    let end_d = validate_opt_ymd(input.promo_end_date.as_deref(), "tanggal akhir promo")?;
    if let (Some(sd), Some(ed)) = (&start_d, &end_d) {
        if ed < sd {
            return Err(Error::BadRequest(
                "Tanggal akhir promo tidak boleh sebelum tanggal mulai promo".into(),
            ));
        }
    }

    let rev_code = input
        .revenue_account_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(CODE_REV_INSTALL)
        .to_string();
    let rev_acc = finance_accounts::Entity::find()
        .filter(finance_accounts::Column::TenantId.eq(tenant_id))
        .filter(finance_accounts::Column::Code.eq(&rev_code))
        .one(db)
        .await?
        .ok_or_else(|| Error::BadRequest(format!("Akun COA pendapatan '{rev_code}' tidak ditemukan")))?;
    if rev_acc.is_header {
        return Err(Error::BadRequest("Akun pendapatan tidak boleh akun header".into()));
    }

    if let Some(pid) = input.default_payment_account_id {
        let pay_acc = finance_accounts::Entity::find_by_id(pid)
            .filter(finance_accounts::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?
            .ok_or_else(|| Error::BadRequest("Akun kas/bank default tidak ditemukan".into()))?;
        if pay_acc.is_header {
            return Err(Error::BadRequest("Akun kas/bank default tidak boleh akun header".into()));
        }
    }

    if let Some(digits) = input.pppoe_username_seq_digits {
        if !(1..=6).contains(&digits) {
            return Err(Error::BadRequest(
                "Panjang digit nomor urut PPPoE harus antara 1 sampai 6".into(),
            ));
        }
    }
    if let Some(next_seq) = input.pppoe_username_next_seq {
        if next_seq < 1 {
            return Err(Error::BadRequest(
                "Nomor urut PPPoE berikutnya minimal 1".into(),
            ));
        }
    }
    let space_mode_opt = if let Some(ref raw) = input.pppoe_username_name_space_mode {
        let m = raw.trim().to_lowercase();
        if !matches!(m.as_str(), "underscore" | "compact") {
            return Err(Error::BadRequest(
                "Mode spasi nama PPPoE harus 'underscore' atau 'compact'".into(),
            ));
        }
        Some(m)
    } else {
        None
    };

    let existing = get_or_create_registration_fee_settings(db, tenant_id).await?;
    let mut am: registration_fee_settings::ActiveModel = existing.into_active_model();
    am.is_enabled = Set(input.is_enabled);
    am.default_fee = Set(input.default_fee);
    am.discount_type = Set(dt.clone());
    am.discount_value = Set(if dt == "none" { 0 } else { input.discount_value });
    am.max_discount_amount = Set(cap);
    am.promo_name = Set(input.promo_name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()));
    am.promo_start_date = Set(start_d);
    am.promo_end_date = Set(end_d);
    am.revenue_account_code = Set(rev_code);
    am.default_payment_account_id = Set(input.default_payment_account_id);
    if let Some(auto_en) = input.pppoe_auto_username_enabled {
        am.pppoe_auto_username_enabled = Set(auto_en);
    }
    if let Some(digits) = input.pppoe_username_seq_digits {
        am.pppoe_username_seq_digits = Set(digits);
    }
    if let Some(next_seq) = input.pppoe_username_next_seq {
        am.pppoe_username_next_seq = Set(next_seq);
    }
    if let Some(mode) = space_mode_opt {
        am.pppoe_username_name_space_mode = Set(mode);
    }
    am.notes = Set(input.notes.trim().to_string());
    am.updated_at = Set(Utc::now().fixed_offset());
    Ok(am.update(db).await?)
}

#[derive(Debug, Default)]
pub struct RecordRegistrationFeeInput {
    pub fee_amount: Option<i64>,
    pub discount_type: Option<String>,
    pub discount_value: Option<i64>,
    pub max_discount_amount: Option<i64>,
    pub discount_reason: Option<String>,
    pub payment_mode: Option<String>, // "paid_now" | "invoice_unpaid"
    pub payment_account_id: Option<i32>,
    pub entry_date: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct RegistrationFeeRecordResult {
    pub skipped: bool,
    pub payment_mode: String,
    pub calc: RegistrationFeeCalc,
    pub journal_entry_id: Option<i32>,
    pub journal_entry_number: Option<String>,
    pub invoice_id: Option<i32>,
    pub invoice_number: Option<String>,
}

pub async fn record_registration_fee_for_secret(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id: i32,
    secret: &ppp_secrets::Model,
    input: RecordRegistrationFeeInput,
    created_by: &str,
) -> Result<RegistrationFeeRecordResult> {
    ensure_default_coa_for_tenant(db, tenant_id).await?;
    let settings = get_or_create_registration_fee_settings(db, tenant_id).await?;
    let entry_date = validate_opt_ymd(input.entry_date.as_deref(), "tanggal pendaftaran")?
        .unwrap_or_else(|| today_wib().format("%Y-%m-%d").to_string());
    let period_key = period_key_from_date(&entry_date)?;

    let gross = input.fee_amount.unwrap_or(settings.default_fee).max(0);
    let calc = if input.discount_type.is_some() || input.discount_value.is_some() {
        let dt = input.discount_type.as_deref().unwrap_or("none");
        let dv = input.discount_value.unwrap_or(0);
        calculate_registration_fee(
            gross,
            dt,
            dv,
            input.max_discount_amount,
            input.discount_reason.as_deref().or(settings.promo_name.as_deref()),
            None,
            None,
            &entry_date,
        )
    } else {
        calculate_registration_fee(
            gross,
            &settings.discount_type,
            settings.discount_value,
            settings.max_discount_amount,
            settings.promo_name.as_deref(),
            settings.promo_start_date.as_deref(),
            settings.promo_end_date.as_deref(),
            &entry_date,
        )
    };

    let payment_mode = if input.payment_mode.as_deref() == Some("invoice_unpaid") {
        "invoice_unpaid".to_string()
    } else {
        "paid_now".to_string()
    };

    if calc.gross_amount == 0 {
        return Ok(RegistrationFeeRecordResult {
            skipped: true,
            payment_mode,
            calc,
            journal_entry_id: None,
            journal_entry_number: None,
            invoice_id: None,
            invoice_number: None,
        });
    }

    let txn = db.begin().await?;
    check_period_open(&txn, tenant_id, &period_key).await?;

    let rev_acc = get_account_by_code(&txn, tenant_id, &settings.revenue_account_code).await?;
    let disc_acc = if calc.discount_amount > 0 {
        Some(get_account_by_code(&txn, tenant_id, CODE_REV_DISCOUNT).await?)
    } else {
        None
    };

    let display_name = secret
        .nama_pengguna
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&secret.name);
    let promo_suffix = calc
        .promo_label
        .as_deref()
        .map(|p| format!(" (Diskon: {p})"))
        .unwrap_or_default();
    let custom_note = input
        .notes
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|n| format!(" — {n}"))
        .unwrap_or_default();
    let desc = format!(
        "Biaya pendaftaran / pasang baru {display_name} ({}){promo_suffix}{custom_note}",
        secret.name
    );

    let mut lines: Vec<JournalLineInput> = Vec::new();
    let mut created_invoice_id: Option<i32> = None;
    let mut created_invoice_number: Option<String> = None;

    if calc.net_amount > 0 {
        if payment_mode == "invoice_unpaid" {
            let ar_acc = get_account_by_code(&txn, tenant_id, CODE_AR_PPPOE).await?;
            let inv_seq = customer_invoices::Entity::find()
                .filter(customer_invoices::Column::TenantId.eq(tenant_id))
                .filter(customer_invoices::Column::PeriodKey.eq(&period_key))
                .count(&txn)
                .await?
                + 1;
            let inv_num = unique_doc_number("INV-REG", &period_key, inv_seq);
            let now = Utc::now().fixed_offset();
            let inv = customer_invoices::ActiveModel {
                tenant_id: Set(tenant_id),
                router_id: Set(router_id),
                ppp_secret_id: Set(secret.id),
                secret_name: Set(secret.name.clone()),
                invoice_number: Set(inv_num.clone()),
                period_key: Set(period_key.clone()),
                due_date: Set(entry_date.clone()),
                gross_amount: Set(calc.gross_amount),
                discount_amount: Set(calc.discount_amount),
                amount: Set(calc.net_amount),
                paid_amount: Set(0),
                status: Set("unpaid".to_string()),
                notes: Set(desc.clone()),
                customer_discount_id: Set(None),
                journal_entry_id: Set(None),
                created_at: Set(now),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(&txn)
            .await?;
            created_invoice_id = Some(inv.id);
            created_invoice_number = Some(inv_num.clone());

            lines.push(JournalLineInput {
                account_id: ar_acc.id,
                debit: calc.net_amount,
                credit: 0,
                memo: format!("Piutang pendaftaran {inv_num}"),
            });
        } else {
            let cash_acc_id = match input.payment_account_id.or(settings.default_payment_account_id) {
                Some(aid) => {
                    let acc = finance_accounts::Entity::find_by_id(aid)
                        .filter(finance_accounts::Column::TenantId.eq(tenant_id))
                        .one(&txn)
                        .await?
                        .ok_or_else(|| Error::BadRequest("Akun kas/bank pembayaran tidak ditemukan".into()))?;
                    acc.id
                }
                None => get_account_by_code(&txn, tenant_id, "1101").await?.id,
            };
            lines.push(JournalLineInput {
                account_id: cash_acc_id,
                debit: calc.net_amount,
                credit: 0,
                memo: desc.clone(),
            });
        }
    }

    if calc.discount_amount > 0 {
        let da = disc_acc.expect("disc_acc loaded when discount_amount > 0");
        lines.push(JournalLineInput {
            account_id: da.id,
            debit: calc.discount_amount,
            credit: 0,
            memo: format!("Diskon pendaftaran {}{promo_suffix}", secret.name),
        });
    }

    lines.push(JournalLineInput {
        account_id: rev_acc.id,
        debit: 0,
        credit: calc.gross_amount,
        memo: desc.clone(),
    });

    let jrn = post_journal_in_txn(
        &txn,
        PostJournalRequest {
            tenant_id,
            router_id: Some(router_id),
            entry_date,
            description: desc,
            source_type: "registration_fee".to_string(),
            source_id: created_invoice_id.or(Some(secret.id)),
            transaction_type_code: Some("REG-FEE".to_string()),
            attachment_filename: None,
            created_by: created_by.to_string(),
            lines,
        },
    )
    .await?;

    if let Some(inv_id) = created_invoice_id {
        if let Some(inv) = customer_invoices::Entity::find_by_id(inv_id).one(&txn).await? {
            let mut iam: customer_invoices::ActiveModel = inv.into_active_model();
            iam.journal_entry_id = Set(Some(jrn.id));
            iam.update(&txn).await?;
        }
    }

    txn.commit().await?;

    Ok(RegistrationFeeRecordResult {
        skipped: false,
        payment_mode: if calc.net_amount == 0 {
            "free_promo".to_string()
        } else {
            payment_mode
        },
        calc,
        journal_entry_id: Some(jrn.id),
        journal_entry_number: Some(jrn.entry_number),
        invoice_id: created_invoice_id,
        invoice_number: created_invoice_number,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{journal_lines, routers, tenants};
    use migration::{Migrator, MigratorTrait};
    use sea_orm::Database;

    async fn setup_db() -> (DatabaseConnection, i32, ppp_secrets::Model) {
        let db = Database::connect("sqlite::memory:").await.unwrap();
        Migrator::up(&db, None).await.unwrap();
        let now = Utc::now().fixed_offset();
        if tenants::Entity::find_by_id(1).one(&db).await.unwrap().is_none() {
            tenants::ActiveModel {
                id: Set(1),
                company_code: Set("t1".into()),
                company_name: Set("ISP 1".into()),
                status: Set("active".into()),
                created_at: Set(now),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(&db)
            .await
            .unwrap();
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
            name: Set("baru01".into()),
            password: Set("pw".into()),
            service: Set("pppoe".into()),
            profile: Set("20Mb".into()),
            remote_address: Set("".into()),
            comment: Set("".into()),
            disabled: Set(false),
            sync_status: Set("synced".into()),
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
        (db, r1.id, s1)
    }

    #[test]
    fn calculates_registration_fee_fixed_percent_cap_100pct_and_expired_promo() {
        let fixed = calculate_registration_fee(250_000, "fixed", 50_000, None, Some("Promo"), Some("2027-01-01"), Some("2027-01-31"), "2027-01-10");
        assert_eq!((fixed.gross_amount, fixed.discount_amount, fixed.net_amount, fixed.promo_applied), (250_000, 50_000, 200_000, true));

        let capped = calculate_registration_fee(300_000, "percent", 50, Some(100_000), Some("50%"), None, None, "2027-01-10");
        assert_eq!((capped.discount_amount, capped.net_amount), (100_000, 200_000));

        let free = calculate_registration_fee(200_000, "percent", 100, None, Some("Gratis Pasang"), None, None, "2027-01-10");
        assert_eq!((free.discount_amount, free.net_amount, free.promo_applied), (200_000, 0, true));

        let expired = calculate_registration_fee(250_000, "fixed", 100_000, None, Some("Old"), Some("2026-01-01"), Some("2026-12-31"), "2027-01-02");
        assert_eq!((expired.discount_amount, expired.net_amount, expired.promo_active_for_date), (0, 250_000, false));
    }

    #[tokio::test]
    async fn posts_balanced_journals_for_paid_now_invoice_unpaid_and_100pct_discount() {
        let (db, rid, sec) = setup_db().await;

        // 1. paid_now with discount
        let r1 = record_registration_fee_for_secret(
            &db,
            1,
            rid,
            &sec,
            RecordRegistrationFeeInput {
                fee_amount: Some(250_000),
                discount_type: Some("fixed".into()),
                discount_value: Some(50_000),
                discount_reason: Some("Promo Baru".into()),
                payment_mode: Some("paid_now".into()),
                entry_date: Some("2027-01-05".into()),
                ..Default::default()
            },
            "admin",
        )
        .await
        .unwrap();
        assert_eq!(r1.calc.net_amount, 200_000);
        let l1 = journal_lines::Entity::find()
            .filter(journal_lines::Column::JournalEntryId.eq(r1.journal_entry_id.unwrap()))
            .all(&db)
            .await
            .unwrap();
        assert_eq!(l1.iter().map(|l| l.debit).sum::<i64>(), 250_000);
        assert_eq!(l1.iter().map(|l| l.credit).sum::<i64>(), 250_000);

        // 2. invoice_unpaid
        let r2 = record_registration_fee_for_secret(
            &db,
            1,
            rid,
            &sec,
            RecordRegistrationFeeInput {
                fee_amount: Some(300_000),
                discount_type: Some("percent".into()),
                discount_value: Some(20),
                payment_mode: Some("invoice_unpaid".into()),
                entry_date: Some("2027-01-06".into()),
                ..Default::default()
            },
            "admin",
        )
        .await
        .unwrap();
        assert!(r2.invoice_id.is_some());
        assert_eq!(r2.calc.net_amount, 240_000);

        // 3. 100% discount (net == 0): balanced Dr 4104 / Cr 4103, no cash or invoice
        let r3 = record_registration_fee_for_secret(
            &db,
            1,
            rid,
            &sec,
            RecordRegistrationFeeInput {
                fee_amount: Some(150_000),
                discount_type: Some("percent".into()),
                discount_value: Some(100),
                payment_mode: Some("paid_now".into()),
                entry_date: Some("2027-01-07".into()),
                ..Default::default()
            },
            "admin",
        )
        .await
        .unwrap();
        assert_eq!(r3.payment_mode, "free_promo");
        assert!(r3.invoice_id.is_none());
        let l3 = journal_lines::Entity::find()
            .filter(journal_lines::Column::JournalEntryId.eq(r3.journal_entry_id.unwrap()))
            .all(&db)
            .await
            .unwrap();
        assert_eq!(l3.len(), 2);
        assert_eq!(l3.iter().map(|l| l.debit).sum::<i64>(), 150_000);
        assert_eq!(l3.iter().map(|l| l.credit).sum::<i64>(), 150_000);
    }
}
