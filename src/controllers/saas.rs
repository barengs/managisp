use axum::{
    extract::{Multipart, Path, Query},
    http::{HeaderMap, StatusCode},
};
use chrono::{Duration as ChronoDuration, Utc};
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
        platform_payment_settings, subscription_invoices, subscription_plans,
        tenant_subscriptions, tenants,
    },
    services::saas_service::{
        approve_subscription_invoice, build_dynamic_qris, create_subscription_invoice,
        get_or_create_platform_settings, get_tenant_active_subscription, get_tenant_usage,
        normalize_company_code, normalize_host_header, parse_plan_modules, provision_tenant,
        resolve_tenant_from_host_or_code, validate_password_with_confirm, ProvisionTenantInput,
        ALL_PLAN_MODULES,
    },
    tenant_ctx::{PlatformAdminAuth, TenantAuth},
};

fn bad_request(msg: impl Into<String>) -> Result<Response> {
    Ok((
        StatusCode::BAD_REQUEST,
        axum::Json(serde_json::json!({ "error": msg.into() })),
    )
        .into_response())
}

fn header_host(headers: &HeaderMap) -> Option<&str> {
    headers
        .get("x-forwarded-host")
        .or_else(|| headers.get(axum::http::header::HOST))
        .and_then(|v| v.to_str().ok())
}

#[derive(Deserialize)]
pub struct ResolveQuery {
    pub host: Option<String>,
    pub code: Option<String>,
}

async fn resolve_tenant_handler(
    headers: HeaderMap,
    Query(q): Query<ResolveQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let host_opt = q.host.as_deref().or_else(|| header_host(&headers));
    let (tenant_opt, plat_cfg) =
        resolve_tenant_from_host_or_code(&ctx.db, host_opt, q.code.as_deref()).await?;

    let tenant_json = tenant_opt.map(|t| {
        serde_json::json!({
            "id": t.id,
            "company_code": t.company_code,
            "company_name": t.company_name,
            "subdomain": t.subdomain,
            "custom_domain": t.custom_domain,
            "status": t.status,
        })
    });

    format::json(serde_json::json!({
        "resolved": tenant_json.is_some(),
        "tenant": tenant_json,
        "allow_self_register": plat_cfg.allow_self_register,
        "base_domain": plat_cfg.base_domain,
    }))
}

async fn list_public_plans(State(ctx): State<AppContext>) -> Result<Response> {
    let plans = subscription_plans::Entity::find()
        .filter(subscription_plans::Column::IsActive.eq(true))
        .filter(subscription_plans::Column::IsPublic.eq(true))
        .order_by_asc(subscription_plans::Column::SortOrder)
        .order_by_asc(subscription_plans::Column::Id)
        .all(&ctx.db)
        .await?;

    let list: Vec<serde_json::Value> = plans
        .into_iter()
        .map(|p| {
            serde_json::json!({
                "id": p.id,
                "code": p.code,
                "name": p.name,
                "description": p.description,
                "price_monthly": p.price_monthly,
                "price_yearly": p.price_yearly,
                "trial_days": p.trial_days,
                "max_routers": p.max_routers,
                "max_ppp_secrets": p.max_ppp_secrets,
                "max_olts": p.max_olts,
                "max_staff_users": p.max_staff_users,
                "enabled_modules": parse_plan_modules(&p.enabled_modules),
                "sort_order": p.sort_order,
            })
        })
        .collect();

    format::json(serde_json::json!({
        "plans": list,
        "all_modules": ALL_PLAN_MODULES,
    }))
}

// ---- TENANT SELF-SERVICE ----

async fn get_my_subscription(auth: TenantAuth, State(ctx): State<AppContext>) -> Result<Response> {
    let tid = auth.tenant_id();
    let usage = get_tenant_usage(&ctx.db, tid).await?;
    let plat_cfg = get_or_create_platform_settings(&ctx.db).await?;
    let invoices = subscription_invoices::Entity::find()
        .filter(subscription_invoices::Column::TenantId.eq(tid))
        .order_by_desc(subscription_invoices::Column::Id)
        .all(&ctx.db)
        .await?;

    let plans_map: HashMap<i32, String> = subscription_plans::Entity::find()
        .all(&ctx.db)
        .await?
        .into_iter()
        .map(|p| (p.id, p.name))
        .collect();

    let inv_out: Vec<serde_json::Value> = invoices
        .into_iter()
        .map(|inv| {
            serde_json::json!({
                "id": inv.id,
                "tenant_id": inv.tenant_id,
                "plan_id": inv.plan_id,
                "plan_name": plans_map.get(&inv.plan_id).cloned().unwrap_or_else(|| "Paket".into()),
                "invoice_number": inv.invoice_number,
                "billing_cycle": inv.billing_cycle,
                "amount": inv.amount,
                "payment_method": inv.payment_method,
                "qris_payload": inv.qris_payload,
                "payment_reference": inv.payment_reference,
                "status": inv.status,
                "due_date": inv.due_date,
                "paid_at": inv.paid_at,
                "proof_filename": inv.proof_filename,
                "payer_notes": inv.payer_notes,
                "admin_notes": inv.admin_notes,
                "verified_by": inv.verified_by,
                "created_at": inv.created_at,
            })
        })
        .collect();

    let plan_dto = auth.plan.as_ref().map(|p| {
        serde_json::json!({
            "id": p.id,
            "code": p.code,
            "name": p.name,
            "description": p.description,
            "price_monthly": p.price_monthly,
            "price_yearly": p.price_yearly,
            "max_routers": p.max_routers,
            "max_ppp_secrets": p.max_ppp_secrets,
            "max_olts": p.max_olts,
            "max_staff_users": p.max_staff_users,
            "enabled_modules": parse_plan_modules(&p.enabled_modules),
        })
    });

    format::json(serde_json::json!({
        "tenant": auth.tenant,
        "subscription": auth.subscription,
        "plan": plan_dto,
        "usage": usage,
        "enabled_modules": auth.enabled_modules,
        "all_modules": ALL_PLAN_MODULES,
        "invoices": inv_out,
        "payment_info": {
            "bank_name": plat_cfg.bank_name,
            "bank_account_no": plat_cfg.bank_account_no,
            "bank_account_name": plat_cfg.bank_account_name,
            "qris_merchant_name": plat_cfg.qris_merchant_name,
            "has_dynamic_qris": !plat_cfg.qris_static_string.trim().is_empty(),
            "qris_image_filename": plat_cfg.qris_image_filename,
            "payment_instructions": plat_cfg.payment_instructions,
            "base_domain": plat_cfg.base_domain,
        },
    }))
}

#[derive(Deserialize)]
pub struct UpdateMyTenantPayload {
    pub company_name: String,
    pub owner_name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub subdomain: Option<String>,
    pub custom_domain: Option<String>,
}

async fn update_my_tenant(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateMyTenantPayload>,
) -> Result<Response> {
    if !auth.user.role.eq_ignore_ascii_case("admin") {
        return Ok((
            StatusCode::FORBIDDEN,
            axum::Json(serde_json::json!({ "error": "Hanya Admin perusahaan yang dapat mengubah profil tenant" })),
        )
            .into_response());
    }
    if body.company_name.trim().is_empty() {
        return bad_request("Nama perusahaan tidak boleh kosong");
    }

    let tid = auth.tenant_id();
    let wants_domain = body.subdomain.as_deref().is_some_and(|s| !s.trim().is_empty())
        || body.custom_domain.as_deref().is_some_and(|s| !s.trim().is_empty());
    if wants_domain && !auth.has_module("custom_domain") && !auth.is_platform_admin() {
        return bad_request("Subdomain & Custom Domain hanya tersedia pada paket yang mendukung modul 'custom_domain'.");
    }

    let subdomain = body
        .subdomain
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(normalize_company_code)
        .transpose()?;
    if let Some(ref sub) = subdomain {
        let dup = tenants::Entity::find()
            .filter(tenants::Column::Subdomain.eq(sub))
            .filter(tenants::Column::Id.ne(tid))
            .one(&ctx.db)
            .await?;
        if dup.is_some() {
            return bad_request(format!("Subdomain '{sub}' sudah dipakai tenant lain"));
        }
    }

    let custom_domain = body
        .custom_domain
        .as_deref()
        .map(normalize_host_header)
        .filter(|s| !s.is_empty());
    if let Some(ref dom) = custom_domain {
        let dup = tenants::Entity::find()
            .filter(tenants::Column::CustomDomain.eq(dom))
            .filter(tenants::Column::Id.ne(tid))
            .one(&ctx.db)
            .await?;
        if dup.is_some() {
            return bad_request(format!("Custom domain '{dom}' sudah dipakai tenant lain"));
        }
    }

    let allow_dom = auth.has_module("custom_domain") || auth.is_platform_admin();
    let mut am: tenants::ActiveModel = auth.tenant.into_active_model();
    am.company_name = Set(body.company_name.trim().to_string());
    if let Some(v) = body.owner_name {
        am.owner_name = Set(v.trim().to_string());
    }
    if let Some(v) = body.email {
        am.email = Set(v.trim().to_string());
    }
    if let Some(v) = body.phone {
        am.phone = Set(v.trim().to_string());
    }
    if let Some(v) = body.address {
        am.address = Set(v.trim().to_string());
    }
    if allow_dom {
        am.subdomain = Set(subdomain);
        am.custom_domain = Set(custom_domain);
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

#[derive(Deserialize)]
pub struct CheckoutPayload {
    pub plan_id: i32,
    pub billing_cycle: Option<String>,  // "monthly" | "yearly"
    pub payment_method: Option<String>, // "transfer" | "qris" | "mix"
    pub payer_notes: Option<String>,
}

async fn checkout_subscription(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<CheckoutPayload>,
) -> Result<Response> {
    let inv = create_subscription_invoice(
        &ctx.db,
        auth.tenant_id(),
        body.plan_id,
        body.billing_cycle.as_deref().unwrap_or("monthly"),
        body.payment_method.as_deref().unwrap_or("mix"),
        body.payer_notes.as_deref().unwrap_or(""),
    )
    .await?;
    format::json(inv)
}

#[derive(Deserialize)]
pub struct SwitchMethodPayload {
    pub payment_method: String,
}

async fn switch_invoice_method(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<SwitchMethodPayload>,
) -> Result<Response> {
    let inv = subscription_invoices::Entity::find_by_id(id)
        .filter(subscription_invoices::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    if inv.status == "paid" || inv.status == "void" {
        return bad_request("Tagihan sudah selesai atau dibatalkan");
    }
    let method = match body.payment_method.as_str() {
        "transfer" | "qris" | "mix" => body.payment_method,
        _ => return bad_request("Metode pembayaran harus transfer, qris, atau mix"),
    };
    let plat_cfg = get_or_create_platform_settings(&ctx.db).await?;
    let amt = inv.amount;
    let cur_qr = inv.qris_payload.clone();
    let mut am: subscription_invoices::ActiveModel = inv.into_active_model();
    am.payment_method = Set(method);
    if cur_qr.is_none() && !plat_cfg.qris_static_string.trim().is_empty() {
        am.qris_payload = Set(build_dynamic_qris(&plat_cfg.qris_static_string, amt));
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn submit_invoice_proof(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    mut multipart: Multipart,
) -> Result<Response> {
    let inv = subscription_invoices::Entity::find_by_id(id)
        .filter(subscription_invoices::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    if inv.status == "paid" {
        return bad_request("Tagihan sudah lunas");
    }

    let mut proof_filename: Option<String> = inv.proof_filename.clone();
    let mut payer_notes: Option<String> = None;
    let mut payment_method: Option<String> = None;
    let mut payment_reference: Option<String> = None;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?
    {
        match field.name() {
            Some("proof") | Some("file") => {
                let bytes = field
                    .bytes()
                    .await
                    .map_err(|e| Error::BadRequest(e.to_string()))?;
                if !bytes.is_empty() {
                    if bytes.len() > 5 * 1024 * 1024 {
                        return bad_request("Ukuran bukti transfer/QRIS maksimal 5MB");
                    }
                    let is_png = bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]);
                    let is_jpg = bytes.starts_with(&[0xFF, 0xD8, 0xFF]);
                    let is_pdf = bytes.starts_with(b"%PDF");
                    if !is_png && !is_jpg && !is_pdf {
                        return bad_request("Format file bukti harus PNG, JPEG, atau PDF");
                    }
                    let ext = if is_png { "png" } else if is_jpg { "jpg" } else { "pdf" };
                    let filename = format!("saas-proof-{}.{ext}", Uuid::new_v4().simple());
                    let dir = PathBuf::from("uploads");
                    tokio::fs::create_dir_all(&dir).await?;
                    tokio::fs::write(dir.join(&filename), &bytes).await?;
                    proof_filename = Some(filename);
                }
            }
            Some("payer_notes") => {
                if let Ok(t) = field.text().await {
                    payer_notes = Some(t);
                }
            }
            Some("payment_method") => {
                if let Ok(t) = field.text().await {
                    if matches!(t.as_str(), "transfer" | "qris" | "mix") {
                        payment_method = Some(t);
                    }
                }
            }
            Some("payment_reference") => {
                if let Ok(t) = field.text().await {
                    payment_reference = Some(t);
                }
            }
            _ => {}
        }
    }

    let mut am: subscription_invoices::ActiveModel = inv.into_active_model();
    am.proof_filename = Set(proof_filename);
    if let Some(n) = payer_notes {
        am.payer_notes = Set(n.trim().to_string());
    }
    if let Some(m) = payment_method {
        am.payment_method = Set(m);
    }
    if let Some(r) = payment_reference.filter(|s| !s.trim().is_empty()) {
        am.payment_reference = Set(Some(r.trim().to_string()));
    }
    am.status = Set("pending_verification".to_string());
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

#[derive(Deserialize)]
pub struct QrisWebhookPayload {
    pub invoice_number: String,
    pub status: String, // "PAID" | "SETTLED"
    pub reference: Option<String>,
}

async fn qris_payment_webhook(
    headers: HeaderMap,
    State(ctx): State<AppContext>,
    Json(body): Json<QrisWebhookPayload>,
) -> Result<Response> {
    if let Ok(secret) = std::env::var("SAAS_WEBHOOK_SECRET") {
        if !secret.trim().is_empty() {
            let provided = headers
                .get("x-webhook-secret")
                .and_then(|v| v.to_str().ok())
                .unwrap_or("");
            if provided != secret.trim() {
                return Ok((
                    StatusCode::UNAUTHORIZED,
                    axum::Json(serde_json::json!({ "error": "Invalid webhook signature" })),
                )
                    .into_response());
            }
        }
    }

    let inv = subscription_invoices::Entity::find()
        .filter(subscription_invoices::Column::InvoiceNumber.eq(body.invoice_number.trim()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    if matches!(body.status.to_uppercase().as_str(), "PAID" | "SETTLED" | "SUCCESS")
        && inv.status != "paid"
    {
        let inv_id = inv.id;
        if let Some(r) = body.reference.filter(|s| !s.trim().is_empty()) {
            let mut am: subscription_invoices::ActiveModel = inv.into_active_model();
            am.payment_reference = Set(Some(r));
            am.update(&ctx.db).await?;
        }
        let (saved_inv, _) =
            approve_subscription_invoice(&ctx.db, inv_id, "webhook-qris", "Lunas otomatis via QRIS Gateway")
                .await?;
        return format::json(serde_json::json!({ "ok": true, "invoice": saved_inv }));
    }

    format::json(serde_json::json!({ "ok": true, "status": inv.status }))
}

// ---- PLATFORM SUPER ADMIN ENDPOINTS ----

async fn platform_overview(
    PlatformAdminAuth(_auth): PlatformAdminAuth,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let all_tenants = tenants::Entity::find().all(&ctx.db).await?;
    let total_tenants = all_tenants.len();
    let active_tenants = all_tenants.iter().filter(|t| t.status == "active").count();
    let trial_tenants = all_tenants.iter().filter(|t| t.status == "trial").count();
    let grace_tenants = all_tenants.iter().filter(|t| t.status == "grace").count();
    let suspended_tenants = all_tenants.iter().filter(|t| t.status == "suspended").count();

    let all_invs = subscription_invoices::Entity::find().all(&ctx.db).await?;
    let pending_invoices = all_invs
        .iter()
        .filter(|i| i.status == "pending_verification" || i.status == "unpaid")
        .count();
    let total_saas_revenue: i64 = all_invs
        .iter()
        .filter(|i| i.status == "paid")
        .map(|i| i.amount)
        .sum();
    let plans_count = subscription_plans::Entity::find().count(&ctx.db).await?;

    format::json(serde_json::json!({
        "total_tenants": total_tenants,
        "active_tenants": active_tenants,
        "trial_tenants": trial_tenants,
        "grace_tenants": grace_tenants,
        "suspended_tenants": suspended_tenants,
        "pending_invoices": pending_invoices,
        "total_saas_revenue": total_saas_revenue,
        "plans_count": plans_count,
    }))
}

#[derive(Deserialize)]
pub struct PlanPayload {
    pub code: Option<String>,
    pub name: String,
    pub description: Option<String>,
    pub price_monthly: i64,
    pub price_yearly: i64,
    pub trial_days: Option<i32>,
    pub max_routers: i32,
    pub max_ppp_secrets: i32,
    pub max_olts: i32,
    pub max_staff_users: i32,
    pub enabled_modules: Vec<String>,
    pub is_active: Option<bool>,
    pub is_public: Option<bool>,
    pub sort_order: Option<i32>,
}

async fn platform_list_plans(
    PlatformAdminAuth(_auth): PlatformAdminAuth,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let plans = subscription_plans::Entity::find()
        .order_by_asc(subscription_plans::Column::SortOrder)
        .order_by_asc(subscription_plans::Column::Id)
        .all(&ctx.db)
        .await?;
    let out: Vec<serde_json::Value> = plans
        .into_iter()
        .map(|p| {
            serde_json::json!({
                "id": p.id,
                "code": p.code,
                "name": p.name,
                "description": p.description,
                "price_monthly": p.price_monthly,
                "price_yearly": p.price_yearly,
                "trial_days": p.trial_days,
                "max_routers": p.max_routers,
                "max_ppp_secrets": p.max_ppp_secrets,
                "max_olts": p.max_olts,
                "max_staff_users": p.max_staff_users,
                "enabled_modules": parse_plan_modules(&p.enabled_modules),
                "is_active": p.is_active,
                "is_public": p.is_public,
                "sort_order": p.sort_order,
            })
        })
        .collect();
    format::json(serde_json::json!({
        "plans": out,
        "all_modules": ALL_PLAN_MODULES,
    }))
}

async fn platform_create_plan(
    PlatformAdminAuth(_auth): PlatformAdminAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<PlanPayload>,
) -> Result<Response> {
    let name = body.name.trim().to_string();
    if name.is_empty() {
        return bad_request("Nama paket wajib diisi");
    }
    let code = normalize_company_code(body.code.as_deref().unwrap_or(&name))?;
    if subscription_plans::Entity::find()
        .filter(subscription_plans::Column::Code.eq(&code))
        .one(&ctx.db)
        .await?
        .is_some()
    {
        return bad_request(format!("Kode paket '{code}' sudah ada"));
    }
    let mods_json = serde_json::to_string(&body.enabled_modules).unwrap_or_else(|_| "[]".into());
    let now = Utc::now().fixed_offset();
    let created = subscription_plans::ActiveModel {
        code: Set(code),
        name: Set(name),
        description: Set(body.description.unwrap_or_default()),
        price_monthly: Set(body.price_monthly.max(0)),
        price_yearly: Set(body.price_yearly.max(0)),
        trial_days: Set(body.trial_days.unwrap_or(14).max(0)),
        max_routers: Set(body.max_routers),
        max_ppp_secrets: Set(body.max_ppp_secrets),
        max_olts: Set(body.max_olts),
        max_staff_users: Set(body.max_staff_users),
        enabled_modules: Set(mods_json),
        is_active: Set(body.is_active.unwrap_or(true)),
        is_public: Set(body.is_public.unwrap_or(true)),
        sort_order: Set(body.sort_order.unwrap_or(50)),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(created)
}

async fn platform_update_plan(
    PlatformAdminAuth(_auth): PlatformAdminAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<PlanPayload>,
) -> Result<Response> {
    let name = body.name.trim().to_string();
    if name.is_empty() {
        return bad_request("Nama paket wajib diisi");
    }
    let existing = subscription_plans::Entity::find_by_id(id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    let mods_json = serde_json::to_string(&body.enabled_modules).unwrap_or_else(|_| "[]".into());
    let mut am: subscription_plans::ActiveModel = existing.into_active_model();
    am.name = Set(name);
    if let Some(d) = body.description {
        am.description = Set(d);
    }
    am.price_monthly = Set(body.price_monthly.max(0));
    am.price_yearly = Set(body.price_yearly.max(0));
    if let Some(td) = body.trial_days {
        am.trial_days = Set(td.max(0));
    }
    am.max_routers = Set(body.max_routers);
    am.max_ppp_secrets = Set(body.max_ppp_secrets);
    am.max_olts = Set(body.max_olts);
    am.max_staff_users = Set(body.max_staff_users);
    am.enabled_modules = Set(mods_json);
    if let Some(a) = body.is_active {
        am.is_active = Set(a);
    }
    if let Some(p) = body.is_public {
        am.is_public = Set(p);
    }
    if let Some(s) = body.sort_order {
        am.sort_order = Set(s);
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn platform_delete_plan(
    PlatformAdminAuth(_auth): PlatformAdminAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let used_sub = tenant_subscriptions::Entity::find()
        .filter(tenant_subscriptions::Column::PlanId.eq(id))
        .count(&ctx.db)
        .await?;
    let used_inv = subscription_invoices::Entity::find()
        .filter(subscription_invoices::Column::PlanId.eq(id))
        .count(&ctx.db)
        .await?;
    if used_sub > 0 || used_inv > 0 {
        return bad_request(
            "Paket masih dipakai oleh langganan atau riwayat tagihan tenant; nonaktifkan saja jika tidak ingin dijual lagi",
        );
    }
    subscription_plans::Entity::delete_by_id(id).exec(&ctx.db).await?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn platform_list_tenants(
    PlatformAdminAuth(_auth): PlatformAdminAuth,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let rows = tenants::Entity::find()
        .order_by_asc(tenants::Column::Id)
        .all(&ctx.db)
        .await?;
    let mut out = Vec::new();
    for t in rows {
        let (sub, plan) = get_tenant_active_subscription(&ctx.db, t.id).await?;
        let usage = get_tenant_usage(&ctx.db, t.id).await?;
        out.push(serde_json::json!({
            "tenant": t,
            "subscription": sub,
            "plan_name": plan.as_ref().map(|p| p.name.as_str()).unwrap_or("-"),
            "plan_id": plan.as_ref().map(|p| p.id),
            "usage": usage,
        }));
    }
    format::json(out)
}

#[derive(Deserialize)]
pub struct PlatformCreateTenantPayload {
    pub company_code: String,
    pub company_name: String,
    pub subdomain: Option<String>,
    pub custom_domain: Option<String>,
    pub owner_name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub admin_username: String,
    pub admin_password: String,
    pub confirm_password: Option<String>,
    pub plan_id: Option<i32>,
    pub initial_status: Option<String>, // "trial" | "active"
    pub period_days: Option<i32>,
}

async fn platform_create_tenant(
    PlatformAdminAuth(_auth): PlatformAdminAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<PlatformCreateTenantPayload>,
) -> Result<Response> {
    if let Err(Error::BadRequest(msg)) =
        validate_password_with_confirm(&body.admin_password, body.confirm_password.as_deref())
    {
        return bad_request(msg);
    }
    let (tenant, user, sub) = provision_tenant(
        &ctx.db,
        ProvisionTenantInput {
            company_code: body.company_code,
            company_name: body.company_name,
            subdomain: body.subdomain,
            custom_domain: body.custom_domain,
            owner_name: body.owner_name,
            email: body.email.unwrap_or_default(),
            phone: body.phone.unwrap_or_default(),
            address: body.address.unwrap_or_default(),
            admin_username: body.admin_username,
            admin_password: body.admin_password,
            plan_id: body.plan_id,
            initial_status: body.initial_status.unwrap_or_else(|| "active".into()),
            period_days: body.period_days,
        },
    )
    .await?;
    format::json(serde_json::json!({
        "tenant": tenant,
        "admin_username": user.username,
        "subscription": sub,
    }))
}

#[derive(Deserialize)]
pub struct PlatformUpdateTenantPayload {
    pub company_name: String,
    pub subdomain: Option<String>,
    pub custom_domain: Option<String>,
    pub owner_name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub address: Option<String>,
    pub plan_id: Option<i32>,
    pub status: Option<String>,
    pub extend_days: Option<i32>,
    pub suspended_reason: Option<String>,
}

async fn platform_update_tenant(
    PlatformAdminAuth(_auth): PlatformAdminAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<PlatformUpdateTenantPayload>,
) -> Result<Response> {
    let existing = tenants::Entity::find_by_id(id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let subdomain = body
        .subdomain
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(normalize_company_code)
        .transpose()?;
    if let Some(ref sub) = subdomain {
        if tenants::Entity::find()
            .filter(tenants::Column::Subdomain.eq(sub))
            .filter(tenants::Column::Id.ne(id))
            .one(&ctx.db)
            .await?
            .is_some()
        {
            return bad_request(format!("Subdomain '{sub}' sudah dipakai tenant lain"));
        }
    }

    let custom_domain = body
        .custom_domain
        .as_deref()
        .map(normalize_host_header)
        .filter(|s| !s.is_empty());
    if let Some(ref dom) = custom_domain {
        if tenants::Entity::find()
            .filter(tenants::Column::CustomDomain.eq(dom))
            .filter(tenants::Column::Id.ne(id))
            .one(&ctx.db)
            .await?
            .is_some()
        {
            return bad_request(format!("Custom domain '{dom}' sudah dipakai tenant lain"));
        }
    }

    let now = Utc::now().fixed_offset();
    let next_status = body.status.clone();
    let mut am: tenants::ActiveModel = existing.into_active_model();
    am.company_name = Set(body.company_name.trim().to_string());
    am.subdomain = Set(subdomain);
    am.custom_domain = Set(custom_domain);
    if let Some(v) = body.owner_name {
        am.owner_name = Set(v.trim().to_string());
    }
    if let Some(v) = body.email {
        am.email = Set(v.trim().to_string());
    }
    if let Some(v) = body.phone {
        am.phone = Set(v.trim().to_string());
    }
    if let Some(v) = body.address {
        am.address = Set(v.trim().to_string());
    }
    if let Some(ref st) = next_status {
        if matches!(st.as_str(), "trial" | "active" | "grace" | "suspended") {
            am.status = Set(st.clone());
        }
    }
    if body.suspended_reason.is_some() {
        am.suspended_reason = Set(body.suspended_reason.filter(|s| !s.trim().is_empty()));
    } else if next_status.as_deref() == Some("active") {
        am.suspended_reason = Set(None);
    }
    am.updated_at = Set(now);
    let saved = am.update(&ctx.db).await?;

    if body.plan_id.is_some() || body.extend_days.is_some() || next_status.is_some() {
        if let Some(sub) = tenant_subscriptions::Entity::find()
            .filter(tenant_subscriptions::Column::TenantId.eq(id))
            .order_by_desc(tenant_subscriptions::Column::Id)
            .one(&ctx.db)
            .await?
        {
            let cur_end = sub.current_period_end;
            let mut s_am: tenant_subscriptions::ActiveModel = sub.into_active_model();
            if let Some(pid) = body.plan_id {
                s_am.plan_id = Set(pid);
            }
            if let Some(st) = next_status {
                let mapped = match st.as_str() {
                    "trial" => "trialing",
                    "grace" => "past_due",
                    "suspended" => "suspended",
                    _ => "active",
                };
                s_am.status = Set(mapped.to_string());
            }
            if let Some(days) = body.extend_days.filter(|&d| d != 0) {
                let base = if cur_end > now { cur_end } else { now };
                s_am.current_period_end = Set(base + ChronoDuration::days(days as i64));
            }
            s_am.updated_at = Set(now);
            s_am.update(&ctx.db).await?;
        }
    }

    format::json(saved)
}

async fn platform_list_invoices(
    PlatformAdminAuth(_auth): PlatformAdminAuth,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let rows = subscription_invoices::Entity::find()
        .order_by_desc(subscription_invoices::Column::Id)
        .all(&ctx.db)
        .await?;
    let tenants_map: HashMap<i32, tenants::Model> = tenants::Entity::find()
        .all(&ctx.db)
        .await?
        .into_iter()
        .map(|t| (t.id, t))
        .collect();
    let plans_map: HashMap<i32, String> = subscription_plans::Entity::find()
        .all(&ctx.db)
        .await?
        .into_iter()
        .map(|p| (p.id, p.name))
        .collect();

    let out: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|inv| {
            let t = tenants_map.get(&inv.tenant_id);
            serde_json::json!({
                "id": inv.id,
                "tenant_id": inv.tenant_id,
                "company_code": t.map(|x| x.company_code.as_str()).unwrap_or(""),
                "company_name": t.map(|x| x.company_name.as_str()).unwrap_or(""),
                "plan_id": inv.plan_id,
                "plan_name": plans_map.get(&inv.plan_id).cloned().unwrap_or_default(),
                "invoice_number": inv.invoice_number,
                "billing_cycle": inv.billing_cycle,
                "amount": inv.amount,
                "payment_method": inv.payment_method,
                "qris_payload": inv.qris_payload,
                "payment_reference": inv.payment_reference,
                "status": inv.status,
                "due_date": inv.due_date,
                "paid_at": inv.paid_at,
                "proof_filename": inv.proof_filename,
                "payer_notes": inv.payer_notes,
                "admin_notes": inv.admin_notes,
                "verified_by": inv.verified_by,
                "created_at": inv.created_at,
            })
        })
        .collect();

    format::json(out)
}

#[derive(Deserialize)]
pub struct VerifyInvoicePayload {
    pub admin_notes: Option<String>,
}

async fn platform_approve_invoice(
    PlatformAdminAuth(auth): PlatformAdminAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<VerifyInvoicePayload>,
) -> Result<Response> {
    let (inv, sub) = approve_subscription_invoice(
        &ctx.db,
        id,
        &auth.user.username,
        body.admin_notes.as_deref().unwrap_or(""),
    )
    .await?;
    format::json(serde_json::json!({
        "approved": true,
        "invoice": inv,
        "subscription": sub,
    }))
}

async fn platform_reject_invoice(
    PlatformAdminAuth(auth): PlatformAdminAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<VerifyInvoicePayload>,
) -> Result<Response> {
    let inv = subscription_invoices::Entity::find_by_id(id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    if inv.status == "paid" {
        return bad_request("Tagihan yang sudah lunas tidak dapat ditolak");
    }
    let mut am: subscription_invoices::ActiveModel = inv.into_active_model();
    am.status = Set("unpaid".to_string());
    am.admin_notes = Set(body
        .admin_notes
        .unwrap_or_else(|| "Bukti pembayaran ditolak; silakan unggah ulang.".into()));
    am.verified_by = Set(Some(auth.user.username));
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn platform_get_payment_settings(
    PlatformAdminAuth(_auth): PlatformAdminAuth,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    let cfg = get_or_create_platform_settings(&ctx.db).await?;
    format::json(cfg)
}

#[derive(Deserialize)]
pub struct PlatformPaymentSettingsPayload {
    pub bank_name: String,
    pub bank_account_no: String,
    pub bank_account_name: String,
    pub qris_merchant_name: String,
    pub qris_static_string: Option<String>,
    pub payment_instructions: Option<String>,
    pub grace_days: Option<i32>,
    pub trial_days: Option<i32>,
    pub base_domain: Option<String>,
    pub allow_self_register: Option<bool>,
}

async fn platform_save_payment_settings(
    PlatformAdminAuth(_auth): PlatformAdminAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<PlatformPaymentSettingsPayload>,
) -> Result<Response> {
    let cfg = get_or_create_platform_settings(&ctx.db).await?;
    let mut am: platform_payment_settings::ActiveModel = cfg.into_active_model();
    am.bank_name = Set(body.bank_name.trim().to_string());
    am.bank_account_no = Set(body.bank_account_no.trim().to_string());
    am.bank_account_name = Set(body.bank_account_name.trim().to_string());
    am.qris_merchant_name = Set(body.qris_merchant_name.trim().to_string());
    if let Some(q) = body.qris_static_string {
        am.qris_static_string = Set(q.trim().to_string());
    }
    if let Some(i) = body.payment_instructions {
        am.payment_instructions = Set(i);
    }
    if let Some(g) = body.grace_days {
        am.grace_days = Set(g.clamp(0, 30));
    }
    if let Some(t) = body.trial_days {
        am.trial_days = Set(t.clamp(1, 90));
    }
    if let Some(bd) = body.base_domain {
        am.base_domain = Set(normalize_host_header(&bd));
    }
    if let Some(asr) = body.allow_self_register {
        am.allow_self_register = Set(asr);
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn platform_upload_qris_image(
    PlatformAdminAuth(_auth): PlatformAdminAuth,
    State(ctx): State<AppContext>,
    mut multipart: Multipart,
) -> Result<Response> {
    let cfg = get_or_create_platform_settings(&ctx.db).await?;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| Error::BadRequest(e.to_string()))?
    {
        if field.name() == Some("qris") || field.name() == Some("file") {
            let bytes = field
                .bytes()
                .await
                .map_err(|e| Error::BadRequest(e.to_string()))?;
            if bytes.len() > 2 * 1024 * 1024 {
                return bad_request("Gambar QRIS maksimal 2MB");
            }
            let is_png = bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47]);
            let is_jpg = bytes.starts_with(&[0xFF, 0xD8, 0xFF]);
            if !is_png && !is_jpg {
                return bad_request("Hanya format PNG atau JPEG yang diizinkan");
            }
            let ext = if is_png { "png" } else { "jpg" };
            let filename = format!("platform-qris.{ext}");
            let dir = PathBuf::from("uploads");
            tokio::fs::create_dir_all(&dir).await?;
            tokio::fs::write(dir.join(&filename), &bytes).await?;

            let mut am: platform_payment_settings::ActiveModel = cfg.into_active_model();
            am.qris_image_filename = Set(Some(filename.clone()));
            am.updated_at = Set(Utc::now().fixed_offset());
            am.update(&ctx.db).await?;
            return format::json(serde_json::json!({
                "uploaded": true,
                "filename": filename,
                "url": format!("/api/uploads/{filename}"),
            }));
        }
    }
    bad_request("Field 'qris' tidak ditemukan")
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api")
        // Public resolution & catalog
        .add("/saas/resolve", get(resolve_tenant_handler))
        .add("/saas/plans", get(list_public_plans))
        .add("/saas/webhook/qris", post(qris_payment_webhook))
        // Tenant self-service
        .add("/saas/my-subscription", get(get_my_subscription))
        .add("/saas/my-tenant", put(update_my_tenant))
        .add("/saas/checkout", post(checkout_subscription))
        .add("/saas/invoices/{id}/switch-method", post(switch_invoice_method))
        .add("/saas/invoices/{id}/proof", post(submit_invoice_proof))
        // Platform Super Admin
        .add("/platform/overview", get(platform_overview))
        .add("/platform/plans", get(platform_list_plans).post(platform_create_plan))
        .add("/platform/plans/{id}", put(platform_update_plan).delete(platform_delete_plan))
        .add("/platform/tenants", get(platform_list_tenants).post(platform_create_tenant))
        .add("/platform/tenants/{id}", put(platform_update_tenant))
        .add("/platform/invoices", get(platform_list_invoices))
        .add("/platform/invoices/{id}/approve", post(platform_approve_invoice))
        .add("/platform/invoices/{id}/reject", post(platform_reject_invoice))
        .add(
            "/platform/payment-settings",
            get(platform_get_payment_settings).put(platform_save_payment_settings),
        )
        .add("/platform/payment-settings/qris-image", post(platform_upload_qris_image))
}
