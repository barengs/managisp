use axum::{extract::Query, http::{HeaderMap, StatusCode}};
use chrono::Utc;
use loco_rs::prelude::*;
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, QueryFilter, QueryOrder, QuerySelect, Set};
use serde::Deserialize;

use crate::{
    models::{
        customer_invoices, customer_payments, notification_logs, platform_payment_settings,
        ppp_profiles, ppp_secrets, routers, tenants,
    },
    services::saas_service::resolve_tenant_from_host_or_code,
    tenant_ctx::ClientAuth,
};

#[derive(Deserialize)]
pub struct LandingQuery {
    pub company_code: Option<String>,
}

#[derive(Deserialize)]
pub struct ClientPayReq {
    pub invoice_number: Option<String>,
    pub amount: i64,
    pub method: String, // "transfer" | "qris"
    pub notes: Option<String>,
}

#[derive(Deserialize)]
pub struct CustomerLookupReq {
    pub username: String,
    pub phone: Option<String>,
    pub company_code: Option<String>,
}

#[derive(Deserialize)]
pub struct CustomerConfirmPaymentReq {
    pub username: String,
    pub phone: Option<String>,
    pub invoice_number: Option<String>,
    pub amount: i64,
    pub method: String, // "transfer" | "qris"
    pub notes: Option<String>,
}

fn digits_only(s: &str) -> String {
    s.chars().filter(|c| c.is_ascii_digit()).collect()
}

fn phones_match(stored: &str, input: &str) -> bool {
    let a = digits_only(stored);
    let b = digits_only(input);
    if a.is_empty() || b.is_empty() {
        return false;
    }
    let a_tail = a.trim_start_matches("62").trim_start_matches('0');
    let b_tail = b.trim_start_matches("62").trim_start_matches('0');
    !a_tail.is_empty() && a_tail == b_tail
}

fn err_json(status: StatusCode, msg: impl Into<String>) -> Result<Response> {
    Ok((
        status,
        axum::Json(serde_json::json!({ "error": msg.into() })),
    )
        .into_response())
}

async fn find_customer_secret(
    db: &DatabaseConnection,
    username: &str,
    phone_opt: Option<&str>,
    company_code_opt: Option<&str>,
) -> std::result::Result<(ppp_secrets::Model, routers::Model, tenants::Model), (StatusCode, String)> {
    let uname = username.trim();
    if uname.is_empty() {
        return Err((StatusCode::BAD_REQUEST, "Username PPPoE wajib diisi".into()));
    }

    let secrets = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::Name.eq(uname))
        .all(db)
        .await
        .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?;

    if secrets.is_empty() {
        return Err((StatusCode::NOT_FOUND, "Pelanggan dengan username tersebut tidak ditemukan".into()));
    }

    let code_filter = company_code_opt
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);

    for secret in secrets {
        let Some(router) = routers::Entity::find_by_id(secret.router_id)
            .one(db)
            .await
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        else {
            continue;
        };
        let Some(tenant) = tenants::Entity::find_by_id(router.tenant_id)
            .one(db)
            .await
            .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e.to_string()))?
        else {
            continue;
        };

        if let Some(ref cf) = code_filter {
            if tenant.company_code.to_lowercase() != *cf {
                continue;
            }
        }

        if let Some(ph) = phone_opt.map(str::trim).filter(|s| !s.is_empty()) {
            let stored_phone = secret.no_hp.as_deref().unwrap_or("");
            if !stored_phone.is_empty() && !phones_match(stored_phone, ph) {
                return Err((StatusCode::FORBIDDEN, "Nomor HP tidak cocok dengan data pelanggan".into()));
            }
        }

        return Ok((secret, router, tenant));
    }

    Err((
        StatusCode::NOT_FOUND,
        "Data pelanggan tidak cocok dengan kode perusahaan yang dimasukkan".into(),
    ))
}

async fn build_customer_portal_payload(
    db: &DatabaseConnection,
    secret: ppp_secrets::Model,
    router: routers::Model,
    tenant: tenants::Model,
) -> Result<serde_json::Value> {
    let invoices = customer_invoices::Entity::find()
        .filter(customer_invoices::Column::PppSecretId.eq(secret.id))
        .order_by_desc(customer_invoices::Column::CreatedAt)
        .limit(24)
        .all(db)
        .await?;

    let payments = customer_payments::Entity::find()
        .filter(customer_payments::Column::PppSecretId.eq(secret.id))
        .order_by_desc(customer_payments::Column::PaidAt)
        .limit(24)
        .all(db)
        .await?;

    let payment_cfg = platform_payment_settings::Entity::find()
        .order_by_asc(platform_payment_settings::Column::Id)
        .one(db)
        .await?;

    let profiles = ppp_profiles::Entity::find()
        .filter(ppp_profiles::Column::RouterId.eq(router.id))
        .filter(ppp_profiles::Column::SyncStatus.ne("pending_delete"))
        .order_by_asc(ppp_profiles::Column::MonthlyPrice)
        .order_by_asc(ppp_profiles::Column::Name)
        .all(db)
        .await?;

    let active_pkg_name = if secret.is_isolated {
        secret.original_profile.as_deref().unwrap_or(&secret.profile)
    } else {
        secret.profile.as_str()
    };
    let active_pkg = profiles.iter().find(|p| p.name == active_pkg_name);
    let active_rate_limit = active_pkg.map(|p| p.rate_limit.clone()).unwrap_or_default();
    let effective_monthly_price = secret
        .monthly_price
        .filter(|&p| p > 0)
        .or_else(|| active_pkg.and_then(|p| p.monthly_price).filter(|&p| p > 0))
        .unwrap_or(0);

    let status_key = if secret.disabled {
        "disabled"
    } else if secret.is_isolated {
        "isolated"
    } else {
        "active"
    };

    let unpaid_total: i64 = invoices
        .iter()
        .filter(|i| i.status != "paid" && i.status != "void")
        .map(|i| (i.amount - i.paid_amount).max(0))
        .sum();

    let packages_json: Vec<serde_json::Value> = profiles
        .into_iter()
        .filter(|p| p.monthly_price.unwrap_or(0) > 0 || p.name == active_pkg_name)
        .map(|p| {
            let is_current = p.name == active_pkg_name;
            serde_json::json!({
                "id": p.id,
                "name": p.name,
                "rate_limit": p.rate_limit,
                "monthly_price": p.monthly_price.unwrap_or(0),
                "is_current": is_current,
            })
        })
        .collect();

    Ok(serde_json::json!({
        "company": {
            "code": tenant.company_code,
            "name": tenant.company_name,
            "phone": tenant.phone,
            "address": tenant.address,
        },
        "customer": {
            "id": secret.id,
            "username": secret.name,
            "full_name": secret.nama_pengguna.unwrap_or_else(|| secret.name.clone()),
            "phone": secret.no_hp.unwrap_or_default(),
            "address": secret.alamat.unwrap_or_default(),
            "router_name": router.hotspot_name,
            "service": secret.service,
            "profile": active_pkg_name,
            "rate_limit": active_rate_limit,
            "status": status_key,
            "is_free": secret.is_free,
            "monthly_price": effective_monthly_price,
            "credit_balance": secret.credit_balance,
            "paid_until": secret.paid_until.map(|d| d.to_rfc3339()),
            "unpaid_total": unpaid_total,
        },
        "packages": packages_json,
        "invoices": invoices.into_iter().map(|i| {
            serde_json::json!({
                "id": i.id,
                "invoice_number": i.invoice_number,
                "period_key": i.period_key,
                "due_date": i.due_date,
                "gross_amount": if i.gross_amount > 0 { i.gross_amount } else { i.amount },
                "discount_amount": i.discount_amount,
                "amount": i.amount,
                "paid_amount": i.paid_amount,
                "remaining": (i.amount - i.paid_amount).max(0),
                "status": i.status,
                "notes": i.notes,
            })
        }).collect::<Vec<_>>(),
        "payments": payments.into_iter().map(|p| {
            serde_json::json!({
                "id": p.id,
                "payment_number": p.payment_number,
                "amount": p.amount,
                "gross_amount": if p.gross_amount > 0 { p.gross_amount } else { p.amount },
                "discount_amount": p.discount_amount,
                "payment_method": p.payment_method,
                "paid_at": p.paid_at.to_rfc3339(),
                "status": p.status,
                "notes": p.notes,
            })
        }).collect::<Vec<_>>(),
        "payment_info": {
            "bank_name": payment_cfg.as_ref().map(|c| c.bank_name.clone()).unwrap_or_default(),
            "bank_account_no": payment_cfg.as_ref().map(|c| c.bank_account_no.clone()).unwrap_or_default(),
            "bank_account_name": payment_cfg.as_ref().map(|c| c.bank_account_name.clone()).unwrap_or_default(),
            "qris_merchant_name": payment_cfg.as_ref().map(|c| c.qris_merchant_name.clone()).unwrap_or_default(),
            "qris_image_url": payment_cfg.as_ref().and_then(|c| c.qris_image_filename.as_ref().map(|f| format!("/api/uploads/{f}"))),
            "instructions": payment_cfg.as_ref().map(|c| c.payment_instructions.clone()).unwrap_or_default(),
        }
    }))
}

async fn landing_info(
    headers: HeaderMap,
    Query(q): Query<LandingQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let host = headers
        .get("x-forwarded-host")
        .or_else(|| headers.get(axum::http::header::HOST))
        .and_then(|v| v.to_str().ok());
    let (tenant_opt, _) =
        resolve_tenant_from_host_or_code(&ctx.db, host, q.company_code.as_deref()).await?;

    let tenant = match tenant_opt {
        Some(t) => Some(t),
        None => tenants::Entity::find()
            .order_by_asc(tenants::Column::Id)
            .one(&ctx.db)
            .await?,
    };

    let mut packages: Vec<serde_json::Value> = Vec::new();
    let company_json = if let Some(ref t) = tenant {
        let tenant_routers = routers::Entity::find()
            .filter(routers::Column::TenantId.eq(t.id))
            .all(&ctx.db)
            .await?;
        let mut seen = std::collections::HashSet::new();
        for r in tenant_routers {
            let profs = ppp_profiles::Entity::find()
                .filter(ppp_profiles::Column::RouterId.eq(r.id))
                .filter(ppp_profiles::Column::SyncStatus.ne("pending_delete"))
                .order_by_asc(ppp_profiles::Column::MonthlyPrice)
                .order_by_asc(ppp_profiles::Column::Name)
                .all(&ctx.db)
                .await?;
            for p in profs {
                let price = p.monthly_price.unwrap_or(0);
                if price <= 0 {
                    continue;
                }
                let key = format!("{}|{}", p.name.to_lowercase(), price);
                if seen.insert(key) {
                    packages.push(serde_json::json!({
                        "id": p.id,
                        "name": p.name,
                        "rate_limit": p.rate_limit,
                        "monthly_price": price,
                        "router_name": r.hotspot_name,
                    }));
                }
            }
        }
        serde_json::json!({
            "code": t.company_code,
            "name": t.company_name,
            "phone": t.phone,
            "address": t.address,
        })
    } else {
        serde_json::json!({
            "code": "default",
            "name": "ManagISP",
            "phone": "",
            "address": "",
        })
    };

    let payment_cfg = platform_payment_settings::Entity::find()
        .order_by_asc(platform_payment_settings::Column::Id)
        .one(&ctx.db)
        .await?;

    format::json(serde_json::json!({
        "company": company_json,
        "packages": packages,
        "has_qris": payment_cfg.as_ref().and_then(|c| c.qris_image_filename.as_ref()).is_some(),
        "has_bank": payment_cfg.as_ref().is_some_and(|c| !c.bank_account_no.trim().is_empty()),
    }))
}

async fn client_me(auth: ClientAuth, State(ctx): State<AppContext>) -> Result<Response> {
    let payload = build_customer_portal_payload(&ctx.db, auth.secret, auth.router, auth.tenant).await?;
    format::json(payload)
}

async fn client_pay(
    auth: ClientAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<ClientPayReq>,
) -> Result<Response> {
    if body.amount <= 0 {
        return err_json(StatusCode::BAD_REQUEST, "Nominal pembayaran harus lebih dari 0");
    }

    let method = if body.method.trim().to_lowercase() == "qris" {
        "QRIS"
    } else {
        "Transfer Bank"
    };
    let inv_label = body
        .invoice_number
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Tagihan berjalan");
    let note = body
        .notes
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("-");

    let message = format!(
        "Konfirmasi bayar dari portal web client: {} ({}) • Metode: {} • Nominal: Rp {} • Invoice: {} • Catatan: {}",
        auth.secret.nama_pengguna.as_deref().unwrap_or(&auth.secret.name),
        auth.secret.name,
        method,
        body.amount,
        inv_label,
        note
    );

    notification_logs::ActiveModel {
        tenant_id: Set(auth.tenant.id),
        router_id: Set(Some(auth.router.id)),
        ppp_secret_id: Set(Some(auth.secret.id)),
        channel: Set("client_portal".to_string()),
        event_type: Set("payment_confirmation".to_string()),
        recipient: Set(auth.tenant.phone.clone()),
        message: Set(message),
        status: Set("pending_review".to_string()),
        error_message: Set(None),
        sent_at: Set(Utc::now().fixed_offset()),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(serde_json::json!({
        "ok": true,
        "message": "Konfirmasi pembayaran berhasil dikirim. Admin akan segera memverifikasi pembayaran Anda.",
    }))
}

async fn lookup_customer(
    State(ctx): State<AppContext>,
    Json(body): Json<CustomerLookupReq>,
) -> Result<Response> {
    let (secret, router, tenant) = match find_customer_secret(
        &ctx.db,
        &body.username,
        body.phone.as_deref(),
        body.company_code.as_deref(),
    )
    .await
    {
        Ok(v) => v,
        Err((status, msg)) => return err_json(status, msg),
    };

    let payload = build_customer_portal_payload(&ctx.db, secret, router, tenant).await?;
    format::json(payload)
}

async fn confirm_payment(
    State(ctx): State<AppContext>,
    Json(body): Json<CustomerConfirmPaymentReq>,
) -> Result<Response> {
    if body.amount <= 0 {
        return err_json(StatusCode::BAD_REQUEST, "Nominal pembayaran harus lebih dari 0");
    }

    let (secret, router, tenant) = match find_customer_secret(
        &ctx.db,
        &body.username,
        body.phone.as_deref(),
        None,
    )
    .await
    {
        Ok(v) => v,
        Err((status, msg)) => return err_json(status, msg),
    };

    let method = if body.method.trim().to_lowercase() == "qris" {
        "QRIS"
    } else {
        "Transfer Bank"
    };
    let inv_label = body
        .invoice_number
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Tagihan berjalan");
    let note = body
        .notes
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("-");

    let message = format!(
        "Konfirmasi bayar dari aplikasi mobile: {} ({}) • Metode: {} • Nominal: Rp {} • Invoice: {} • Catatan: {}",
        secret.nama_pengguna.as_deref().unwrap_or(&secret.name),
        secret.name,
        method,
        body.amount,
        inv_label,
        note
    );

    notification_logs::ActiveModel {
        tenant_id: Set(tenant.id),
        router_id: Set(Some(router.id)),
        ppp_secret_id: Set(Some(secret.id)),
        channel: Set("mobile_app".to_string()),
        event_type: Set("payment_confirmation".to_string()),
        recipient: Set(tenant.phone.clone()),
        message: Set(message.clone()),
        status: Set("pending_review".to_string()),
        error_message: Set(None),
        sent_at: Set(Utc::now().fixed_offset()),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(serde_json::json!({
        "ok": true,
        "message": "Konfirmasi pembayaran berhasil dikirim. Admin akan segera memverifikasi.",
    }))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/customer")
        .add("/landing", get(landing_info))
        .add("/me", get(client_me))
        .add("/pay", post(client_pay))
        .add("/lookup", post(lookup_customer))
        .add("/confirm-payment", post(confirm_payment))
}
