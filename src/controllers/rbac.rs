use axum::{extract::Query, http::StatusCode};
use chrono::Utc;
use loco_rs::{hash, prelude::*};
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, PaginatorTrait, QueryFilter,
    QueryOrder, Set, TransactionTrait,
};
use serde::Deserialize;
use std::collections::HashMap;
use uuid::Uuid;

use crate::{
    models::{app_menu_groups, app_menus, app_roles, role_menu_permissions, users},
    services::rbac_service::{
        ensure_default_menu_groups, ensure_default_rbac_for_tenant, slugify_group_code,
        user_has_rbac_management,
    },
    tenant_ctx::TenantAuth,
};

fn bad_request(msg: impl Into<String>) -> Result<Response> {
    Ok((
        StatusCode::BAD_REQUEST,
        axum::Json(serde_json::json!({ "error": msg.into() })),
    )
        .into_response())
}

fn forbidden(msg: impl Into<String>) -> Result<Response> {
    Ok((
        StatusCode::FORBIDDEN,
        axum::Json(serde_json::json!({ "error": msg.into() })),
    )
        .into_response())
}

async fn check_rbac_admin(db: &DatabaseConnection, user: &users::Model) -> Result<Option<Response>> {
    if user_has_rbac_management(db, user).await? {
        Ok(None)
    } else {
        Ok(Some(forbidden(
            "Anda tidak memiliki izin akses untuk manajemen User, Menu, atau Role Matrix.",
        )?))
    }
}

#[derive(Deserialize)]
pub struct CreateUserPayload {
    pub username: String,
    pub password: String,
    pub confirm_password: Option<String>,
    pub role: String,
    pub full_name: Option<String>,
    pub phone: Option<String>,
    pub active: Option<bool>,
    pub create_employee: Option<bool>,
    pub employee_position: Option<String>,
    pub employee_base_salary: Option<i64>,
}

#[derive(Deserialize)]
pub struct UpdateUserPayload {
    pub username: Option<String>,
    pub password: Option<String>,
    pub confirm_password: Option<String>,
    pub role: Option<String>,
    pub full_name: Option<String>,
    pub phone: Option<String>,
    pub active: Option<bool>,
}

#[derive(Deserialize)]
pub struct MenuGroupPayload {
    pub code: Option<String>,
    pub name: String,
    pub scope: Option<String>,
    pub sort_order: Option<i32>,
    pub is_collapsible: Option<bool>,
    pub is_active: Option<bool>,
}

#[derive(Deserialize)]
pub struct MenuGroupOrderItem {
    pub id: i32,
    pub sort_order: i32,
}

#[derive(Deserialize)]
pub struct ReorderMenuGroupsPayload {
    pub items: Vec<MenuGroupOrderItem>,
}

#[derive(Deserialize)]
pub struct DeleteMenuGroupQuery {
    pub move_to_group_id: Option<i32>,
}

#[derive(Deserialize)]
pub struct MenuPayload {
    pub parent_id: Option<i32>,
    pub group_id: Option<i32>,
    pub code: Option<String>,
    pub name: String,
    pub group_name: Option<String>,
    pub path_pattern: String,
    pub icon_name: Option<String>,
    pub sort_order: Option<i32>,
    pub is_active: Option<bool>,
}

#[derive(Deserialize)]
pub struct MenuOrderItem {
    pub id: i32,
    pub parent_id: Option<i32>,
    pub group_id: Option<i32>,
    pub sort_order: i32,
    pub group_name: Option<String>,
}

#[derive(Deserialize)]
pub struct ReorderMenusPayload {
    pub items: Vec<MenuOrderItem>,
}

#[derive(Deserialize)]
pub struct RolePayload {
    pub slug: Option<String>,
    pub name: String,
    pub description: Option<String>,
}

#[derive(Deserialize)]
pub struct MatrixCellPayload {
    pub role_id: i32,
    pub menu_id: i32,
    pub can_view: bool,
    pub can_create: bool,
    pub can_edit: bool,
    pub can_delete: bool,
}

#[derive(Deserialize)]
pub struct SaveMatrixPayload {
    pub items: Vec<MatrixCellPayload>,
}

// ---- USER MANAGEMENT ----
async fn list_users(auth: TenantAuth, State(ctx): State<AppContext>) -> Result<Response> {
    auth.require_module("rbac")?;
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    ensure_default_rbac_for_tenant(&ctx.db, auth.tenant_id()).await?;
    let rows = users::Entity::find()
        .filter(users::Column::TenantId.eq(auth.tenant_id()))
        .order_by_asc(users::Column::Id)
        .all(&ctx.db)
        .await?;
    let emp_rows = crate::models::employees::Entity::find()
        .filter(crate::models::employees::Column::TenantId.eq(auth.tenant_id()))
        .all(&ctx.db)
        .await
        .unwrap_or_default();
    let mut emp_by_uid: std::collections::HashMap<i32, (i32, String)> =
        std::collections::HashMap::new();
    for e in emp_rows {
        if let Some(uid) = e.user_id {
            emp_by_uid.insert(uid, (e.id, e.employee_code));
        }
    }
    let out: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|u| {
            let link = emp_by_uid.get(&u.id);
            serde_json::json!({
                "id": u.id,
                "tenant_id": u.tenant_id,
                "is_platform_admin": u.is_platform_admin,
                "pid": u.pid,
                "username": u.username,
                "role": u.role,
                "full_name": u.full_name,
                "phone": u.phone,
                "active": u.active,
                "created_at": u.created_at,
                "updated_at": u.updated_at,
                "linked_employee_id": link.map(|x| x.0),
                "linked_employee_code": link.map(|x| x.1.as_str()),
            })
        })
        .collect();
    format::json(out)
}

async fn create_user(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<CreateUserPayload>,
) -> Result<Response> {
    auth.require_module("rbac")?;
    auth.check_quota(&ctx.db, "staff").await?;
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let tid = auth.tenant_id();
    ensure_default_rbac_for_tenant(&ctx.db, tid).await?;

    let username = body.username.trim().to_string();
    if username.len() < 3 {
        return bad_request("Username minimal 3 karakter");
    }
    if let Err(Error::BadRequest(msg)) = crate::services::saas_service::validate_password_with_confirm(
        &body.password,
        body.confirm_password.as_deref(),
    ) {
        return bad_request(msg);
    }
    if users::Entity::find()
        .filter(users::Column::TenantId.eq(tid))
        .filter(users::Column::Username.eq(&username))
        .one(&ctx.db)
        .await?
        .is_some()
    {
        return bad_request("Username sudah digunakan di perusahaan ini");
    }

    let role_slug = body.role.trim().to_lowercase();
    if app_roles::Entity::find()
        .filter(app_roles::Column::TenantId.eq(tid))
        .filter(app_roles::Column::Slug.eq(&role_slug))
        .one(&ctx.db)
        .await?
        .is_none()
    {
        return bad_request("Role yang dipilih tidak ditemukan");
    }

    let now = Utc::now().fixed_offset();
    let pw_hash = hash::hash_password(&body.password)?;
    let created = users::ActiveModel {
        tenant_id: Set(tid),
        is_platform_admin: Set(false),
        pid: Set(Uuid::new_v4().to_string()),
        username: Set(username),
        password_hash: Set(pw_hash),
        role: Set(role_slug),
        full_name: Set(body.full_name.unwrap_or_default().trim().to_string()),
        phone: Set(body.phone.unwrap_or_default().trim().to_string()),
        active: Set(body.active.unwrap_or(true)),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    if body.create_employee.unwrap_or(false) {
        let code = crate::services::payroll_service::generate_next_employee_code(&ctx.db, tid).await?;
        let pos = body
            .employee_position
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| crate::services::payroll_service::default_position_from_role(&created.role))
            .to_string();
        let display_name = if created.full_name.trim().is_empty() {
            created.username.clone()
        } else {
            created.full_name.clone()
        };
        let _ = crate::services::payroll_service::create_employee(
            &ctx.db,
            tid,
            crate::services::payroll_service::CreateEmployeeInput {
                user_id: Some(created.id),
                employee_code: code,
                full_name: display_name,
                position: pos,
                department: None,
                phone: created.phone.clone(),
                bank_name: String::new(),
                bank_account_number: String::new(),
                bank_account_holder: String::new(),
                employment_status: if created.active { "active".into() } else { "inactive".into() },
                join_date: crate::services::finance_service::today_wib().format("%Y-%m-%d").to_string(),
                base_salary: body.employee_base_salary.unwrap_or(0).max(0),
                transport_allowance: 0,
                meal_allowance: 0,
                position_allowance: 0,
                default_deduction: 0,
                payment_account_id: None,
                notes: format!("Otomatis dibuat saat registrasi user @{}", created.username),
            },
        )
        .await?;
    }

    format::json(created)
}

async fn update_user(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<UpdateUserPayload>,
) -> Result<Response> {
    auth.require_module("rbac")?;
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let tid = auth.tenant_id();
    let existing = users::Entity::find_by_id(id)
        .filter(users::Column::TenantId.eq(tid))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    if existing.id == auth.user.id && body.active == Some(false) {
        return bad_request("Anda tidak dapat menonaktifkan akun yang sedang login");
    }

    let existing_id = existing.id;
    let mut am: users::ActiveModel = existing.into_active_model();

    if let Some(uname) = body.username {
        let trimmed = uname.trim().to_string();
        if trimmed.len() < 3 {
            return bad_request("Username minimal 3 karakter");
        }
        let dup = users::Entity::find()
            .filter(users::Column::TenantId.eq(tid))
            .filter(users::Column::Username.eq(&trimmed))
            .one(&ctx.db)
            .await?;
        if let Some(d) = dup {
            if d.id != existing_id {
                return bad_request("Username sudah dipakai pengguna lain");
            }
        }
        am.username = Set(trimmed);
    }
    if let Some(r) = body.role {
        let slug = r.trim().to_lowercase();
        if app_roles::Entity::find()
            .filter(app_roles::Column::TenantId.eq(tid))
            .filter(app_roles::Column::Slug.eq(&slug))
            .one(&ctx.db)
            .await?
            .is_none()
        {
            return bad_request("Role tidak ditemukan");
        }
        if existing_id == auth.user.id && slug != "admin" {
            return bad_request("Anda tidak dapat menurunkan role akun Anda sendiri");
        }
        am.role = Set(slug);
    }
    match body.password.as_deref().filter(|s| !s.is_empty()) {
        Some(pw) => {
            if let Err(Error::BadRequest(msg)) =
                crate::services::saas_service::validate_password_with_confirm(
                    pw,
                    body.confirm_password.as_deref(),
                )
            {
                return bad_request(msg);
            }
            am.password_hash = Set(hash::hash_password(pw)?);
        }
        None => {
            if body
                .confirm_password
                .as_deref()
                .is_some_and(|c| !c.trim().is_empty())
            {
                return bad_request("Password baru harus diisi jika konfirmasi password diisi");
            }
        }
    }
    if let Some(fnm) = body.full_name {
        am.full_name = Set(fnm.trim().to_string());
    }
    if let Some(ph) = body.phone {
        am.phone = Set(ph.trim().to_string());
    }
    if let Some(act) = body.active {
        am.active = Set(act);
    }
    am.updated_at = Set(Utc::now().fixed_offset());

    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn delete_user(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("rbac")?;
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    if id == auth.user.id {
        return bad_request("Tidak dapat menghapus akun yang sedang login");
    }
    let tid = auth.tenant_id();
    let target = users::Entity::find_by_id(id)
        .filter(users::Column::TenantId.eq(tid))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    if target.role == "admin" {
        let admin_count = users::Entity::find()
            .filter(users::Column::TenantId.eq(tid))
            .filter(users::Column::Role.eq("admin"))
            .count(&ctx.db)
            .await?;
        if admin_count <= 1 {
            return bad_request("Minimal harus tersisa 1 akun Administrator");
        }
    }
    users::Entity::delete_by_id(id).exec(&ctx.db).await?;
    format::json(serde_json::json!({ "deleted": true }))
}

// ---- MENU GROUP MANAGEMENT ----
fn normalize_group_scope(raw: Option<&str>) -> std::result::Result<String, String> {
    match raw.unwrap_or("global").trim().to_lowercase().as_str() {
        "global" | "" => Ok("global".into()),
        "router" => Ok("router".into()),
        other => Err(format!(
            "Scope grup tidak valid: '{other}'. Gunakan 'global' atau 'router'."
        )),
    }
}

async fn resolve_target_group(
    db: &DatabaseConnection,
    group_id: Option<i32>,
    group_name: Option<&str>,
) -> Result<Option<app_menu_groups::Model>> {
    if let Some(gid) = group_id.filter(|&v| v > 0) {
        let found = app_menu_groups::Entity::find_by_id(gid).one(db).await?;
        return Ok(found);
    }
    if let Some(gname) = group_name.map(str::trim).filter(|s| !s.is_empty()) {
        let groups = app_menu_groups::Entity::find().all(db).await?;
        let code = slugify_group_code(gname);
        if let Some(found) = groups
            .into_iter()
            .find(|g| g.name.eq_ignore_ascii_case(gname) || g.code == code)
        {
            return Ok(Some(found));
        }
    }
    Ok(None)
}

async fn serialize_menu_groups_with_counts(
    db: &DatabaseConnection,
) -> Result<Vec<serde_json::Value>> {
    let groups = ensure_default_menu_groups(db).await?;
    let menus = app_menus::Entity::find().all(db).await?;
    let mut counts: HashMap<i32, usize> = HashMap::new();
    for m in menus {
        if let Some(gid) = m.group_id {
            *counts.entry(gid).or_default() += 1;
        }
    }
    Ok(groups
        .into_iter()
        .map(|g| {
            let menu_count = counts.get(&g.id).copied().unwrap_or(0);
            serde_json::json!({
                "id": g.id,
                "code": g.code,
                "name": g.name,
                "scope": g.scope,
                "sort_order": g.sort_order,
                "is_collapsible": g.is_collapsible,
                "is_active": g.is_active,
                "is_system": g.is_system,
                "menu_count": menu_count,
                "created_at": g.created_at,
                "updated_at": g.updated_at,
            })
        })
        .collect())
}

async fn list_menu_groups(auth: TenantAuth, State(ctx): State<AppContext>) -> Result<Response> {
    auth.require_module("rbac")?;
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    ensure_default_rbac_for_tenant(&ctx.db, auth.tenant_id()).await?;
    let out = serialize_menu_groups_with_counts(&ctx.db).await?;
    format::json(out)
}

async fn create_menu_group(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<MenuGroupPayload>,
) -> Result<Response> {
    if !auth.is_platform_admin() {
        return forbidden("Hanya Super Admin Platform yang dapat menambah grup menu global");
    }
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let existing = ensure_default_menu_groups(&ctx.db).await?;
    let name = body.name.trim().to_string();
    if name.is_empty() {
        return bad_request("Nama grup menu wajib diisi");
    }
    let scope = match normalize_group_scope(body.scope.as_deref()) {
        Ok(s) => s,
        Err(msg) => return bad_request(msg),
    };
    let raw_code = body
        .code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&name);
    let base_code = slugify_group_code(raw_code);
    if base_code.is_empty() {
        return bad_request("Kode grup menu tidak valid");
    }
    if existing.iter().any(|g| g.code == base_code) {
        return bad_request("Kode grup menu sudah terdaftar");
    }
    let default_order = existing.iter().map(|g| g.sort_order).max().unwrap_or(0) + 10;
    let now = Utc::now().fixed_offset();
    let created = app_menu_groups::ActiveModel {
        code: Set(base_code),
        name: Set(name),
        scope: Set(scope),
        sort_order: Set(body.sort_order.unwrap_or(default_order)),
        is_collapsible: Set(body.is_collapsible.unwrap_or(false)),
        is_active: Set(body.is_active.unwrap_or(true)),
        is_system: Set(false),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(created)
}

async fn update_menu_group(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<MenuGroupPayload>,
) -> Result<Response> {
    if !auth.is_platform_admin() {
        return forbidden("Hanya Super Admin Platform yang dapat mengubah grup menu global");
    }
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let existing = app_menu_groups::Entity::find_by_id(id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let name = body.name.trim().to_string();
    if name.is_empty() {
        return bad_request("Nama grup menu wajib diisi");
    }
    let scope = match normalize_group_scope(body.scope.as_deref().or(Some(&existing.scope))) {
        Ok(s) => s,
        Err(msg) => return bad_request(msg),
    };

    if body.is_active == Some(false) {
        let has_protected = app_menus::Entity::find()
            .filter(app_menus::Column::GroupId.eq(id))
            .filter(app_menus::Column::Code.is_in(["rbac", "settings", "subscription"]))
            .count(&ctx.db)
            .await?
            > 0;
        if has_protected {
            return bad_request(
                "Grup yang memuat menu inti (RBAC, Settings, atau Langganan) tidak boleh disembunyikan. Pindahkan menu tersebut ke grup lain terlebih dahulu.",
            );
        }
    }

    let name_changed = existing.name != name;
    let now = Utc::now().fixed_offset();
    let txn = ctx.db.begin().await?;

    let mut am: app_menu_groups::ActiveModel = existing.into_active_model();
    am.name = Set(name.clone());
    am.scope = Set(scope);
    if let Some(so) = body.sort_order {
        am.sort_order = Set(so);
    }
    if let Some(coll) = body.is_collapsible {
        am.is_collapsible = Set(coll);
    }
    if let Some(act) = body.is_active {
        am.is_active = Set(act);
    }
    am.updated_at = Set(now);
    let updated = am.update(&txn).await?;

    if name_changed {
        let linked_menus = app_menus::Entity::find()
            .filter(app_menus::Column::GroupId.eq(id))
            .all(&txn)
            .await?;
        for m in linked_menus {
            let mut m_am: app_menus::ActiveModel = m.into_active_model();
            m_am.group_name = Set(name.clone());
            m_am.updated_at = Set(now);
            m_am.update(&txn).await?;
        }
    }

    txn.commit().await?;
    format::json(updated)
}

async fn delete_menu_group(
    auth: TenantAuth,
    Path(id): Path<i32>,
    Query(q): Query<DeleteMenuGroupQuery>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    if !auth.is_platform_admin() {
        return forbidden("Hanya Super Admin Platform yang dapat menghapus grup menu global");
    }
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let _existing = app_menu_groups::Entity::find_by_id(id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let total_groups = app_menu_groups::Entity::find().count(&ctx.db).await?;
    if total_groups <= 1 {
        return bad_request("Minimal harus tersisa 1 grup menu di sistem");
    }

    let menus_in_group = app_menus::Entity::find()
        .filter(app_menus::Column::GroupId.eq(id))
        .all(&ctx.db)
        .await?;

    let txn = ctx.db.begin().await?;
    if !menus_in_group.is_empty() {
        let Some(target_gid) = q.move_to_group_id.filter(|&gid| gid > 0 && gid != id) else {
            return bad_request(
                "Grup masih memiliki menu. Pindahkan menu ke grup lain atau pilih grup tujuan pemindahan terlebih dahulu.",
            );
        };
        let target_group = app_menu_groups::Entity::find_by_id(target_gid)
            .one(&txn)
            .await?
            .ok_or_else(|| Error::BadRequest("Grup tujuan pemindahan tidak ditemukan".into()))?;
        let now = Utc::now().fixed_offset();
        for m in menus_in_group {
            let mut m_am: app_menus::ActiveModel = m.into_active_model();
            m_am.group_id = Set(Some(target_group.id));
            m_am.group_name = Set(target_group.name.clone());
            m_am.updated_at = Set(now);
            m_am.update(&txn).await?;
        }
    }

    app_menu_groups::Entity::delete_by_id(id).exec(&txn).await?;
    txn.commit().await?;
    format::json(serde_json::json!({ "deleted": true }))
}

async fn reorder_menu_groups(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<ReorderMenuGroupsPayload>,
) -> Result<Response> {
    if !auth.is_platform_admin() {
        return forbidden("Hanya Super Admin Platform yang dapat mengurutkan grup menu global");
    }
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let now = Utc::now().fixed_offset();
    let txn = ctx.db.begin().await?;
    for item in body.items {
        if let Some(existing) = app_menu_groups::Entity::find_by_id(item.id).one(&txn).await? {
            let mut am: app_menu_groups::ActiveModel = existing.into_active_model();
            am.sort_order = Set(item.sort_order);
            am.updated_at = Set(now);
            am.update(&txn).await?;
        }
    }
    txn.commit().await?;
    format::json(serde_json::json!({ "reordered": true }))
}

// ---- MENU MANAGEMENT ----
async fn list_menus(auth: TenantAuth, State(ctx): State<AppContext>) -> Result<Response> {
    auth.require_module("rbac")?;
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    ensure_default_rbac_for_tenant(&ctx.db, auth.tenant_id()).await?;
    let rows = app_menus::Entity::find()
        .order_by_asc(app_menus::Column::SortOrder)
        .order_by_asc(app_menus::Column::Id)
        .all(&ctx.db)
        .await?;
    format::json(rows)
}

async fn create_menu(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<MenuPayload>,
) -> Result<Response> {
    if !auth.is_platform_admin() {
        return forbidden("Hanya Super Admin Platform yang dapat menambah menu sistem global");
    }
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let groups = ensure_default_menu_groups(&ctx.db).await?;
    let code = body
        .code
        .unwrap_or_default()
        .trim()
        .to_lowercase()
        .replace([' ', '-'], "_");
    let name = body.name.trim().to_string();
    let path = body.path_pattern.trim().to_string();
    if code.is_empty() || name.is_empty() || path.is_empty() {
        return bad_request("Kode menu, nama menu, dan path wajib diisi");
    }
    if app_menus::Entity::find()
        .filter(app_menus::Column::Code.eq(&code))
        .one(&ctx.db)
        .await?
        .is_some()
    {
        return bad_request("Kode menu sudah terdaftar");
    }
    let resolved_group = resolve_target_group(&ctx.db, body.group_id, body.group_name.as_deref())
        .await?
        .or_else(|| groups.into_iter().next());
    let Some(target_group) = resolved_group else {
        return bad_request("Grup menu tujuan tidak ditemukan");
    };
    let parent_id = body.parent_id.filter(|&pid| pid > 0);
    let now = Utc::now().fixed_offset();
    let created = app_menus::ActiveModel {
        parent_id: Set(parent_id),
        group_id: Set(Some(target_group.id)),
        code: Set(code),
        name: Set(name),
        group_name: Set(target_group.name),
        path_pattern: Set(path),
        icon_name: Set(body.icon_name.unwrap_or_else(|| "Layers".into())),
        sort_order: Set(body.sort_order.unwrap_or(50)),
        is_active: Set(body.is_active.unwrap_or(true)),
        is_system: Set(false),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    // Grant admin full access to the newly added menu
    if let Some(admin_role) = app_roles::Entity::find()
        .filter(app_roles::Column::TenantId.eq(auth.tenant_id()))
        .filter(app_roles::Column::Slug.eq("admin"))
        .one(&ctx.db)
        .await?
    {
        let _ = role_menu_permissions::ActiveModel {
            role_id: Set(admin_role.id),
            menu_id: Set(created.id),
            can_view: Set(true),
            can_create: Set(true),
            can_edit: Set(true),
            can_delete: Set(true),
            ..Default::default()
        }
        .insert(&ctx.db)
        .await;
    }

    format::json(created)
}

async fn update_menu(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<MenuPayload>,
) -> Result<Response> {
    if !auth.is_platform_admin() {
        return forbidden("Hanya Super Admin Platform yang dapat mengubah struktur menu global");
    }
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let existing = app_menus::Entity::find_by_id(id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let is_sys = existing.is_system;
    let is_rbac_menu = existing.code == "rbac";
    let menu_id = existing.id;

    if let Some(pid) = body.parent_id.filter(|&v| v > 0) {
        if pid == menu_id {
            return bad_request("Menu tidak bisa menjadi induk dirinya sendiri");
        }
        let all_menus: HashMap<i32, Option<i32>> = app_menus::Entity::find()
            .all(&ctx.db)
            .await?
            .into_iter()
            .map(|m| (m.id, m.parent_id))
            .collect();
        let mut cursor = Some(pid);
        let mut steps = 0;
        while let Some(c) = cursor {
            if c == menu_id || steps > 32 {
                return bad_request("Hirarki menu melingkar tidak diperbolehkan");
            }
            cursor = all_menus.get(&c).copied().flatten();
            steps += 1;
        }
    }

    let target_group =
        resolve_target_group(&ctx.db, body.group_id, body.group_name.as_deref()).await?;

    let mut am: app_menus::ActiveModel = existing.into_active_model();
    am.parent_id = Set(body.parent_id.filter(|&v| v > 0));
    am.name = Set(body.name.trim().to_string());
    if let Some(grp) = target_group {
        am.group_id = Set(Some(grp.id));
        am.group_name = Set(grp.name);
    } else if let Some(gn) = body.group_name.filter(|s| !s.trim().is_empty()) {
        am.group_name = Set(gn.trim().to_string());
    }
    if !is_sys {
        am.path_pattern = Set(body.path_pattern.trim().to_string());
    }
    if let Some(ic) = body.icon_name {
        am.icon_name = Set(ic);
    }
    if let Some(so) = body.sort_order {
        am.sort_order = Set(so);
    }
    if let Some(act) = body.is_active {
        if is_rbac_menu && !act {
            return bad_request("Menu User, Menu & Role Matrix tidak boleh dinonaktifkan");
        }
        am.is_active = Set(act);
    }
    am.updated_at = Set(Utc::now().fixed_offset());

    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn delete_menu(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    if !auth.is_platform_admin() {
        return forbidden("Hanya Super Admin Platform yang dapat menghapus menu global");
    }
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let existing = app_menus::Entity::find_by_id(id)
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    if existing.is_system {
        return bad_request("Menu bawaan sistem tidak dapat dihapus (nonaktifkan saja bila tidak ingin ditampilkan)");
    }
    role_menu_permissions::Entity::delete_many()
        .filter(role_menu_permissions::Column::MenuId.eq(id))
        .exec(&ctx.db)
        .await?;
    // Promote any children to top-level so they aren't orphaned
    let children = app_menus::Entity::find()
        .filter(app_menus::Column::ParentId.eq(id))
        .all(&ctx.db)
        .await?;
    for ch in children {
        let mut ch_am: app_menus::ActiveModel = ch.into_active_model();
        ch_am.parent_id = Set(None);
        ch_am.update(&ctx.db).await?;
    }
    app_menus::Entity::delete_by_id(id).exec(&ctx.db).await?;
    format::json(serde_json::json!({ "deleted": true }))
}

pub fn validate_menu_hierarchy(links: &[(i32, Option<i32>)]) -> std::result::Result<(), String> {
    let parent_map: HashMap<i32, Option<i32>> = links.iter().copied().collect();
    for &(id, _) in links {
        let mut cursor = parent_map.get(&id).copied().flatten();
        let mut visited = std::collections::HashSet::from([id]);
        while let Some(p) = cursor {
            if !visited.insert(p) {
                return Err("Hirarki melingkar (cyclic parent) pada daftar menu tidak diperbolehkan".into());
            }
            cursor = parent_map.get(&p).copied().flatten();
        }
    }
    Ok(())
}

async fn reorder_menus(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<ReorderMenusPayload>,
) -> Result<Response> {
    if !auth.is_platform_admin() {
        return forbidden("Hanya Super Admin Platform yang dapat mengurutkan menu global");
    }
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let links: Vec<(i32, Option<i32>)> = body
        .items
        .iter()
        .map(|i| (i.id, i.parent_id.filter(|&p| p > 0)))
        .collect();
    if let Err(e) = validate_menu_hierarchy(&links) {
        return bad_request(e);
    }

    let groups_by_id: HashMap<i32, app_menu_groups::Model> = app_menu_groups::Entity::find()
        .all(&ctx.db)
        .await?
        .into_iter()
        .map(|g| (g.id, g))
        .collect();

    let now = Utc::now().fixed_offset();
    let txn = ctx.db.begin().await?;
    for item in body.items {
        if let Some(existing) = app_menus::Entity::find_by_id(item.id).one(&txn).await? {
            let mut am: app_menus::ActiveModel = existing.into_active_model();
            am.parent_id = Set(item.parent_id.filter(|&p| p > 0));
            am.sort_order = Set(item.sort_order);
            if let Some(gid) = item.group_id.filter(|&v| v > 0) {
                if let Some(grp) = groups_by_id.get(&gid) {
                    am.group_id = Set(Some(grp.id));
                    am.group_name = Set(grp.name.clone());
                }
            } else if let Some(grp_name) = item.group_name.filter(|s| !s.trim().is_empty()) {
                am.group_name = Set(grp_name);
            }
            am.updated_at = Set(now);
            am.update(&txn).await?;
        }
    }
    txn.commit().await?;
    format::json(serde_json::json!({ "reordered": true }))
}

// ---- ROLE MANAGEMENT ----
async fn list_roles(auth: TenantAuth, State(ctx): State<AppContext>) -> Result<Response> {
    auth.require_module("rbac")?;
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let tid = auth.tenant_id();
    ensure_default_rbac_for_tenant(&ctx.db, tid).await?;
    let roles = app_roles::Entity::find()
        .filter(app_roles::Column::TenantId.eq(tid))
        .order_by_asc(app_roles::Column::Id)
        .all(&ctx.db)
        .await?;
    let all_users = users::Entity::find()
        .filter(users::Column::TenantId.eq(tid))
        .all(&ctx.db)
        .await?;
    let mut counts: HashMap<String, usize> = HashMap::new();
    for u in all_users {
        *counts.entry(u.role).or_default() += 1;
    }

    let out: Vec<serde_json::Value> = roles
        .into_iter()
        .map(|r| {
            let user_count = counts.get(&r.slug).copied().unwrap_or(0);
            serde_json::json!({
                "id": r.id,
                "slug": r.slug,
                "name": r.name,
                "description": r.description,
                "is_system": r.is_system,
                "user_count": user_count,
                "created_at": r.created_at,
                "updated_at": r.updated_at,
            })
        })
        .collect();
    format::json(out)
}

async fn create_role(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<RolePayload>,
) -> Result<Response> {
    auth.require_module("rbac")?;
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let tid = auth.tenant_id();
    let slug = body
        .slug
        .unwrap_or_else(|| body.name.clone())
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect::<String>()
        .trim_matches('_')
        .to_string();
    let name = body.name.trim().to_string();
    if slug.is_empty() || name.is_empty() {
        return bad_request("Slug dan nama role wajib diisi");
    }
    if app_roles::Entity::find()
        .filter(app_roles::Column::TenantId.eq(tid))
        .filter(app_roles::Column::Slug.eq(&slug))
        .one(&ctx.db)
        .await?
        .is_some()
    {
        return bad_request("Slug role sudah terdaftar");
    }

    let now = Utc::now().fixed_offset();
    let created = app_roles::ActiveModel {
        tenant_id: Set(tid),
        slug: Set(slug),
        name: Set(name),
        description: Set(body.description.unwrap_or_default()),
        is_system: Set(false),
        created_at: Set(now),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(&ctx.db)
    .await?;

    format::json(created)
}

async fn update_role(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
    Json(body): Json<RolePayload>,
) -> Result<Response> {
    auth.require_module("rbac")?;
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let existing = app_roles::Entity::find_by_id(id)
        .filter(app_roles::Column::TenantId.eq(auth.tenant_id()))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;

    let mut am: app_roles::ActiveModel = existing.into_active_model();
    am.name = Set(body.name.trim().to_string());
    if let Some(desc) = body.description {
        am.description = Set(desc);
    }
    am.updated_at = Set(Utc::now().fixed_offset());
    let updated = am.update(&ctx.db).await?;
    format::json(updated)
}

async fn delete_role(
    auth: TenantAuth,
    Path(id): Path<i32>,
    State(ctx): State<AppContext>,
) -> Result<Response> {
    auth.require_module("rbac")?;
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let tid = auth.tenant_id();
    let existing = app_roles::Entity::find_by_id(id)
        .filter(app_roles::Column::TenantId.eq(tid))
        .one(&ctx.db)
        .await?
        .ok_or(Error::NotFound)?;
    if existing.is_system {
        return bad_request("Role sistem bawaan (admin) tidak dapat dihapus");
    }
    let used = users::Entity::find()
        .filter(users::Column::TenantId.eq(tid))
        .filter(users::Column::Role.eq(&existing.slug))
        .count(&ctx.db)
        .await?;
    if used > 0 {
        return bad_request("Masih ada user dengan role ini; ubah role user terlebih dahulu");
    }
    role_menu_permissions::Entity::delete_many()
        .filter(role_menu_permissions::Column::RoleId.eq(id))
        .exec(&ctx.db)
        .await?;
    app_roles::Entity::delete_by_id(id).exec(&ctx.db).await?;
    format::json(serde_json::json!({ "deleted": true }))
}

// ---- ROLE MATRIX ----
async fn get_role_matrix(auth: TenantAuth, State(ctx): State<AppContext>) -> Result<Response> {
    auth.require_module("rbac")?;
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let tid = auth.tenant_id();
    ensure_default_rbac_for_tenant(&ctx.db, tid).await?;
    let roles = app_roles::Entity::find()
        .filter(app_roles::Column::TenantId.eq(tid))
        .order_by_asc(app_roles::Column::Id)
        .all(&ctx.db)
        .await?;
    let role_ids: Vec<i32> = roles.iter().map(|r| r.id).collect();
    let groups = serialize_menu_groups_with_counts(&ctx.db).await?;
    let menus = app_menus::Entity::find()
        .order_by_asc(app_menus::Column::SortOrder)
        .order_by_asc(app_menus::Column::Id)
        .all(&ctx.db)
        .await?;
    let permissions = if role_ids.is_empty() {
        Vec::new()
    } else {
        role_menu_permissions::Entity::find()
            .filter(role_menu_permissions::Column::RoleId.is_in(role_ids))
            .all(&ctx.db)
            .await?
    };

    format::json(serde_json::json!({
        "roles": roles,
        "groups": groups,
        "menus": menus,
        "permissions": permissions,
    }))
}

async fn save_role_matrix(
    auth: TenantAuth,
    State(ctx): State<AppContext>,
    Json(body): Json<SaveMatrixPayload>,
) -> Result<Response> {
    auth.require_module("rbac")?;
    if let Some(resp) = check_rbac_admin(&ctx.db, &auth.user).await? {
        return Ok(resp);
    }
    let tid = auth.tenant_id();
    let tenant_roles = app_roles::Entity::find()
        .filter(app_roles::Column::TenantId.eq(tid))
        .all(&ctx.db)
        .await?;
    let valid_role_ids: std::collections::HashSet<i32> = tenant_roles.iter().map(|r| r.id).collect();
    let admin_role_id = tenant_roles
        .into_iter()
        .find(|r| r.slug == "admin")
        .map(|r| r.id);
    let protected_menu_ids: Vec<i32> = app_menus::Entity::find()
        .filter(app_menus::Column::Code.is_in(["rbac", "settings", "subscription"]))
        .all(&ctx.db)
        .await?
        .into_iter()
        .map(|m| m.id)
        .collect();

    let txn = ctx.db.begin().await?;
    let role_id_list: Vec<i32> = valid_role_ids.iter().copied().collect();
    let existing = if role_id_list.is_empty() {
        Vec::new()
    } else {
        role_menu_permissions::Entity::find()
            .filter(role_menu_permissions::Column::RoleId.is_in(role_id_list))
            .all(&txn)
            .await?
    };
    let mut by_key: HashMap<(i32, i32), role_menu_permissions::Model> = existing
        .into_iter()
        .map(|p| ((p.role_id, p.menu_id), p))
        .collect();

    for item in body.items {
        if !valid_role_ids.contains(&item.role_id) {
            continue;
        }
        let is_locked_admin_cell = admin_role_id == Some(item.role_id)
            && protected_menu_ids.contains(&item.menu_id);
        let cv = if is_locked_admin_cell { true } else { item.can_view };
        let cc = if is_locked_admin_cell { true } else { item.can_create };
        let ce = if is_locked_admin_cell { true } else { item.can_edit };
        let cd = if is_locked_admin_cell { true } else { item.can_delete };

        if let Some(ex) = by_key.remove(&(item.role_id, item.menu_id)) {
            let mut am: role_menu_permissions::ActiveModel = ex.into_active_model();
            am.can_view = Set(cv);
            am.can_create = Set(cc);
            am.can_edit = Set(ce);
            am.can_delete = Set(cd);
            am.update(&txn).await?;
        } else {
            role_menu_permissions::ActiveModel {
                role_id: Set(item.role_id),
                menu_id: Set(item.menu_id),
                can_view: Set(cv),
                can_create: Set(cc),
                can_edit: Set(ce),
                can_delete: Set(cd),
                ..Default::default()
            }
            .insert(&txn)
            .await?;
        }
    }

    txn.commit().await?;
    format::json(serde_json::json!({ "saved": true }))
}

pub fn routes() -> Routes {
    Routes::new()
        .prefix("api/rbac")
        .add("/users", get(list_users).post(create_user))
        .add("/users/{id}", put(update_user).delete(delete_user))
        .add("/menu-groups", get(list_menu_groups).post(create_menu_group))
        .add("/menu-groups/reorder", put(reorder_menu_groups))
        .add(
            "/menu-groups/{id}",
            put(update_menu_group).delete(delete_menu_group),
        )
        .add("/menus", get(list_menus).post(create_menu))
        .add("/menus/reorder", put(reorder_menus))
        .add("/menus/{id}", put(update_menu).delete(delete_menu))
        .add("/roles", get(list_roles).post(create_role))
        .add("/roles/{id}", put(update_role).delete(delete_role))
        .add("/matrix", get(get_role_matrix).put(save_role_matrix))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_cyclic_menu_parent_links() {
        assert!(validate_menu_hierarchy(&[(1, None), (2, Some(1)), (3, Some(2))]).is_ok());
        assert!(validate_menu_hierarchy(&[(1, Some(1))]).is_err());
        assert!(validate_menu_hierarchy(&[(1, Some(2)), (2, Some(1))]).is_err());
    }
}
