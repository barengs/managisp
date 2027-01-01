use axum::extract::{Path, Query};
use loco_rs::prelude::*;
use serde::Deserialize;

use crate::{
    services::registration_service::{
        activate_registration, assign_registration_technician, create_registration,
        get_registration_detail, list_registrations, list_technician_options,
        suggest_pppoe_username, transition_registration_status, update_registration,
        ActivateRegistrationInput, CreateRegistrationInput, RegistrationListFilter,
        UpdateRegistrationInput,
    },
    tenant_ctx::TenantAuth,
};

#[derive(Deserialize)]
pub struct RegistrationQuery {
    pub status: Option<String>,
    pub assigned_employee_id: Option<i32>,
    pub mine: Option<bool>,
    pub search: Option<String>,
}

#[derive(Deserialize)]
pub struct CreateRegistrationPayload {
    pub customer_name: String,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub address: Option<String>,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub location_note: Option<String>,
    pub odp_info: Option<String>,
    pub router_id: Option<i32>,
    pub ppp_profile: Option<String>,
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

#[derive(Deserialize)]
pub struct UpdateRegistrationPayload {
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

#[derive(Deserialize)]
pub struct AssignTechnicianPayload {
    pub assigned_employee_id: Option<i32>,
    pub assigned_user_id: Option<i32>,
    pub scheduled_at: Option<String>,
    pub field_notes: Option<String>,
}

#[derive(Deserialize)]
pub struct StatusTransitionPayload {
    pub status: String,
    pub note: Option<String>,
    pub cancel_reason: Option<String>,
}

#[derive(Deserialize)]
pub struct ActivateRegistrationPayload {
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
    pub sync_to_router: Option<bool>,
    pub entry_date: Option<String>,
}

async fn list_registrations_handler(
    auth: TenantAuth,
    Query(q): Query<RegistrationQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let res = list_registrations(
        &ctx.db,
        auth.tenant_id(),
        RegistrationListFilter {
            status: q.status,
            assigned_employee_id: q.assigned_employee_id,
            mine: q.mine.unwrap_or(false),
            current_user_id: auth.user.id,
            search: q.search,
        },
    )
    .await?;
    format::json(res)
}

#[derive(Deserialize)]
pub struct SuggestUsernameQuery {
    pub customer_name: Option<String>,
    pub date: Option<String>,
}

async fn suggest_username_handler(
    auth: TenantAuth,
    Query(q): Query<SuggestUsernameQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let res = suggest_pppoe_username(
        &ctx.db,
        auth.tenant_id(),
        q.customer_name.as_deref().unwrap_or(""),
        q.date.as_deref(),
    )
    .await?;
    format::json(res)
}

async fn list_technicians_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let rows = list_technician_options(&ctx.db, auth.tenant_id()).await?;
    format::json(rows)
}

async fn get_registration_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_active()?;
    let detail = get_registration_detail(&ctx.db, auth.tenant_id(), id).await?;
    format::json(detail)
}

async fn create_registration_handler(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<CreateRegistrationPayload>,
) -> Result<Response> {
    auth.require_active()?;
    let created = create_registration(
        &ctx.db,
        auth.tenant_id(),
        CreateRegistrationInput {
            customer_name: body.customer_name,
            phone: body.phone.unwrap_or_default(),
            email: body.email,
            address: body.address.unwrap_or_default(),
            latitude: body.latitude,
            longitude: body.longitude,
            location_note: body.location_note,
            odp_info: body.odp_info,
            router_id: body.router_id,
            ppp_profile: body.ppp_profile.unwrap_or_default(),
            desired_username: body.desired_username,
            desired_password: body.desired_password,
            service_type: body.service_type,
            registration_fee: body.registration_fee,
            discount_amount: body.discount_amount,
            discount_reason: body.discount_reason,
            payment_mode: body.payment_mode,
            scheduled_at: body.scheduled_at,
            field_notes: body.field_notes,
        },
        Some(auth.user.id),
        &auth.user.username,
    )
    .await?;
    format::json(created)
}

async fn update_registration_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateRegistrationPayload>,
) -> Result<Response> {
    auth.require_active()?;
    let updated = update_registration(
        &ctx.db,
        auth.tenant_id(),
        id,
        UpdateRegistrationInput {
            customer_name: body.customer_name,
            phone: body.phone,
            email: body.email,
            address: body.address,
            latitude: body.latitude,
            longitude: body.longitude,
            location_note: body.location_note,
            odp_info: body.odp_info,
            router_id: body.router_id,
            ppp_profile: body.ppp_profile,
            desired_username: body.desired_username,
            desired_password: body.desired_password,
            registration_fee: body.registration_fee,
            discount_amount: body.discount_amount,
            discount_reason: body.discount_reason,
            payment_mode: body.payment_mode,
            scheduled_at: body.scheduled_at,
            field_notes: body.field_notes,
            ont_serial_number: body.ont_serial_number,
            cable_length_m: body.cable_length_m,
            odp_port: body.odp_port,
        },
    )
    .await?;
    format::json(updated)
}

async fn assign_registration_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<AssignTechnicianPayload>,
) -> Result<Response> {
    auth.require_active()?;
    let updated = assign_registration_technician(
        &ctx.db,
        auth.tenant_id(),
        id,
        body.assigned_employee_id,
        body.assigned_user_id,
        body.scheduled_at,
        body.field_notes,
        Some(auth.user.id),
        &auth.user.username,
    )
    .await?;
    format::json(updated)
}

async fn status_registration_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<StatusTransitionPayload>,
) -> Result<Response> {
    auth.require_active()?;
    let updated = transition_registration_status(
        &ctx.db,
        auth.tenant_id(),
        id,
        &body.status,
        body.note,
        body.cancel_reason,
        Some(auth.user.id),
        &auth.user.username,
    )
    .await?;
    format::json(updated)
}

async fn activate_registration_handler(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<ActivateRegistrationPayload>,
) -> Result<Response> {
    auth.require_active()?;
    let res = activate_registration(
        &ctx.db,
        auth.tenant_id(),
        id,
        ActivateRegistrationInput {
            router_id: body.router_id,
            ppp_profile: body.ppp_profile,
            username: body.username,
            password: body.password,
            ont_serial_number: body.ont_serial_number,
            cable_length_m: body.cable_length_m,
            odp_port: body.odp_port,
            field_notes: body.field_notes,
            payment_account_id: body.payment_account_id,
            payment_mode: body.payment_mode,
            sync_to_router: body.sync_to_router.unwrap_or(true),
            entry_date: body.entry_date,
        },
        Some(auth.user.id),
        &auth.user.username,
    )
    .await?;
    format::json(res)
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api")
        .add("/registrations", get(list_registrations_handler).post(create_registration_handler))
        .add("/registrations/suggest-username", get(suggest_username_handler))
        .add("/registrations/technicians", get(list_technicians_handler))
        .add("/registrations/{id}", get(get_registration_handler).put(update_registration_handler))
        .add("/registrations/{id}/assign", post(assign_registration_handler))
        .add("/registrations/{id}/status", post(status_registration_handler))
        .add("/registrations/{id}/activate", post(activate_registration_handler))
}
