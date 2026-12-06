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
        <div class="v-label">Kode Voucher</div>
        <div class="v-code">{{username}}</div>
      {{else}}
        <div class="v-row">
          <div><div class="v-label">Username</div><div class="v-box">{{username}}</div></div>
          <div><div class="v-label">Password</div><div class="v-box">{{password}}</div></div>
        </div>
      {{/if}}
    </div>
    {{#if show_qr}}<div class="v-qr">{{qrcode}}</div>{{/if}}
  </div>
  <div class="v-footer">
    <div class="v-meta">{{validity}} {{time_limit}} {{data_limit}} <strong>{{price}}</strong></div>
    <div class="v-login">Login: http://{{dns_name}}</div>
  </div>
</div>"#;

pub const DEFAULT_TEMPLATE_CSS: &str = r#".voucher-card { width: 230px; border: 2px solid #111; padding: 6px; margin: 3px; font-family: Arial, sans-serif; background: #fff; color: #000; display: inline-block; vertical-align: top; }
.v-header { display: flex; align-items: center; gap: 6px; border-bottom: 1px solid #111; padding-bottom: 4px; font-weight: bold; font-size: 13px; }
.v-logo { height: 24px; object-fit: contain; }
.v-num { margin-left: auto; font-size: 11px; }
.v-body { display: flex; align-items: center; justify-content: space-between; padding: 6px 0; gap: 6px; }
.v-creds { flex: 1; text-align: center; }
.v-label { font-size: 10px; color: #444; }
.v-code { border: 1px solid #111; font-weight: bold; font-size: 16px; padding: 3px; margin-top: 2px; }
.v-row { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
.v-box { border: 1px solid #111; font-weight: bold; font-size: 13px; padding: 2px; }
.v-qr { width: 72px; height: 72px; }
.v-footer { border-top: 1px solid #111; padding-top: 4px; text-align: center; }
.v-meta { font-size: 13px; }
.v-login { font-size: 10px; font-weight: bold; }"#;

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
  {{#if is_vc}}
    <div class="s-code">{{username}}</div>
  {{else}}
    <div class="s-code">{{username}} / {{password}}</div>
  {{/if}}
  <div class="s-bot">{{validity}} {{time_limit}} | {{dns_name}}</div>
</div>"#;

pub const SMALL_TEMPLATE_CSS: &str = r#".voucher-small { width: 170px; border: 1px solid #111; padding: 4px; margin: 2px; font-family: Arial, sans-serif; font-size: 11px; display: inline-block; background: #fff; color: #000; }
.s-top { display: flex; justify-content: space-between; font-weight: bold; border-bottom: 1px solid #ccc; padding-bottom: 2px; }
.s-code { text-align: center; font-weight: bold; font-size: 14px; padding: 4px 0; }
.s-bot { text-align: center; font-size: 9px; color: #333; }"#;

pub async fn ensure_initial_data(db: &DatabaseConnection) -> Result<()> {
    let now = Utc::now().fixed_offset();

    // Seed default admin user if empty
    let user_count = users::Entity::find().count(db).await?;
    if user_count == 0 {
        let default_user = std::env::var("MANAGISP_ADMIN_USER").unwrap_or_else(|_| "mikhmon".to_string());
        let default_pass = std::env::var("MANAGISP_ADMIN_PASS").unwrap_or_else(|_| "1234".to_string());
        let password_hash = hash::hash_password(&default_pass)?;
        users::ActiveModel {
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
            .filter(app_settings::Column::Key.eq(k))
            .one(db)
            .await?;
        if exists.is_none() {
            app_settings::ActiveModel {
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
            .filter(voucher_templates::Column::Slug.eq(slug))
            .one(db)
            .await?;
        if exists.is_none() {
            voucher_templates::ActiveModel {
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
