use chrono::{DateTime, FixedOffset, NaiveDate, Utc};
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, DatabaseTransaction, EntityTrait, IntoActiveModel,
    PaginatorTrait, QueryFilter, QueryOrder, Set, TransactionTrait,
};
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};
use uuid::Uuid;

use crate::{
    models::{
        accounting_periods, customer_invoices, customer_payments, finance_accounts,
        journal_entries, journal_lines, ppp_isolir_settings, ppp_profiles, ppp_secrets,
        routers, sales_records, tenants, transaction_types,
    },
    services::isolir_service::{
        compute_next_paid_until, evaluate_billing_status, get_or_create_isolir_settings,
        unisolate_secret, BillingStatus,
    },
};

pub const CODE_CASH_OFFICE: &str = "1101";
pub const CODE_CASH_COLLECTOR: &str = "1102";
pub const CODE_BANK: &str = "1103";
pub const CODE_QRIS: &str = "1104";
pub const CODE_PREPAID_EXPENSE: &str = "1105";
pub const CODE_AR_PPPOE: &str = "1201";
pub const CODE_CUSTOMER_DEPOSIT: &str = "2101";
pub const CODE_SALARY_PAYABLE: &str = "2103";
pub const CODE_RETAINED_EARNINGS: &str = "3201";
pub const CODE_REV_PPPOE: &str = "4101";
pub const CODE_REV_HOTSPOT: &str = "4102";
pub const CODE_REV_INSTALL: &str = "4103";
pub const CODE_REV_DISCOUNT: &str = "4104";
pub const CODE_EXP_SALARY: &str = "5104";

pub async fn ensure_default_coa(db: &DatabaseConnection) -> Result<()> {
    ensure_default_coa_for_tenant(db, 1).await
}

pub async fn ensure_default_coa_for_tenant(db: &DatabaseConnection, tenant_id: i32) -> Result<()> {
    // Standar Hirarki COA (SAK): Level 1 Golongan -> Level 2 Sub-Golongan -> Level 3 Akun Detail (Posting)
    let defaults: &[(&str, &str, &str, &str, Option<&str>, i32, bool, bool, bool)] = &[
        // Level 1: Golongan Akun Utama (Header)
        ("1000", "ASET (ASSETS)", "asset", "debit", None, 1, true, false, true),
        ("2000", "KEWAJIBAN / LIABILITAS", "liability", "credit", None, 1, true, false, true),
        ("3000", "EKUITAS / MODAL", "equity", "credit", None, 1, true, false, true),
        ("4000", "PENDAPATAN", "revenue", "credit", None, 1, true, false, true),
        ("5000", "BEBAN / BIAYA", "expense", "debit", None, 1, true, false, true),
        // Level 2: Sub-Golongan / Kelompok (Header)
        ("1100", "Aset Lancar — Kas & Bank", "asset", "debit", Some("1000"), 2, true, false, true),
        ("1200", "Aset Lancar — Piutang Usaha", "asset", "debit", Some("1000"), 2, true, false, true),
        ("2100", "Kewajiban Jangka Pendek", "liability", "credit", Some("2000"), 2, true, false, true),
        ("3100", "Modal Disetor", "equity", "credit", Some("3000"), 2, true, false, true),
        ("3200", "Saldo Laba", "equity", "credit", Some("3000"), 2, true, false, true),
        ("4100", "Pendapatan Operasional", "revenue", "credit", Some("4000"), 2, true, false, true),
        ("5100", "Beban Operasional & Jaringan", "expense", "debit", Some("5000"), 2, true, false, true),
        // Level 3: Akun Detail / Posting
        ("1101", "Kas Tunai Kantor", "asset", "debit", Some("1100"), 3, false, true, true),
        ("1102", "Kas Kolektor / Lapangan", "asset", "debit", Some("1100"), 3, false, true, true),
        ("1103", "Rekening Bank ISP", "asset", "debit", Some("1100"), 3, false, true, true),
        ("1104", "QRIS / E-Wallet", "asset", "debit", Some("1100"), 3, false, true, true),
        ("1105", "Biaya Dibayar di Muka", "asset", "debit", Some("1100"), 3, false, false, true),
        ("1201", "Piutang Pelanggan PPPoE", "asset", "debit", Some("1200"), 3, false, false, true),
        ("2101", "Deposit / Titipan Pelanggan", "liability", "credit", Some("2100"), 3, false, false, true),
        ("2102", "Hutang Bandwidth / Supplier", "liability", "credit", Some("2100"), 3, false, false, true),
        ("2103", "Hutang Gaji Karyawan", "liability", "credit", Some("2100"), 3, false, false, true),
        ("3101", "Modal Pemilik", "equity", "credit", Some("3100"), 3, false, false, true),
        ("3201", "Laba Ditahan", "equity", "credit", Some("3200"), 3, false, false, true),
        ("4101", "Pendapatan Langganan PPPoE", "revenue", "credit", Some("4100"), 3, false, false, true),
        ("4102", "Pendapatan Voucher Hotspot", "revenue", "credit", Some("4100"), 3, false, false, true),
        ("4103", "Pendapatan Pasang Baru & Lainnya", "revenue", "credit", Some("4100"), 3, false, false, false),
        ("4104", "Potongan / Diskon Langganan", "revenue", "credit", Some("4100"), 3, false, false, true),
        ("5101", "Beban Bandwidth Upstream", "expense", "debit", Some("5100"), 3, false, false, false),
        ("5102", "Beban Listrik, Tower & ODP", "expense", "debit", Some("5100"), 3, false, false, false),
        ("5103", "Beban Perangkat, Kabel & ONT", "expense", "debit", Some("5100"), 3, false, false, false),
        ("5104", "Beban Gaji Teknisi & Admin", "expense", "debit", Some("5100"), 3, false, false, false),
        ("5105", "Beban Operasional & BBM", "expense", "debit", Some("5100"), 3, false, false, false),
    ];

    let existing_rows = finance_accounts::Entity::find()
        .filter(finance_accounts::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?;
    let mut by_code: HashMap<String, finance_accounts::Model> = existing_rows
        .into_iter()
        .map(|a| (a.code.clone(), a))
        .collect();

    let now = Utc::now().fixed_offset();
    for &(code, name, acc_type, norm_bal, parent_code_opt, level, is_header, is_cash, is_sys) in defaults {
        let parent_id = parent_code_opt.and_then(|pc| by_code.get(pc).map(|m| m.id));
        if let Some(existing) = by_code.get(code).cloned() {
            if (existing.parent_id.is_none() && parent_id.is_some())
                || existing.level != level
                || existing.is_header != is_header
            {
                let mut am: finance_accounts::ActiveModel = existing.into_active_model();
                if am.parent_id.as_ref().is_none() {
                    am.parent_id = Set(parent_id);
                }
                am.level = Set(level);
                am.is_header = Set(is_header);
                let updated = am.update(db).await?;
                by_code.insert(code.to_string(), updated);
            }
        } else {
            let inserted = finance_accounts::ActiveModel {
                tenant_id: Set(tenant_id),
                parent_id: Set(parent_id),
                level: Set(level),
                code: Set(code.to_string()),
                name: Set(name.to_string()),
                account_type: Set(acc_type.to_string()),
                normal_balance: Set(norm_bal.to_string()),
                is_header: Set(is_header),
                is_cash_bank: Set(is_cash),
                is_system: Set(is_sys),
                active: Set(true),
                created_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?;
            by_code.insert(code.to_string(), inserted);
        }
    }
    Ok(())
}

pub async fn ensure_default_transaction_types(db: &DatabaseConnection) -> Result<()> {
    ensure_default_transaction_types_for_tenant(db, 1).await
}

pub async fn ensure_default_transaction_types_for_tenant(
    db: &DatabaseConnection,
    tenant_id: i32,
) -> Result<()> {
    ensure_default_coa_for_tenant(db, tenant_id).await?;
    let accs: HashMap<String, i32> = finance_accounts::Entity::find()
        .filter(finance_accounts::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?
        .into_iter()
        .map(|a| (a.code, a.id))
        .collect();

    let defaults = [
        ("PSB", "Pendapatan Pasang Baru (PSB)", "income", "1101", "4103", "Biaya pasang baru / instalasi pelanggan"),
        ("VCH", "Setoran Penjualan Voucher Hotspot", "income", "1101", "4102", "Setoran penjualan voucher Hotspot"),
        ("BW", "Pembayaran Bandwidth Upstream", "expense", "5101", "1103", "Pembayaran tagihan bandwidth upstream ISP"),
        ("LSTR", "Biaya Listrik, Tower & Sewa ODP", "expense", "5102", "1101", "Pembayaran listrik, tower, atau sewa tiang/ODP"),
        ("ALAT", "Pembelian Perangkat, Kabel & ONT", "expense", "5103", "1101", "Pembelian material/perangkat jaringan"),
        ("GAJI", "Pembayaran Gaji Teknisi & Admin", "expense", "5104", "1103", "Pembayaran gaji teknisi dan staf"),
        ("OPS", "Biaya Operasional & BBM", "expense", "5105", "1101", "Biaya operasional harian & BBM"),
        ("STR-BANK", "Setor Tunai Kas Kantor ke Bank", "transfer", "1103", "1101", "Setor tunai dari kas kantor ke rekening bank"),
        ("STR-KOL", "Setor Kas Kolektor ke Kas Kantor", "transfer", "1101", "1102", "Setoran hasil tagihan kolektor ke kas kantor"),
        ("MODAL", "Setoran Modal Pemilik", "adjustment", "1103", "3101", "Setoran modal pemilik ke rekening bank"),
    ];

    let now = Utc::now().fixed_offset();
    for (code, name, cat, deb_code, cred_code, tpl) in defaults {
        let exists = transaction_types::Entity::find()
            .filter(transaction_types::Column::TenantId.eq(tenant_id))
            .filter(transaction_types::Column::Code.eq(code))
            .one(db)
            .await?;
        if exists.is_none() {
            if let (Some(&deb_id), Some(&cred_id)) = (accs.get(deb_code), accs.get(cred_code)) {
                transaction_types::ActiveModel {
                    tenant_id: Set(tenant_id),
                    code: Set(code.to_string()),
                    name: Set(name.to_string()),
                    category: Set(cat.to_string()),
                    debit_account_id: Set(deb_id),
                    credit_account_id: Set(cred_id),
                    description_template: Set(tpl.to_string()),
                    active: Set(true),
                    created_at: Set(now),
                    updated_at: Set(now),
                    ..Default::default()
                }
                .insert(db)
                .await?;
            }
        }
    }
    Ok(())
}

async fn router_tenant_id(db: &DatabaseConnection, router_id: i32) -> Result<i32> {
    let r = routers::Entity::find_by_id(router_id)
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;
    Ok(r.tenant_id)
}

pub(crate) async fn get_account_by_code(
    txn: &DatabaseTransaction,
    tenant_id: i32,
    code: &str,
) -> Result<finance_accounts::Model> {
    finance_accounts::Entity::find()
        .filter(finance_accounts::Column::TenantId.eq(tenant_id))
        .filter(finance_accounts::Column::Code.eq(code))
        .one(txn)
        .await?
        .ok_or_else(|| Error::BadRequest(format!("Akun COA {code} tidak ditemukan")))
}

fn wib_offset() -> FixedOffset {
    FixedOffset::east_opt(7 * 3600).unwrap()
}

pub fn today_wib() -> DateTime<FixedOffset> {
    Utc::now().with_timezone(&wib_offset())
}

pub fn period_key_from_date(entry_date: &str) -> Result<String> {
    if entry_date.len() < 7 || NaiveDate::parse_from_str(entry_date, "%Y-%m-%d").is_err() {
        return Err(Error::BadRequest(format!(
            "Format tanggal harus YYYY-MM-DD, diterima: {entry_date}"
        )));
    }
    Ok(entry_date[..7].to_string())
}

pub(crate) async fn check_period_open(
    txn: &DatabaseTransaction,
    tenant_id: i32,
    period_key: &str,
) -> Result<()> {
    if let Some(p) = accounting_periods::Entity::find()
        .filter(accounting_periods::Column::TenantId.eq(tenant_id))
        .filter(accounting_periods::Column::PeriodKey.eq(period_key))
        .one(txn)
        .await?
    {
        if p.is_closed {
            return Err(Error::BadRequest(format!(
                "Periode akuntansi {period_key} sudah ditutup buku dan terkunci"
            )));
        }
    }
    Ok(())
}

pub(crate) fn unique_doc_number(prefix: &str, period_key: &str, seq: u64) -> String {
    let compact = period_key.replace('-', "");
    let rand_tail = Uuid::new_v4().simple().to_string()[..4].to_uppercase();
    format!("{prefix}-{compact}-{seq:04}-{rand_tail}")
}

#[derive(Debug, Clone)]
pub struct JournalLineInput {
    pub account_id: i32,
    pub debit: i64,
    pub credit: i64,
    pub memo: String,
}

#[derive(Debug, Clone)]
pub struct PostJournalRequest {
    pub tenant_id: i32,
    pub router_id: Option<i32>,
    pub entry_date: String,
    pub description: String,
    pub source_type: String,
    pub source_id: Option<i32>,
    pub transaction_type_code: Option<String>,
    pub attachment_filename: Option<String>,
    pub created_by: String,
    pub lines: Vec<JournalLineInput>,
}

pub fn validate_balanced_lines(lines: &[JournalLineInput]) -> Result<i64> {
    if lines.len() < 2 {
        return Err(Error::BadRequest(
            "Jurnal akuntansi minimal harus memiliki 2 baris (Debit dan Kredit)".into(),
        ));
    }
    let mut sum_debit: i64 = 0;
    let mut sum_credit: i64 = 0;
    for l in lines {
        if l.debit < 0 || l.credit < 0 {
            return Err(Error::BadRequest("Nominal debit/kredit tidak boleh negatif".into()));
        }
        if l.debit == 0 && l.credit == 0 {
            return Err(Error::BadRequest(
                "Setiap baris jurnal harus memiliki nilai debit atau kredit > 0".into(),
            ));
        }
        if l.debit > 0 && l.credit > 0 {
            return Err(Error::BadRequest(
                "Satu baris jurnal tidak boleh mengisi debit dan kredit sekaligus".into(),
            ));
        }
        sum_debit = sum_debit
            .checked_add(l.debit)
            .ok_or_else(|| Error::BadRequest("Overflow total debit".into()))?;
        sum_credit = sum_credit
            .checked_add(l.credit)
            .ok_or_else(|| Error::BadRequest("Overflow total kredit".into()))?;
    }
    if sum_debit <= 0 || sum_debit != sum_credit {
        return Err(Error::BadRequest(format!(
            "Jurnal tidak seimbang: Total Debit ({sum_debit}) != Total Kredit ({sum_credit})"
        )));
    }
    Ok(sum_debit)
}

pub async fn post_journal_in_txn(
    txn: &DatabaseTransaction,
    req: PostJournalRequest,
) -> Result<journal_entries::Model> {
    let period_key = period_key_from_date(&req.entry_date)?;
    check_period_open(txn, req.tenant_id, &period_key).await?;
    validate_balanced_lines(&req.lines)?;

    for line in &req.lines {
        let acc = finance_accounts::Entity::find_by_id(line.account_id)
            .filter(finance_accounts::Column::TenantId.eq(req.tenant_id))
            .one(txn)
            .await?
            .ok_or_else(|| Error::BadRequest("Akun COA tidak ditemukan".into()))?;
        if acc.is_header {
            return Err(Error::BadRequest(format!(
                "Akun header {} ({}) tidak boleh diposting langsung; pilih akun detail.",
                acc.code, acc.name
            )));
        }
    }

    let count = journal_entries::Entity::find()
        .filter(journal_entries::Column::TenantId.eq(req.tenant_id))
        .filter(journal_entries::Column::PeriodKey.eq(&period_key))
        .count(txn)
        .await?;

    let now = Utc::now().fixed_offset();
    let entry_number = unique_doc_number("JRN", &period_key, count + 1);
    let entry = journal_entries::ActiveModel {
        tenant_id: Set(req.tenant_id),
        entry_number: Set(entry_number),
        router_id: Set(req.router_id),
        entry_date: Set(req.entry_date),
        period_key: Set(period_key),
        description: Set(req.description),
        source_type: Set(req.source_type),
        source_id: Set(req.source_id),
        transaction_type_code: Set(req.transaction_type_code),
        status: Set("posted".to_string()),
        reversed_entry_id: Set(None),
        attachment_filename: Set(req.attachment_filename),
        created_by: Set(req.created_by),
        voided_by: Set(None),
        void_reason: Set(None),
        voided_at: Set(None),
        created_at: Set(now),
        ..Default::default()
    }
    .insert(txn)
    .await?;

    for line in req.lines {
        journal_lines::ActiveModel {
            journal_entry_id: Set(entry.id),
            account_id: Set(line.account_id),
            debit: Set(line.debit),
            credit: Set(line.credit),
            memo: Set(line.memo),
            ..Default::default()
        }
        .insert(txn)
        .await?;
    }

    Ok(entry)
}

pub async fn post_journal(
    db: &DatabaseConnection,
    req: PostJournalRequest,
) -> Result<journal_entries::Model> {
    ensure_default_coa_for_tenant(db, req.tenant_id).await?;
    let txn = db.begin().await?;
    let entry = post_journal_in_txn(&txn, req).await?;
    txn.commit().await?;
    Ok(entry)
}

pub async fn post_journal_by_code(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id: Option<i32>,
    entry_date: String,
    transaction_code: &str,
    amount: i64,
    description_override: &str,
    attachment_filename: Option<String>,
    created_by: &str,
) -> Result<journal_entries::Model> {
    if amount <= 0 {
        return Err(Error::BadRequest("Nominal transaksi harus lebih dari 0".into()));
    }
    ensure_default_transaction_types_for_tenant(db, tenant_id).await?;
    let norm_code = transaction_code.trim().to_uppercase();
    let trx = transaction_types::Entity::find()
        .filter(transaction_types::Column::TenantId.eq(tenant_id))
        .filter(transaction_types::Column::Code.eq(&norm_code))
        .one(db)
        .await?
        .ok_or_else(|| Error::BadRequest(format!("Kode transaksi '{norm_code}' tidak ditemukan")))?;
    if !trx.active {
        return Err(Error::BadRequest(format!(
            "Kode transaksi '{norm_code}' sedang nonaktif"
        )));
    }

    let desc = if description_override.trim().is_empty() {
        if trx.description_template.trim().is_empty() {
            trx.name.clone()
        } else {
            trx.description_template.clone()
        }
    } else {
        description_override.trim().to_string()
    };

    post_journal(
        db,
        PostJournalRequest {
            tenant_id,
            router_id,
            entry_date,
            description: desc.clone(),
            source_type: format!("trx_{}", trx.category),
            source_id: Some(trx.id),
            transaction_type_code: Some(trx.code),
            attachment_filename,
            created_by: created_by.to_string(),
            lines: vec![
                JournalLineInput {
                    account_id: trx.debit_account_id,
                    debit: amount,
                    credit: 0,
                    memo: desc.clone(),
                },
                JournalLineInput {
                    account_id: trx.credit_account_id,
                    debit: 0,
                    credit: amount,
                    memo: desc,
                },
            ],
        },
    )
    .await
}

pub async fn void_journal_in_txn(
    txn: &DatabaseTransaction,
    tenant_id: i32,
    entry_id: i32,
    voided_by: &str,
    reason: &str,
) -> Result<journal_entries::Model> {
    let orig = journal_entries::Entity::find_by_id(entry_id)
        .filter(journal_entries::Column::TenantId.eq(tenant_id))
        .one(txn)
        .await?
        .ok_or(Error::NotFound)?;

    if orig.status == "voided" {
        return Err(Error::BadRequest("Jurnal sudah dibatalkan (void) sebelumnya".into()));
    }
    if orig.source_type == "reversal" {
        return Err(Error::BadRequest("Jurnal pembalik tidak dapat di-void ulang".into()));
    }

    check_period_open(txn, tenant_id, &orig.period_key).await?;
    let rev_date = today_wib().format("%Y-%m-%d").to_string();
    let rev_period = period_key_from_date(&rev_date)?;
    check_period_open(txn, tenant_id, &rev_period).await?;

    let orig_lines = journal_lines::Entity::find()
        .filter(journal_lines::Column::JournalEntryId.eq(orig.id))
        .all(txn)
        .await?;

    let reversed_lines: Vec<JournalLineInput> = orig_lines
        .into_iter()
        .map(|l| JournalLineInput {
            account_id: l.account_id,
            debit: l.credit,
            credit: l.debit,
            memo: format!("Pembalik {}: {}", orig.entry_number, l.memo),
        })
        .collect();

    let count = journal_entries::Entity::find()
        .filter(journal_entries::Column::TenantId.eq(tenant_id))
        .filter(journal_entries::Column::PeriodKey.eq(&rev_period))
        .count(txn)
        .await?;
    let now = Utc::now().fixed_offset();

    let rev_entry = journal_entries::ActiveModel {
        tenant_id: Set(tenant_id),
        entry_number: Set(unique_doc_number("REV", &rev_period, count + 1)),
        router_id: Set(orig.router_id),
        entry_date: Set(rev_date),
        period_key: Set(rev_period),
        description: Set(format!(
            "Jurnal Pembalik {} ({})",
            orig.entry_number,
            if reason.trim().is_empty() { "Void" } else { reason.trim() }
        )),
        source_type: Set("reversal".to_string()),
        source_id: Set(Some(orig.id)),
        transaction_type_code: Set(orig.transaction_type_code.clone()),
        status: Set("posted".to_string()),
        reversed_entry_id: Set(Some(orig.id)),
        attachment_filename: Set(None),
        created_by: Set(voided_by.to_string()),
        voided_by: Set(None),
        void_reason: Set(None),
        voided_at: Set(None),
        created_at: Set(now),
        ..Default::default()
    }
    .insert(txn)
    .await?;

    for line in reversed_lines {
        journal_lines::ActiveModel {
            journal_entry_id: Set(rev_entry.id),
            account_id: Set(line.account_id),
            debit: Set(line.debit),
            credit: Set(line.credit),
            memo: Set(line.memo),
            ..Default::default()
        }
        .insert(txn)
        .await?;
    }

    let mut am: journal_entries::ActiveModel = orig.into_active_model();
    am.status = Set("voided".to_string());
    am.voided_by = Set(Some(voided_by.to_string()));
    am.void_reason = Set(Some(reason.to_string()));
    am.voided_at = Set(Some(now));
    am.update(txn).await?;

    Ok(rev_entry)
}

pub struct UpdateManualJournalInput {
    pub entry_date: Option<String>,
    pub description: Option<String>,
    pub attachment_filename: Option<Option<String>>,
    pub lines: Option<Vec<JournalLineInput>>,
    pub transaction_type_code: Option<String>,
    pub source_type: Option<String>,
}

pub fn is_manual_journal_source(source_type: &str) -> bool {
    matches!(
        source_type,
        "manual_income"
            | "manual_expense"
            | "cash_transfer"
            | "custom"
            | "by_code"
            | "trx_income"
            | "trx_expense"
            | "trx_transfer"
            | "trx_adjustment"
    )
}

pub async fn update_manual_journal(
    db: &DatabaseConnection,
    tenant_id: i32,
    entry_id: i32,
    input: UpdateManualJournalInput,
    updated_by: &str,
) -> Result<journal_entries::Model> {
    let txn = db.begin().await?;
    let orig = journal_entries::Entity::find_by_id(entry_id)
        .filter(journal_entries::Column::TenantId.eq(tenant_id))
        .one(&txn)
        .await?
        .ok_or(Error::NotFound)?;

    if orig.status != "posted" {
        return Err(Error::BadRequest(
            "Hanya jurnal berstatus posted yang dapat diubah".into(),
        ));
    }
    if !is_manual_journal_source(&orig.source_type) {
        return Err(Error::BadRequest(
            "Jurnal otomatis (billing/pembayaran/hotspot/pembalik) tidak dapat diedit langsung. Gunakan Void atau koreksi dari modul asalnya.".into(),
        ));
    }

    check_period_open(&txn, tenant_id, &orig.period_key).await?;

    let new_date = input
        .entry_date
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| orig.entry_date.clone());
    let new_period = period_key_from_date(&new_date)?;
    check_period_open(&txn, tenant_id, &new_period).await?;

    let new_desc = input
        .description
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| orig.description.clone());
    let new_attachment = match input.attachment_filename {
        Some(v) => v,
        None => orig.attachment_filename.clone(),
    };

    let needs_repost = new_date != orig.entry_date || input.lines.is_some();
    if !needs_repost {
        let mut am: journal_entries::ActiveModel = orig.into_active_model();
        am.description = Set(new_desc);
        am.attachment_filename = Set(new_attachment);
        let updated = am.update(&txn).await?;
        txn.commit().await?;
        return Ok(updated);
    }

    let orig_lines = journal_lines::Entity::find()
        .filter(journal_lines::Column::JournalEntryId.eq(orig.id))
        .all(&txn)
        .await?;
    let next_lines = input.lines.unwrap_or_else(|| {
        orig_lines
            .into_iter()
            .map(|l| JournalLineInput {
                account_id: l.account_id,
                debit: l.debit,
                credit: l.credit,
                memo: l.memo,
            })
            .collect()
    });
    let orig_number = orig.entry_number.clone();
    let orig_router = orig.router_id;
    let next_source = input.source_type.unwrap_or_else(|| orig.source_type.clone());
    let next_trx_code = input
        .transaction_type_code
        .or_else(|| orig.transaction_type_code.clone());

    void_journal_in_txn(
        &txn,
        tenant_id,
        entry_id,
        updated_by,
        &format!("Koreksi / edit jurnal {}", orig_number),
    )
    .await?;

    let new_entry = post_journal_in_txn(
        &txn,
        PostJournalRequest {
            tenant_id,
            router_id: orig_router,
            entry_date: new_date,
            description: new_desc,
            source_type: next_source,
            source_id: Some(entry_id),
            transaction_type_code: next_trx_code,
            attachment_filename: new_attachment,
            created_by: updated_by.to_string(),
            lines: next_lines,
        },
    )
    .await?;

    txn.commit().await?;
    Ok(new_entry)
}

pub async fn void_journal(
    db: &DatabaseConnection,
    tenant_id: i32,
    entry_id: i32,
    voided_by: &str,
    reason: &str,
) -> Result<journal_entries::Model> {
    let txn = db.begin().await?;
    let rev = void_journal_in_txn(&txn, tenant_id, entry_id, voided_by, reason).await?;
    txn.commit().await?;
    Ok(rev)
}

#[derive(Debug, Serialize)]
pub struct GenerateInvoicesReport {
    pub period_key: String,
    pub generated_count: usize,
    pub skipped_existing: usize,
    pub skipped_no_price: usize,
    pub skipped_free: usize,
    pub total_billed: i64,
    pub auto_paid_from_credit_count: usize,
    pub total_credit_applied: i64,
}

fn default_due_date_for_period(
    period_key: &str,
    settings: &ppp_isolir_settings::Model,
    secret_due_day: Option<i32>,
) -> String {
    if settings.billing_cycle_type == "fixed_date" {
        if let Some(cutoff) = settings.cutoff_at {
            return cutoff.with_timezone(&wib_offset()).format("%Y-%m-%d").to_string();
        }
    }
    let parts: Vec<&str> = period_key.split('-').collect();
    let y = parts.first().and_then(|s| s.parse::<i32>().ok()).unwrap_or(2026);
    let m = parts.get(1).and_then(|s| s.parse::<u32>().ok()).unwrap_or(1).clamp(1, 12);
    let day = secret_due_day.unwrap_or(settings.default_due_day).clamp(1, 28) as u32;
    NaiveDate::from_ymd_opt(y, m, day)
        .unwrap_or_else(|| NaiveDate::from_ymd_opt(y, m, 1).unwrap())
        .format("%Y-%m-%d")
        .to_string()
}

async fn load_profile_price_map(
    db: &DatabaseConnection,
    router_id: i32,
) -> Result<HashMap<String, i64>> {
    let profiles = ppp_profiles::Entity::find()
        .filter(ppp_profiles::Column::RouterId.eq(router_id))
        .filter(ppp_profiles::Column::SyncStatus.ne("pending_delete"))
        .all(db)
        .await?;
    Ok(profiles
        .into_iter()
        .filter_map(|p| {
            p.monthly_price
                .filter(|&v| v > 0)
                .map(|v| (p.name.trim().to_lowercase(), v))
        })
        .collect())
}

/// Resolves customer tariff cleanly: custom override > package price > optional fallback.
/// Returns `(effective_tariff, package_price, custom_price)`.
pub fn resolve_customer_monthly_tariff(
    secret_monthly_price: Option<i64>,
    profile_name: &str,
    original_profile: Option<&str>,
    is_isolated: bool,
    profile_prices: &HashMap<String, i64>,
    fallback_default: Option<i64>,
) -> (Option<i64>, Option<i64>, Option<i64>) {
    let pkg_name = if is_isolated {
        original_profile.filter(|s| !s.trim().is_empty()).unwrap_or(profile_name)
    } else {
        profile_name
    };
    let normalized = pkg_name.trim().to_lowercase();
    let package_price = profile_prices
        .get(&normalized)
        .or_else(|| profile_prices.get(pkg_name))
        .copied()
        .filter(|&p| p > 0);
    let custom_price = secret_monthly_price.filter(|&p| p > 0);
    let effective = custom_price
        .or(package_price)
        .or_else(|| fallback_default.filter(|&p| p > 0));
    (effective, package_price, custom_price)
}

async fn insert_invoice_and_journal_in_txn(
    txn: &DatabaseTransaction,
    tenant_id: i32,
    router_id: i32,
    secret: &ppp_secrets::Model,
    pkg_label: &str,
    period_key: &str,
    due_date: &str,
    entry_date: &str,
    today_str: &str,
    inv_seq: u64,
    gross_amount: i64,
    discount_amount: i64,
    customer_discount_id: Option<i32>,
    discount_label: Option<&str>,
    ar_acc_id: i32,
    rev_acc_id: i32,
    disc_acc_id: Option<i32>,
    created_by: &str,
    notes_override: Option<String>,
) -> Result<customer_invoices::Model> {
    if discount_amount < 0 {
        return Err(Error::BadRequest("Diskon pra-tagihan tidak boleh negatif".into()));
    }
    if discount_amount > gross_amount {
        return Err(Error::BadRequest(
            "Diskon pra-tagihan tidak boleh melebihi nominal tagihan".into(),
        ));
    }
    let net_amount = gross_amount - discount_amount;
    let now = Utc::now().fixed_offset();
    let inv_num = unique_doc_number("INV", period_key, inv_seq);
    let display_name = secret
        .nama_pengguna
        .as_deref()
        .filter(|n| !n.trim().is_empty())
        .unwrap_or(&secret.name);
    let mut notes = notes_override
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| format!("Tagihan PPPoE {display_name} ({pkg_label}) periode {period_key}"));
    if discount_amount > 0 {
        if let Some(lbl) = discount_label.filter(|s| !s.trim().is_empty()) {
            notes = format!("{notes} | Diskon: {lbl} (Rp {discount_amount})");
        } else {
            notes = format!("{notes} | Diskon pra-tagihan Rp {discount_amount}");
        }
    }

    let inv_status = if net_amount == 0 {
        "paid".to_string()
    } else if today_str > due_date {
        "overdue".to_string()
    } else {
        "unpaid".to_string()
    };

    let inv = customer_invoices::ActiveModel {
        tenant_id: Set(tenant_id),
        router_id: Set(router_id),
        ppp_secret_id: Set(secret.id),
        secret_name: Set(secret.name.clone()),
        invoice_number: Set(inv_num.clone()),
        period_key: Set(period_key.to_string()),
        due_date: Set(due_date.to_string()),
        gross_amount: Set(gross_amount),
        discount_amount: Set(discount_amount),
        amount: Set(net_amount),
        paid_amount: Set(0),
        status: Set(inv_status),
        notes: Set(notes),
        customer_discount_id: Set(customer_discount_id),
        journal_entry_id: Set(None),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(txn)
    .await?;

    let mut j_lines = Vec::new();
    if net_amount > 0 {
        j_lines.push(JournalLineInput {
            account_id: ar_acc_id,
            debit: net_amount,
            credit: 0,
            memo: format!("Piutang {inv_num}"),
        });
    }
    if discount_amount > 0 {
        let d_id = disc_acc_id
            .ok_or_else(|| Error::BadRequest("Akun potongan/diskon (4104) tidak ditemukan".into()))?;
        let d_memo = match discount_label.filter(|s| !s.trim().is_empty()) {
            Some(lbl) => format!("Diskon {lbl} {inv_num} ({})", secret.name),
            None => format!("Diskon pra-tagihan {inv_num} ({})", secret.name),
        };
        j_lines.push(JournalLineInput {
            account_id: d_id,
            debit: discount_amount,
            credit: 0,
            memo: d_memo,
        });
    }
    j_lines.push(JournalLineInput {
        account_id: rev_acc_id,
        debit: 0,
        credit: gross_amount,
        memo: format!("Pendapatan PPPoE {pkg_label} {period_key} ({})", secret.name),
    });

    let jrn = post_journal_in_txn(
        txn,
        PostJournalRequest {
            tenant_id,
            router_id: Some(router_id),
            entry_date: entry_date.to_string(),
            description: format!("Tagihan PPPoE {inv_num} — {} ({pkg_label}, {period_key})", secret.name),
            source_type: "ppp_invoice".to_string(),
            source_id: Some(inv.id),
            transaction_type_code: Some("INV-PPPOE".to_string()),
            attachment_filename: None,
            created_by: created_by.to_string(),
            lines: j_lines,
        },
    )
    .await?;

    let mut inv_am: customer_invoices::ActiveModel = inv.into_active_model();
    inv_am.journal_entry_id = Set(Some(jrn.id));
    let updated = inv_am.update(txn).await?;
    Ok(updated)
}

async fn apply_credit_balance_to_new_invoice_in_txn(
    txn: &DatabaseTransaction,
    tenant_id: i32,
    router_id: i32,
    inv: customer_invoices::Model,
    secret: ppp_secrets::Model,
    deposit_acc_id: i32,
    ar_acc_id: i32,
    entry_date: &str,
    period_key: &str,
    pay_seq: &mut u64,
    created_by: &str,
) -> Result<(customer_invoices::Model, ppp_secrets::Model, i64)> {
    let owed = (inv.amount - inv.paid_amount).max(0);
    if secret.credit_balance <= 0 || owed <= 0 {
        return Ok((inv, secret, 0));
    }

    let credit_used = secret.credit_balance.min(owed);
    let now = Utc::now().fixed_offset();
    let new_paid_amount = inv.paid_amount + credit_used;
    let is_paid_full = new_paid_amount >= inv.amount;
    let inv_num = inv.invoice_number.clone();
    let inv_id = inv.id;

    let mut inv_am: customer_invoices::ActiveModel = inv.into_active_model();
    inv_am.paid_amount = Set(new_paid_amount);
    inv_am.status = Set(if is_paid_full { "paid" } else { "partial" }.to_string());
    inv_am.updated_at = Set(now);
    let updated_inv = inv_am.update(txn).await?;

    let mut s_am: ppp_secrets::ActiveModel = secret.into_active_model();
    let next_balance = *s_am.credit_balance.as_ref() - credit_used;
    s_am.credit_balance = Set(next_balance);
    s_am.updated_at = Set(now);
    let updated_secret = s_am.update(txn).await?;

    *pay_seq += 1;
    let pay_num = unique_doc_number("SLD", period_key, *pay_seq);

    let pay = customer_payments::ActiveModel {
        tenant_id: Set(tenant_id),
        router_id: Set(router_id),
        ppp_secret_id: Set(updated_secret.id),
        secret_name: Set(updated_secret.name.clone()),
        invoice_id: Set(Some(inv_id)),
        payment_number: Set(pay_num.clone()),
        gross_amount: Set(credit_used),
        discount_amount: Set(0),
        credit_added: Set(0),
        credit_used: Set(credit_used),
        amount: Set(0),
        payment_method: Set("saldo".to_string()),
        cash_account_id: Set(deposit_acc_id),
        paid_at: Set(now),
        received_by: Set(created_by.to_string()),
        notes: Set(format!("Potong saldo otomatis untuk {inv_num} ({period_key})")),
        attachment_filename: Set(None),
        journal_entry_id: Set(None),
        status: Set("posted".to_string()),
        created_at: Set(now),
        ..Default::default()
    }
    .insert(txn)
    .await?;

    let jrn = post_journal_in_txn(
        txn,
        PostJournalRequest {
            tenant_id,
            router_id: Some(router_id),
            entry_date: entry_date.to_string(),
            description: format!(
                "Potong saldo otomatis {pay_num} — {} untuk {inv_num}",
                updated_secret.name
            ),
            source_type: "saldo_auto_deduct".to_string(),
            source_id: Some(pay.id),
            transaction_type_code: None,
            attachment_filename: None,
            created_by: created_by.to_string(),
            lines: vec![
                JournalLineInput {
                    account_id: deposit_acc_id,
                    debit: credit_used,
                    credit: 0,
                    memo: format!("Pakai saldo pelanggan {} ({inv_num})", updated_secret.name),
                },
                JournalLineInput {
                    account_id: ar_acc_id,
                    debit: 0,
                    credit: credit_used,
                    memo: format!("Pelunasan piutang dari saldo ({inv_num})"),
                },
            ],
        },
    )
    .await?;

    let mut pay_am: customer_payments::ActiveModel = pay.into_active_model();
    pay_am.journal_entry_id = Set(Some(jrn.id));
    pay_am.update(txn).await?;

    Ok((updated_inv, updated_secret, credit_used))
}

async fn extend_paid_until_if_clear(
    db: &DatabaseConnection,
    router_id: i32,
    secret: ppp_secrets::Model,
    settings: &ppp_isolir_settings::Model,
    months: i32,
    reason: &str,
) -> Result<(Option<DateTime<FixedOffset>>, bool)> {
    let remaining_overdue = customer_invoices::Entity::find()
        .filter(customer_invoices::Column::RouterId.eq(router_id))
        .filter(customer_invoices::Column::PppSecretId.eq(secret.id))
        .filter(customer_invoices::Column::Status.eq("overdue"))
        .count(db)
        .await?;

    if remaining_overdue > 0 {
        return Ok((secret.paid_until, false));
    }

    let now = Utc::now().fixed_offset();
    let next_pu = compute_next_paid_until(
        now,
        secret.paid_until,
        settings,
        secret.billing_cycle_day,
        months.max(1),
    );
    let was_isolated = secret.is_isolated;
    let mut s_am: ppp_secrets::ActiveModel = secret.into_active_model();
    s_am.paid_until = Set(Some(next_pu));
    s_am.updated_at = Set(now);
    let updated_secret = s_am.update(db).await?;

    let mut unisolated = false;
    if was_isolated {
        unisolate_secret(db, router_id, updated_secret, settings, reason).await?;
        unisolated = true;
    }
    Ok((Some(next_pu), unisolated))
}

pub async fn generate_invoices_for_router(
    db: &DatabaseConnection,
    router_id: i32,
    period_key_opt: Option<String>,
    default_amount_opt: Option<i64>,
    created_by: &str,
) -> Result<GenerateInvoicesReport> {
    let tenant_id = router_tenant_id(db, router_id).await?;
    ensure_default_coa_for_tenant(db, tenant_id).await?;
    let settings = get_or_create_isolir_settings(db, router_id).await?;
    let profile_prices = load_profile_price_map(db, router_id).await?;
    let now_wib = today_wib();
    let period_key = period_key_opt
        .filter(|s| s.trim().len() == 7)
        .unwrap_or_else(|| now_wib.format("%Y-%m").to_string());
    let entry_date = now_wib.format("%Y-%m-%d").to_string();

    let secrets = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .filter(ppp_secrets::Column::SyncStatus.ne("pending_delete"))
        .all(db)
        .await?;

    let existing_invoices = customer_invoices::Entity::find()
        .filter(customer_invoices::Column::RouterId.eq(router_id))
        .filter(customer_invoices::Column::PeriodKey.eq(&period_key))
        .filter(customer_invoices::Column::Status.ne("void"))
        .all(db)
        .await?;
    let existing_secret_ids: std::collections::HashSet<i32> =
        existing_invoices.into_iter().map(|i| i.ppp_secret_id).collect();

    let txn = db.begin().await?;
    let ar_acc = get_account_by_code(&txn, tenant_id, CODE_AR_PPPOE).await?;
    let rev_acc = get_account_by_code(&txn, tenant_id, CODE_REV_PPPOE).await?;
    let disc_acc = get_account_by_code(&txn, tenant_id, CODE_REV_DISCOUNT).await?;
    let deposit_acc = get_account_by_code(&txn, tenant_id, CODE_CUSTOMER_DEPOSIT).await?;

    let mut inv_count = customer_invoices::Entity::find()
        .filter(customer_invoices::Column::TenantId.eq(tenant_id))
        .filter(customer_invoices::Column::PeriodKey.eq(&period_key))
        .count(&txn)
        .await?;
    let mut pay_seq = customer_payments::Entity::find()
        .filter(customer_payments::Column::TenantId.eq(tenant_id))
        .count(&txn)
        .await?;

    let mut generated_count = 0usize;
    let mut skipped_existing = 0usize;
    let mut skipped_no_price = 0usize;
    let mut skipped_free = 0usize;
    let mut total_billed: i64 = 0;
    let mut auto_paid_from_credit_count = 0usize;
    let mut total_credit_applied: i64 = 0;
    let mut settled_full_secrets: Vec<(ppp_secrets::Model, String)> = Vec::new();
    let mut notify_invoices: Vec<(customer_invoices::Model, ppp_secrets::Model)> = Vec::new();

    for s in secrets {
        if s.is_free {
            skipped_free += 1;
            continue;
        }
        if s.auto_isolir_exempt {
            continue;
        }
        if existing_secret_ids.contains(&s.id) {
            skipped_existing += 1;
            continue;
        }
        let (amount_opt, _, _) = resolve_customer_monthly_tariff(
            s.monthly_price,
            &s.profile,
            s.original_profile.as_deref(),
            s.is_isolated,
            &profile_prices,
            default_amount_opt,
        );
        let amount = amount_opt.unwrap_or(0);
        if amount <= 0 {
            skipped_no_price += 1;
            continue;
        }
        let pkg_label = if s.is_isolated {
            s.original_profile.as_deref().unwrap_or(&s.profile)
        } else {
            &s.profile
        }
        .to_string();

        inv_count += 1;
        let due_date = default_due_date_for_period(&period_key, &settings, s.billing_cycle_day);

        // Automatically resolve & apply active customer discount for this period
        let resolved_disc =
            crate::services::discount_service::resolve_active_customer_discount_conn(
                &txn,
                tenant_id,
                s.id,
                &period_key,
                amount,
            )
            .await?;
        let (applied_disc, applied_disc_id, applied_disc_label, disc_acc_id_opt) =
            match resolved_disc {
                Some(ref rd) if rd.discount_amount > 0 => (
                    rd.discount_amount,
                    Some(rd.discount_id),
                    Some(rd.name.as_str()),
                    Some(disc_acc.id),
                ),
                _ => (0, None, None, None),
            };

        let inv = insert_invoice_and_journal_in_txn(
            &txn,
            tenant_id,
            router_id,
            &s,
            &pkg_label,
            &period_key,
            &due_date,
            &entry_date,
            &entry_date,
            inv_count,
            amount,
            applied_disc,
            applied_disc_id,
            applied_disc_label,
            ar_acc.id,
            rev_acc.id,
            disc_acc_id_opt,
            created_by,
            None,
        )
        .await?;

        if let Some(did) = applied_disc_id {
            crate::services::discount_service::increment_discount_used_cycles_in_txn(
                &txn, tenant_id, did,
            )
            .await?;
        }

        let net_billed = inv.amount;
        let (inv_after, secret_after, used) = apply_credit_balance_to_new_invoice_in_txn(
            &txn,
            tenant_id,
            router_id,
            inv,
            s,
            deposit_acc.id,
            ar_acc.id,
            &entry_date,
            &period_key,
            &mut pay_seq,
            created_by,
        )
        .await?;

        if used > 0 {
            auto_paid_from_credit_count += 1;
            total_credit_applied += used;
            if inv_after.status == "paid" {
                settled_full_secrets.push((
                    secret_after.clone(),
                    format!("Lunas otomatis dari saldo ({})", inv_after.invoice_number),
                ));
            }
        } else if net_billed == 0 && inv_after.status == "paid" {
            // 100% discounted invoice is immediately settled; keep customer active
            settled_full_secrets.push((
                secret_after.clone(),
                format!("Lunas otomatis diskon 100% ({})", inv_after.invoice_number),
            ));
        }
        notify_invoices.push((inv_after, secret_after));

        generated_count += 1;
        total_billed += net_billed;
    }

    txn.commit().await?;

    for (sec, reason) in settled_full_secrets {
        let _ = extend_paid_until_if_clear(db, router_id, sec, &settings, 1, &reason).await;
    }

    if !notify_invoices.is_empty() {
        let db_bg = db.clone();
        tokio::spawn(async move {
            use crate::services::notification_service::{
                dispatch_notification_for_event, effective_settings_for_router, format_idr,
                render_template, DEFAULT_TEMPLATE_INVOICE,
            };
            if let Ok(cfg) = effective_settings_for_router(&db_bg, Some(router_id)).await {
                if cfg.notify_on_invoice && (cfg.telegram_enabled || cfg.wa_enabled) {
                    let tpl = if cfg.template_invoice.trim().is_empty() {
                        DEFAULT_TEMPLATE_INVOICE
                    } else {
                        cfg.template_invoice.as_str()
                    };
                    let delay_ms = if cfg.wa_enabled {
                        (cfg.wa_delay_sec.clamp(1, 120) as u64) * 1000
                    } else {
                        150
                    };
                    for (idx, (inv, sec)) in notify_invoices.into_iter().enumerate() {
                        if idx > 0 {
                            tokio::time::sleep(std::time::Duration::from_millis(delay_ms)).await;
                        }
                        let cust_name = sec
                            .nama_pengguna
                            .as_deref()
                            .filter(|v| !v.trim().is_empty())
                            .unwrap_or(&sec.name);
                        let nominal_str = if inv.status == "paid" {
                            if inv.amount == 0 && inv.discount_amount >= inv.gross_amount && inv.gross_amount > 0 {
                                format!("{} (Lunas - Diskon 100%)", format_idr(inv.amount))
                            } else {
                                format!("{} (Lunas via Saldo)", format_idr(inv.amount))
                            }
                        } else if inv.paid_amount > 0 {
                            format!(
                                "{} (Sisa {})",
                                format_idr(inv.amount),
                                format_idr((inv.amount - inv.paid_amount).max(0))
                            )
                        } else {
                            format_idr(inv.amount)
                        };
                        let saldo_str = format_idr(sec.credit_balance);
                        let paket_str = sec
                            .original_profile
                            .as_deref()
                            .filter(|v| !v.trim().is_empty())
                            .unwrap_or(&sec.profile);
                        let msg = render_template(
                            tpl,
                            &[
                                ("nama", cust_name),
                                ("username", &sec.name),
                                ("paket", paket_str),
                                ("invoice", &inv.invoice_number),
                                ("periode", &inv.period_key),
                                ("nominal", &nominal_str),
                                ("jatuh_tempo", &inv.due_date),
                                ("saldo", &saldo_str),
                            ],
                        );
                        dispatch_notification_for_event(&db_bg, Some(router_id), Some(&sec), "invoice", &msg).await;
                    }
                }
            }
        });
    }

    Ok(GenerateInvoicesReport {
        period_key,
        generated_count,
        skipped_existing,
        skipped_no_price,
        skipped_free,
        total_billed,
        auto_paid_from_credit_count,
        total_credit_applied,
    })
}

pub async fn create_single_invoice_for_customer(
    db: &DatabaseConnection,
    router_id: i32,
    ppp_secret_id: i32,
    period_key_opt: Option<String>,
    due_date_opt: Option<String>,
    amount_opt: Option<i64>,
    discount_amount_opt: Option<i64>,
    notes: Option<String>,
    created_by: &str,
) -> Result<customer_invoices::Model> {
    let tenant_id = router_tenant_id(db, router_id).await?;
    ensure_default_coa_for_tenant(db, tenant_id).await?;
    let settings = get_or_create_isolir_settings(db, router_id).await?;
    let profile_prices = load_profile_price_map(db, router_id).await?;
    let secret = ppp_secrets::Entity::find_by_id(ppp_secret_id)
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    if secret.is_free {
        return Err(Error::BadRequest(format!(
            "Pelanggan {} berstatus Bebas Biaya (Gratis).",
            secret.name
        )));
    }

    let now_wib = today_wib();
    let period_key = period_key_opt
        .filter(|s| s.trim().len() == 7)
        .unwrap_or_else(|| now_wib.format("%Y-%m").to_string());
    let entry_date = now_wib.format("%Y-%m-%d").to_string();

    let existing = customer_invoices::Entity::find()
        .filter(customer_invoices::Column::RouterId.eq(router_id))
        .filter(customer_invoices::Column::PppSecretId.eq(secret.id))
        .filter(customer_invoices::Column::PeriodKey.eq(&period_key))
        .filter(customer_invoices::Column::Status.ne("void"))
        .one(db)
        .await?;
    if existing.is_some() {
        return Err(Error::BadRequest(format!(
            "Tagihan untuk {} pada periode {period_key} sudah ada.",
            secret.name
        )));
    }

    let (resolved_opt, _, _) = resolve_customer_monthly_tariff(
        secret.monthly_price,
        &secret.profile,
        secret.original_profile.as_deref(),
        secret.is_isolated,
        &profile_prices,
        None,
    );
    let amount = amount_opt.filter(|&a| a > 0).or(resolved_opt).unwrap_or(0);
    if amount <= 0 {
        return Err(Error::BadRequest(format!(
            "Paket PPPoE ({}) dan tarif khusus {} belum memiliki harga.",
            secret.profile, secret.name
        )));
    }
    let pkg_label = if secret.is_isolated {
        secret.original_profile.as_deref().unwrap_or(&secret.profile).to_string()
    } else {
        secret.profile.clone()
    };
    let due_date = due_date_opt
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| default_due_date_for_period(&period_key, &settings, secret.billing_cycle_day));

    let txn = db.begin().await?;
    // If caller didn't pass explicit manual discount_amount, auto-resolve active customer discount.
    let resolved_disc = if discount_amount_opt.is_none() {
        crate::services::discount_service::resolve_active_customer_discount_conn(
            &txn,
            tenant_id,
            secret.id,
            &period_key,
            amount,
        )
        .await?
    } else {
        None
    };

    let (discount_amount, applied_disc_id, applied_disc_label) = match discount_amount_opt {
        Some(manual_d) => (manual_d, None, None),
        None => match resolved_disc {
            Some(ref rd) if rd.discount_amount > 0 => {
                (rd.discount_amount, Some(rd.discount_id), Some(rd.name.as_str()))
            }
            _ => (0, None, None),
        },
    };
    if discount_amount < 0 {
        return Err(Error::BadRequest("Diskon pra-tagihan tidak boleh negatif".into()));
    }
    if discount_amount > amount {
        return Err(Error::BadRequest(
            "Diskon pra-tagihan tidak boleh melebihi nominal tagihan".into(),
        ));
    }

    let ar_acc = get_account_by_code(&txn, tenant_id, CODE_AR_PPPOE).await?;
    let rev_acc = get_account_by_code(&txn, tenant_id, CODE_REV_PPPOE).await?;
    let disc_acc_id = if discount_amount > 0 {
        Some(get_account_by_code(&txn, tenant_id, CODE_REV_DISCOUNT).await?.id)
    } else {
        None
    };
    let deposit_acc = get_account_by_code(&txn, tenant_id, CODE_CUSTOMER_DEPOSIT).await?;
    let inv_count = customer_invoices::Entity::find()
        .filter(customer_invoices::Column::TenantId.eq(tenant_id))
        .filter(customer_invoices::Column::PeriodKey.eq(&period_key))
        .count(&txn)
        .await?
        + 1;
    let mut pay_seq = customer_payments::Entity::find()
        .filter(customer_payments::Column::TenantId.eq(tenant_id))
        .count(&txn)
        .await?;

    let inv = insert_invoice_and_journal_in_txn(
        &txn,
        tenant_id,
        router_id,
        &secret,
        &pkg_label,
        &period_key,
        &due_date,
        &entry_date,
        &entry_date,
        inv_count,
        amount,
        discount_amount,
        applied_disc_id,
        applied_disc_label,
        ar_acc.id,
        rev_acc.id,
        disc_acc_id,
        created_by,
        notes,
    )
    .await?;

    if let Some(did) = applied_disc_id {
        crate::services::discount_service::increment_discount_used_cycles_in_txn(
            &txn, tenant_id, did,
        )
        .await?;
    }

    let (inv_after, secret_after, credit_used) = apply_credit_balance_to_new_invoice_in_txn(
        &txn,
        tenant_id,
        router_id,
        inv,
        secret,
        deposit_acc.id,
        ar_acc.id,
        &entry_date,
        &period_key,
        &mut pay_seq,
        created_by,
    )
    .await?;
    txn.commit().await?;

    let notify_inv = inv_after.clone();
    let notify_sec = secret_after.clone();

    if credit_used > 0 && inv_after.status == "paid" {
        let _ = extend_paid_until_if_clear(
            db,
            router_id,
            secret_after,
            &settings,
            1,
            &format!("Lunas otomatis dari saldo ({})", inv_after.invoice_number),
        )
        .await;
    } else if inv_after.amount == 0 && inv_after.status == "paid" {
        let _ = extend_paid_until_if_clear(
            db,
            router_id,
            secret_after,
            &settings,
            1,
            &format!("Lunas otomatis diskon 100% ({})", inv_after.invoice_number),
        )
        .await;
    }

    {
        let db_bg = db.clone();
        tokio::spawn(async move {
            use crate::services::notification_service::{
                dispatch_notification_for_event, effective_settings_for_router, format_idr,
                render_template, DEFAULT_TEMPLATE_INVOICE,
            };
            if let Ok(cfg) = effective_settings_for_router(&db_bg, Some(router_id)).await {
                let tpl = if cfg.template_invoice.trim().is_empty() {
                    DEFAULT_TEMPLATE_INVOICE
                } else {
                    cfg.template_invoice.as_str()
                };
                let cust_name = notify_sec
                    .nama_pengguna
                    .as_deref()
                    .filter(|v| !v.trim().is_empty())
                    .unwrap_or(&notify_sec.name);
                let nominal_str = if notify_inv.status == "paid" {
                    if notify_inv.amount == 0
                        && notify_inv.discount_amount >= notify_inv.gross_amount
                        && notify_inv.gross_amount > 0
                    {
                        format!("{} (Lunas - Diskon 100%)", format_idr(notify_inv.amount))
                    } else {
                        format!("{} (Lunas via Saldo)", format_idr(notify_inv.amount))
                    }
                } else if notify_inv.paid_amount > 0 {
                    format!(
                        "{} (Sisa {})",
                        format_idr(notify_inv.amount),
                        format_idr((notify_inv.amount - notify_inv.paid_amount).max(0))
                    )
                } else {
                    format_idr(notify_inv.amount)
                };
                let saldo_str = format_idr(notify_sec.credit_balance);
                let paket_str = notify_sec
                    .original_profile
                    .as_deref()
                    .filter(|v| !v.trim().is_empty())
                    .unwrap_or(&notify_sec.profile);
                let msg = render_template(
                    tpl,
                    &[
                        ("nama", cust_name),
                        ("username", &notify_sec.name),
                        ("paket", paket_str),
                        ("invoice", &notify_inv.invoice_number),
                        ("periode", &notify_inv.period_key),
                        ("nominal", &nominal_str),
                        ("jatuh_tempo", &notify_inv.due_date),
                        ("saldo", &saldo_str),
                    ],
                );
                dispatch_notification_for_event(&db_bg, Some(router_id), Some(&notify_sec), "invoice", &msg).await;
            }
        });
    }

    Ok(inv_after)
}

pub async fn refresh_overdue_invoices(db: &DatabaseConnection, router_id: i32) -> Result<usize> {
    let today_str = today_wib().format("%Y-%m-%d").to_string();
    let settings = get_or_create_isolir_settings(db, router_id).await?;
    let now = Utc::now().fixed_offset();

    let rows = customer_invoices::Entity::find()
        .filter(customer_invoices::Column::RouterId.eq(router_id))
        .all(db)
        .await?;

    let mut updated = 0usize;
    for inv in rows {
        if inv.status == "unpaid" || inv.status == "partial" {
            let past_due = if settings.billing_cycle_type == "fixed_date" {
                settings.cutoff_at.is_some_and(|c| now >= c) || today_str > inv.due_date
            } else {
                today_str > inv.due_date
            };
            if past_due {
                let mut am: customer_invoices::ActiveModel = inv.into_active_model();
                am.status = Set("overdue".to_string());
                am.updated_at = Set(now);
                am.update(db).await?;
                updated += 1;
            }
        }
    }
    Ok(updated)
}

#[derive(Debug)]
pub struct RecordPaymentInput {
    pub ppp_secret_id: i32,
    pub invoice_id: Option<i32>,
    pub amount: i64,
    pub discount_amount: i64,
    pub use_credit_balance: bool,
    pub payment_method: String,
    pub cash_account_id: Option<i32>,
    pub months: Option<i32>,
    pub notes: String,
    pub attachment_filename: Option<String>,
    pub received_by: String,
}

#[derive(Debug, Serialize)]
pub struct RecordPaymentResult {
    pub payment: customer_payments::Model,
    pub journal_entry_number: String,
    pub settled_invoice_amount: i64,
    pub advance_amount: i64,
    pub credit_added: i64,
    pub credit_used: i64,
    pub new_credit_balance: i64,
    pub unisolated: bool,
    pub new_paid_until: Option<DateTime<FixedOffset>>,
}

pub async fn record_customer_payment(
    db: &DatabaseConnection,
    router_id: i32,
    input: RecordPaymentInput,
) -> Result<RecordPaymentResult> {
    if input.amount < 0 || input.discount_amount < 0 {
        return Err(Error::BadRequest("Nominal pembayaran dan diskon tidak boleh negatif".into()));
    }
    let tenant_id = router_tenant_id(db, router_id).await?;
    ensure_default_coa_for_tenant(db, tenant_id).await?;
    let settings = get_or_create_isolir_settings(db, router_id).await?;
    let profile_prices = load_profile_price_map(db, router_id).await?;

    let secret = ppp_secrets::Entity::find_by_id(input.ppp_secret_id)
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    let (resolved_unit_price, _, _) = resolve_customer_monthly_tariff(
        secret.monthly_price,
        &secret.profile,
        secret.original_profile.as_deref(),
        secret.is_isolated,
        &profile_prices,
        None,
    );

    let txn = db.begin().await?;
    let cash_acc = match input.cash_account_id {
        Some(id) => finance_accounts::Entity::find_by_id(id)
            .filter(finance_accounts::Column::TenantId.eq(tenant_id))
            .one(&txn)
            .await?
            .ok_or_else(|| Error::BadRequest("Akun kas/bank tidak ditemukan".into()))?,
        None => {
            let code = match input.payment_method.as_str() {
                "transfer" => CODE_BANK,
                "qris" => CODE_QRIS,
                _ => CODE_CASH_OFFICE,
            };
            get_account_by_code(&txn, tenant_id, code).await?
        }
    };
    let ar_acc = get_account_by_code(&txn, tenant_id, CODE_AR_PPPOE).await?;
    let rev_acc = get_account_by_code(&txn, tenant_id, CODE_REV_PPPOE).await?;
    let deposit_acc = get_account_by_code(&txn, tenant_id, CODE_CUSTOMER_DEPOSIT).await?;
    let disc_acc = if input.discount_amount > 0 {
        Some(get_account_by_code(&txn, tenant_id, CODE_REV_DISCOUNT).await?)
    } else {
        None
    };

    let open_invoices = customer_invoices::Entity::find()
        .filter(customer_invoices::Column::RouterId.eq(router_id))
        .filter(customer_invoices::Column::PppSecretId.eq(secret.id))
        .order_by_asc(customer_invoices::Column::PeriodKey)
        .order_by_asc(customer_invoices::Column::Id)
        .all(&txn)
        .await?;

    let mut targets: Vec<customer_invoices::Model> = open_invoices
        .into_iter()
        .filter(|i| i.status == "unpaid" || i.status == "partial" || i.status == "overdue")
        .collect();
    if let Some(target_id) = input.invoice_id {
        targets.sort_by_key(|i| if i.id == target_id { 0 } else { 1 });
    }

    let total_owed_invoices: i64 = targets.iter().map(|i| (i.amount - i.paid_amount).max(0)).sum();
    let is_topup_only = input.months == Some(0) && total_owed_invoices == 0;
    let direct_expected_charge = if total_owed_invoices > 0 || is_topup_only {
        0
    } else {
        let months_i64 = input.months.unwrap_or(1).max(1) as i64;
        resolved_unit_price.unwrap_or(0).saturating_mul(months_i64)
    };

    if is_topup_only && input.discount_amount > 0 {
        return Err(Error::BadRequest("Top up saldo tidak dapat menggunakan diskon".into()));
    }
    if total_owed_invoices > 0 && input.discount_amount > total_owed_invoices {
        return Err(Error::BadRequest("Diskon tidak boleh melebihi total tagihan aktif".into()));
    }
    if total_owed_invoices == 0 && direct_expected_charge > 0 && input.discount_amount > direct_expected_charge {
        return Err(Error::BadRequest("Diskon tidak boleh melebihi biaya paket".into()));
    }

    let credit_used_now = if input.use_credit_balance && secret.credit_balance > 0 {
        let applicable_bill = if total_owed_invoices > 0 {
            total_owed_invoices
        } else {
            direct_expected_charge
        };
        let remaining_after_disc = (applicable_bill - input.discount_amount).max(0);
        secret.credit_balance.min(remaining_after_disc)
    } else {
        0
    };

    let total_effective = input
        .amount
        .checked_add(input.discount_amount)
        .and_then(|v| v.checked_add(credit_used_now))
        .ok_or_else(|| Error::BadRequest("Overflow nominal pembayaran".into()))?;
    if total_effective <= 0 {
        return Err(Error::BadRequest("Total nilai pembayaran harus lebih dari 0".into()));
    }
    let gross_amount = input.amount + input.discount_amount;

    let now_wib = today_wib();
    let entry_date = now_wib.format("%Y-%m-%d").to_string();
    let period_key = period_key_from_date(&entry_date)?;
    let now = Utc::now().fixed_offset();

    let mut remaining = total_effective;
    let mut settled_against_ar: i64 = 0;
    let mut primary_invoice_id = input.invoice_id;
    let mut fully_paid_count = 0i32;

    for inv in targets {
        if remaining <= 0 {
            break;
        }
        let owed = (inv.amount - inv.paid_amount).max(0);
        if owed == 0 {
            continue;
        }
        let alloc = remaining.min(owed);
        remaining -= alloc;
        settled_against_ar += alloc;
        if primary_invoice_id.is_none() {
            primary_invoice_id = Some(inv.id);
        }

        let new_paid = inv.paid_amount + alloc;
        let is_paid_full = new_paid >= inv.amount;
        if is_paid_full {
            fully_paid_count += 1;
        }

        let mut am: customer_invoices::ActiveModel = inv.into_active_model();
        am.paid_amount = Set(new_paid);
        am.status = Set(if is_paid_full { "paid" } else { "partial" }.to_string());
        am.updated_at = Set(now);
        am.update(&txn).await?;
    }

    let (direct_revenue, credit_added) = if remaining <= 0 {
        (0, 0)
    } else if settled_against_ar > 0 || is_topup_only {
        // Any excess above open invoices (or pure top-up) goes straight into customer Saldo
        (0, remaining)
    } else if direct_expected_charge > 0 {
        // Paid without pre-existing invoice: recognize current period up to package charge, excess -> Saldo
        let rev = remaining.min(direct_expected_charge);
        let extra = (remaining - rev).max(0);
        (rev, extra)
    } else {
        (remaining, 0)
    };

    let mut j_lines = Vec::new();
    if input.amount > 0 {
        j_lines.push(JournalLineInput {
            account_id: cash_acc.id,
            debit: input.amount,
            credit: 0,
            memo: format!("Terima bayar PPPoE {}", secret.name),
        });
    }
    if input.discount_amount > 0 {
        if let Some(ref d_acc) = disc_acc {
            j_lines.push(JournalLineInput {
                account_id: d_acc.id,
                debit: input.discount_amount,
                credit: 0,
                memo: format!("Diskon pembayaran PPPoE {}", secret.name),
            });
        }
    }
    if credit_used_now > 0 {
        j_lines.push(JournalLineInput {
            account_id: deposit_acc.id,
            debit: credit_used_now,
            credit: 0,
            memo: format!("Pakai saldo pelanggan {}", secret.name),
        });
    }
    if settled_against_ar > 0 {
        j_lines.push(JournalLineInput {
            account_id: ar_acc.id,
            debit: 0,
            credit: settled_against_ar,
            memo: format!("Pelunasan piutang {}", secret.name),
        });
    }
    if direct_revenue > 0 {
        j_lines.push(JournalLineInput {
            account_id: rev_acc.id,
            debit: 0,
            credit: direct_revenue,
            memo: format!("Pembayaran langganan PPPoE {}", secret.name),
        });
    }
    if credit_added > 0 {
        j_lines.push(JournalLineInput {
            account_id: deposit_acc.id,
            debit: 0,
            credit: credit_added,
            memo: format!("Kelebihan bayar masuk saldo {}", secret.name),
        });
    }

    let pay_count = customer_payments::Entity::find()
        .filter(customer_payments::Column::TenantId.eq(tenant_id))
        .count(&txn)
        .await?;
    let pay_num = unique_doc_number("PAY", &period_key, pay_count + 1);

    let pay = customer_payments::ActiveModel {
        tenant_id: Set(tenant_id),
        router_id: Set(router_id),
        ppp_secret_id: Set(secret.id),
        secret_name: Set(secret.name.clone()),
        invoice_id: Set(primary_invoice_id),
        payment_number: Set(pay_num.clone()),
        gross_amount: Set(gross_amount),
        discount_amount: Set(input.discount_amount),
        credit_added: Set(credit_added),
        credit_used: Set(credit_used_now),
        amount: Set(input.amount),
        payment_method: Set(input.payment_method),
        cash_account_id: Set(cash_acc.id),
        paid_at: Set(now),
        received_by: Set(input.received_by.clone()),
        notes: Set(input.notes),
        attachment_filename: Set(input.attachment_filename.clone()),
        journal_entry_id: Set(None),
        status: Set("posted".to_string()),
        created_at: Set(now),
        ..Default::default()
    }
    .insert(&txn)
    .await?;

    let mut desc_extras = Vec::new();
    if input.discount_amount > 0 {
        desc_extras.push(format!("Diskon Rp {}", input.discount_amount));
    }
    if credit_added > 0 {
        desc_extras.push(format!("Masuk Saldo Rp {credit_added}"));
    }
    if credit_used_now > 0 {
        desc_extras.push(format!("Pakai Saldo Rp {credit_used_now}"));
    }
    let jrn_desc = if desc_extras.is_empty() {
        format!("Pembayaran PPPoE {pay_num} — {}", secret.name)
    } else {
        format!(
            "Pembayaran PPPoE {pay_num} — {} ({})",
            secret.name,
            desc_extras.join(", ")
        )
    };

    let jrn = post_journal_in_txn(
        &txn,
        PostJournalRequest {
            tenant_id,
            router_id: Some(router_id),
            entry_date,
            description: jrn_desc,
            source_type: "ppp_payment".to_string(),
            source_id: Some(pay.id),
            transaction_type_code: Some("PAY-PPPOE".to_string()),
            attachment_filename: input.attachment_filename,
            created_by: input.received_by,
            lines: j_lines,
        },
    )
    .await?;

    let mut pay_am: customer_payments::ActiveModel = pay.into_active_model();
    pay_am.journal_entry_id = Set(Some(jrn.id));
    let saved_pay = pay_am.update(&txn).await?;

    let new_credit_balance = (secret.credit_balance - credit_used_now + credit_added).max(0);
    let updated_secret = if new_credit_balance != secret.credit_balance {
        let mut s_am: ppp_secrets::ActiveModel = secret.into_active_model();
        s_am.credit_balance = Set(new_credit_balance);
        s_am.updated_at = Set(now);
        s_am.update(&txn).await?
    } else {
        secret
    };

    txn.commit().await?;

    let notify_sec = updated_secret.clone();
    let notify_pay = saved_pay.clone();

    let months = input.months.unwrap_or(fully_paid_count.max(1));
    let mut new_paid_until = updated_secret.paid_until;
    let mut unisolated = false;

    if settled_against_ar > 0 || direct_revenue > 0 {
        (new_paid_until, unisolated) = extend_paid_until_if_clear(
            db,
            router_id,
            updated_secret,
            &settings,
            months,
            &format!("Lunas melalui pembayaran {pay_num}"),
        )
        .await?;
    }

    {
        let db_bg = db.clone();
        tokio::spawn(async move {
            use crate::services::notification_service::{
                dispatch_notification_for_event, effective_settings_for_router, format_idr,
                render_template, DEFAULT_TEMPLATE_PAYMENT,
            };
            if let Ok(cfg) = effective_settings_for_router(&db_bg, Some(router_id)).await {
                let tpl = if cfg.template_payment.trim().is_empty() {
                    DEFAULT_TEMPLATE_PAYMENT
                } else {
                    cfg.template_payment.as_str()
                };
                let cust_name = notify_sec
                    .nama_pengguna
                    .as_deref()
                    .filter(|v| !v.trim().is_empty())
                    .unwrap_or(&notify_sec.name);
                let nom = format_idr(notify_pay.amount);
                let disc = format_idr(notify_pay.discount_amount);
                let c_in = format_idr(notify_pay.credit_added);
                let c_bal = format_idr(new_credit_balance);
                let msg = render_template(
                    tpl,
                    &[
                        ("nama", cust_name),
                        ("username", &notify_sec.name),
                        ("paket", &notify_sec.profile),
                        ("no_bayar", &notify_pay.payment_number),
                        ("nominal", &nom),
                        ("diskon", &disc),
                        ("saldo_masuk", &c_in),
                        ("sisa_saldo", &c_bal),
                        ("saldo", &c_bal),
                    ],
                );
                dispatch_notification_for_event(&db_bg, Some(router_id), Some(&notify_sec), "payment", &msg).await;
            }
        });
    }

    Ok(RecordPaymentResult {
        payment: saved_pay,
        journal_entry_number: jrn.entry_number,
        settled_invoice_amount: settled_against_ar,
        advance_amount: direct_revenue + credit_added,
        credit_added,
        credit_used: credit_used_now,
        new_credit_balance,
        unisolated,
        new_paid_until,
    })
}

pub async fn void_invoice(
    db: &DatabaseConnection,
    tenant_id: i32,
    invoice_id: i32,
    voided_by: &str,
    reason: &str,
) -> Result<()> {
    let txn = db.begin().await?;
    let inv = customer_invoices::Entity::find_by_id(invoice_id)
        .filter(customer_invoices::Column::TenantId.eq(tenant_id))
        .one(&txn)
        .await?
        .ok_or(Error::NotFound)?;
    if inv.status == "void" {
        return Err(Error::BadRequest("Invoice sudah berstatus void".into()));
    }
    if inv.paid_amount > 0 {
        return Err(Error::BadRequest(
            "Invoice yang sudah memiliki pembayaran tidak bisa di-void".into(),
        ));
    }

    let jrn_id = inv.journal_entry_id;
    let disc_id = inv.customer_discount_id;
    let mut am: customer_invoices::ActiveModel = inv.into_active_model();
    am.status = Set("void".to_string());
    am.updated_at = Set(Utc::now().fixed_offset());
    am.update(&txn).await?;

    if let Some(did) = disc_id {
        crate::services::discount_service::decrement_discount_used_cycles_in_txn(
            &txn, tenant_id, did,
        )
        .await?;
    }

    if let Some(jid) = jrn_id {
        void_journal_in_txn(&txn, tenant_id, jid, voided_by, reason).await?;
    }
    txn.commit().await?;
    Ok(())
}

#[derive(Debug, Serialize)]
pub struct SyncHotspotFinanceResult {
    pub sales_count: usize,
    pub total_amount: i64,
    pub journal_entry_number: Option<String>,
}

pub async fn sync_hotspot_sales_to_ledger(
    db: &DatabaseConnection,
    router_id: i32,
    cash_account_id: Option<i32>,
    user: &str,
) -> Result<SyncHotspotFinanceResult> {
    let tenant_id = router_tenant_id(db, router_id).await?;
    ensure_default_coa_for_tenant(db, tenant_id).await?;
    let unbooked = sales_records::Entity::find()
        .filter(sales_records::Column::RouterId.eq(router_id))
        .filter(sales_records::Column::JournalEntryId.is_null())
        .all(db)
        .await?;

    let valid: Vec<sales_records::Model> = unbooked
        .into_iter()
        .filter(|s| s.price > 0.0)
        .collect();
    if valid.is_empty() {
        return Ok(SyncHotspotFinanceResult {
            sales_count: 0,
            total_amount: 0,
            journal_entry_number: None,
        });
    }

    let total_amount: i64 = valid.iter().map(|s| s.price.round() as i64).sum();
    if total_amount <= 0 {
        return Ok(SyncHotspotFinanceResult {
            sales_count: 0,
            total_amount: 0,
            journal_entry_number: None,
        });
    }

    let txn = db.begin().await?;
    let cash_acc = match cash_account_id {
        Some(id) => finance_accounts::Entity::find_by_id(id)
            .filter(finance_accounts::Column::TenantId.eq(tenant_id))
            .one(&txn)
            .await?
            .ok_or_else(|| Error::BadRequest("Akun kas tidak ditemukan".into()))?,
        None => get_account_by_code(&txn, tenant_id, CODE_CASH_OFFICE).await?,
    };
    let hotspot_rev = get_account_by_code(&txn, tenant_id, CODE_REV_HOTSPOT).await?;
    let entry_date = today_wib().format("%Y-%m-%d").to_string();
    let sales_count = valid.len();

    let jrn = post_journal_in_txn(
        &txn,
        PostJournalRequest {
            tenant_id,
            router_id: Some(router_id),
            entry_date,
            description: format!("Rekap penjualan {sales_count} voucher Hotspot MikroTik"),
            source_type: "hotspot_sale".to_string(),
            source_id: Some(router_id),
            transaction_type_code: Some("VCH".to_string()),
            attachment_filename: None,
            created_by: user.to_string(),
            lines: vec![
                JournalLineInput {
                    account_id: cash_acc.id,
                    debit: total_amount,
                    credit: 0,
                    memo: format!("Setoran penjualan {sales_count} voucher Hotspot"),
                },
                JournalLineInput {
                    account_id: hotspot_rev.id,
                    debit: 0,
                    credit: total_amount,
                    memo: format!("Pendapatan {sales_count} voucher Hotspot"),
                },
            ],
        },
    )
    .await?;

    for sr in valid {
        let mut am: sales_records::ActiveModel = sr.into_active_model();
        am.journal_entry_id = Set(Some(jrn.id));
        am.update(&txn).await?;
    }

    txn.commit().await?;
    Ok(SyncHotspotFinanceResult {
        sales_count,
        total_amount,
        journal_entry_number: Some(jrn.entry_number),
    })
}

#[derive(Debug, Serialize)]
pub struct CustomerFinanceRow {
    pub secret_id: i32,
    pub secret_name: String,
    pub nama_pengguna: Option<String>,
    pub no_hp: Option<String>,
    pub alamat: Option<String>,
    pub profile: String,
    pub monthly_price: Option<i64>,
    pub package_price: Option<i64>,
    pub custom_monthly_price: Option<i64>,
    pub paid_until: Option<DateTime<FixedOffset>>,
    pub is_isolated: bool,
    pub auto_isolir_exempt: bool,
    pub is_free: bool,
    pub credit_balance: i64,
    pub billing_status: BillingStatus,
    pub total_billed: i64,
    pub total_paid: i64,
    pub total_arrears: i64,
    pub unpaid_invoices_count: usize,
    pub overdue_invoices_count: usize,
    pub payment_status: String, // "bebas_biaya" | "menunggak" | "belum_lunas" | "cicil" | "lunas" | "belum_ada_tagihan"
    pub active_discount: Option<crate::services::discount_service::ActiveDiscountSummaryDto>,
}

pub async fn get_customer_billing_overview(
    db: &DatabaseConnection,
    router_id: i32,
) -> Result<Vec<CustomerFinanceRow>> {
    let _ = refresh_overdue_invoices(db, router_id).await;
    let settings = get_or_create_isolir_settings(db, router_id).await?;
    let profile_prices = load_profile_price_map(db, router_id).await?;
    let now = Utc::now().fixed_offset();
    let current_pk = today_wib().format("%Y-%m").to_string();
    let tenant_id = router_tenant_id(db, router_id).await?;
    let mut disc_map = crate::services::discount_service::get_active_discount_map_for_router(
        db,
        tenant_id,
        router_id,
        &current_pk,
    )
    .await
    .unwrap_or_default();

    let secrets = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .filter(ppp_secrets::Column::SyncStatus.ne("pending_delete"))
        .order_by_asc(ppp_secrets::Column::Name)
        .all(db)
        .await?;

    let invoices = customer_invoices::Entity::find()
        .filter(customer_invoices::Column::RouterId.eq(router_id))
        .filter(customer_invoices::Column::Status.ne("void"))
        .all(db)
        .await?;

    let mut inv_map: HashMap<i32, Vec<customer_invoices::Model>> = HashMap::new();
    for inv in invoices {
        inv_map.entry(inv.ppp_secret_id).or_default().push(inv);
    }

    let out = secrets
        .into_iter()
        .map(|s| {
            let b_status = evaluate_billing_status(&s, &settings, now);
            let list = inv_map.remove(&s.id).unwrap_or_default();
            let mut total_billed = 0i64;
            let mut total_paid = 0i64;
            let mut total_arrears = 0i64;
            let mut unpaid_cnt = 0usize;
            let mut overdue_cnt = 0usize;
            let mut has_partial = false;

            for inv in &list {
                total_billed += inv.amount;
                total_paid += inv.paid_amount;
                let owed = (inv.amount - inv.paid_amount).max(0);
                if owed > 0 {
                    total_arrears += owed;
                    unpaid_cnt += 1;
                    if inv.status == "overdue" {
                        overdue_cnt += 1;
                    }
                    if inv.paid_amount > 0 {
                        has_partial = true;
                    }
                }
            }

            let payment_status = if overdue_cnt > 0 {
                "menunggak"
            } else if s.is_free && unpaid_cnt == 0 {
                "bebas_biaya"
            } else if has_partial {
                "cicil"
            } else if unpaid_cnt > 0 {
                "belum_lunas"
            } else if !list.is_empty() || s.paid_until.is_some_and(|p| p >= now) {
                "lunas"
            } else if b_status == BillingStatus::OverdueIsolate || s.is_isolated {
                "menunggak"
            } else {
                "belum_ada_tagihan"
            }
            .to_string();

            let (effective_price, package_price, custom_price) = if s.is_free {
                (None, None, None)
            } else {
                resolve_customer_monthly_tariff(
                    s.monthly_price,
                    &s.profile,
                    s.original_profile.as_deref(),
                    s.is_isolated,
                    &profile_prices,
                    None,
                )
            };
            let display_profile = if s.is_isolated {
                s.original_profile.unwrap_or(s.profile)
            } else {
                s.profile
            };

            CustomerFinanceRow {
                secret_id: s.id,
                secret_name: s.name,
                nama_pengguna: s.nama_pengguna,
                no_hp: s.no_hp,
                alamat: s.alamat,
                profile: display_profile,
                monthly_price: effective_price,
                package_price,
                custom_monthly_price: custom_price,
                paid_until: s.paid_until,
                is_isolated: s.is_isolated,
                auto_isolir_exempt: s.auto_isolir_exempt,
                is_free: s.is_free,
                credit_balance: s.credit_balance,
                billing_status: b_status,
                total_billed,
                total_paid,
                total_arrears,
                unpaid_invoices_count: unpaid_cnt,
                overdue_invoices_count: overdue_cnt,
                payment_status,
                active_discount: disc_map.remove(&s.id),
            }
        })
        .collect();

    Ok(out)
}

#[derive(Debug, Serialize)]
pub struct AccountBalanceRow {
    pub account_id: i32,
    pub code: String,
    pub name: String,
    pub account_type: String,
    pub normal_balance: String,
    pub is_cash_bank: bool,
    pub debit_total: i64,
    pub credit_total: i64,
    pub balance: i64,
}

#[derive(Debug, Serialize)]
pub struct ProfitAndLossReport {
    pub start_date: String,
    pub end_date: String,
    pub revenues: Vec<AccountBalanceRow>,
    pub expenses: Vec<AccountBalanceRow>,
    pub total_revenue: i64,
    pub total_expense: i64,
    pub net_profit: i64,
}

#[derive(Debug, Serialize)]
pub struct BalanceSheetReport {
    pub as_of_date: String,
    pub assets: Vec<AccountBalanceRow>,
    pub liabilities: Vec<AccountBalanceRow>,
    pub equities: Vec<AccountBalanceRow>,
    pub total_assets: i64,
    pub total_liabilities: i64,
    pub total_equity_base: i64,
    pub current_net_profit: i64,
    pub total_liabilities_and_equity: i64,
    pub is_balanced: bool,
}

pub fn aggregate_account_balances(
    accounts: &[finance_accounts::Model],
    lines: &[(i32, i64, i64)],
) -> Vec<AccountBalanceRow> {
    let mut totals: HashMap<i32, (i64, i64)> = HashMap::new();
    for &(acc_id, deb, cred) in lines {
        let e = totals.entry(acc_id).or_insert((0, 0));
        e.0 += deb;
        e.1 += cred;
    }

    accounts
        .iter()
        .filter(|a| !a.is_header)
        .map(|a| {
            let (deb, cred) = totals.get(&a.id).copied().unwrap_or((0, 0));
            let balance = if a.normal_balance == "debit" {
                deb - cred
            } else {
                cred - deb
            };
            AccountBalanceRow {
                account_id: a.id,
                code: a.code.clone(),
                name: a.name.clone(),
                account_type: a.account_type.clone(),
                normal_balance: a.normal_balance.clone(),
                is_cash_bank: a.is_cash_bank,
                debit_total: deb,
                credit_total: cred,
                balance,
            }
        })
        .collect()
}

async fn load_posted_entries_and_lines(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id_opt: Option<i32>,
    start_date: Option<&str>,
    end_date: Option<&str>,
) -> Result<(
    Vec<finance_accounts::Model>,
    Vec<journal_entries::Model>,
    Vec<journal_lines::Model>,
)> {
    ensure_default_coa_for_tenant(db, tenant_id).await?;
    let accounts = finance_accounts::Entity::find()
        .filter(finance_accounts::Column::TenantId.eq(tenant_id))
        .order_by_asc(finance_accounts::Column::Code)
        .all(db)
        .await?;

    let mut q = journal_entries::Entity::find()
        .filter(journal_entries::Column::TenantId.eq(tenant_id))
        .order_by_asc(journal_entries::Column::EntryDate)
        .order_by_asc(journal_entries::Column::Id);
    if let Some(rid) = router_id_opt {
        q = q.filter(journal_entries::Column::RouterId.eq(rid));
    }
    if let Some(sd) = start_date.filter(|s| !s.is_empty()) {
        q = q.filter(journal_entries::Column::EntryDate.gte(sd));
    }
    if let Some(ed) = end_date.filter(|s| !s.is_empty()) {
        q = q.filter(journal_entries::Column::EntryDate.lte(ed));
    }
    let entries = q.all(db).await?;
    if entries.is_empty() {
        return Ok((accounts, Vec::new(), Vec::new()));
    }

    let entry_ids: Vec<i32> = entries.iter().map(|e| e.id).collect();
    let lines = journal_lines::Entity::find()
        .filter(journal_lines::Column::JournalEntryId.is_in(entry_ids))
        .order_by_asc(journal_lines::Column::Id)
        .all(db)
        .await?;

    Ok((accounts, entries, lines))
}

async fn load_posted_lines_in_range(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id_opt: Option<i32>,
    start_date: Option<&str>,
    end_date: Option<&str>,
) -> Result<(Vec<finance_accounts::Model>, Vec<(i32, i64, i64)>)> {
    let (accounts, _entries, lines) =
        load_posted_entries_and_lines(db, tenant_id, router_id_opt, start_date, end_date).await?;
    let filtered: Vec<(i32, i64, i64)> = lines
        .into_iter()
        .map(|l| (l.account_id, l.debit, l.credit))
        .collect();
    Ok((accounts, filtered))
}

pub async fn toggle_accounting_period(
    db: &DatabaseConnection,
    tenant_id: i32,
    period_key: &str,
    actor: &str,
) -> Result<accounting_periods::Model> {
    let pk = crate::services::recurring_service::validate_period_key(period_key)?;
    let start_date = format!("{pk}-01");
    let end_date = crate::services::payroll_service::last_day_of_period(&pk)?;
    ensure_default_coa_for_tenant(db, tenant_id).await?;

    let txn = db.begin().await?;
    let now = Utc::now().fixed_offset();

    let existing = accounting_periods::Entity::find()
        .filter(accounting_periods::Column::TenantId.eq(tenant_id))
        .filter(accounting_periods::Column::PeriodKey.eq(&pk))
        .one(&txn)
        .await?;

    let currently_closed = existing.as_ref().is_some_and(|p| p.is_closed);
    let result = if !currently_closed {
        // Close period: save period row first so we have period.id as source_id
        let period_row = if let Some(ex) = existing {
            let mut am: accounting_periods::ActiveModel = ex.into_active_model();
            am.is_closed = Set(true);
            am.closed_by = Set(Some(actor.to_string()));
            am.closed_at = Set(Some(now));
            am.update(&txn).await?
        } else {
            accounting_periods::ActiveModel {
                tenant_id: Set(tenant_id),
                period_key: Set(pk.clone()),
                is_closed: Set(true),
                closed_by: Set(Some(actor.to_string())),
                closed_at: Set(Some(now)),
                ..Default::default()
            }
            .insert(&txn)
            .await?
        };

        // Remove any stale closing_entry for this period before rebuilding
        let old_closing = journal_entries::Entity::find()
            .filter(journal_entries::Column::TenantId.eq(tenant_id))
            .filter(journal_entries::Column::PeriodKey.eq(&pk))
            .filter(journal_entries::Column::SourceType.eq("closing_entry"))
            .all(&txn)
            .await?;
        for oc in old_closing {
            journal_lines::Entity::delete_many()
                .filter(journal_lines::Column::JournalEntryId.eq(oc.id))
                .exec(&txn)
                .await?;
            journal_entries::Entity::delete_by_id(oc.id).exec(&txn).await?;
        }

        // Compute net nominal (revenue & expense) balances for [start_date, end_date]
        let accounts = finance_accounts::Entity::find()
            .filter(finance_accounts::Column::TenantId.eq(tenant_id))
            .order_by_asc(finance_accounts::Column::Code)
            .all(&txn)
            .await?;
        let acc_map: HashMap<i32, &finance_accounts::Model> =
            accounts.iter().map(|a| (a.id, a)).collect();

        let entries = journal_entries::Entity::find()
            .filter(journal_entries::Column::TenantId.eq(tenant_id))
            .filter(journal_entries::Column::EntryDate.gte(&start_date))
            .filter(journal_entries::Column::EntryDate.lte(&end_date))
            .filter(journal_entries::Column::SourceType.ne("closing_entry"))
            .all(&txn)
            .await?;

        if !entries.is_empty() {
            let eids: Vec<i32> = entries.iter().map(|e| e.id).collect();
            let lines = journal_lines::Entity::find()
                .filter(journal_lines::Column::JournalEntryId.is_in(eids))
                .all(&txn)
                .await?;

            let mut net_debit_by_acc: BTreeMap<i32, i64> = BTreeMap::new();
            for l in lines {
                if let Some(acc) = acc_map.get(&l.account_id) {
                    if !acc.is_header
                        && (acc.account_type == "revenue" || acc.account_type == "expense")
                    {
                        *net_debit_by_acc.entry(acc.id).or_insert(0) += l.debit - l.credit;
                    }
                }
            }

            let mut closing_lines: Vec<JournalLineInput> = Vec::new();
            let mut total_net_profit: i64 = 0; // sum(credit - debit) = -sum(debit - credit)

            for (acc_id, net_debit) in net_debit_by_acc {
                if net_debit == 0 {
                    continue;
                }
                let acc = acc_map[&acc_id];
                total_net_profit -= net_debit;
                if net_debit > 0 {
                    // Expense or contra-revenue (e.g. 5104, 4104) -> credit to zero out
                    closing_lines.push(JournalLineInput {
                        account_id: acc_id,
                        debit: 0,
                        credit: net_debit,
                        memo: format!("Tutup {} {} periode {pk}", acc.code, acc.name),
                    });
                } else {
                    // Revenue (e.g. 4101) -> debit to zero out
                    closing_lines.push(JournalLineInput {
                        account_id: acc_id,
                        debit: -net_debit,
                        credit: 0,
                        memo: format!("Tutup {} {} periode {pk}", acc.code, acc.name),
                    });
                }
            }

            if !closing_lines.is_empty() {
                if total_net_profit != 0 {
                    let re_acc = get_account_by_code(&txn, tenant_id, CODE_RETAINED_EARNINGS).await?;
                    if total_net_profit > 0 {
                        closing_lines.push(JournalLineInput {
                            account_id: re_acc.id,
                            debit: 0,
                            credit: total_net_profit,
                            memo: format!("Laba bersih periode {pk} ke Laba Ditahan"),
                        });
                    } else {
                        closing_lines.push(JournalLineInput {
                            account_id: re_acc.id,
                            debit: -total_net_profit,
                            credit: 0,
                            memo: format!("Rugi bersih periode {pk} ke Laba Ditahan"),
                        });
                    }
                }

                // Post closing entry directly inside txn (bypass check_period_open since we're closing it now)
                let count = journal_entries::Entity::find()
                    .filter(journal_entries::Column::TenantId.eq(tenant_id))
                    .filter(journal_entries::Column::PeriodKey.eq(&pk))
                    .count(&txn)
                    .await?;
                let total_debit: i64 = closing_lines.iter().map(|l| l.debit).sum();
                let total_credit: i64 = closing_lines.iter().map(|l| l.credit).sum();
                if total_debit != total_credit {
                    return Err(Error::BadRequest(
                        "Jurnal penutup tidak seimbang (debit != kredit)".into(),
                    ));
                }
                let entry = journal_entries::ActiveModel {
                    tenant_id: Set(tenant_id),
                    entry_number: Set(unique_doc_number("CLS", &pk, count + 1)),
                    router_id: Set(None),
                    entry_date: Set(end_date),
                    period_key: Set(pk.clone()),
                    description: Set(format!(
                        "Jurnal penutup periode {pk} (akun nominal ke {CODE_RETAINED_EARNINGS} Laba Ditahan)"
                    )),
                    source_type: Set("closing_entry".to_string()),
                    source_id: Set(Some(period_row.id)),
                    status: Set("posted".to_string()),
                    reversed_entry_id: Set(None),
                    attachment_filename: Set(None),
                    created_by: Set(actor.to_string()),
                    created_at: Set(now),
                    ..Default::default()
                }
                .insert(&txn)
                .await?;
                for l in closing_lines {
                    journal_lines::ActiveModel {
                        journal_entry_id: Set(entry.id),
                        account_id: Set(l.account_id),
                        debit: Set(l.debit),
                        credit: Set(l.credit),
                        memo: Set(l.memo),
                        ..Default::default()
                    }
                    .insert(&txn)
                    .await?;
                }
            }
        }
        period_row
    } else {
        // Reopen period: delete system-generated closing_entry for this period cleanly
        let old_closing = journal_entries::Entity::find()
            .filter(journal_entries::Column::TenantId.eq(tenant_id))
            .filter(journal_entries::Column::PeriodKey.eq(&pk))
            .filter(journal_entries::Column::SourceType.eq("closing_entry"))
            .all(&txn)
            .await?;
        for oc in old_closing {
            journal_lines::Entity::delete_many()
                .filter(journal_lines::Column::JournalEntryId.eq(oc.id))
                .exec(&txn)
                .await?;
            journal_entries::Entity::delete_by_id(oc.id).exec(&txn).await?;
        }

        let ex = existing.unwrap();
        let mut am: accounting_periods::ActiveModel = ex.into_active_model();
        am.is_closed = Set(false);
        am.closed_by = Set(None);
        am.closed_at = Set(None);
        am.update(&txn).await?
    };

    txn.commit().await?;
    Ok(result)
}

pub async fn get_profit_and_loss(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id_opt: Option<i32>,
    start_date: String,
    end_date: String,
) -> Result<ProfitAndLossReport> {
    let (accounts, entries, all_lines) =
        load_posted_entries_and_lines(db, tenant_id, router_id_opt, Some(&start_date), Some(&end_date)).await?;
    // Exclude closing entries so closed periods still display their real revenue & expense
    let non_closing_ids: std::collections::HashSet<i32> = entries
        .iter()
        .filter(|e| e.source_type != "closing_entry")
        .map(|e| e.id)
        .collect();
    let lines: Vec<(i32, i64, i64)> = all_lines
        .into_iter()
        .filter(|l| non_closing_ids.contains(&l.journal_entry_id))
        .map(|l| (l.account_id, l.debit, l.credit))
        .collect();
    let rows = aggregate_account_balances(&accounts, &lines);

    let revenues: Vec<AccountBalanceRow> = rows
        .iter()
        .filter(|r| r.account_type == "revenue")
        .map(|r| AccountBalanceRow {
            account_id: r.account_id,
            code: r.code.clone(),
            name: r.name.clone(),
            account_type: r.account_type.clone(),
            normal_balance: r.normal_balance.clone(),
            is_cash_bank: r.is_cash_bank,
            debit_total: r.debit_total,
            credit_total: r.credit_total,
            balance: r.balance,
        })
        .collect();
    let expenses: Vec<AccountBalanceRow> = rows
        .into_iter()
        .filter(|r| r.account_type == "expense")
        .collect();

    let total_revenue: i64 = revenues.iter().map(|r| r.balance).sum();
    let total_expense: i64 = expenses.iter().map(|r| r.balance).sum();

    Ok(ProfitAndLossReport {
        start_date,
        end_date,
        revenues,
        expenses,
        total_revenue,
        total_expense,
        net_profit: total_revenue - total_expense,
    })
}

pub async fn get_balance_sheet(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id_opt: Option<i32>,
    as_of_date: String,
) -> Result<BalanceSheetReport> {
    let (accounts, lines) =
        load_posted_lines_in_range(db, tenant_id, router_id_opt, None, Some(&as_of_date)).await?;
    let rows = aggregate_account_balances(&accounts, &lines);

    let mut assets = Vec::new();
    let mut liabilities = Vec::new();
    let mut equities = Vec::new();
    let mut rev_sum = 0i64;
    let mut exp_sum = 0i64;

    for r in rows {
        match r.account_type.as_str() {
            "asset" => assets.push(r),
            "liability" => liabilities.push(r),
            "equity" => equities.push(r),
            "revenue" => rev_sum += r.balance,
            "expense" => exp_sum += r.balance,
            _ => {}
        }
    }

    let total_assets: i64 = assets.iter().map(|r| r.balance).sum();
    let total_liabilities: i64 = liabilities.iter().map(|r| r.balance).sum();
    let total_equity_base: i64 = equities.iter().map(|r| r.balance).sum();
    let current_net_profit = rev_sum - exp_sum;
    let total_liabilities_and_equity = total_liabilities + total_equity_base + current_net_profit;

    Ok(BalanceSheetReport {
        as_of_date,
        assets,
        liabilities,
        equities,
        total_assets,
        total_liabilities,
        total_equity_base,
        current_net_profit,
        total_liabilities_and_equity,
        is_balanced: total_assets == total_liabilities_and_equity,
    })
}

#[derive(Debug, Serialize)]
pub struct CashSummaryReport {
    pub wallets: Vec<AccountBalanceRow>,
    pub total_cash_balance: i64,
    pub period_inflow: i64,
    pub period_outflow: i64,
}

pub async fn get_cash_summary(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id_opt: Option<i32>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<CashSummaryReport> {
    let (accounts, all_lines) = load_posted_lines_in_range(db, tenant_id, router_id_opt, None, None).await?;
    let wallets: Vec<AccountBalanceRow> = aggregate_account_balances(&accounts, &all_lines)
        .into_iter()
        .filter(|r| r.is_cash_bank)
        .collect();
    let total_cash_balance: i64 = wallets.iter().map(|w| w.balance).sum();

    let cash_ids: std::collections::HashSet<i32> = wallets.iter().map(|w| w.account_id).collect();
    let (_, period_lines) = load_posted_lines_in_range(
        db,
        tenant_id,
        router_id_opt,
        start_date.as_deref(),
        end_date.as_deref(),
    )
    .await?;
    let mut period_inflow = 0i64;
    let mut period_outflow = 0i64;
    for (acc_id, deb, cred) in period_lines {
        if cash_ids.contains(&acc_id) {
            period_inflow += deb;
            period_outflow += cred;
        }
    }

    Ok(CashSummaryReport {
        wallets,
        total_cash_balance,
        period_inflow,
        period_outflow,
    })
}

#[derive(Debug, Serialize)]
pub struct LedgerLineRow {
    pub entry_id: i32,
    pub entry_number: String,
    pub entry_date: String,
    pub source_type: String,
    pub source_id: Option<i32>,
    pub description: String,
    pub status: String,
    pub memo: String,
    pub debit: i64,
    pub credit: i64,
    pub running_balance: i64,
}

#[derive(Debug, Serialize)]
pub struct AccountSummaryDto {
    pub account_id: i32,
    pub code: String,
    pub name: String,
    pub account_type: String,
    pub normal_balance: String,
}

#[derive(Debug, Serialize)]
pub struct GeneralLedgerReport {
    pub account: AccountSummaryDto,
    pub start_date: String,
    pub end_date: String,
    pub opening_balance: i64,
    pub total_debit: i64,
    pub total_credit: i64,
    pub closing_balance: i64,
    pub rows: Vec<LedgerLineRow>,
}

pub fn compute_general_ledger_report(
    account: &finance_accounts::Model,
    entries: &[journal_entries::Model],
    lines: &[journal_lines::Model],
    start_date: Option<&str>,
    end_date: Option<&str>,
) -> GeneralLedgerReport {
    let entry_map: BTreeMap<i32, &journal_entries::Model> =
        entries.iter().map(|e| (e.id, e)).collect();
    let sd = start_date.unwrap_or("").trim();
    let ed = end_date.unwrap_or("").trim();

    let mut joined: Vec<(&journal_entries::Model, &journal_lines::Model)> = lines
        .iter()
        .filter(|l| l.account_id == account.id)
        .filter_map(|l| entry_map.get(&l.journal_entry_id).map(|e| (*e, l)))
        .collect();
    joined.sort_by(|a, b| {
        a.0.entry_date
            .cmp(&b.0.entry_date)
            .then(a.0.id.cmp(&b.0.id))
            .then(a.1.id.cmp(&b.1.id))
    });

    let signed_delta = |debit: i64, credit: i64| -> i64 {
        if account.normal_balance == "debit" {
            debit - credit
        } else {
            credit - debit
        }
    };

    let mut opening_balance = 0i64;
    let mut running = 0i64;
    let mut total_debit = 0i64;
    let mut total_credit = 0i64;
    let mut rows = Vec::new();

    for (e, l) in joined {
        if !sd.is_empty() && e.entry_date.as_str() < sd {
            opening_balance += signed_delta(l.debit, l.credit);
            running = opening_balance;
            continue;
        }
        if !ed.is_empty() && e.entry_date.as_str() > ed {
            continue;
        }
        total_debit += l.debit;
        total_credit += l.credit;
        running += signed_delta(l.debit, l.credit);
        rows.push(LedgerLineRow {
            entry_id: e.id,
            entry_number: e.entry_number.clone(),
            entry_date: e.entry_date.clone(),
            source_type: e.source_type.clone(),
            source_id: e.source_id,
            description: e.description.clone(),
            status: e.status.clone(),
            memo: l.memo.clone(),
            debit: l.debit,
            credit: l.credit,
            running_balance: running,
        });
    }

    GeneralLedgerReport {
        account: AccountSummaryDto {
            account_id: account.id,
            code: account.code.clone(),
            name: account.name.clone(),
            account_type: account.account_type.clone(),
            normal_balance: account.normal_balance.clone(),
        },
        start_date: sd.to_string(),
        end_date: ed.to_string(),
        opening_balance,
        total_debit,
        total_credit,
        closing_balance: running,
        rows,
    }
}

pub async fn get_general_ledger_detail(
    db: &DatabaseConnection,
    tenant_id: i32,
    account_id: i32,
    router_id_opt: Option<i32>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<GeneralLedgerReport> {
    let account = finance_accounts::Entity::find_by_id(account_id)
        .filter(finance_accounts::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    let (_accounts, entries, lines) = load_posted_entries_and_lines(
        db,
        tenant_id,
        router_id_opt,
        None,
        end_date.as_deref(),
    )
    .await?;

    Ok(compute_general_ledger_report(
        &account,
        &entries,
        &lines,
        start_date.as_deref(),
        end_date.as_deref(),
    ))
}

pub async fn get_general_ledger(
    db: &DatabaseConnection,
    tenant_id: i32,
    account_id: i32,
    router_id_opt: Option<i32>,
    start_date: Option<String>,
    end_date: Option<String>,
) -> Result<Vec<LedgerLineRow>> {
    let report =
        get_general_ledger_detail(db, tenant_id, account_id, router_id_opt, start_date, end_date)
            .await?;
    Ok(report.rows)
}

#[derive(Debug, Serialize)]
pub struct TrialBalanceRow {
    pub account_id: i32,
    pub code: String,
    pub name: String,
    pub account_type: String,
    pub normal_balance: String,
    pub opening_debit: i64,
    pub opening_credit: i64,
    pub mutation_debit: i64,
    pub mutation_credit: i64,
    pub ending_debit: i64,
    pub ending_credit: i64,
}

#[derive(Debug, Serialize)]
pub struct TrialBalanceReport {
    pub start_date: String,
    pub end_date: String,
    pub rows: Vec<TrialBalanceRow>,
    pub total_opening_debit: i64,
    pub total_opening_credit: i64,
    pub total_mutation_debit: i64,
    pub total_mutation_credit: i64,
    pub total_ending_debit: i64,
    pub total_ending_credit: i64,
    pub is_balanced: bool,
}

pub fn compute_trial_balance_report(
    accounts: &[finance_accounts::Model],
    entries: &[journal_entries::Model],
    lines: &[journal_lines::Model],
    start_date: Option<&str>,
    end_date: Option<&str>,
) -> TrialBalanceReport {
    let sd = start_date.unwrap_or("").trim();
    let ed = end_date.unwrap_or("").trim();
    let entry_dates: HashMap<i32, &str> = entries
        .iter()
        .map(|e| (e.id, e.entry_date.as_str()))
        .collect();

    // Per account: (opening_debit, opening_credit) and (mutation_debit, mutation_credit)
    let mut opening_totals: HashMap<i32, (i64, i64)> = HashMap::new();
    let mut mutation_totals: HashMap<i32, (i64, i64)> = HashMap::new();

    // Fold prior-period nominal (revenue/expense) opening balances into 3201 Laba Ditahan
    // so accounts 4xxx/5xxx always start at Rp 0 in a new period (whether already closed or not).
    let acc_by_id: HashMap<i32, &finance_accounts::Model> =
        accounts.iter().map(|a| (a.id, a)).collect();
    let retained_earnings_id: Option<i32> = if !sd.is_empty() {
        accounts
            .iter()
            .find(|a| !a.is_header && a.code == CODE_RETAINED_EARNINGS)
            .map(|a| a.id)
    } else {
        None
    };

    for l in lines {
        let Some(&dt) = entry_dates.get(&l.journal_entry_id) else {
            continue;
        };
        if !ed.is_empty() && dt > ed {
            continue;
        }
        if !sd.is_empty() && dt < sd {
            let target_id = match (retained_earnings_id, acc_by_id.get(&l.account_id)) {
                (Some(re_id), Some(acc))
                    if acc.account_type == "revenue" || acc.account_type == "expense" =>
                {
                    re_id
                }
                _ => l.account_id,
            };
            let e = opening_totals.entry(target_id).or_insert((0, 0));
            e.0 += l.debit;
            e.1 += l.credit;
        } else {
            let e = mutation_totals.entry(l.account_id).or_insert((0, 0));
            e.0 += l.debit;
            e.1 += l.credit;
        }
    }

    let mut total_opening_debit = 0i64;
    let mut total_opening_credit = 0i64;
    let mut total_mutation_debit = 0i64;
    let mut total_mutation_credit = 0i64;
    let mut total_ending_debit = 0i64;
    let mut total_ending_credit = 0i64;

    let rows: Vec<TrialBalanceRow> = accounts
        .iter()
        .filter(|a| !a.is_header)
        .map(|a| {
            let (op_d, op_c) = opening_totals.get(&a.id).copied().unwrap_or((0, 0));
            let (mu_d, mu_c) = mutation_totals.get(&a.id).copied().unwrap_or((0, 0));

            let op_net = op_d - op_c;
            let (opening_debit, opening_credit) = if op_net >= 0 {
                (op_net, 0)
            } else {
                (0, -op_net)
            };

            let end_net = (op_d + mu_d) - (op_c + mu_c);
            let (ending_debit, ending_credit) = if end_net >= 0 {
                (end_net, 0)
            } else {
                (0, -end_net)
            };

            total_opening_debit += opening_debit;
            total_opening_credit += opening_credit;
            total_mutation_debit += mu_d;
            total_mutation_credit += mu_c;
            total_ending_debit += ending_debit;
            total_ending_credit += ending_credit;

            TrialBalanceRow {
                account_id: a.id,
                code: a.code.clone(),
                name: a.name.clone(),
                account_type: a.account_type.clone(),
                normal_balance: a.normal_balance.clone(),
                opening_debit,
                opening_credit,
                mutation_debit: mu_d,
                mutation_credit: mu_c,
                ending_debit,
                ending_credit,
            }
        })
        .collect();

    let is_balanced = total_opening_debit == total_opening_credit
        && total_mutation_debit == total_mutation_credit
        && total_ending_debit == total_ending_credit;

    TrialBalanceReport {
        start_date: sd.to_string(),
        end_date: ed.to_string(),
        rows,
        total_opening_debit,
        total_opening_credit,
        total_mutation_debit,
        total_mutation_credit,
        total_ending_debit,
        total_ending_credit,
        is_balanced,
    }
}

pub async fn get_trial_balance(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id_opt: Option<i32>,
    start_date: String,
    end_date: String,
) -> Result<TrialBalanceReport> {
    let (accounts, entries, lines) =
        load_posted_entries_and_lines(db, tenant_id, router_id_opt, None, Some(&end_date)).await?;
    Ok(compute_trial_balance_report(
        &accounts,
        &entries,
        &lines,
        Some(&start_date),
        Some(&end_date),
    ))
}

#[derive(Debug, Serialize)]
pub struct CashFlowAccountRow {
    pub account_id: i32,
    pub code: String,
    pub name: String,
    pub account_type: String,
    pub inflow: i64,
    pub outflow: i64,
    pub net: i64,
}

#[derive(Debug, Serialize)]
pub struct CashFlowWalletRow {
    pub account_id: i32,
    pub code: String,
    pub name: String,
    pub opening_balance: i64,
    pub period_inflow: i64,
    pub period_outflow: i64,
    pub closing_balance: i64,
}

#[derive(Debug, Serialize)]
pub struct CashFlowTransferRow {
    pub entry_id: i32,
    pub entry_number: String,
    pub entry_date: String,
    pub description: String,
    pub amount: i64,
}

#[derive(Debug, Serialize)]
pub struct CashFlowStatementReport {
    pub start_date: String,
    pub end_date: String,
    pub opening_cash_balance: i64,
    pub operating: Vec<CashFlowAccountRow>,
    pub operating_inflow: i64,
    pub operating_outflow: i64,
    pub net_operating: i64,
    pub investing: Vec<CashFlowAccountRow>,
    pub investing_inflow: i64,
    pub investing_outflow: i64,
    pub net_investing: i64,
    pub financing: Vec<CashFlowAccountRow>,
    pub financing_inflow: i64,
    pub financing_outflow: i64,
    pub net_financing: i64,
    pub net_change: i64,
    pub closing_cash_balance: i64,
    pub is_reconciled: bool,
    pub internal_transfers: Vec<CashFlowTransferRow>,
    pub wallets: Vec<CashFlowWalletRow>,
}

fn cash_flow_activity(account: &finance_accounts::Model) -> &'static str {
    match account.account_type.as_str() {
        "equity" => "financing",
        "liability" => {
            if account.code.starts_with("22") {
                "financing"
            } else {
                "operating"
            }
        }
        "asset" => {
            if account.code.starts_with("12") || account.code == CODE_PREPAID_EXPENSE {
                "operating"
            } else {
                "investing"
            }
        }
        _ => "operating",
    }
}

pub fn compute_cash_flow_statement(
    accounts: &[finance_accounts::Model],
    entries: &[journal_entries::Model],
    lines: &[journal_lines::Model],
    start_date: Option<&str>,
    end_date: Option<&str>,
) -> CashFlowStatementReport {
    let sd = start_date.unwrap_or("").trim();
    let ed = end_date.unwrap_or("").trim();

    let acc_map: HashMap<i32, &finance_accounts::Model> =
        accounts.iter().map(|a| (a.id, a)).collect();
    let cash_accounts: Vec<&finance_accounts::Model> = accounts
        .iter()
        .filter(|a| !a.is_header && a.is_cash_bank)
        .collect();
    let cash_ids: std::collections::HashSet<i32> =
        cash_accounts.iter().map(|a| a.id).collect();

    let mut wallet_open: HashMap<i32, i64> = HashMap::new();
    let mut wallet_in: HashMap<i32, i64> = HashMap::new();
    let mut wallet_out: HashMap<i32, i64> = HashMap::new();

    let mut lines_by_entry: HashMap<i32, Vec<&journal_lines::Model>> = HashMap::new();
    for l in lines {
        lines_by_entry.entry(l.journal_entry_id).or_default().push(l);
    }

    let mut op_map: BTreeMap<String, CashFlowAccountRow> = BTreeMap::new();
    let mut inv_map: BTreeMap<String, CashFlowAccountRow> = BTreeMap::new();
    let mut fin_map: BTreeMap<String, CashFlowAccountRow> = BTreeMap::new();
    let mut internal_transfers: Vec<CashFlowTransferRow> = Vec::new();

    let mut opening_cash_balance = 0i64;
    let mut net_change_from_entries = 0i64;

    for e in entries {
        if !ed.is_empty() && e.entry_date.as_str() > ed {
            continue;
        }
        let Some(e_lines) = lines_by_entry.get(&e.id) else {
            continue;
        };

        let mut cash_delta = 0i64;
        let mut cash_in_this_entry = 0i64;
        let mut has_cash = false;
        let mut has_non_cash = false;

        for l in e_lines {
            if cash_ids.contains(&l.account_id) {
                has_cash = true;
                let d = l.debit - l.credit;
                cash_delta += d;
                if l.debit > 0 {
                    cash_in_this_entry += l.debit;
                }
                if !sd.is_empty() && e.entry_date.as_str() < sd {
                    *wallet_open.entry(l.account_id).or_insert(0) += d;
                } else {
                    *wallet_in.entry(l.account_id).or_insert(0) += l.debit;
                    *wallet_out.entry(l.account_id).or_insert(0) += l.credit;
                }
            } else {
                has_non_cash = true;
            }
        }

        if !has_cash {
            continue;
        }
        if !sd.is_empty() && e.entry_date.as_str() < sd {
            opening_cash_balance += cash_delta;
            continue;
        }

        if !has_non_cash {
            internal_transfers.push(CashFlowTransferRow {
                entry_id: e.id,
                entry_number: e.entry_number.clone(),
                entry_date: e.entry_date.clone(),
                description: e.description.clone(),
                amount: cash_in_this_entry,
            });
            continue;
        }

        net_change_from_entries += cash_delta;

        // By double-entry identity: sum(non_cash credit - debit) == sum(cash debit - credit) == cash_delta
        for l in e_lines {
            if cash_ids.contains(&l.account_id) {
                continue;
            }
            let Some(acc) = acc_map.get(&l.account_id) else {
                continue;
            };
            let impact = l.credit - l.debit;
            if impact == 0 {
                continue;
            }
            let bucket = match cash_flow_activity(acc) {
                "investing" => &mut inv_map,
                "financing" => &mut fin_map,
                _ => &mut op_map,
            };
            let row = bucket.entry(acc.code.clone()).or_insert_with(|| CashFlowAccountRow {
                account_id: acc.id,
                code: acc.code.clone(),
                name: acc.name.clone(),
                account_type: acc.account_type.clone(),
                inflow: 0,
                outflow: 0,
                net: 0,
            });
            if impact > 0 {
                row.inflow += impact;
            } else {
                row.outflow += -impact;
            }
            row.net += impact;
        }
    }

    let finalize_bucket = |map: BTreeMap<String, CashFlowAccountRow>| -> (Vec<CashFlowAccountRow>, i64, i64, i64) {
        let rows: Vec<CashFlowAccountRow> = map.into_values().collect();
        let inflow: i64 = rows.iter().map(|r| r.inflow).sum();
        let outflow: i64 = rows.iter().map(|r| r.outflow).sum();
        let net: i64 = rows.iter().map(|r| r.net).sum();
        (rows, inflow, outflow, net)
    };

    let (operating, operating_inflow, operating_outflow, net_operating) = finalize_bucket(op_map);
    let (investing, investing_inflow, investing_outflow, net_investing) = finalize_bucket(inv_map);
    let (financing, financing_inflow, financing_outflow, net_financing) = finalize_bucket(fin_map);

    let wallets: Vec<CashFlowWalletRow> = cash_accounts
        .into_iter()
        .map(|a| {
            let open = wallet_open.get(&a.id).copied().unwrap_or(0);
            let inflow = wallet_in.get(&a.id).copied().unwrap_or(0);
            let outflow = wallet_out.get(&a.id).copied().unwrap_or(0);
            CashFlowWalletRow {
                account_id: a.id,
                code: a.code.clone(),
                name: a.name.clone(),
                opening_balance: open,
                period_inflow: inflow,
                period_outflow: outflow,
                closing_balance: open + inflow - outflow,
            }
        })
        .collect();

    let closing_cash_balance: i64 = wallets.iter().map(|w| w.closing_balance).sum();
    let net_change = net_operating + net_investing + net_financing;
    let is_reconciled = opening_cash_balance + net_change == closing_cash_balance
        && net_change == net_change_from_entries;

    CashFlowStatementReport {
        start_date: sd.to_string(),
        end_date: ed.to_string(),
        opening_cash_balance,
        operating,
        operating_inflow,
        operating_outflow,
        net_operating,
        investing,
        investing_inflow,
        investing_outflow,
        net_investing,
        financing,
        financing_inflow,
        financing_outflow,
        net_financing,
        net_change,
        closing_cash_balance,
        is_reconciled,
        internal_transfers,
        wallets,
    }
}

pub async fn get_cash_flow_statement(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id_opt: Option<i32>,
    start_date: String,
    end_date: String,
) -> Result<CashFlowStatementReport> {
    let (accounts, entries, lines) =
        load_posted_entries_and_lines(db, tenant_id, router_id_opt, None, Some(&end_date)).await?;
    Ok(compute_cash_flow_statement(
        &accounts,
        &entries,
        &lines,
        Some(&start_date),
        Some(&end_date),
    ))
}

#[derive(Debug, Serialize)]
pub struct FinancialKpisDto {
    pub total_revenue: i64,
    pub prev_revenue: i64,
    pub revenue_change_pct: Option<f64>,
    pub total_expense: i64,
    pub prev_expense: i64,
    pub expense_change_pct: Option<f64>,
    pub net_profit: i64,
    pub prev_net_profit: i64,
    pub profit_change_pct: Option<f64>,
    pub profit_margin_pct: Option<f64>,
    pub expense_ratio_pct: Option<f64>,
    pub total_cash_balance: i64,
    pub total_receivables: i64,
    pub prepaid_balance: i64,
    pub scheduled_monthly_recurring: i64,
}

#[derive(Debug, Serialize)]
pub struct MonthlyTrendPoint {
    pub period_key: String,
    pub label: String,
    pub revenue: i64,
    pub expense: i64,
    pub net_profit: i64,
    pub cash_inflow: i64,
    pub cash_outflow: i64,
}

#[derive(Debug, Serialize)]
pub struct CategoryBreakdownRow {
    pub account_id: i32,
    pub code: String,
    pub name: String,
    pub amount: i64,
    pub share_pct: f64,
}

#[derive(Debug, Serialize)]
pub struct CashHealthDto {
    pub period_inflow: i64,
    pub period_outflow: i64,
    pub net_cash_flow: i64,
    pub operating_cash_flow: i64,
    pub avg_monthly_expense: i64,
    pub runway_months: Option<f64>,
    pub status: String, // "sehat" | "waspada" | "kritis"
}

#[derive(Debug, Serialize)]
pub struct FinancialStatisticsReport {
    pub start_date: String,
    pub end_date: String,
    pub prev_start_date: String,
    pub prev_end_date: String,
    pub months_count: i32,
    pub kpis: FinancialKpisDto,
    pub monthly_trend: Vec<MonthlyTrendPoint>,
    pub revenue_breakdown: Vec<CategoryBreakdownRow>,
    pub expense_breakdown: Vec<CategoryBreakdownRow>,
    pub cash_wallets: Vec<AccountBalanceRow>,
    pub cash_health: CashHealthDto,
    pub recurring_status: crate::services::recurring_service::RecurringExpenseSummaryDto,
}

fn round1(v: f64) -> f64 {
    (v * 10.0).round() / 10.0
}

fn pct_change(current: i64, previous: i64) -> Option<f64> {
    if previous == 0 {
        return None;
    }
    Some(round1(((current - previous) as f64 / (previous.abs() as f64)) * 100.0))
}

fn short_month_label(period_key: &str) -> String {
    let names = [
        "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des",
    ];
    if period_key.len() == 7 {
        if let (Ok(y), Ok(m)) = (period_key[..4].parse::<i32>(), period_key[5..7].parse::<usize>()) {
            if (1..=12).contains(&m) {
                return format!("{} {:02}", names[m - 1], y.rem_euclid(100));
            }
        }
    }
    period_key.to_string()
}

fn previous_date_range(start_date: &str, end_date: &str) -> (String, String) {
    let Ok(sd) = NaiveDate::parse_from_str(start_date, "%Y-%m-%d") else {
        return (start_date.to_string(), end_date.to_string());
    };
    let Ok(ed) = NaiveDate::parse_from_str(end_date, "%Y-%m-%d") else {
        return (start_date.to_string(), end_date.to_string());
    };
    let days = (ed - sd).num_days().max(0) + 1;
    let prev_end = sd - chrono::Duration::days(1);
    let prev_start = prev_end - chrono::Duration::days(days - 1);
    (
        prev_start.format("%Y-%m-%d").to_string(),
        prev_end.format("%Y-%m-%d").to_string(),
    )
}

pub fn compute_financial_statistics(
    accounts: &[finance_accounts::Model],
    entries: &[journal_entries::Model],
    lines: &[journal_lines::Model],
    start_date: &str,
    end_date: &str,
    months_count: i32,
    recurring_status: crate::services::recurring_service::RecurringExpenseSummaryDto,
) -> FinancialStatisticsReport {
    let months = months_count.clamp(3, 24);
    let (prev_start_date, prev_end_date) = previous_date_range(start_date, end_date);

    let acc_map: HashMap<i32, &finance_accounts::Model> =
        accounts.iter().map(|a| (a.id, a)).collect();
    let cash_ids: std::collections::HashSet<i32> = accounts
        .iter()
        .filter(|a| !a.is_header && a.is_cash_bank)
        .map(|a| a.id)
        .collect();
    let entry_map: HashMap<i32, &journal_entries::Model> =
        entries.iter().map(|e| (e.id, e)).collect();

    let mut cur_lines: Vec<(i32, i64, i64)> = Vec::new();
    let mut prev_lines: Vec<(i32, i64, i64)> = Vec::new();
    let mut as_of_lines: Vec<(i32, i64, i64)> = Vec::new();

    // Per-month accumulators (rev, exp, cash_in, cash_out)
    let mut month_acc: HashMap<String, (i64, i64, i64, i64)> = HashMap::new();

    for l in lines {
        let Some(e) = entry_map.get(&l.journal_entry_id) else {
            continue;
        };
        let dt = e.entry_date.as_str();
        let is_closing = e.source_type == "closing_entry";
        if dt <= end_date {
            as_of_lines.push((l.account_id, l.debit, l.credit));
        }
        if is_closing {
            continue;
        }
        if dt >= start_date && dt <= end_date {
            cur_lines.push((l.account_id, l.debit, l.credit));
        }
        if dt >= prev_start_date.as_str() && dt <= prev_end_date.as_str() {
            prev_lines.push((l.account_id, l.debit, l.credit));
        }
        if let Some(acc) = acc_map.get(&l.account_id) {
            if !acc.is_header {
                let slot = month_acc.entry(e.period_key.clone()).or_insert((0, 0, 0, 0));
                if acc.account_type == "revenue" {
                    slot.0 += l.credit - l.debit;
                } else if acc.account_type == "expense" {
                    slot.1 += l.debit - l.credit;
                }
                if cash_ids.contains(&l.account_id) {
                    slot.2 += l.debit;
                    slot.3 += l.credit;
                }
            }
        }
    }

    let cur_balances = aggregate_account_balances(accounts, &cur_lines);
    let prev_balances = aggregate_account_balances(accounts, &prev_lines);
    let as_of_balances = aggregate_account_balances(accounts, &as_of_lines);

    let total_revenue: i64 = cur_balances
        .iter()
        .filter(|r| r.account_type == "revenue")
        .map(|r| r.balance)
        .sum();
    let total_expense: i64 = cur_balances
        .iter()
        .filter(|r| r.account_type == "expense")
        .map(|r| r.balance)
        .sum();
    let net_profit = total_revenue - total_expense;

    let prev_revenue: i64 = prev_balances
        .iter()
        .filter(|r| r.account_type == "revenue")
        .map(|r| r.balance)
        .sum();
    let prev_expense: i64 = prev_balances
        .iter()
        .filter(|r| r.account_type == "expense")
        .map(|r| r.balance)
        .sum();
    let prev_net_profit = prev_revenue - prev_expense;

    let profit_margin_pct = if total_revenue > 0 {
        Some(round1((net_profit as f64 / total_revenue as f64) * 100.0))
    } else {
        None
    };
    let expense_ratio_pct = if total_revenue > 0 {
        Some(round1((total_expense as f64 / total_revenue as f64) * 100.0))
    } else {
        None
    };

    let cash_wallets: Vec<AccountBalanceRow> = as_of_balances
        .iter()
        .filter(|r| r.is_cash_bank)
        .map(|r| AccountBalanceRow {
            account_id: r.account_id,
            code: r.code.clone(),
            name: r.name.clone(),
            account_type: r.account_type.clone(),
            normal_balance: r.normal_balance.clone(),
            is_cash_bank: r.is_cash_bank,
            debit_total: r.debit_total,
            credit_total: r.credit_total,
            balance: r.balance,
        })
        .collect();
    let total_cash_balance: i64 = cash_wallets.iter().map(|w| w.balance).sum();
    let total_receivables: i64 = as_of_balances
        .iter()
        .filter(|r| r.account_type == "asset" && r.code.starts_with("12"))
        .map(|r| r.balance)
        .sum();
    let prepaid_balance: i64 = as_of_balances
        .iter()
        .filter(|r| r.code == CODE_PREPAID_EXPENSE)
        .map(|r| r.balance)
        .sum();

    // Revenue & Expense breakdown
    let positive_rev_sum: i64 = cur_balances
        .iter()
        .filter(|r| r.account_type == "revenue" && r.balance > 0)
        .map(|r| r.balance)
        .sum();
    let mut revenue_breakdown: Vec<CategoryBreakdownRow> = cur_balances
        .iter()
        .filter(|r| r.account_type == "revenue" && r.balance != 0)
        .map(|r| CategoryBreakdownRow {
            account_id: r.account_id,
            code: r.code.clone(),
            name: r.name.clone(),
            amount: r.balance,
            share_pct: if positive_rev_sum > 0 {
                round1((r.balance as f64 / positive_rev_sum as f64) * 100.0)
            } else {
                0.0
            },
        })
        .collect();
    revenue_breakdown.sort_by(|a, b| b.amount.abs().cmp(&a.amount.abs()));

    let mut expense_breakdown: Vec<CategoryBreakdownRow> = cur_balances
        .iter()
        .filter(|r| r.account_type == "expense" && r.balance != 0)
        .map(|r| CategoryBreakdownRow {
            account_id: r.account_id,
            code: r.code.clone(),
            name: r.name.clone(),
            amount: r.balance,
            share_pct: if total_expense > 0 {
                round1((r.balance as f64 / total_expense as f64) * 100.0)
            } else {
                0.0
            },
        })
        .collect();
    expense_breakdown.sort_by(|a, b| b.amount.cmp(&a.amount));

    // Monthly trend ending at end_date's YYYY-MM
    let end_pk = if end_date.len() >= 7 {
        &end_date[..7]
    } else {
        "2026-12"
    };
    let mut monthly_trend = Vec::with_capacity(months as usize);
    let mut expense_months_sum = 0i64;
    let mut expense_months_cnt = 0i64;
    for offset in (0..months).rev() {
        let pk = crate::services::recurring_service::add_months_period_key(end_pk, -offset)
            .unwrap_or_else(|_| end_pk.to_string());
        let (rev, exp, cin, cout) = month_acc.get(&pk).copied().unwrap_or((0, 0, 0, 0));
        if exp > 0 {
            expense_months_sum += exp;
            expense_months_cnt += 1;
        }
        monthly_trend.push(MonthlyTrendPoint {
            label: short_month_label(&pk),
            period_key: pk,
            revenue: rev,
            expense: exp,
            net_profit: rev - exp,
            cash_inflow: cin,
            cash_outflow: cout,
        });
    }

    let cf = compute_cash_flow_statement(accounts, entries, lines, Some(start_date), Some(end_date));
    let mut period_inflow = 0i64;
    let mut period_outflow = 0i64;
    for (aid, deb, cred) in &cur_lines {
        if cash_ids.contains(aid) {
            period_inflow += deb;
            period_outflow += cred;
        }
    }
    let avg_monthly_expense = if expense_months_cnt > 0 {
        expense_months_sum / expense_months_cnt
    } else {
        total_expense.max(0)
    };
    let runway_months = if avg_monthly_expense > 0 && total_cash_balance >= 0 {
        Some(round1(total_cash_balance as f64 / avg_monthly_expense as f64))
    } else {
        None
    };
    let health_status = if total_cash_balance < 0
        || (runway_months.is_some_and(|m| m < 1.0) && cf.net_operating < 0)
    {
        "kritis"
    } else if cf.net_operating < 0 || runway_months.is_some_and(|m| m < 2.0) {
        "waspada"
    } else {
        "sehat"
    }
    .to_string();

    let scheduled_monthly_recurring = recurring_status.scheduled_monthly_total;

    FinancialStatisticsReport {
        start_date: start_date.to_string(),
        end_date: end_date.to_string(),
        prev_start_date,
        prev_end_date,
        months_count: months,
        kpis: FinancialKpisDto {
            total_revenue,
            prev_revenue,
            revenue_change_pct: pct_change(total_revenue, prev_revenue),
            total_expense,
            prev_expense,
            expense_change_pct: pct_change(total_expense, prev_expense),
            net_profit,
            prev_net_profit,
            profit_change_pct: pct_change(net_profit, prev_net_profit),
            profit_margin_pct,
            expense_ratio_pct,
            total_cash_balance,
            total_receivables,
            prepaid_balance,
            scheduled_monthly_recurring,
        },
        monthly_trend,
        revenue_breakdown,
        expense_breakdown,
        cash_wallets,
        cash_health: CashHealthDto {
            period_inflow,
            period_outflow,
            net_cash_flow: cf.net_change,
            operating_cash_flow: cf.net_operating,
            avg_monthly_expense,
            runway_months,
            status: health_status,
        },
        recurring_status,
    }
}

pub async fn get_financial_statistics(
    db: &DatabaseConnection,
    tenant_id: i32,
    router_id_opt: Option<i32>,
    start_date: String,
    end_date: String,
    months_count: i32,
) -> Result<FinancialStatisticsReport> {
    let (accounts, entries, lines) =
        load_posted_entries_and_lines(db, tenant_id, router_id_opt, None, Some(&end_date)).await?;
    let end_pk = if end_date.len() >= 7 {
        end_date[..7].to_string()
    } else {
        today_wib().format("%Y-%m").to_string()
    };
    let rec_ov = crate::services::recurring_service::get_recurring_overview(
        db,
        tenant_id,
        &end_pk,
        router_id_opt,
    )
    .await?;
    Ok(compute_financial_statistics(
        &accounts,
        &entries,
        &lines,
        &start_date,
        &end_date,
        months_count,
        rec_ov.summary,
    ))
}

pub fn spawn_auto_invoice_loop(db: DatabaseConnection) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(3600));
        interval.tick().await;
        loop {
            interval.tick().await;
            let Ok(all_settings) = ppp_isolir_settings::Entity::find()
                .filter(ppp_isolir_settings::Column::Enabled.eq(true))
                .all(&db)
                .await
            else {
                continue;
            };
            for st in all_settings {
                if let Ok(Some(r)) = routers::Entity::find_by_id(st.router_id).one(&db).await {
                    if let Ok(Some(t)) = tenants::Entity::find_by_id(r.tenant_id).one(&db).await {
                        if t.status == "suspended" && t.id != 1 {
                            continue;
                        }
                    }
                }
                let _ = generate_invoices_for_router(&db, st.router_id, None, None, "auto-billing").await;
                let _ = refresh_overdue_invoices(&db, st.router_id).await;
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_balanced_double_entry_lines() {
        let ok_lines = vec![
            JournalLineInput { account_id: 1, debit: 150_000, credit: 0, memo: "Kas".into() },
            JournalLineInput { account_id: 10, debit: 0, credit: 150_000, memo: "Rev".into() },
        ];
        assert_eq!(validate_balanced_lines(&ok_lines).unwrap(), 150_000);

        let unbalanced = vec![
            JournalLineInput { account_id: 1, debit: 150_000, credit: 0, memo: "".into() },
            JournalLineInput { account_id: 10, debit: 0, credit: 100_000, memo: "".into() },
        ];
        assert!(validate_balanced_lines(&unbalanced).is_err());

        let single = vec![
            JournalLineInput { account_id: 1, debit: 100, credit: 0, memo: "".into() },
        ];
        assert!(validate_balanced_lines(&single).is_err());
    }

    #[test]
    fn aggregates_balance_sheet_identity_assets_equal_liabilities_plus_equity_plus_net_profit() {
        let now = Utc::now().fixed_offset();
        let acc = |id, code: &str, ty: &str, nb: &str| finance_accounts::Model {
            id,
            tenant_id: 1,
            parent_id: None,
            level: 3,
            code: code.into(),
            name: code.into(),
            account_type: ty.into(),
            normal_balance: nb.into(),
            is_header: false,
            is_cash_bank: id == 1,
            is_system: true,
            active: true,
            created_at: now,
        };
        let accounts = vec![
            acc(1, "1101", "asset", "debit"),
            acc(2, "1201", "asset", "debit"),
            acc(3, "3101", "equity", "credit"),
            acc(4, "4101", "revenue", "credit"),
            acc(5, "5101", "expense", "debit"),
        ];
        let lines = vec![
            // Modal 1.000.000
            (1, 1_000_000, 0),
            (3, 0, 1_000_000),
            // Invoice PPPoE 200.000
            (2, 200_000, 0),
            (4, 0, 200_000),
            // Bayar tunai 150.000
            (1, 150_000, 0),
            (2, 0, 150_000),
            // Bayar bandwidth 80.000
            (5, 80_000, 0),
            (1, 0, 80_000),
        ];

        let rows = aggregate_account_balances(&accounts, &lines);
        let assets: i64 = rows.iter().filter(|r| r.account_type == "asset").map(|r| r.balance).sum();
        let equity: i64 = rows.iter().filter(|r| r.account_type == "equity").map(|r| r.balance).sum();
        let rev: i64 = rows.iter().filter(|r| r.account_type == "revenue").map(|r| r.balance).sum();
        let exp: i64 = rows.iter().filter(|r| r.account_type == "expense").map(|r| r.balance).sum();

        assert_eq!(assets, 1_120_000); // Cash 1,070,000 + AR 50,000
        assert_eq!(rev - exp, 120_000);
        assert_eq!(assets, equity + (rev - exp));
    }

    #[test]
    fn resolves_package_price_and_customer_override_correctly() {
        let mut prices = HashMap::new();
        prices.insert("5mb".to_string(), 100_000);
        prices.insert("10mb".to_string(), 150_000);

        // Uses package price when customer has no custom price (case-insensitive & trimmed)
        assert_eq!(
            resolve_customer_monthly_tariff(None, "5Mb ", None, false, &prices, None),
            (Some(100_000), Some(100_000), None)
        );
        // Uses original package price when customer is isolated
        assert_eq!(
            resolve_customer_monthly_tariff(None, "ISOLIR", Some("5Mb"), true, &prices, None),
            (Some(100_000), Some(100_000), None)
        );
        // Custom override takes precedence over package price
        assert_eq!(
            resolve_customer_monthly_tariff(Some(85_000), "10Mb", None, false, &prices, None),
            (Some(85_000), Some(150_000), Some(85_000))
        );
    }

    #[test]
    fn validates_payment_with_discount_journal_balance() {
        let lines = vec![
            JournalLineInput { account_id: 1, debit: 80_000, credit: 0, memo: "Kas".into() },
            JournalLineInput { account_id: 12, debit: 20_000, credit: 0, memo: "Diskon".into() },
            JournalLineInput { account_id: 5, debit: 0, credit: 100_000, memo: "Piutang".into() },
        ];
        assert_eq!(validate_balanced_lines(&lines).unwrap(), 100_000);
    }

    #[test]
    fn balances_overpayment_to_deposit_and_next_month_auto_deduction() {
        let now = Utc::now().fixed_offset();
        let acc = |id, code: &str, ty: &str, nb: &str| finance_accounts::Model {
            id,
            tenant_id: 1,
            parent_id: None,
            level: 3,
            code: code.into(),
            name: code.into(),
            account_type: ty.into(),
            normal_balance: nb.into(),
            is_header: false,
            is_cash_bank: id == 1,
            is_system: true,
            active: true,
            created_at: now,
        };
        let accounts = vec![
            acc(1, "1101", "asset", "debit"),
            acc(2, "1201", "asset", "debit"),
            acc(3, "2101", "liability", "credit"),
            acc(4, "4101", "revenue", "credit"),
        ];
        // Month 1: Invoice 100k, customer pays 150k cash (100k settles AR + 50k excess -> 2101 deposit)
        // Month 2: Invoice 100k, auto-deducts 50k from 2101 deposit -> 50k AR remains
        let m1_overpay = vec![
            JournalLineInput { account_id: 1, debit: 150_000, credit: 0, memo: "Kas".into() },
            JournalLineInput { account_id: 2, debit: 0, credit: 100_000, memo: "Piutang".into() },
            JournalLineInput { account_id: 3, debit: 0, credit: 50_000, memo: "Deposit".into() },
        ];
        assert_eq!(validate_balanced_lines(&m1_overpay).unwrap(), 150_000);

        let lines = vec![
            (2, 100_000, 0),
            (4, 0, 100_000),
            (1, 150_000, 0),
            (2, 0, 100_000),
            (3, 0, 50_000),
            (2, 100_000, 0),
            (4, 0, 100_000),
            (3, 50_000, 0),
            (2, 0, 50_000),
        ];
        let rows = aggregate_account_balances(&accounts, &lines);
        let cash = rows.iter().find(|r| r.code == "1101").unwrap().balance;
        let ar = rows.iter().find(|r| r.code == "1201").unwrap().balance;
        let deposit = rows.iter().find(|r| r.code == "2101").unwrap().balance;
        let rev = rows.iter().find(|r| r.code == "4101").unwrap().balance;
        assert_eq!(cash, 150_000);
        assert_eq!(ar, 50_000);
        assert_eq!(deposit, 0);
        assert_eq!(rev, 200_000);
        assert_eq!(cash + ar, deposit + rev);
    }

    #[test]
    fn validates_pre_billing_invoice_discount_journal_balance() {
        let lines = vec![
            JournalLineInput { account_id: 2, debit: 80_000, credit: 0, memo: "Piutang bersih".into() },
            JournalLineInput { account_id: 5, debit: 20_000, credit: 0, memo: "Diskon pra-tagihan".into() },
            JournalLineInput { account_id: 4, debit: 0, credit: 100_000, memo: "Pendapatan kotor".into() },
        ];
        assert_eq!(validate_balanced_lines(&lines).unwrap(), 100_000);
    }

    fn mk_acc(id: i32, code: &str, ty: &str, nb: &str, is_cash: bool) -> finance_accounts::Model {
        finance_accounts::Model {
            id,
            tenant_id: 1,
            parent_id: None,
            level: 3,
            code: code.into(),
            name: format!("Akun {code}"),
            account_type: ty.into(),
            normal_balance: nb.into(),
            is_header: false,
            is_cash_bank: is_cash,
            is_system: true,
            active: true,
            created_at: Utc::now().fixed_offset(),
        }
    }

    fn mk_entry(id: i32, date: &str, source: &str) -> journal_entries::Model {
        journal_entries::Model {
            id,
            tenant_id: 1,
            entry_number: format!("JRN-{id:04}"),
            router_id: None,
            entry_date: date.into(),
            period_key: date[..7].into(),
            description: format!("Transaksi {id}"),
            source_type: source.into(),
            source_id: None,
            transaction_type_code: None,
            status: "posted".into(),
            reversed_entry_id: None,
            attachment_filename: None,
            created_by: "admin".into(),
            voided_by: None,
            void_reason: None,
            voided_at: None,
            created_at: Utc::now().fixed_offset(),
        }
    }

    fn mk_line(id: i32, entry_id: i32, account_id: i32, debit: i64, credit: i64) -> journal_lines::Model {
        journal_lines::Model {
            id,
            journal_entry_id: entry_id,
            account_id,
            debit,
            credit,
            memo: String::new(),
        }
    }

    #[test]
    fn computes_ledger_opening_running_and_closing_balances() {
        let cash = mk_acc(1, "1101", "asset", "debit", true);
        let rev = mk_acc(4, "4101", "revenue", "credit", false);
        let entries = vec![
            mk_entry(1, "2026-11-25", "manual_income"),
            mk_entry(2, "2026-12-05", "manual_income"),
            mk_entry(3, "2026-12-10", "manual_expense"),
            mk_entry(4, "2027-01-02", "manual_income"),
        ];
        let lines = vec![
            mk_line(1, 1, 1, 500_000, 0),
            mk_line(2, 1, 4, 0, 500_000),
            mk_line(3, 2, 1, 300_000, 0),
            mk_line(4, 2, 4, 0, 300_000),
            mk_line(5, 3, 1, 0, 120_000),
            mk_line(6, 3, 5, 120_000, 0),
            mk_line(7, 4, 1, 900_000, 0),
            mk_line(8, 4, 4, 0, 900_000),
        ];

        let cash_ledger = compute_general_ledger_report(&cash, &entries, &lines, Some("2026-12-01"), Some("2026-12-31"));
        assert_eq!(cash_ledger.opening_balance, 500_000);
        assert_eq!(cash_ledger.total_debit, 300_000);
        assert_eq!(cash_ledger.total_credit, 120_000);
        assert_eq!(cash_ledger.rows.len(), 2);
        assert_eq!(cash_ledger.rows[0].running_balance, 800_000);
        assert_eq!(cash_ledger.rows[1].running_balance, 680_000);
        assert_eq!(cash_ledger.closing_balance, 680_000);

        let rev_ledger = compute_general_ledger_report(&rev, &entries, &lines, Some("2026-12-01"), Some("2026-12-31"));
        assert_eq!(rev_ledger.opening_balance, 500_000);
        assert_eq!(rev_ledger.closing_balance, 800_000);
    }

    #[test]
    fn computes_balanced_trial_balance_and_reconciled_cash_flow_statement() {
        let accounts = vec![
            mk_acc(1, "1101", "asset", "debit", true),
            mk_acc(2, "1103", "asset", "debit", true),
            mk_acc(3, "1201", "asset", "debit", false),
            mk_acc(4, "1301", "asset", "debit", false), // Peralatan (investing)
            mk_acc(5, "2101", "liability", "credit", false), // Deposit (operating)
            mk_acc(6, "3101", "equity", "credit", false), // Modal (financing)
            mk_acc(7, "4101", "revenue", "credit", false),
            mk_acc(8, "4104", "revenue", "credit", false), // Diskon (contra-revenue)
            mk_acc(9, "5101", "expense", "debit", false),
        ];
        let entries = vec![
            // Prior month modal: Dr Kas 1,000,000 / Cr Modal 1,000,000
            mk_entry(1, "2026-11-15", "manual_income"),
            // Invoice: Dr Piutang 200,000 / Cr Rev 200,000
            mk_entry(2, "2026-12-01", "ppp_invoice"),
            // Compound payment w/ discount & overpayment deposit:
            // Dr Kas 150,000, Dr Diskon 20,000 / Cr Piutang 120,000, Cr Deposit 50,000
            mk_entry(3, "2026-12-05", "ppp_payment"),
            // Expense: Dr Bandwidth 80,000 / Cr Kas 80,000
            mk_entry(4, "2026-12-08", "manual_expense"),
            // Investing equipment purchase: Dr Peralatan 250,000 / Cr Bank 250,000
            mk_entry(5, "2026-12-10", "manual_expense"),
            // Internal cash transfer: Dr Bank 400,000 / Cr Kas 400,000
            mk_entry(6, "2026-12-09", "cash_transfer"),
            // Financing capital injection: Dr Bank 300,000 / Cr Modal 300,000
            mk_entry(7, "2026-12-12", "manual_income"),
        ];
        let lines = vec![
            mk_line(1, 1, 1, 1_000_000, 0),
            mk_line(2, 1, 6, 0, 1_000_000),
            mk_line(3, 2, 3, 200_000, 0),
            mk_line(4, 2, 7, 0, 200_000),
            mk_line(5, 3, 1, 150_000, 0),
            mk_line(6, 3, 8, 20_000, 0),
            mk_line(7, 3, 3, 0, 120_000),
            mk_line(8, 3, 5, 0, 50_000),
            mk_line(9, 4, 9, 80_000, 0),
            mk_line(10, 4, 1, 0, 80_000),
            mk_line(11, 5, 4, 250_000, 0),
            mk_line(12, 5, 2, 0, 250_000),
            mk_line(13, 6, 2, 400_000, 0),
            mk_line(14, 6, 1, 0, 400_000),
            mk_line(15, 7, 2, 300_000, 0),
            mk_line(16, 7, 6, 0, 300_000),
        ];

        let tb = compute_trial_balance_report(&accounts, &entries, &lines, Some("2026-12-01"), Some("2026-12-31"));
        assert!(tb.is_balanced);
        assert_eq!(tb.total_opening_debit, 1_000_000);
        assert_eq!(tb.total_opening_credit, 1_000_000);
        assert_eq!(tb.total_mutation_debit, tb.total_mutation_credit);
        assert_eq!(tb.total_ending_debit, tb.total_ending_credit);

        let cf = compute_cash_flow_statement(&accounts, &entries, &lines, Some("2026-12-01"), Some("2026-12-31"));
        assert!(cf.is_reconciled);
        assert_eq!(cf.opening_cash_balance, 1_000_000);
        assert_eq!(cf.net_operating, 70_000); // +120k AR - 20k disc + 50k deposit - 80k exp
        assert_eq!(cf.net_investing, -250_000);
        assert_eq!(cf.net_financing, 300_000);
        assert_eq!(cf.net_change, 120_000);
        assert_eq!(cf.closing_cash_balance, 1_120_000); // Kas 670k + Bank 450k
        assert_eq!(cf.internal_transfers.len(), 1);
        assert_eq!(cf.internal_transfers[0].amount, 400_000);
    }

    #[test]
    fn computes_financial_statistics_margin_trend_and_breakdown() {
        let accounts = vec![
            mk_acc(1, "1101", "asset", "debit", true),
            mk_acc(2, "1105", "asset", "debit", false),
            mk_acc(3, "1201", "asset", "debit", false),
            mk_acc(4, "4101", "revenue", "credit", false),
            mk_acc(5, "4102", "revenue", "credit", false),
            mk_acc(6, "5101", "expense", "debit", false),
            mk_acc(7, "5102", "expense", "debit", false),
        ];
        let entries = vec![
            // Prev month (Nov 2026): Rev 1,000,000, Exp 400,000, Net 600,000
            mk_entry(1, "2026-11-10", "manual_income"),
            mk_entry(2, "2026-11-15", "manual_expense"),
            // Current month (Dec 2026): Rev 1,500,000 (1,000k PPPoE + 500k Hotspot), Exp 500,000 (300k + 200k), Net 1,000,000
            mk_entry(3, "2026-12-05", "ppp_payment"),
            mk_entry(4, "2026-12-06", "hotspot_sale"),
            mk_entry(5, "2026-12-10", "manual_expense"),
            mk_entry(6, "2026-12-12", "manual_expense"),
            // Receivable 250,000 & Prepaid 600,000
            mk_entry(7, "2026-12-15", "ppp_invoice"),
            mk_entry(8, "2026-12-18", "prepaid_initial"),
        ];
        let lines = vec![
            mk_line(1, 1, 1, 1_000_000, 0),
            mk_line(2, 1, 4, 0, 1_000_000),
            mk_line(3, 2, 6, 400_000, 0),
            mk_line(4, 2, 1, 0, 400_000),
            mk_line(5, 3, 1, 1_000_000, 0),
            mk_line(6, 3, 4, 0, 1_000_000),
            mk_line(7, 4, 1, 500_000, 0),
            mk_line(8, 4, 5, 0, 500_000),
            mk_line(9, 5, 6, 300_000, 0),
            mk_line(10, 5, 1, 0, 300_000),
            mk_line(11, 6, 7, 200_000, 0),
            mk_line(12, 6, 1, 0, 200_000),
            mk_line(13, 7, 3, 250_000, 0),
            mk_line(14, 7, 4, 0, 250_000),
            mk_line(15, 8, 2, 600_000, 0),
            mk_line(16, 8, 1, 0, 600_000),
        ];

        let rec_summary = crate::services::recurring_service::RecurringExpenseSummaryDto {
            period_key: "2026-12".into(),
            total_templates: 2,
            active_templates: 2,
            due_count: 2,
            posted_count: 1,
            pending_count: 1,
            skipped_count: 0,
            scheduled_monthly_total: 500_000,
            posted_total: 300_000,
            pending_total: 200_000,
        };

        let stats = compute_financial_statistics(
            &accounts,
            &entries,
            &lines,
            "2026-12-01",
            "2026-12-31",
            6,
            rec_summary,
        );

        assert_eq!(stats.kpis.total_revenue, 1_750_000);
        assert_eq!(stats.kpis.total_expense, 500_000);
        assert_eq!(stats.kpis.net_profit, 1_250_000);
        assert_eq!(stats.kpis.prev_revenue, 1_000_000);
        assert_eq!(stats.kpis.revenue_change_pct, Some(75.0));
        assert_eq!(stats.kpis.expense_change_pct, Some(25.0));
        assert_eq!(stats.kpis.profit_margin_pct, Some(71.4));
        assert_eq!(stats.kpis.expense_ratio_pct, Some(28.6));
        assert_eq!(stats.kpis.total_cash_balance, 1_000_000);
        assert_eq!(stats.kpis.total_receivables, 250_000);
        assert_eq!(stats.kpis.prepaid_balance, 600_000);
        assert_eq!(stats.kpis.scheduled_monthly_recurring, 500_000);
        assert_eq!(stats.monthly_trend.len(), 6);
        assert_eq!(stats.monthly_trend.last().unwrap().period_key, "2026-12");
        assert_eq!(stats.expense_breakdown.len(), 2);
        assert_eq!(stats.expense_breakdown[0].share_pct, 60.0);
        assert_eq!(stats.expense_breakdown[1].share_pct, 40.0);
        // 1105 prepaid payment classified as operating cash flow!
        assert_eq!(stats.cash_health.operating_cash_flow, 400_000);
    }

    #[tokio::test]
    async fn closes_period_to_retained_earnings_and_resets_nominal_trial_balance_openings() {
        use migration::{Migrator, MigratorTrait};
        use sea_orm::Database;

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

        let salary_acc = finance_accounts::Entity::find()
            .filter(finance_accounts::Column::TenantId.eq(1))
            .filter(finance_accounts::Column::Code.eq(CODE_EXP_SALARY))
            .one(&db)
            .await
            .unwrap()
            .unwrap();
        let payable_acc = finance_accounts::Entity::find()
            .filter(finance_accounts::Column::TenantId.eq(1))
            .filter(finance_accounts::Column::Code.eq(CODE_SALARY_PAYABLE))
            .one(&db)
            .await
            .unwrap()
            .unwrap();

        // Post Dec 2026 payroll accrual: Dr 5104 800k / Cr 2103 800k
        let txn = db.begin().await.unwrap();
        post_journal_in_txn(
            &txn,
            PostJournalRequest {
                tenant_id: 1,
                router_id: None,
                entry_date: "2026-12-31".into(),
                description: "Akrual gaji Des 2026".into(),
                source_type: "payroll_accrual".into(),
                source_id: None,
                transaction_type_code: Some("GAJI".into()),
                attachment_filename: None,
                created_by: "admin".into(),
                lines: vec![
                    JournalLineInput {
                        account_id: salary_acc.id,
                        debit: 800_000,
                        credit: 0,
                        memo: "Beban gaji".into(),
                    },
                    JournalLineInput {
                        account_id: payable_acc.id,
                        debit: 0,
                        credit: 800_000,
                        memo: "Hutang gaji".into(),
                    },
                ],
            },
        )
        .await
        .unwrap();
        txn.commit().await.unwrap();

        // 1) BEFORE closing Dec 2026: Trial Balance Jan 2027 folds 5104 opening into 3201 Laba Ditahan!
        let tb_before = get_trial_balance(&db, 1, None, "2027-01-01".into(), "2027-01-02".into())
            .await
            .unwrap();
        assert!(tb_before.is_balanced);
        let row_5104_b = tb_before.rows.iter().find(|r| r.code == CODE_EXP_SALARY).unwrap();
        let row_3201_b = tb_before.rows.iter().find(|r| r.code == CODE_RETAINED_EARNINGS).unwrap();
        let row_2103_b = tb_before.rows.iter().find(|r| r.code == CODE_SALARY_PAYABLE).unwrap();
        assert_eq!((row_5104_b.opening_debit, row_5104_b.opening_credit), (0, 0));
        assert_eq!((row_3201_b.opening_debit, row_3201_b.opening_credit), (800_000, 0));
        assert_eq!((row_2103_b.opening_debit, row_2103_b.opening_credit), (0, 800_000));

        // 2) Close Dec 2026 -> creates balanced closing_entry on 2026-12-31
        let closed = toggle_accounting_period(&db, 1, "2026-12", "admin").await.unwrap();
        assert!(closed.is_closed);
        let cls = journal_entries::Entity::find()
            .filter(journal_entries::Column::TenantId.eq(1))
            .filter(journal_entries::Column::PeriodKey.eq("2026-12"))
            .filter(journal_entries::Column::SourceType.eq("closing_entry"))
            .one(&db)
            .await
            .unwrap()
            .expect("closing entry must be created");
        assert_eq!(cls.entry_date, "2026-12-31");
        let cls_lines = journal_lines::Entity::find()
            .filter(journal_lines::Column::JournalEntryId.eq(cls.id))
            .all(&db)
            .await
            .unwrap();
        assert_eq!(cls_lines.iter().map(|l| l.debit).sum::<i64>(), 800_000);
        assert_eq!(cls_lines.iter().map(|l| l.credit).sum::<i64>(), 800_000);

        // P&L Dec 2026 STILL reports the real Rp 800.000 salary expense!
        let pnl_dec = get_profit_and_loss(&db, 1, None, "2026-12-01".into(), "2026-12-31".into())
            .await
            .unwrap();
        assert_eq!(pnl_dec.total_expense, 800_000);
        assert_eq!(pnl_dec.net_profit, -800_000);

        // Balance Sheet Dec 2026 stays balanced without double-counting 3201!
        let bs_dec = get_balance_sheet(&db, 1, None, "2026-12-31".into()).await.unwrap();
        assert!(bs_dec.is_balanced);
        assert_eq!(bs_dec.total_liabilities, 800_000);
        assert_eq!(bs_dec.total_equity_base, -800_000);
        assert_eq!(bs_dec.current_net_profit, 0);

        // Trial Balance Jan 2027 remains clean & balanced!
        let tb_after = get_trial_balance(&db, 1, None, "2027-01-01".into(), "2027-01-02".into())
            .await
            .unwrap();
        assert!(tb_after.is_balanced);
        let row_5104_a = tb_after.rows.iter().find(|r| r.code == CODE_EXP_SALARY).unwrap();
        let row_3201_a = tb_after.rows.iter().find(|r| r.code == CODE_RETAINED_EARNINGS).unwrap();
        assert_eq!((row_5104_a.opening_debit, row_5104_a.opening_credit), (0, 0));
        assert_eq!((row_3201_a.opening_debit, row_3201_a.opening_credit), (800_000, 0));

        // 3) Reopen Dec 2026 -> removes closing_entry cleanly
        let reopened = toggle_accounting_period(&db, 1, "2026-12", "admin").await.unwrap();
        assert!(!reopened.is_closed);
        assert!(journal_entries::Entity::find()
            .filter(journal_entries::Column::TenantId.eq(1))
            .filter(journal_entries::Column::PeriodKey.eq("2026-12"))
            .filter(journal_entries::Column::SourceType.eq("closing_entry"))
            .one(&db)
            .await
            .unwrap()
            .is_none());
    }
}
