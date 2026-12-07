use chrono::Utc;
use loco_rs::{hash, prelude::*};
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, PaginatorTrait, QueryFilter, Set};
use uuid::Uuid;

use crate::models::{app_settings, users, voucher_templates};

pub const DEFAULT_TEMPLATE_HTML: &str = r#"<div class="voucher-card">
  <div class="v-header">
    {{#if logo_url}}<img src="{{logo_url}}" alt="logo" class="v-logo" />{{/if}}
    <span class="v-title">{{hotspot_name}}</span>
    <span class="v-num">[{{num}}]</span>
  </div>
  <div class="v-body">
    <div class="v-creds">
      {{#if is_vc}}
        <div class="v-label">Kode</div>
        <div class="v-code">{{username}}</div>
      {{else}}
        <div class="v-pair"><span>U:</span><strong>{{username}}</strong></div>
        <div class="v-pair"><span>P:</span><strong>{{password}}</strong></div>
      {{/if}}
    </div>
    {{#if show_qr}}<div class="v-qr">{{qrcode}}</div>{{/if}}
  </div>
  <div class="v-footer">
    <div class="v-meta">{{validity}} {{time_limit}} {{data_limit}} <strong>{{price}}</strong></div>
    <div class="v-login">{{dns_name}}</div>
  </div>
</div>"#;

pub const DEFAULT_TEMPLATE_CSS: &str = r#".voucher-card { width: 168px; border: 1px solid #111; border-radius: 3px; padding: 5px 6px; margin: 3px; font-family: Arial, sans-serif; background: #fff; color: #000; display: inline-block; vertical-align: top; box-sizing: border-box; page-break-inside: avoid; break-inside: avoid; }
.v-header { display: flex; align-items: center; gap: 4px; border-bottom: 1px solid #d4d4d8; padding-bottom: 2px; font-weight: bold; font-size: 10px; line-height: 1.2; }
.v-logo { height: 14px; object-fit: contain; }
.v-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.v-num { margin-left: auto; font-size: 9px; color: #555; font-weight: normal; }
.v-body { display: flex; align-items: center; justify-content: space-between; padding: 4px 0; gap: 5px; }
.v-creds { flex: 1; min-width: 0; text-align: center; }
.v-label { font-size: 8px; color: #555; text-transform: uppercase; letter-spacing: 0.3px; }
.v-code { border: 1px dashed #333; border-radius: 2px; font-family: monospace; font-weight: bold; font-size: 13px; padding: 2px 3px; margin-top: 1px; background: #f8fafc; word-break: break-all; }
.v-pair { font-size: 10px; text-align: left; border-bottom: 1px dotted #ddd; padding: 1px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.v-pair span { color: #555; margin-right: 2px; }
.v-qr { width: 42px; height: 42px; flex-shrink: 0; border: 1px solid #e4e4e7; padding: 1px; background: #fff; box-sizing: border-box; }
.v-qr svg { width: 100%; height: 100%; display: block; }
.v-footer { border-top: 1px solid #d4d4d8; padding-top: 2px; text-align: center; line-height: 1.25; }
.v-meta { font-size: 9.5px; }
.v-login { font-size: 8px; color: #444; }"#;

pub const THERMAL_TEMPLATE_HTML: &str = r#"<div class="voucher-thermal">
  <div class="t-head"><strong>{{hotspot_name}}</strong></div>
  <div class="t-sep">------------------------</div>
  {{#if is_vc}}
    <div>Voucher: <strong>{{username}}</strong></div>
  {{else}}
    <div>User: <strong>{{username}}</strong></div>
    <div>Pass: <strong>{{password}}</strong></div>
  {{/if}}
  <div>Valid: {{validity}} {{time_limit}} {{data_limit}}</div>
  <div>Harga: <strong>{{price}}</strong></div>
  {{#if show_qr}}<div class="t-qr">{{qrcode}}</div>{{/if}}
  <div class="t-login">http://{{dns_name}}</div>
</div>"#;

pub const THERMAL_TEMPLATE_CSS: &str = r#".voucher-thermal { width: 58mm; font-family: monospace; font-size: 12px; padding: 4px; border-bottom: 1px dashed #000; color: #000; background: #fff; text-align: center; }
.t-head { font-size: 14px; }
.t-sep { margin: 2px 0; }
.t-qr { display: flex; justify-content: center; margin: 4px 0; }
.t-login { font-size: 10px; margin-top: 4px; }"#;

pub const SMALL_TEMPLATE_HTML: &str = r#"<div class="voucher-small">
  <div class="s-top"><span>{{hotspot_name}}</span><span>{{price}}</span></div>
  <div class="s-mid">
    <div class="s-code">
      {{#if is_vc}}{{username}}{{else}}{{username}} / {{password}}{{/if}}
    </div>
    {{#if show_qr}}<div class="s-qr">{{qrcode}}</div>{{/if}}
  </div>
  <div class="s-bot">{{validity}} {{time_limit}} | {{dns_name}}</div>
</div>"#;

pub const SMALL_TEMPLATE_CSS: &str = r#".voucher-small { width: 148px; border: 1px solid #111; border-radius: 2px; padding: 4px 5px; margin: 2px; font-family: Arial, sans-serif; font-size: 10px; display: inline-block; vertical-align: top; background: #fff; color: #000; box-sizing: border-box; page-break-inside: avoid; break-inside: avoid; }
.s-top { display: flex; justify-content: space-between; font-weight: bold; font-size: 9px; border-bottom: 1px solid #d4d4d8; padding-bottom: 2px; }
.s-mid { display: flex; align-items: center; justify-content: space-between; gap: 4px; padding: 3px 0; }
.s-code { flex: 1; text-align: center; font-family: monospace; font-weight: bold; font-size: 12px; word-break: break-all; }
.s-qr { width: 32px; height: 32px; flex-shrink: 0; border: 1px solid #e4e4e7; padding: 1px; background: #fff; box-sizing: border-box; }
.s-qr svg { width: 100%; height: 100%; display: block; }
.s-bot { text-align: center; font-size: 8px; color: #444; border-top: 1px solid #d4d4d8; padding-top: 2px; }"#;

pub async fn ensure_initial_data(db: &DatabaseConnection) -> Result<()> {
    let now = Utc::now().fixed_offset();

    // Seed default admin user if empty
    let user_count = users::Entity::find().count(db).await?;
    if user_count == 0 {
        let default_user = std::env::var("MANAGISP_ADMIN_USER").unwrap_or_else(|_| "mikhmon".to_string());
        let default_pass = std::env::var("MANAGISP_ADMIN_PASS").unwrap_or_else(|_| "1234".to_string());
        let password_hash = hash::hash_password(&default_pass)?;
        users::ActiveModel {
            tenant_id: Set(1),
            is_platform_admin: Set(true),
            pid: Set(Uuid::new_v4().to_string()),
            username: Set(default_user),
            password_hash: Set(password_hash),
            role: Set("admin".to_string()),
            full_name: Set("Administrator".to_string()),
            phone: Set(String::new()),
            active: Set(true),
            created_at: Set(now),
            updated_at: Set(now),
            ..Default::default()
        }
        .insert(db)
        .await?;
    }

    // Seed default app settings
    for (k, v) in [("theme", "dark"), ("lang", "id"), ("qr_bt", "disable")] {
        let exists = app_settings::Entity::find()
            .filter(app_settings::Column::TenantId.eq(1))
            .filter(app_settings::Column::Key.eq(k))
            .one(db)
            .await?;
        if exists.is_none() {
            app_settings::ActiveModel {
                tenant_id: Set(1),
                key: Set(k.to_string()),
                value: Set(v.to_string()),
                updated_at: Set(now),
                ..Default::default()
            }
            .insert(db)
            .await?;
        }
    }

    // Seed default voucher templates
    let defaults = [
        ("default", "Default Voucher", DEFAULT_TEMPLATE_HTML, DEFAULT_TEMPLATE_CSS),
        ("thermal", "Thermal 58mm", THERMAL_TEMPLATE_HTML, THERMAL_TEMPLATE_CSS),
        ("small", "Compact Small", SMALL_TEMPLATE_HTML, SMALL_TEMPLATE_CSS),
    ];
    for (slug, name, html, css) in defaults {
        let exists = voucher_templates::Entity::find()
            .filter(voucher_templates::Column::TenantId.eq(1))
            .filter(voucher_templates::Column::Slug.eq(slug))
            .one(db)
            .await?;
        if exists.is_none() {
            voucher_templates::ActiveModel {
                tenant_id: Set(1),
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

    crate::services::finance_service::ensure_default_transaction_types(db).await?;
    crate::services::rbac_service::ensure_default_rbac(db).await?;

    Ok(())
}
