use sea_orm_migration::prelude::*;

const COMPACT_DEFAULT_HTML: &str = r#"<div class="voucher-card">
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

const COMPACT_DEFAULT_CSS: &str = r#".voucher-card { width: 168px; border: 1px solid #111; border-radius: 3px; padding: 5px 6px; margin: 3px; font-family: Arial, sans-serif; background: #fff; color: #000; display: inline-block; vertical-align: top; box-sizing: border-box; page-break-inside: avoid; break-inside: avoid; }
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

const COMPACT_SMALL_HTML: &str = r#"<div class="voucher-small">
  <div class="s-top"><span>{{hotspot_name}}</span><span>{{price}}</span></div>
  <div class="s-mid">
    <div class="s-code">
      {{#if is_vc}}{{username}}{{else}}{{username}} / {{password}}{{/if}}
    </div>
    {{#if show_qr}}<div class="s-qr">{{qrcode}}</div>{{/if}}
  </div>
  <div class="s-bot">{{validity}} {{time_limit}} | {{dns_name}}</div>
</div>"#;

const COMPACT_SMALL_CSS: &str = r#".voucher-small { width: 148px; border: 1px solid #111; border-radius: 2px; padding: 4px 5px; margin: 2px; font-family: Arial, sans-serif; font-size: 10px; display: inline-block; vertical-align: top; background: #fff; color: #000; box-sizing: border-box; page-break-inside: avoid; break-inside: avoid; }
.s-top { display: flex; justify-content: space-between; font-weight: bold; font-size: 9px; border-bottom: 1px solid #d4d4d8; padding-bottom: 2px; }
.s-mid { display: flex; align-items: center; justify-content: space-between; gap: 4px; padding: 3px 0; }
.s-code { flex: 1; text-align: center; font-family: monospace; font-weight: bold; font-size: 12px; word-break: break-all; }
.s-qr { width: 32px; height: 32px; flex-shrink: 0; border: 1px solid #e4e4e7; padding: 1px; background: #fff; box-sizing: border-box; }
.s-qr svg { width: 100%; height: 100%; display: block; }
.s-bot { text-align: center; font-size: 8px; color: #444; border-top: 1px solid #d4d4d8; padding-top: 2px; }"#;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let upd_default = Query::update()
            .table(VoucherTemplates::Table)
            .value(VoucherTemplates::HtmlBody, COMPACT_DEFAULT_HTML)
            .value(VoucherTemplates::CssBody, COMPACT_DEFAULT_CSS)
            .and_where(Expr::col(VoucherTemplates::Slug).eq("default"))
            .and_where(Expr::col(VoucherTemplates::CssBody).like("%width: 230px%"))
            .to_owned();
        manager.exec_stmt(upd_default).await?;

        let upd_small = Query::update()
            .table(VoucherTemplates::Table)
            .value(VoucherTemplates::HtmlBody, COMPACT_SMALL_HTML)
            .value(VoucherTemplates::CssBody, COMPACT_SMALL_CSS)
            .and_where(Expr::col(VoucherTemplates::Slug).eq("small"))
            .and_where(Expr::col(VoucherTemplates::CssBody).like("%width: 170px%"))
            .to_owned();
        manager.exec_stmt(upd_small).await?;

        Ok(())
    }

    async fn down(&self, _manager: &SchemaManager) -> Result<(), DbErr> {
        Ok(())
    }
}

#[derive(DeriveIden)]
enum VoucherTemplates {
    Table,
    Slug,
    HtmlBody,
    CssBody,
}
