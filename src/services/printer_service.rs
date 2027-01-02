use chrono::Utc;
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, QueryFilter, QueryOrder, Set,
    TransactionTrait,
};
use serde::{Deserialize, Serialize};
use std::net::IpAddr;
use std::time::{Duration, Instant};
use tokio::io::AsyncWriteExt;
use tokio::net::{lookup_host, TcpStream};
use tokio::task::JoinSet;

use crate::models::{customer_payments, journal_entries, ppp_secrets, printers, routers, tenants};

pub const DEFAULT_FOOTER_MESSAGE: &str =
    "Terima kasih atas pembayaran Anda.\nSimpan struk ini sebagai bukti sah.";

pub fn is_tcp_connection(conn_type: &str) -> bool {
    matches!(conn_type, "wifi_tcp" | "lan_tcp")
}

pub fn validate_category_and_type(category: &str, conn_type: &str) -> Result<(String, String)> {
    let cat = category.trim().to_lowercase();
    let ct = conn_type.trim().to_lowercase();
    let ok = match cat.as_str() {
        "wireless" => matches!(ct.as_str(), "wifi_tcp" | "webbluetooth"),
        "wired" => matches!(ct.as_str(), "lan_tcp" | "webusb" | "webserial" | "browser"),
        _ => false,
    };
    if !ok {
        return Err(Error::BadRequest(format!(
            "Pasangan kategori '{cat}' dan tipe koneksi '{ct}' tidak valid. Wireless: wifi_tcp/webbluetooth; Wired: lan_tcp/webusb/webserial/browser."
        )));
    }
    Ok((cat, ct))
}

pub fn validate_paper_size(raw: Option<&str>) -> Result<String> {
    let ps = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("58mm")
        .to_lowercase();
    if !matches!(ps.as_str(), "58mm" | "80mm" | "a5" | "a4") {
        return Err(Error::BadRequest(
            "Ukuran kertas harus '58mm', '80mm', 'a5', atau 'a4'".into(),
        ));
    }
    Ok(ps)
}

pub fn validate_font_size(raw: Option<&str>) -> Result<String> {
    let fs = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("normal")
        .to_lowercase();
    if !matches!(fs.as_str(), "small" | "normal" | "large") {
        return Err(Error::BadRequest(
            "Ukuran font harus 'small', 'normal', atau 'large'".into(),
        ));
    }
    Ok(fs)
}

pub fn validate_last_status(raw: &str) -> String {
    match raw.trim().to_lowercase().as_str() {
        "online" => "online".to_string(),
        "paired" => "paired".to_string(),
        "offline" => "offline".to_string(),
        _ => "unverified".to_string(),
    }
}

fn is_forbidden_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_link_local() // 169.254.0.0/16 (includes cloud metadata 169.254.169.254)
                || v4.is_unspecified() // 0.0.0.0
                || v4.is_broadcast()
                || v4.is_multicast()
        }
        IpAddr::V6(v6) => {
            v6.is_unspecified()
                || v6.is_multicast()
                || v6.is_unicast_link_local() // fe80::/10
        }
    }
}

pub fn validate_host_and_port(host_opt: Option<&str>, port: i32) -> Result<(String, i32)> {
    let host = host_opt
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            Error::BadRequest("Alamat IP / Host wajib diisi untuk printer jaringan (WiFi/LAN TCP)".into())
        })?;

    if host.contains("://")
        || host.contains('/')
        || host.contains('\\')
        || host.contains('@')
        || host.chars().any(|c| c.is_whitespace())
    {
        return Err(Error::BadRequest(
            "Format IP / Host printer tidak valid (masukkan IP atau hostname saja tanpa http:// atau path)".into(),
        ));
    }

    let lower = host.to_ascii_lowercase();
    if lower == "metadata.google.internal"
        || lower == "metadata.goog"
        || lower == "169.254.169.254"
        || lower == "169.254.170.2"
        || lower == "0.0.0.0"
        || lower == "::"
    {
        return Err(Error::BadRequest(
            "Alamat host metadata/tidak aman tidak diizinkan".into(),
        ));
    }

    if let Ok(ip) = host.parse::<IpAddr>() {
        if is_forbidden_ip(ip) {
            return Err(Error::BadRequest(
                "Alamat IP link-local / metadata / multicast tidak diizinkan untuk printer".into(),
            ));
        }
    }

    if !(1..=65535).contains(&port) {
        return Err(Error::BadRequest(
            "Port printer harus antara 1 sampai 65535 (standar ESC/POS: 9100)".into(),
        ));
    }

    Ok((host.to_string(), port))
}

async fn resolve_and_guard_tcp_addr(host: &str, port: i32) -> Result<std::net::SocketAddr> {
    let addrs = lookup_host((host, port as u16))
        .await
        .map_err(|e| Error::BadRequest(format!("Gagal resolve host '{host}': {e}")))?;
    let mut chosen = None;
    for addr in addrs {
        if is_forbidden_ip(addr.ip()) {
            return Err(Error::BadRequest(
                "Host mengarah ke alamat IP metadata / link-local yang diblokir".into(),
            ));
        }
        if chosen.is_none() {
            chosen = Some(addr);
        }
    }
    chosen.ok_or_else(|| Error::BadRequest(format!("Alamat IP untuk '{host}' tidak ditemukan")))
}

pub async fn probe_tcp_printer(host: &str, port: i32) -> (bool, Option<i32>, Option<String>) {
    let addr = match resolve_and_guard_tcp_addr(host, port).await {
        Ok(a) => a,
        Err(e) => return (false, None, Some(e.to_string())),
    };
    let start = Instant::now();
    match tokio::time::timeout(Duration::from_secs(3), TcpStream::connect(addr)).await {
        Ok(Ok(_stream)) => {
            let ms = start.elapsed().as_millis().min(i32::MAX as u128) as i32;
            (true, Some(ms), None)
        }
        Ok(Err(e)) => (false, None, Some(format!("Koneksi ditolak: {e}"))),
        Err(_) => (false, None, Some("Timeout koneksi TCP (3 detik)".into())),
    }
}

pub async fn send_tcp_escpos(host: &str, port: i32, bytes: &[u8]) -> Result<i32> {
    let addr = resolve_and_guard_tcp_addr(host, port).await?;
    let start = Instant::now();
    let mut stream = tokio::time::timeout(Duration::from_secs(3), TcpStream::connect(addr))
        .await
        .map_err(|_| Error::BadRequest(format!("Timeout menghubungkan ke printer {host}:{port}")))?
        .map_err(|e| Error::BadRequest(format!("Gagal terhubung ke printer {host}:{port}: {e}")))?;

    tokio::time::timeout(Duration::from_secs(5), async {
        stream.write_all(bytes).await?;
        stream.flush().await?;
        Ok::<(), std::io::Error>(())
    })
    .await
    .map_err(|_| Error::BadRequest("Timeout mengirim data ESC/POS ke printer".into()))?
    .map_err(|e| Error::BadRequest(format!("Gagal menulis data ke printer: {e}")))?;

    Ok(start.elapsed().as_millis().min(i32::MAX as u128) as i32)
}

fn format_idr(val: i64, currency: &str) -> String {
    let neg = val < 0;
    let abs = val.unsigned_abs().to_string();
    let mut out = String::new();
    for (i, ch) in abs.chars().rev().enumerate() {
        if i > 0 && i % 3 == 0 {
            out.push('.');
        }
        out.push(ch);
    }
    let formatted: String = out.chars().rev().collect();
    if neg {
        format!("-{currency} {formatted}")
    } else {
        format!("{currency} {formatted}")
    }
}

fn pad_two_cols(left: &str, right: &str, width: usize) -> String {
    let clean_l = left.replace(['\r', '\n'], " ");
    let clean_r = right.replace(['\r', '\n'], " ");
    if clean_l.len() + clean_r.len() < width {
        let gap = width - clean_l.len() - clean_r.len();
        format!("{clean_l}{}{clean_r}", " ".repeat(gap))
    } else {
        let max_l = width.saturating_sub(clean_r.len() + 1).max(4);
        let trunc_l: String = clean_l.chars().take(max_l).collect();
        format!("{trunc_l} {clean_r}")
    }
}

fn push_ascii(out: &mut Vec<u8>, text: &str) {
    for ch in text.chars() {
        if ch == '\n' || (' '..='~').contains(&ch) {
            out.push(ch as u8);
        }
    }
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct EscPosReceiptData {
    pub receipt_number: String,
    pub business_name: String,
    pub customer_label: String,
    pub customer_username: Option<String>,
    pub package_name: Option<String>,
    pub paid_at: String,
    pub payment_method: String,
    pub cashier_name: String,
    pub amount_paid: i64,
    pub gross_amount: Option<i64>,
    pub discount_amount: Option<i64>,
    pub credit_used: Option<i64>,
    pub credit_added: Option<i64>,
    pub new_credit_balance: Option<i64>,
    pub journal_entry_number: Option<String>,
    pub unisolated: Option<bool>,
    pub notes: Option<String>,
    pub currency: Option<String>,
    pub is_test: Option<bool>,
}

pub fn build_test_receipt(printer: &printers::Model, fallback_brand: &str) -> EscPosReceiptData {
    let now_str = Utc::now().format("%d/%m/%Y %H:%M").to_string();
    EscPosReceiptData {
        receipt_number: format!("TEST-PRN-{}", printer.id),
        business_name: if printer.header_title.trim().is_empty() {
            fallback_brand.to_string()
        } else {
            printer.header_title.clone()
        },
        customer_label: "Budi Santoso".into(),
        customer_username: Some("11220270101_BUDI_SANTOSO".into()),
        package_name: Some("20Mb Home".into()),
        paid_at: now_str,
        payment_method: "cash".into(),
        cashier_name: "Operator".into(),
        amount_paid: 150_000,
        gross_amount: Some(175_000),
        discount_amount: Some(25_000),
        credit_used: None,
        credit_added: None,
        new_credit_balance: None,
        journal_entry_number: Some("JRN-TEST-0001".into()),
        unisolated: Some(false),
        notes: Some(format!(
            "Uji cetak {} ({})",
            printer.name, printer.connection_type
        )),
        currency: Some("Rp".into()),
        is_test: Some(true),
    }
}

pub fn build_escpos_receipt_bytes(
    printer: &printers::Model,
    receipt: &EscPosReceiptData,
) -> Vec<u8> {
    let width = if printer.paper_size == "58mm" { 32 } else { 48 };
    let line = format!("{}\n", "-".repeat(width));
    let dbl = format!("{}\n", "=".repeat(width));
    let cur = receipt.currency.as_deref().unwrap_or("Rp");
    let title = if !printer.header_title.trim().is_empty() {
        printer.header_title.trim()
    } else if !receipt.business_name.trim().is_empty() {
        receipt.business_name.trim()
    } else {
        "SabaLink"
    }
    .to_ascii_uppercase();

    let copy_count = printer.copies.clamp(1, 5) as usize;
    let feed_lines = printer.feed_lines.clamp(0, 10) as usize;
    let mut out = Vec::with_capacity(512 * copy_count);

    for copy in 0..copy_count {
        out.extend_from_slice(&[0x1b, 0x40]); // ESC @ init
        out.extend_from_slice(&[0x1b, 0x61, 0x01]); // Center
        out.extend_from_slice(&[0x1b, 0x45, 0x01]); // Bold on
        out.extend_from_slice(&[0x1d, 0x21, 0x01]); // Double height
        push_ascii(&mut out, &format!("{title}\n"));
        out.extend_from_slice(&[0x1d, 0x21, 0x00]); // Normal height
        out.extend_from_slice(&[0x1b, 0x45, 0x00]); // Bold off

        if !printer.header_address.trim().is_empty() {
            push_ascii(&mut out, &format!("{}\n", printer.header_address.trim()));
        }
        if !printer.header_phone.trim().is_empty() {
            push_ascii(&mut out, &format!("WA/Telp: {}\n", printer.header_phone.trim()));
        }
        out.extend_from_slice(&[0x1b, 0x45, 0x01]);
        push_ascii(
            &mut out,
            if receipt.is_test.unwrap_or(false) {
                "*** TEST PRINT ***\n"
            } else {
                "BUKTI PEMBAYARAN\n"
            },
        );
        out.extend_from_slice(&[0x1b, 0x45, 0x00]);
        if copy_count > 1 {
            push_ascii(&mut out, &format!("(Salinan {}/{copy_count})\n", copy + 1));
        }

        out.extend_from_slice(&[0x1b, 0x61, 0x00]); // Left
        push_ascii(&mut out, &dbl);
        push_ascii(
            &mut out,
            &format!("{}\n", pad_two_cols("No. Struk", &receipt.receipt_number, width)),
        );
        push_ascii(
            &mut out,
            &format!("{}\n", pad_two_cols("Tanggal", &receipt.paid_at, width)),
        );
        push_ascii(
            &mut out,
            &format!("{}\n", pad_two_cols("Pelanggan", &receipt.customer_label, width)),
        );
        if let Some(ref uname) = receipt.customer_username {
            if !uname.trim().is_empty() && uname.trim() != receipt.customer_label.trim() {
                push_ascii(
                    &mut out,
                    &format!("{}\n", pad_two_cols("Username", uname, width)),
                );
            }
        }
        if let Some(ref pkg) = receipt.package_name {
            if !pkg.trim().is_empty() {
                push_ascii(&mut out, &format!("{}\n", pad_two_cols("Paket", pkg, width)));
            }
        }
        push_ascii(
            &mut out,
            &format!(
                "{}\n",
                pad_two_cols("Metode", &receipt.payment_method.to_ascii_uppercase(), width)
            ),
        );
        if printer.show_cashier && !receipt.cashier_name.trim().is_empty() {
            push_ascii(
                &mut out,
                &format!("{}\n", pad_two_cols("Kasir", &receipt.cashier_name, width)),
            );
        }
        if printer.show_journal_ref {
            if let Some(ref jrn) = receipt.journal_entry_number {
                if !jrn.trim().is_empty() {
                    push_ascii(
                        &mut out,
                        &format!("{}\n", pad_two_cols("Ref Jurnal", jrn, width)),
                    );
                }
            }
        }

        push_ascii(&mut out, &line);

        let disc = receipt.discount_amount.unwrap_or(0);
        if printer.show_discount_breakdown && disc > 0 {
            let gross = receipt.gross_amount.unwrap_or(receipt.amount_paid + disc);
            push_ascii(
                &mut out,
                &format!("{}\n", pad_two_cols("Subtotal", &format_idr(gross, cur), width)),
            );
            push_ascii(
                &mut out,
                &format!("{}\n", pad_two_cols("Diskon", &format!("-{}", format_idr(disc, cur)), width)),
            );
        }
        let credit_used = receipt.credit_used.unwrap_or(0);
        if printer.show_credit_balance && credit_used > 0 {
            push_ascii(
                &mut out,
                &format!(
                    "{}\n",
                    pad_two_cols("Pakai Saldo", &format_idr(credit_used, cur), width)
                ),
            );
        }
        let credit_added = receipt.credit_added.unwrap_or(0);
        if printer.show_credit_balance && credit_added > 0 {
            push_ascii(
                &mut out,
                &format!(
                    "{}\n",
                    pad_two_cols("Masuk Saldo", &format!("+{}", format_idr(credit_added, cur)), width)
                ),
            );
        }

        out.extend_from_slice(&[0x1b, 0x45, 0x01]);
        push_ascii(
            &mut out,
            &format!(
                "{}\n",
                pad_two_cols("TOTAL BAYAR", &format_idr(receipt.amount_paid, cur), width)
            ),
        );
        out.extend_from_slice(&[0x1b, 0x45, 0x00]);

        if printer.show_credit_balance {
            if let Some(bal) = receipt.new_credit_balance {
                push_ascii(
                    &mut out,
                    &format!("{}\n", pad_two_cols("Saldo Akhir", &format_idr(bal, cur), width)),
                );
            }
        }
        if receipt.unisolated.unwrap_or(false) {
            push_ascii(&mut out, "Status: Isolir dibuka otomatis\n");
        }
        if printer.show_notes {
            if let Some(ref notes) = receipt.notes {
                if !notes.trim().is_empty() {
                    push_ascii(&mut out, &line);
                    push_ascii(&mut out, &format!("Catatan: {}\n", notes.trim()));
                }
            }
        }

        push_ascii(&mut out, &dbl);
        out.extend_from_slice(&[0x1b, 0x61, 0x01]); // Center footer
        if !printer.footer_message.trim().is_empty() {
            push_ascii(&mut out, &format!("{}\n", printer.footer_message.trim()));
        }
        for _ in 0..feed_lines.max(1) {
            out.push(b'\n');
        }
        if printer.auto_cut {
            out.extend_from_slice(&[0x1d, 0x56, 0x42, 0x00]); // GS V B 0 partial cut
        }
    }

    out
}

#[derive(Debug, Default, Deserialize)]
pub struct UpsertPrinterInput {
    pub name: String,
    pub location: Option<String>,
    pub connection_category: String,
    pub connection_type: String,
    pub host: Option<String>,
    pub port: Option<i32>,
    pub baud_rate: Option<i32>,
    pub device_meta_json: Option<String>,
    pub paper_size: Option<String>,
    pub font_size: Option<String>,
    pub margin_mm: Option<i32>,
    pub copies: Option<i32>,
    pub feed_lines: Option<i32>,
    pub auto_cut: Option<bool>,
    pub auto_open_after_payment: Option<bool>,
    pub auto_print_after_payment: Option<bool>,
    pub show_cashier: Option<bool>,
    pub show_notes: Option<bool>,
    pub show_discount_breakdown: Option<bool>,
    pub show_credit_balance: Option<bool>,
    pub show_journal_ref: Option<bool>,
    pub header_title: Option<String>,
    pub header_address: Option<String>,
    pub header_phone: Option<String>,
    pub footer_message: Option<String>,
    pub is_default: Option<bool>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct BrowserPrinterSyncReport {
    pub printer_id: Option<i32>,
    pub last_status: String,
    pub device_meta_json: Option<String>,
    pub last_error: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct PrinterPrintResult {
    pub ok: bool,
    pub printer: printers::Model,
    pub latency_ms: Option<i32>,
    pub bytes_sent: usize,
}

async fn clear_other_defaults(
    txn: &sea_orm::DatabaseTransaction,
    tenant_id: i32,
    exclude_id: Option<i32>,
) -> Result<()> {
    let mut others = printers::Entity::find()
        .filter(printers::Column::TenantId.eq(tenant_id))
        .filter(printers::Column::IsDefault.eq(true))
        .all(txn)
        .await?;
    for p in others.drain(..) {
        if exclude_id == Some(p.id) {
            continue;
        }
        let mut am: printers::ActiveModel = p.into_active_model();
        am.is_default = Set(false);
        am.update(txn).await?;
    }
    Ok(())
}

pub async fn list_printers(db: &DatabaseConnection, tenant_id: i32) -> Result<Vec<printers::Model>> {
    Ok(printers::Entity::find()
        .filter(printers::Column::TenantId.eq(tenant_id))
        .order_by_desc(printers::Column::IsDefault)
        .order_by_asc(printers::Column::Name)
        .order_by_asc(printers::Column::Id)
        .all(db)
        .await?)
}

pub async fn create_printer(
    db: &DatabaseConnection,
    tenant_id: i32,
    input: UpsertPrinterInput,
) -> Result<printers::Model> {
    let name = input.name.trim();
    if name.is_empty() {
        return Err(Error::BadRequest("Nama printer wajib diisi".into()));
    }
    let (cat, ct) = validate_category_and_type(&input.connection_category, &input.connection_type)?;
    let (host, port) = if is_tcp_connection(&ct) {
        let (h, p) = validate_host_and_port(input.host.as_deref(), input.port.unwrap_or(9100))?;
        (Some(h), p)
    } else {
        (None, input.port.unwrap_or(9100).clamp(1, 65535))
    };
    let paper_size = validate_paper_size(input.paper_size.as_deref())?;
    let font_size = validate_font_size(input.font_size.as_deref())?;
    let make_default = input.is_default.unwrap_or(false);
    let now = Utc::now().fixed_offset();

    let txn = db.begin().await?;
    if make_default {
        clear_other_defaults(&txn, tenant_id, None).await?;
    }

    let initial_status = if input
        .device_meta_json
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty())
    {
        "paired".to_string()
    } else if ct == "browser" {
        "online".to_string()
    } else {
        "unverified".to_string()
    };

    let created = printers::ActiveModel {
        tenant_id: Set(tenant_id),
        name: Set(name.to_string()),
        location: Set(input
            .location
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())),
        connection_category: Set(cat),
        connection_type: Set(ct),
        host: Set(host),
        port: Set(port),
        baud_rate: Set(input.baud_rate.unwrap_or(9600).clamp(1200, 921_600)),
        device_meta_json: Set(input
            .device_meta_json
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())),
        paper_size: Set(paper_size),
        font_size: Set(font_size),
        margin_mm: Set(input.margin_mm.unwrap_or(2).clamp(0, 20)),
        copies: Set(input.copies.unwrap_or(1).clamp(1, 5)),
        feed_lines: Set(input.feed_lines.unwrap_or(3).clamp(0, 10)),
        auto_cut: Set(input.auto_cut.unwrap_or(true)),
        auto_open_after_payment: Set(input.auto_open_after_payment.unwrap_or(true)),
        auto_print_after_payment: Set(input.auto_print_after_payment.unwrap_or(false)),
        show_cashier: Set(input.show_cashier.unwrap_or(true)),
        show_notes: Set(input.show_notes.unwrap_or(true)),
        show_discount_breakdown: Set(input.show_discount_breakdown.unwrap_or(true)),
        show_credit_balance: Set(input.show_credit_balance.unwrap_or(true)),
        show_journal_ref: Set(input.show_journal_ref.unwrap_or(true)),
        header_title: Set(input.header_title.unwrap_or_default().trim().to_string()),
        header_address: Set(input.header_address.unwrap_or_default().trim().to_string()),
        header_phone: Set(input.header_phone.unwrap_or_default().trim().to_string()),
        footer_message: Set(input
            .footer_message
            .unwrap_or_else(|| DEFAULT_FOOTER_MESSAGE.to_string())),
        is_default: Set(make_default),
        is_active: Set(input.is_active.unwrap_or(true)),
        last_status: Set(initial_status),
        last_latency_ms: Set(None),
        last_error: Set(None),
        last_synced_at: Set(None),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&txn)
    .await?;

    txn.commit().await?;
    Ok(created)
}

pub async fn update_printer(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    input: UpsertPrinterInput,
) -> Result<printers::Model> {
    let existing = printers::Entity::find_by_id(id)
        .filter(printers::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    let name = input.name.trim();
    if name.is_empty() {
        return Err(Error::BadRequest("Nama printer wajib diisi".into()));
    }
    let (cat, ct) = validate_category_and_type(&input.connection_category, &input.connection_type)?;
    let (host, port) = if is_tcp_connection(&ct) {
        let (h, p) = validate_host_and_port(input.host.as_deref(), input.port.unwrap_or(9100))?;
        (Some(h), p)
    } else {
        (None, input.port.unwrap_or(existing.port).clamp(1, 65535))
    };
    let paper_size = validate_paper_size(input.paper_size.as_deref().or(Some(&existing.paper_size)))?;
    let font_size = validate_font_size(input.font_size.as_deref().or(Some(&existing.font_size)))?;
    let make_default = input.is_default.unwrap_or(existing.is_default);

    let txn = db.begin().await?;
    if make_default {
        clear_other_defaults(&txn, tenant_id, Some(existing.id)).await?;
    }

    let mut am: printers::ActiveModel = existing.into_active_model();
    am.name = Set(name.to_string());
    am.location = Set(input
        .location
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty()));
    am.connection_category = Set(cat);
    am.connection_type = Set(ct);
    am.host = Set(host);
    am.port = Set(port);
    if let Some(br) = input.baud_rate {
        am.baud_rate = Set(br.clamp(1200, 921_600));
    }
    if let Some(meta) = input.device_meta_json {
        am.device_meta_json = Set(if meta.trim().is_empty() {
            None
        } else {
            Some(meta.trim().to_string())
        });
    }
    am.paper_size = Set(paper_size);
    am.font_size = Set(font_size);
    if let Some(v) = input.margin_mm {
        am.margin_mm = Set(v.clamp(0, 20));
    }
    if let Some(v) = input.copies {
        am.copies = Set(v.clamp(1, 5));
    }
    if let Some(v) = input.feed_lines {
        am.feed_lines = Set(v.clamp(0, 10));
    }
    if let Some(v) = input.auto_cut {
        am.auto_cut = Set(v);
    }
    if let Some(v) = input.auto_open_after_payment {
        am.auto_open_after_payment = Set(v);
    }
    if let Some(v) = input.auto_print_after_payment {
        am.auto_print_after_payment = Set(v);
    }
    if let Some(v) = input.show_cashier {
        am.show_cashier = Set(v);
    }
    if let Some(v) = input.show_notes {
        am.show_notes = Set(v);
    }
    if let Some(v) = input.show_discount_breakdown {
        am.show_discount_breakdown = Set(v);
    }
    if let Some(v) = input.show_credit_balance {
        am.show_credit_balance = Set(v);
    }
    if let Some(v) = input.show_journal_ref {
        am.show_journal_ref = Set(v);
    }
    if let Some(v) = input.header_title {
        am.header_title = Set(v.trim().to_string());
    }
    if let Some(v) = input.header_address {
        am.header_address = Set(v.trim().to_string());
    }
    if let Some(v) = input.header_phone {
        am.header_phone = Set(v.trim().to_string());
    }
    if let Some(v) = input.footer_message {
        am.footer_message = Set(v);
    }
    am.is_default = Set(make_default);
    if let Some(v) = input.is_active {
        am.is_active = Set(v);
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&txn).await?;
    txn.commit().await?;
    Ok(updated)
}

pub async fn delete_printer(db: &DatabaseConnection, tenant_id: i32, id: i32) -> Result<()> {
    let existing = printers::Entity::find_by_id(id)
        .filter(printers::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;
    printers::Entity::delete_by_id(existing.id).exec(db).await?;
    Ok(())
}

pub async fn set_default_printer(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
) -> Result<printers::Model> {
    let existing = printers::Entity::find_by_id(id)
        .filter(printers::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    let txn = db.begin().await?;
    clear_other_defaults(&txn, tenant_id, Some(existing.id)).await?;
    let mut am: printers::ActiveModel = existing.into_active_model();
    am.is_default = Set(true);
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&txn).await?;
    txn.commit().await?;
    Ok(updated)
}

pub async fn sync_single_printer(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    report: Option<BrowserPrinterSyncReport>,
) -> Result<printers::Model> {
    let existing = printers::Entity::find_by_id(id)
        .filter(printers::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;

    let now = Utc::now().fixed_offset();
    if is_tcp_connection(&existing.connection_type) {
        let host = existing.host.clone().unwrap_or_default();
        let port = existing.port;
        let (ok, latency_ms, err) = probe_tcp_printer(&host, port).await;
        let mut am: printers::ActiveModel = existing.into_active_model();
        am.last_status = Set(if ok { "online" } else { "offline" }.to_string());
        am.last_latency_ms = Set(latency_ms);
        am.last_error = Set(err);
        am.last_synced_at = Set(Some(now));
        am.updated_at = Set(now);
        Ok(am.update(db).await?)
    } else {
        let mut am: printers::ActiveModel = existing.into_active_model();
        if let Some(rep) = report {
            am.last_status = Set(validate_last_status(&rep.last_status));
            if let Some(meta) = rep.device_meta_json {
                am.device_meta_json = Set(if meta.trim().is_empty() {
                    None
                } else {
                    Some(meta.trim().to_string())
                });
            }
            am.last_error = Set(rep.last_error.filter(|s| !s.trim().is_empty()));
        } else if am.connection_type.as_ref() == "browser" {
            am.last_status = Set("online".to_string());
            am.last_error = Set(None);
        } else if am
            .device_meta_json
            .as_ref()
            .as_deref()
            .is_some_and(|s| !s.trim().is_empty())
        {
            am.last_status = Set("paired".to_string());
            am.last_error = Set(None);
        } else {
            am.last_status = Set("unverified".to_string());
        }
        am.last_latency_ms = Set(None);
        am.last_synced_at = Set(Some(now));
        am.updated_at = Set(now);
        Ok(am.update(db).await?)
    }
}

pub async fn sync_all_printers(
    db: &DatabaseConnection,
    tenant_id: i32,
    browser_reports: Vec<BrowserPrinterSyncReport>,
) -> Result<Vec<printers::Model>> {
    let active_printers = printers::Entity::find()
        .filter(printers::Column::TenantId.eq(tenant_id))
        .filter(printers::Column::IsActive.eq(true))
        .all(db)
        .await?;

    let mut report_by_id = std::collections::HashMap::new();
    for rep in browser_reports {
        if let Some(pid) = rep.printer_id {
            report_by_id.insert(pid, rep);
        }
    }

    // Parallel TCP probes using JoinSet
    let mut join_set = JoinSet::new();
    let mut non_tcp = Vec::new();
    for p in active_printers {
        if is_tcp_connection(&p.connection_type) {
            let host = p.host.clone().unwrap_or_default();
            let port = p.port;
            let pid = p.id;
            join_set.spawn(async move {
                let res = probe_tcp_printer(&host, port).await;
                (pid, res)
            });
        } else {
            non_tcp.push(p);
        }
    }

    let now = Utc::now().fixed_offset();
    while let Some(joined) = join_set.join_next().await {
        if let Ok((pid, (ok, latency_ms, err))) = joined {
            if let Some(existing) = printers::Entity::find_by_id(pid)
                .filter(printers::Column::TenantId.eq(tenant_id))
                .one(db)
                .await?
            {
                let mut am: printers::ActiveModel = existing.into_active_model();
                am.last_status = Set(if ok { "online" } else { "offline" }.to_string());
                am.last_latency_ms = Set(latency_ms);
                am.last_error = Set(err);
                am.last_synced_at = Set(Some(now));
                am.updated_at = Set(now);
                am.update(db).await?;
            }
        }
    }

    for p in non_tcp {
        if let Some(rep) = report_by_id.remove(&p.id) {
            let mut am: printers::ActiveModel = p.into_active_model();
            am.last_status = Set(validate_last_status(&rep.last_status));
            if let Some(meta) = rep.device_meta_json {
                am.device_meta_json = Set(if meta.trim().is_empty() {
                    None
                } else {
                    Some(meta.trim().to_string())
                });
            }
            am.last_error = Set(rep.last_error.filter(|s| !s.trim().is_empty()));
            am.last_latency_ms = Set(None);
            am.last_synced_at = Set(Some(now));
            am.updated_at = Set(now);
            am.update(db).await?;
        }
    }

    list_printers(db, tenant_id).await
}

async fn tenant_brand_name(db: &DatabaseConnection, tenant_id: i32) -> String {
    tenants::Entity::find_by_id(tenant_id)
        .one(db)
        .await
        .ok()
        .flatten()
        .map(|t| t.company_name)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "SabaLink".into())
}

pub async fn print_test_tcp(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
) -> Result<PrinterPrintResult> {
    let printer = printers::Entity::find_by_id(id)
        .filter(printers::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;
    if !is_tcp_connection(&printer.connection_type) {
        return Err(Error::BadRequest(
            "Test print server hanya untuk printer jaringan (wifi_tcp / lan_tcp). Untuk printer browser/USB/Bluetooth gunakan cetak dari browser.".into(),
        ));
    }
    let host = printer.host.clone().unwrap_or_default();
    let brand = tenant_brand_name(db, tenant_id).await;
    let receipt = build_test_receipt(&printer, &brand);
    let bytes = build_escpos_receipt_bytes(&printer, &receipt);
    let now = Utc::now().fixed_offset();

    match send_tcp_escpos(&host, printer.port, &bytes).await {
        Ok(ms) => {
            let mut am: printers::ActiveModel = printer.into_active_model();
            am.last_status = Set("online".into());
            am.last_latency_ms = Set(Some(ms));
            am.last_error = Set(None);
            am.last_synced_at = Set(Some(now));
            am.updated_at = Set(now);
            let updated = am.update(db).await?;
            Ok(PrinterPrintResult {
                ok: true,
                printer: updated,
                latency_ms: Some(ms),
                bytes_sent: bytes.len(),
            })
        }
        Err(e) => {
            let mut am: printers::ActiveModel = printer.into_active_model();
            am.last_status = Set("offline".into());
            am.last_latency_ms = Set(None);
            am.last_error = Set(Some(e.to_string()));
            am.last_synced_at = Set(Some(now));
            am.updated_at = Set(now);
            let _ = am.update(db).await;
            Err(e)
        }
    }
}

pub async fn print_receipt_tcp(
    db: &DatabaseConnection,
    tenant_id: i32,
    id: i32,
    payment_id_opt: Option<i32>,
    receipt_opt: Option<EscPosReceiptData>,
) -> Result<PrinterPrintResult> {
    let printer = printers::Entity::find_by_id(id)
        .filter(printers::Column::TenantId.eq(tenant_id))
        .one(db)
        .await?
        .ok_or(Error::NotFound)?;
    if !is_tcp_connection(&printer.connection_type) {
        return Err(Error::BadRequest(
            "Cetak struk via server hanya untuk printer jaringan (wifi_tcp / lan_tcp).".into(),
        ));
    }

    let brand = tenant_brand_name(db, tenant_id).await;
    let receipt = if let Some(pid) = payment_id_opt {
        let pay = customer_payments::Entity::find_by_id(pid)
            .filter(customer_payments::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?
            .ok_or(Error::NotFound)?;
        let router_name = routers::Entity::find_by_id(pay.router_id)
            .filter(routers::Column::TenantId.eq(tenant_id))
            .one(db)
            .await?
            .map(|r| r.hotspot_name);
        let secret = ppp_secrets::Entity::find_by_id(pay.ppp_secret_id)
            .one(db)
            .await?;
        let jrn_num = match pay.journal_entry_id {
            Some(jid) => journal_entries::Entity::find_by_id(jid)
                .filter(journal_entries::Column::TenantId.eq(tenant_id))
                .one(db)
                .await?
                .map(|j| j.entry_number),
            None => None,
        };
        EscPosReceiptData {
            receipt_number: pay.payment_number,
            business_name: router_name.unwrap_or_else(|| brand.clone()),
            customer_label: secret
                .as_ref()
                .and_then(|s| s.nama_pengguna.clone())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| pay.secret_name.clone()),
            customer_username: Some(pay.secret_name),
            package_name: secret.as_ref().map(|s| s.profile.clone()),
            paid_at: pay.paid_at.format("%d/%m/%Y %H:%M").to_string(),
            payment_method: pay.payment_method,
            cashier_name: pay.received_by,
            amount_paid: pay.amount,
            gross_amount: Some(pay.gross_amount),
            discount_amount: Some(pay.discount_amount),
            credit_used: Some(pay.credit_used),
            credit_added: Some(pay.credit_added),
            new_credit_balance: secret.as_ref().map(|s| s.credit_balance),
            journal_entry_number: jrn_num,
            unisolated: Some(false),
            notes: if pay.notes.trim().is_empty() {
                None
            } else {
                Some(pay.notes)
            },
            currency: Some("Rp".into()),
            is_test: Some(false),
        }
    } else if let Some(r) = receipt_opt {
        r
    } else {
        return Err(Error::BadRequest(
            "payment_id atau data receipt wajib diisi untuk cetak struk".into(),
        ));
    };

    let host = printer.host.clone().unwrap_or_default();
    let bytes = build_escpos_receipt_bytes(&printer, &receipt);
    let now = Utc::now().fixed_offset();

    match send_tcp_escpos(&host, printer.port, &bytes).await {
        Ok(ms) => {
            let mut am: printers::ActiveModel = printer.into_active_model();
            am.last_status = Set("online".into());
            am.last_latency_ms = Set(Some(ms));
            am.last_error = Set(None);
            am.last_synced_at = Set(Some(now));
            am.updated_at = Set(now);
            let updated = am.update(db).await?;
            Ok(PrinterPrintResult {
                ok: true,
                printer: updated,
                latency_ms: Some(ms),
                bytes_sent: bytes.len(),
            })
        }
        Err(e) => {
            let mut am: printers::ActiveModel = printer.into_active_model();
            am.last_status = Set("offline".into());
            am.last_latency_ms = Set(None);
            am.last_error = Set(Some(e.to_string()));
            am.last_synced_at = Set(Some(now));
            am.updated_at = Set(now);
            let _ = am.update(db).await;
            Err(e)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use migration::{Migrator, MigratorTrait};
    use sea_orm::Database;

    #[test]
    fn validates_category_type_pairs() {
        assert!(validate_category_and_type("wireless", "wifi_tcp").is_ok());
        assert!(validate_category_and_type("wireless", "webbluetooth").is_ok());
        assert!(validate_category_and_type("wired", "lan_tcp").is_ok());
        assert!(validate_category_and_type("wired", "webusb").is_ok());
        assert!(validate_category_and_type("wired", "webserial").is_ok());
        assert!(validate_category_and_type("wired", "browser").is_ok());

        // Mismatched pairs rejected
        assert!(validate_category_and_type("wireless", "webusb").is_err());
        assert!(validate_category_and_type("wired", "wifi_tcp").is_err());
        assert!(validate_category_and_type("wired", "webbluetooth").is_err());
        assert!(validate_category_and_type("bluetooth", "webbluetooth").is_err());
    }

    #[test]
    fn validates_host_port_and_blocks_ssrf_metadata_ips() {
        assert_eq!(
            validate_host_and_port(Some("192.168.1.50"), 9100).unwrap(),
            ("192.168.1.50".to_string(), 9100)
        );
        assert!(validate_host_and_port(Some("printer-kasir.local"), 9100).is_ok());

        // Invalid / missing host or port
        assert!(validate_host_and_port(None, 9100).is_err());
        assert!(validate_host_and_port(Some("   "), 9100).is_err());
        assert!(validate_host_and_port(Some("192.168.1.50"), 0).is_err());
        assert!(validate_host_and_port(Some("192.168.1.50"), 70000).is_err());
        assert!(validate_host_and_port(Some("http://192.168.1.50"), 9100).is_err());
        assert!(validate_host_and_port(Some("192.168.1.50/path"), 9100).is_err());

        // SSRF metadata / link-local / unspecified blocked
        assert!(validate_host_and_port(Some("169.254.169.254"), 9100).is_err());
        assert!(validate_host_and_port(Some("169.254.170.2"), 9100).is_err());
        assert!(validate_host_and_port(Some("169.254.10.20"), 9100).is_err());
        assert!(validate_host_and_port(Some("metadata.google.internal"), 9100).is_err());
        assert!(validate_host_and_port(Some("0.0.0.0"), 9100).is_err());
        assert!(validate_host_and_port(Some("fe80::1"), 9100).is_err());
    }

    #[test]
    fn builds_escpos_58mm_and_80mm_receipt_bytes_with_copies_and_autocut() {
        let now = Utc::now().fixed_offset();
        let mk_printer = |paper: &str, copies: i32, auto_cut: bool| printers::Model {
            id: 1,
            tenant_id: 1,
            name: "Kasir".into(),
            location: Some("Depan".into()),
            connection_category: "wireless".into(),
            connection_type: "wifi_tcp".into(),
            host: Some("192.168.1.50".into()),
            port: 9100,
            baud_rate: 9600,
            device_meta_json: None,
            paper_size: paper.into(),
            font_size: "normal".into(),
            margin_mm: 2,
            copies,
            feed_lines: 3,
            auto_cut,
            auto_open_after_payment: true,
            auto_print_after_payment: false,
            show_cashier: true,
            show_notes: true,
            show_discount_breakdown: true,
            show_credit_balance: true,
            show_journal_ref: true,
            header_title: "SabaLink WiFi".into(),
            header_address: "Jl. Merdeka 10".into(),
            header_phone: "0812345678".into(),
            footer_message: "Terima kasih!".into(),
            is_default: true,
            is_active: true,
            last_status: "online".into(),
            last_latency_ms: Some(12),
            last_error: None,
            last_synced_at: None,
            created_at: now,
            updated_at: now,
        };

        let receipt = EscPosReceiptData {
            receipt_number: "PAY-202701-0001".into(),
            business_name: "SabaLink".into(),
            customer_label: "Budi Santoso".into(),
            customer_username: Some("11220270101_BUDI_SANTOSO".into()),
            package_name: Some("20Mb".into()),
            paid_at: "02/01/2027 18:00".into(),
            payment_method: "transfer".into(),
            cashier_name: "admin".into(),
            amount_paid: 150_000,
            gross_amount: Some(175_000),
            discount_amount: Some(25_000),
            credit_used: None,
            credit_added: None,
            new_credit_balance: Some(0),
            journal_entry_number: Some("JRN-0001".into()),
            unisolated: Some(true),
            notes: Some("Lunas Januari".into()),
            currency: Some("Rp".into()),
            is_test: Some(false),
        };

        let b58 = build_escpos_receipt_bytes(&mk_printer("58mm", 1, true), &receipt);
        let s58 = String::from_utf8_lossy(&b58);
        assert!(b58.starts_with(&[0x1b, 0x40]));
        assert!(b58.ends_with(&[0x1d, 0x56, 0x42, 0x00])); // GS V B 0 cut
        assert!(s58.contains("SABALINK WIFI"));
        assert!(s58.contains("PAY-202701-0001"));
        assert!(s58.contains("Rp 150.000"));
        assert!(s58.contains("-Rp 25.000"));
        assert!(s58.contains(&"-".repeat(32)));
        assert!(!s58.contains(&"-".repeat(48)));

        let b80 = build_escpos_receipt_bytes(&mk_printer("80mm", 2, false), &receipt);
        let s80 = String::from_utf8_lossy(&b80);
        assert!(s80.contains(&"-".repeat(48)));
        assert!(s80.contains("(Salinan 1/2)"));
        assert!(s80.contains("(Salinan 2/2)"));
        assert!(!b80.ends_with(&[0x1d, 0x56, 0x42, 0x00]));
    }

    #[tokio::test]
    async fn crud_default_switch_sync_report_and_tenant_isolation() {
        let db = Database::connect("sqlite::memory:").await.unwrap();
        Migrator::up(&db, None).await.unwrap();
        let now = Utc::now().fixed_offset();
        if tenants::Entity::find_by_id(2).one(&db).await.unwrap().is_none() {
            tenants::ActiveModel {
                id: Set(2),
                company_code: Set("t2".into()),
                company_name: Set("Tenant Dua".into()),
                status: Set("active".into()),
                created_at: Set(now),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(&db)
            .await
            .unwrap();
        }

        let p1 = create_printer(
            &db,
            1,
            UpsertPrinterInput {
                name: "Thermal WiFi Depan".into(),
                location: Some("Kasir Utama".into()),
                connection_category: "wireless".into(),
                connection_type: "wifi_tcp".into(),
                host: Some("192.168.10.200".into()),
                port: Some(9100),
                is_default: Some(true),
                ..Default::default()
            },
        )
        .await
        .unwrap();
        assert!(p1.is_default);

        let p2 = create_printer(
            &db,
            1,
            UpsertPrinterInput {
                name: "Thermal BT Teknisi".into(),
                location: Some("Tas Teknisi".into()),
                connection_category: "wireless".into(),
                connection_type: "webbluetooth".into(),
                is_default: Some(true),
                ..Default::default()
            },
        )
        .await
        .unwrap();

        // Tenant 2 isolation
        assert!(list_printers(&db, 2).await.unwrap().is_empty());
        assert!(delete_printer(&db, 2, p1.id).await.is_err());

        // Setting p2 default clears p1 default
        let t1_list = list_printers(&db, 1).await.unwrap();
        assert_eq!(t1_list.len(), 2);
        assert_eq!(t1_list[0].id, p2.id);
        assert!(t1_list[0].is_default);
        assert!(!t1_list[1].is_default);

        // Sync browser-paired Bluetooth printer
        let synced = sync_single_printer(
            &db,
            1,
            p2.id,
            Some(BrowserPrinterSyncReport {
                printer_id: Some(p2.id),
                last_status: "paired".into(),
                device_meta_json: Some(r#"{"name":"RPP02N"}"#.into()),
                last_error: None,
            }),
        )
        .await
        .unwrap();
        assert_eq!(synced.last_status, "paired");
        assert!(synced.last_synced_at.is_some());

        // Switch default back to p1 and delete p2
        let p1_def = set_default_printer(&db, 1, p1.id).await.unwrap();
        assert!(p1_def.is_default);
        delete_printer(&db, 1, p2.id).await.unwrap();
        assert_eq!(list_printers(&db, 1).await.unwrap().len(), 1);
    }
}
