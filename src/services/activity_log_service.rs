use axum::{
    extract::Request,
    http::{HeaderMap, Method},
    middleware::Next,
    response::Response,
};
use chrono::Utc;
use loco_rs::auth::jwt::JWT;
use sea_orm::{ActiveModelTrait, ColumnTrait, DatabaseConnection, EntityTrait, QueryFilter, Set};

use crate::models::{user_activity_logs, users};

#[derive(Clone)]
pub struct ActivityLogConfig {
    pub db: DatabaseConnection,
    pub jwt_secret: String,
}

pub fn extract_client_ip(headers: &HeaderMap) -> Option<String> {
    if let Some(xff) = headers.get("x-forwarded-for").and_then(|v| v.to_str().ok()) {
        let first = xff.split(',').next().map(str::trim).unwrap_or("");
        if !first.is_empty() {
            return Some(first.chars().take(64).collect());
        }
    }
    if let Some(xri) = headers.get("x-real-ip").and_then(|v| v.to_str().ok()) {
        let trimmed = xri.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.chars().take(64).collect());
        }
    }
    None
}

#[allow(clippy::too_many_arguments)]
pub async fn record_activity(
    db: &DatabaseConnection,
    tenant_id: i32,
    user_id: Option<i32>,
    username: &str,
    role: &str,
    method: &str,
    module: &str,
    action: &str,
    path: &str,
    status_code: i32,
    description: &str,
    ip_address: Option<String>,
) {
    let entry = user_activity_logs::ActiveModel {
        tenant_id: Set(tenant_id),
        user_id: Set(user_id),
        username: Set(username.chars().take(100).collect()),
        role: Set(role.chars().take(50).collect()),
        method: Set(method.chars().take(16).collect()),
        module: Set(module.chars().take(64).collect()),
        action: Set(action.chars().take(128).collect()),
        path: Set(path.chars().take(255).collect()),
        status_code: Set(status_code),
        description: Set(description.to_string()),
        ip_address: Set(ip_address),
        created_at: Set(Utc::now().fixed_offset()),
        ..Default::default()
    };

    if let Err(err) = entry.insert(db).await {
        tracing::warn!(error = %err, "Failed to record user activity log");
    }
}

fn describe_request(method: &str, path: &str) -> (String, String, String) {
    // Returns (module, action, human_description)
    if path.starts_with("/api/rbac/menus/reorder") {
        return ("rbac".into(), "reorder_menus".into(), "Mengubah urutan atau hirarki menu".into());
    }
    if path.starts_with("/api/rbac/menus") {
        let desc = match method {
            "POST" => "Menambah menu baru",
            "PUT" => "Memperbarui menu",
            "DELETE" => "Menghapus menu",
            _ => "Mengakses manajemen menu",
        };
        return ("rbac".into(), format!("{method}_menu").to_lowercase(), desc.into());
    }
    if path.starts_with("/api/rbac/users") {
        let desc = match method {
            "POST" => "Menambah user baru",
            "PUT" => "Memperbarui data/status user",
            "DELETE" => "Menghapus user",
            _ => "Mengakses data user",
        };
        return ("rbac".into(), format!("{method}_user").to_lowercase(), desc.into());
    }
    if path.starts_with("/api/rbac/roles") {
        let desc = match method {
            "POST" => "Menambah role baru",
            "PUT" => "Memperbarui role",
            "DELETE" => "Menghapus role",
            _ => "Mengakses data role",
        };
        return ("rbac".into(), format!("{method}_role").to_lowercase(), desc.into());
    }
    if path.starts_with("/api/rbac/matrix") {
        return ("rbac".into(), "save_role_matrix".into(), "Menyimpan perubahan Role Matrix".into());
    }
    if path.starts_with("/api/routers") {
        if path.contains("/system/reboot") {
            return ("network".into(), "reboot_router".into(), "Mengirim perintah reboot MikroTik".into());
        }
        if path.contains("/system/shutdown") {
            return ("network".into(), "shutdown_router".into(), "Mengirim perintah shutdown MikroTik".into());
        }
        if path.contains("/system/scheduler") {
            let desc = if path.ends_with("/toggle") {
                "Mengubah status scheduler MikroTik"
            } else if method == "DELETE" {
                "Menghapus scheduler MikroTik"
            } else {
                "Mengubah scheduler MikroTik"
            };
            return ("network".into(), "scheduler_action".into(), desc.into());
        }
        if path.contains("/firewall/connections/bulk-delete") {
            return ("network".into(), "bulk_delete_connections".into(), "Menghapus beberapa active connection firewall".into());
        }
        if path.contains("/firewall/connections") && method == "DELETE" {
            return ("network".into(), "delete_connection".into(), "Menghapus active connection firewall".into());
        }
        if path.contains("/ppp/active/bulk-delete") {
            return ("ppp".into(), "bulk_delete_ppp_active".into(), "Menghapus beberapa active connection PPPoE".into());
        }
        if path.contains("/ppp/active") && method == "DELETE" {
            return ("ppp".into(), "delete_ppp_active".into(), "Menghapus active connection PPPoE".into());
        }
        if path.contains("/ppp/isolir") {
            return ("ppp".into(), "ppp_isolir_action".into(), format!("Aksi Auto-Isolir PPPoE ({method})"));
        }
        if path.contains("/ppp/") {
            let desc = match method {
                "POST" => "Menambah/memproses data PPP",
                "PUT" => "Memperbarui data PPP",
                "DELETE" => "Menghapus data PPP",
                _ => "Aksi PPP",
            };
            return ("ppp".into(), format!("{method}_ppp").to_lowercase(), desc.into());
        }
        if path.contains("/hotspot/") {
            let desc = match method {
                "POST" => "Menambah/memproses data Hotspot",
                "PUT" => "Memperbarui data Hotspot",
                "DELETE" => "Menghapus/kick data Hotspot",
                _ => "Aksi Hotspot",
            };
            return ("hotspot".into(), format!("{method}_hotspot").to_lowercase(), desc.into());
        }
        if path.ends_with("/sync") {
            return ("routers".into(), "sync_router".into(), "Menjalankan sinkronisasi MikroTik".into());
        }
        if path.ends_with("/ping") {
            return ("routers".into(), "ping_router".into(), "Menguji koneksi (ping) ke MikroTik".into());
        }
        if path.ends_with("/logo") {
            return ("routers".into(), "upload_logo".into(), "Mengunggah logo router".into());
        }
        let desc = match method {
            "POST" => "Menambah router session baru",
            "PUT" => "Memperbarui konfigurasi router session",
            "DELETE" => "Menghapus router session",
            _ => "Aksi router",
        };
        return ("routers".into(), format!("{method}_router").to_lowercase(), desc.into());
    }
    if path.starts_with("/api/finance") {
        let desc = match method {
            "POST" => "Mencatat transaksi/data keuangan",
            "PUT" => "Memperbarui data keuangan",
            "DELETE" => "Menghapus data keuangan",
            _ => "Aksi keuangan",
        };
        return ("finance".into(), format!("{method}_finance").to_lowercase(), desc.into());
    }
    if path.starts_with("/api/olts") {
        let desc = match method {
            "POST" => "Menambah/sinkronisasi data OLT",
            "PUT" => "Memperbarui data OLT",
            "DELETE" => "Menghapus data OLT",
            _ => "Aksi OLT",
        };
        return ("olt".into(), format!("{method}_olt").to_lowercase(), desc.into());
    }
    if path.starts_with("/api/vlans") {
        let desc = match method {
            "POST" => "Menambah data VLAN",
            "PUT" => "Memperbarui data VLAN",
            "DELETE" => "Menghapus data VLAN",
            _ => "Aksi VLAN",
        };
        return ("vlan".into(), format!("{method}_vlan").to_lowercase(), desc.into());
    }
    if path.starts_with("/api/notifications") {
        return ("notifications".into(), format!("{method}_notification").to_lowercase(), "Memperbarui/mengirim notifikasi WA/Telegram".into());
    }
    if path.starts_with("/api/settings") {
        return ("settings".into(), format!("{method}_settings").to_lowercase(), "Memperbarui pengaturan / template sistem".into());
    }
    if path.starts_with("/api/saas") || path.starts_with("/api/subscription") {
        return ("saas".into(), format!("{method}_saas").to_lowercase(), "Aksi langganan / platform SaaS".into());
    }
    if path.starts_with("/api/activity-logs") {
        return ("activity_logs".into(), "cleanup_logs".into(), "Membersihkan log aktivitas pengguna".into());
    }

    ("system".into(), format!("{method}_request").to_lowercase(), format!("{method} {path}"))
}

pub async fn activity_log_middleware(
    axum::Extension(cfg): axum::Extension<ActivityLogConfig>,
    req: Request,
    next: Next,
) -> Response {
    let method = req.method().clone();
    let is_mutating = matches!(
        method,
        Method::POST | Method::PUT | Method::PATCH | Method::DELETE
    );
    let path = req.uri().path().to_string();
    let should_log = is_mutating
        && path.starts_with("/api/")
        && !path.starts_with("/api/auth/login")
        && !path.starts_with("/api/auth/register");

    if !should_log {
        return next.run(req).await;
    }

    let ip_address = extract_client_ip(req.headers());
    let bearer_token = req
        .headers()
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let response = next.run(req).await;
    let status_code = response.status().as_u16() as i32;

    if let Some(token) = bearer_token {
        let cfg_clone = cfg.clone();
        let method_str = method.as_str().to_string();
        tokio::spawn(async move {
            let Ok(claims) = JWT::new(&cfg_clone.jwt_secret).validate(&token) else {
                return;
            };
            let pid = claims.claims.pid;
            let Ok(Some(user)) = users::Entity::find()
                .filter(users::Column::Pid.eq(pid))
                .one(&cfg_clone.db)
                .await
            else {
                return;
            };
            let (module, action, description) = describe_request(&method_str, &path);
            record_activity(
                &cfg_clone.db,
                user.tenant_id,
                Some(user.id),
                &user.username,
                &user.role,
                &method_str,
                &module,
                &action,
                &path,
                status_code,
                &description,
                ip_address,
            )
            .await;
        });
    }

    response
}
