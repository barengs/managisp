use chrono::Utc;
use loco_rs::prelude::*;
use sea_orm::{
    ActiveModelTrait, ColumnTrait, EntityTrait, QueryFilter, QueryOrder, Set,
};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

use crate::models::{app_menus, app_roles, role_menu_permissions, users};

#[derive(Debug, Clone, Serialize)]
pub struct EffectiveMenuPermission {
    pub menu_id: i32,
    pub parent_id: Option<i32>,
    pub code: String,
    pub name: String,
    pub group_name: String,
    pub path_pattern: String,
    pub icon_name: String,
    pub sort_order: i32,
    pub can_view: bool,
    pub can_create: bool,
    pub can_edit: bool,
    pub can_delete: bool,
}

fn default_roles() -> &'static [(&'static str, &'static str, &'static str, bool)] {
    &[
        ("admin", "Administrator", "Akses penuh ke seluruh menu, user, dan pengaturan sistem", true),
        ("kasir", "Kasir / Billing", "Fokus pada penagihan pelanggan, pembayaran, voucher, dan keuangan", false),
        ("noc", "NOC / Network Engineer", "Fokus pada router MikroTik, OLT, VLAN, PPPoE, dan Auto-Isolir", false),
        ("teknisi", "Teknisi Lapangan", "Monitoring status pelanggan PPPoE, OLT/ONU, dan pengecekan VLAN", false),
    ]
}

fn default_menus() -> &'static [(&'static str, &'static str, &'static str, &'static str, &'static str, i32)] {
    &[
        ("sessions", "Router Sessions", "Manajemen", "/sessions", "Layers", 10),
        ("olts", "OLT Multi-Vendor", "Manajemen", "/olts", "Cable", 20),
        ("vlans", "Monitoring VLAN", "Manajemen", "/vlans", "Network", 30),
        ("finance", "Transaksi Keuangan", "Manajemen", "/finance", "Wallet", 40),
        ("rbac", "User, Menu & Role Matrix", "Manajemen", "/rbac", "UserCog", 50),
        ("notifications", "Setting WA & Telegram", "Manajemen", "/notifications", "MessageSquare", 55),
        ("subscription", "Langganan & Paket", "Manajemen", "/subscription", "CreditCard", 58),
        ("activity_logs", "Log Aktivitas User", "Manajemen", "/activity-logs", "History", 59),
        ("settings", "Admin & Templates", "Manajemen", "/settings", "Settings", 60),
        ("finance_types", "Jenis Transaksi", "Master Data Keuangan", "/finance/master?tab=types", "Tags", 110),
        ("finance_coa", "Master COA (Akun)", "Master Data Keuangan", "/finance/master?tab=coa", "BookOpen", 120),
        ("finance_mapping", "Mapping Transaksi & COA", "Master Data Keuangan", "/finance/master?tab=mapping", "GitCompareArrows", 130),
        ("r_dashboard", "Dashboard", "Router", "/r/:routerId/dashboard", "Activity", 210),
        ("r_users", "Hotspot Users", "Router", "/r/:routerId/users", "Users", 220),
        ("r_profiles", "User Profiles", "Router", "/r/:routerId/profiles", "PieChart", 230),
        ("r_quick_print", "Quick Print", "Router", "/r/:routerId/quick-print", "Printer", 240),
        ("r_vouchers", "Voucher Batches", "Router", "/r/:routerId/vouchers", "Ticket", 250),
        ("r_active", "Active / Hosts / IP", "Router", "/r/:routerId/active", "Wifi", 260),
        ("r_ppp", "PPP (Secret & Active)", "Router", "/r/:routerId/ppp", "Shield", 270),
        ("r_olts", "OLT & Monitoring ONU", "Router", "/r/:routerId/olts", "Cable", 280),
        ("r_vlans", "Monitoring VLAN", "Router", "/r/:routerId/vlans", "Network", 290),
        ("r_auto_isolir", "Auto Isolir PPPoE", "Router", "/r/:routerId/auto-isolir", "ShieldAlert", 300),
        ("r_finance", "Keuangan & Tunggakan", "Router", "/r/:routerId/finance", "Wallet", 310),
        ("r_network", "DHCP, Traffic & Sys", "Router", "/r/:routerId/network", "Network", 320),
        ("r_reports", "Sales Report", "Router", "/r/:routerId/reports", "BarChart3", 330),
    ]
}

fn preset_allow(role_slug: &str, menu_code: &str) -> (bool, bool, bool, bool) {
    match role_slug {
        "admin" => (true, true, true, true),
        "kasir" => match menu_code {
            "sessions" | "r_dashboard" | "r_ppp" | "r_reports" => (true, false, false, false),
            "finance" | "finance_types" | "finance_coa" | "finance_mapping" | "r_finance"
            | "r_quick_print" | "r_vouchers" => (true, true, true, false),
            _ => (false, false, false, false),
        },
        "noc" => match menu_code {
            "sessions" | "olts" | "vlans" | "r_dashboard" | "r_active" | "r_ppp" | "r_olts"
            | "r_vlans" | "r_auto_isolir" | "r_network" | "r_users" | "r_profiles" => {
                (true, true, true, true)
            }
            _ => (false, false, false, false),
        },
        "teknisi" => match menu_code {
            "olts" | "vlans" | "r_dashboard" | "r_active" | "r_ppp" | "r_olts" | "r_vlans" => {
                (true, false, true, false)
            }
            _ => (false, false, false, false),
        },
        _ => (false, false, false, false),
    }
}

pub async fn ensure_default_rbac(db: &DatabaseConnection) -> Result<()> {
    ensure_default_rbac_for_tenant(db, 1).await
}

pub async fn ensure_default_rbac_for_tenant(db: &DatabaseConnection, tenant_id: i32) -> Result<()> {
    let now = Utc::now().fixed_offset();

    let existing_roles = app_roles::Entity::find()
        .filter(app_roles::Column::TenantId.eq(tenant_id))
        .all(db)
        .await?;
    let mut role_map: HashMap<String, app_roles::Model> = existing_roles
        .into_iter()
        .map(|r| (r.slug.clone(), r))
        .collect();

    for &(slug, name, desc, is_sys) in default_roles() {
        if !role_map.contains_key(slug) {
            let inserted = app_roles::ActiveModel {
                tenant_id: Set(tenant_id),
                slug: Set(slug.into()),
                name: Set(name.into()),
                description: Set(desc.into()),
                is_system: Set(is_sys),
                created_at: Set(now),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?;
            role_map.insert(slug.into(), inserted);
        }
    }

    let existing_menus = app_menus::Entity::find().all(db).await?;
    let mut menu_map: HashMap<String, app_menus::Model> = existing_menus
        .into_iter()
        .map(|m| (m.code.clone(), m))
        .collect();

    for &(code, name, group, path, icon, order) in default_menus() {
        if !menu_map.contains_key(code) {
            let inserted = app_menus::ActiveModel {
                parent_id: Set(None),
                code: Set(code.into()),
                name: Set(name.into()),
                group_name: Set(group.into()),
                path_pattern: Set(path.into()),
                icon_name: Set(icon.into()),
                sort_order: Set(order),
                is_active: Set(true),
                is_system: Set(true),
                created_at: Set(now),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?;
            menu_map.insert(code.into(), inserted);
        }
    }

    let all_perms = role_menu_permissions::Entity::find().all(db).await?;
    let perm_keys: HashSet<(i32, i32)> =
        all_perms.into_iter().map(|p| (p.role_id, p.menu_id)).collect();

    // Seed matrix cells if missing (for admin always seed missing menus; for others seed when role has 0 entries yet)
    let roles_with_any: HashSet<i32> = perm_keys.iter().map(|&(rid, _)| rid).collect();

    for (slug, role) in &role_map {
        let should_seed_role = slug == "admin" || !roles_with_any.contains(&role.id);
        if !should_seed_role {
            continue;
        }
        for (code, menu) in &menu_map {
            if perm_keys.contains(&(role.id, menu.id)) {
                continue;
            }
            let (cv, cc, ce, cd) = preset_allow(slug, code);
            role_menu_permissions::ActiveModel {
                role_id: Set(role.id),
                menu_id: Set(menu.id),
                can_view: Set(cv),
                can_create: Set(cc),
                can_edit: Set(ce),
                can_delete: Set(cd),
                ..Default::default()
            }
            .insert(db)
            .await?;
        }
    }

    Ok(())
}

pub async fn get_effective_menu_permissions(
    db: &DatabaseConnection,
    role_slug: &str,
) -> Result<Vec<EffectiveMenuPermission>> {
    get_effective_menu_permissions_for_tenant(db, 1, role_slug).await
}

pub async fn get_effective_menu_permissions_for_tenant(
    db: &DatabaseConnection,
    tenant_id: i32,
    role_slug: &str,
) -> Result<Vec<EffectiveMenuPermission>> {
    ensure_default_rbac_for_tenant(db, tenant_id).await?;
    let role_opt = app_roles::Entity::find()
        .filter(app_roles::Column::TenantId.eq(tenant_id))
        .filter(app_roles::Column::Slug.eq(role_slug))
        .one(db)
        .await?;

    let menus = app_menus::Entity::find()
        .filter(app_menus::Column::IsActive.eq(true))
        .order_by_asc(app_menus::Column::SortOrder)
        .order_by_asc(app_menus::Column::Id)
        .all(db)
        .await?;

    let perm_map: HashMap<i32, role_menu_permissions::Model> = if let Some(role) = role_opt {
        role_menu_permissions::Entity::find()
            .filter(role_menu_permissions::Column::RoleId.eq(role.id))
            .all(db)
            .await?
            .into_iter()
            .map(|p| (p.menu_id, p))
            .collect()
    } else {
        HashMap::new()
    };

    let is_admin = role_slug.eq_ignore_ascii_case("admin");

    Ok(menus
        .into_iter()
        .map(|m| {
            let p = perm_map.get(&m.id);
            let safety_admin = is_admin && (m.code == "rbac" || m.code == "settings" || m.code == "subscription");
            EffectiveMenuPermission {
                menu_id: m.id,
                parent_id: m.parent_id,
                code: m.code,
                name: m.name,
                group_name: m.group_name,
                path_pattern: m.path_pattern,
                icon_name: m.icon_name,
                sort_order: m.sort_order,
                can_view: safety_admin || p.is_some_and(|x| x.can_view),
                can_create: safety_admin || p.is_some_and(|x| x.can_create),
                can_edit: safety_admin || p.is_some_and(|x| x.can_edit),
                can_delete: safety_admin || p.is_some_and(|x| x.can_delete),
            }
        })
        .collect())
}

pub async fn user_has_rbac_management(db: &DatabaseConnection, user: &users::Model) -> Result<bool> {
    if user.role.eq_ignore_ascii_case("admin") {
        return Ok(true);
    }
    let perms = get_effective_menu_permissions_for_tenant(db, user.tenant_id, &user.role).await?;
    Ok(perms.into_iter().any(|p| p.code == "rbac" && (p.can_view || p.can_edit)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_role_matrix_grants_full_access_to_admin_and_scopes_kasir_noc() {
        assert_eq!(preset_allow("admin", "rbac"), (true, true, true, true));
        assert_eq!(preset_allow("kasir", "finance"), (true, true, true, false));
        assert_eq!(preset_allow("kasir", "rbac"), (false, false, false, false));
        assert_eq!(preset_allow("noc", "olts"), (true, true, true, true));
        assert_eq!(preset_allow("noc", "finance"), (false, false, false, false));
        assert_eq!(preset_allow("teknisi", "vlans"), (true, false, true, false));
    }
}
