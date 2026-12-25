use sea_orm_migration::{
    prelude::*,
    schema::*,
    sea_orm::DatabaseBackend,
};

#[derive(DeriveMigrationName)]
pub struct Migration;

async fn drop_single_unique_postgres(
    manager: &SchemaManager<'_>,
    table: &str,
    col: &str,
) -> Result<(), DbErr> {
    if manager.get_database_backend() != DatabaseBackend::Postgres {
        return Ok(());
    }
    let sql = format!(
        r#"DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN (
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.conrelid = '{table}'::regclass
      AND c.contype = 'u'
      AND array_length(c.conkey, 1) = 1
      AND a.attname = '{col}'
  ) LOOP
    EXECUTE format('ALTER TABLE "{table}" DROP CONSTRAINT %I', r.conname);
  END LOOP;
END $$;"#
    );
    manager
        .get_connection()
        .execute_unprepared(&sql)
        .await?;
    Ok(())
}

async fn sync_pg_sequence(manager: &SchemaManager<'_>, table: &str) -> Result<(), DbErr> {
    if manager.get_database_backend() != DatabaseBackend::Postgres {
        return Ok(());
    }
    let sql = format!(
        "SELECT setval(pg_get_serial_sequence('{table}', 'id'), COALESCE((SELECT MAX(id) FROM {table}), 1), true);"
    );
    manager
        .get_connection()
        .execute_unprepared(&sql)
        .await?;
    Ok(())
}

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        // 1. subscription_plans
        manager
            .create_table(
                Table::create()
                    .table(SubscriptionPlans::Table)
                    .if_not_exists()
                    .col(pk_auto(SubscriptionPlans::Id))
                    .col(string_uniq(SubscriptionPlans::Code))
                    .col(string(SubscriptionPlans::Name))
                    .col(text(SubscriptionPlans::Description).default(""))
                    .col(big_integer(SubscriptionPlans::PriceMonthly).default(0))
                    .col(big_integer(SubscriptionPlans::PriceYearly).default(0))
                    .col(integer(SubscriptionPlans::TrialDays).default(14))
                    .col(integer(SubscriptionPlans::MaxRouters).default(1))
                    .col(integer(SubscriptionPlans::MaxPppSecrets).default(100))
                    .col(integer(SubscriptionPlans::MaxOlts).default(0))
                    .col(integer(SubscriptionPlans::MaxStaffUsers).default(3))
                    .col(text(SubscriptionPlans::EnabledModules).default("[]"))
                    .col(boolean(SubscriptionPlans::IsActive).default(true))
                    .col(boolean(SubscriptionPlans::IsPublic).default(true))
                    .col(integer(SubscriptionPlans::SortOrder).default(10))
                    .col(
                        timestamp_with_time_zone(SubscriptionPlans::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(SubscriptionPlans::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        // 2. tenants
        manager
            .create_table(
                Table::create()
                    .table(Tenants::Table)
                    .if_not_exists()
                    .col(pk_auto(Tenants::Id))
                    .col(string_uniq(Tenants::CompanyCode))
                    .col(string(Tenants::CompanyName))
                    .col(string_null(Tenants::Subdomain))
                    .col(string_null(Tenants::CustomDomain))
                    .col(string(Tenants::OwnerName).default(""))
                    .col(string(Tenants::Email).default(""))
                    .col(string(Tenants::Phone).default(""))
                    .col(text(Tenants::Address).default(""))
                    .col(string(Tenants::Status).default("trial"))
                    .col(timestamp_with_time_zone_null(Tenants::TrialEndsAt))
                    .col(text_null(Tenants::SuspendedReason))
                    .col(
                        timestamp_with_time_zone(Tenants::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(Tenants::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_tenants_subdomain_uniq")
                    .table(Tenants::Table)
                    .col(Tenants::Subdomain)
                    .unique()
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_tenants_custom_domain_uniq")
                    .table(Tenants::Table)
                    .col(Tenants::CustomDomain)
                    .unique()
                    .to_owned(),
            )
            .await?;

        // 3. tenant_subscriptions
        manager
            .create_table(
                Table::create()
                    .table(TenantSubscriptions::Table)
                    .if_not_exists()
                    .col(pk_auto(TenantSubscriptions::Id))
                    .col(integer(TenantSubscriptions::TenantId))
                    .col(integer(TenantSubscriptions::PlanId))
                    .col(string(TenantSubscriptions::BillingCycle).default("trial"))
                    .col(string(TenantSubscriptions::Status).default("trialing"))
                    .col(
                        timestamp_with_time_zone(TenantSubscriptions::StartedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(TenantSubscriptions::CurrentPeriodStart)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(TenantSubscriptions::CurrentPeriodEnd)
                            .default(Expr::current_timestamp()),
                    )
                    .col(timestamp_with_time_zone_null(TenantSubscriptions::GraceUntil))
                    .col(boolean(TenantSubscriptions::AutoRenew).default(true))
                    .col(
                        timestamp_with_time_zone(TenantSubscriptions::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_tenant_sub_tenant")
                            .from(TenantSubscriptions::Table, TenantSubscriptions::TenantId)
                            .to(Tenants::Table, Tenants::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_tenant_sub_plan")
                            .from(TenantSubscriptions::Table, TenantSubscriptions::PlanId)
                            .to(SubscriptionPlans::Table, SubscriptionPlans::Id)
                            .on_delete(ForeignKeyAction::Restrict),
                    )
                    .to_owned(),
            )
            .await?;

        // 4. subscription_invoices
        manager
            .create_table(
                Table::create()
                    .table(SubscriptionInvoices::Table)
                    .if_not_exists()
                    .col(pk_auto(SubscriptionInvoices::Id))
                    .col(integer(SubscriptionInvoices::TenantId))
                    .col(integer_null(SubscriptionInvoices::SubscriptionId))
                    .col(integer(SubscriptionInvoices::PlanId))
                    .col(string_uniq(SubscriptionInvoices::InvoiceNumber))
                    .col(string(SubscriptionInvoices::BillingCycle).default("monthly"))
                    .col(big_integer(SubscriptionInvoices::Amount).default(0))
                    .col(string(SubscriptionInvoices::PaymentMethod).default("mix"))
                    .col(text_null(SubscriptionInvoices::QrisPayload))
                    .col(string_null(SubscriptionInvoices::PaymentReference))
                    .col(string(SubscriptionInvoices::Status).default("unpaid"))
                    .col(string(SubscriptionInvoices::DueDate))
                    .col(timestamp_with_time_zone_null(SubscriptionInvoices::PaidAt))
                    .col(string_null(SubscriptionInvoices::ProofFilename))
                    .col(text(SubscriptionInvoices::PayerNotes).default(""))
                    .col(text(SubscriptionInvoices::AdminNotes).default(""))
                    .col(string_null(SubscriptionInvoices::VerifiedBy))
                    .col(
                        timestamp_with_time_zone(SubscriptionInvoices::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(SubscriptionInvoices::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_sub_inv_tenant")
                            .from(SubscriptionInvoices::Table, SubscriptionInvoices::TenantId)
                            .to(Tenants::Table, Tenants::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        // 5. platform_payment_settings
        manager
            .create_table(
                Table::create()
                    .table(PlatformPaymentSettings::Table)
                    .if_not_exists()
                    .col(pk_auto(PlatformPaymentSettings::Id))
                    .col(string(PlatformPaymentSettings::BankName).default(""))
                    .col(string(PlatformPaymentSettings::BankAccountNo).default(""))
                    .col(string(PlatformPaymentSettings::BankAccountName).default(""))
                    .col(string(PlatformPaymentSettings::QrisMerchantName).default("ManagISP SaaS"))
                    .col(text(PlatformPaymentSettings::QrisStaticString).default(""))
                    .col(string_null(PlatformPaymentSettings::QrisImageFilename))
                    .col(text(PlatformPaymentSettings::PaymentInstructions).default(""))
                    .col(integer(PlatformPaymentSettings::GraceDays).default(3))
                    .col(integer(PlatformPaymentSettings::TrialDays).default(14))
                    .col(string(PlatformPaymentSettings::BaseDomain).default(""))
                    .col(boolean(PlatformPaymentSettings::AllowSelfRegister).default(true))
                    .col(
                        timestamp_with_time_zone(PlatformPaymentSettings::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        // Seed default plans, default tenant #1, subscription #1, and platform settings
        let plans = [
            (
                1,
                "starter",
                "Starter RT-RW Net",
                "Paket hemat untuk RT-RW Net pemula: Hotspot Voucher, PPPoE dasar & Auto-Isolir.",
                75_000_i64,
                750_000_i64,
                14,
                1,
                100,
                0,
                3,
                r#"["hotspot","pppoe","auto_isolir","notifications","rbac"]"#,
                true,
                10,
            ),
            (
                2,
                "pro",
                "ISP Pro",
                "Paket lengkap untuk ISP berkembang: Akuntansi Double-Entry, OLT Multi-Vendor, Monitoring VLAN & Notifikasi.",
                175_000_i64,
                1_750_000_i64,
                14,
                5,
                500,
                4,
                10,
                r#"["hotspot","pppoe","auto_isolir","finance","olt","vlan","notifications","rbac","custom_domain"]"#,
                true,
                20,
            ),
            (
                3,
                "enterprise",
                "Enterprise Unlimited",
                "Tanpa batas router, pelanggan PPPoE, OLT & staf dengan dukungan penuh custom domain.",
                350_000_i64,
                3_500_000_i64,
                14,
                -1,
                -1,
                -1,
                -1,
                r#"["hotspot","pppoe","auto_isolir","finance","olt","vlan","notifications","rbac","custom_domain"]"#,
                true,
                30,
            ),
        ];

        for (id, code, name, desc, pm, py, td, mr, mp, mo, ms, mods, is_pub, ord) in plans {
            let stmt = Query::insert()
                .into_table(SubscriptionPlans::Table)
                .columns([
                    SubscriptionPlans::Id,
                    SubscriptionPlans::Code,
                    SubscriptionPlans::Name,
                    SubscriptionPlans::Description,
                    SubscriptionPlans::PriceMonthly,
                    SubscriptionPlans::PriceYearly,
                    SubscriptionPlans::TrialDays,
                    SubscriptionPlans::MaxRouters,
                    SubscriptionPlans::MaxPppSecrets,
                    SubscriptionPlans::MaxOlts,
                    SubscriptionPlans::MaxStaffUsers,
                    SubscriptionPlans::EnabledModules,
                    SubscriptionPlans::IsActive,
                    SubscriptionPlans::IsPublic,
                    SubscriptionPlans::SortOrder,
                ])
                .values_panic([
                    id.into(),
                    code.into(),
                    name.into(),
                    desc.into(),
                    pm.into(),
                    py.into(),
                    td.into(),
                    mr.into(),
                    mp.into(),
                    mo.into(),
                    ms.into(),
                    mods.into(),
                    true.into(),
                    is_pub.into(),
                    ord.into(),
                ])
                .to_owned();
            let _ = manager.exec_stmt(stmt).await;
        }

        let ins_default_tenant = Query::insert()
            .into_table(Tenants::Table)
            .columns([
                Tenants::Id,
                Tenants::CompanyCode,
                Tenants::CompanyName,
                Tenants::OwnerName,
                Tenants::Status,
            ])
            .values_panic([
                1.into(),
                "default".into(),
                "Default ISP (Utama)".into(),
                "Platform Owner".into(),
                "active".into(),
            ])
            .to_owned();
        let _ = manager.exec_stmt(ins_default_tenant).await;

        let end_2099 = if manager.get_database_backend() == DatabaseBackend::Postgres {
            Expr::cust("'2099-12-31 23:59:59+00'::timestamptz")
        } else {
            Expr::val("2099-12-31T23:59:59+00:00")
        };
        let ins_default_sub = Query::insert()
            .into_table(TenantSubscriptions::Table)
            .columns([
                TenantSubscriptions::Id,
                TenantSubscriptions::TenantId,
                TenantSubscriptions::PlanId,
                TenantSubscriptions::BillingCycle,
                TenantSubscriptions::Status,
                TenantSubscriptions::CurrentPeriodEnd,
                TenantSubscriptions::AutoRenew,
            ])
            .values_panic([
                1.into(),
                1.into(),
                3.into(),
                "yearly".into(),
                "active".into(),
                end_2099,
                true.into(),
            ])
            .to_owned();
        let _ = manager.exec_stmt(ins_default_sub).await;

        let ins_plat_pay = Query::insert()
            .into_table(PlatformPaymentSettings::Table)
            .columns([
                PlatformPaymentSettings::Id,
                PlatformPaymentSettings::BankName,
                PlatformPaymentSettings::BankAccountNo,
                PlatformPaymentSettings::BankAccountName,
                PlatformPaymentSettings::QrisMerchantName,
                PlatformPaymentSettings::PaymentInstructions,
                PlatformPaymentSettings::GraceDays,
                PlatformPaymentSettings::TrialDays,
                PlatformPaymentSettings::AllowSelfRegister,
            ])
            .values_panic([
                1.into(),
                "Bank BCA".into(),
                "".into(),
                "Admin ManagISP".into(),
                "ManagISP SaaS".into(),
                "Silakan transfer sesuai nominal tagihan atau scan QRIS, lalu unggah bukti bayar untuk verifikasi otomatis/admin.".into(),
                3.into(),
                14.into(),
                true.into(),
            ])
            .to_owned();
        let _ = manager.exec_stmt(ins_plat_pay).await;

        for tbl in [
            "subscription_plans",
            "tenants",
            "tenant_subscriptions",
            "platform_payment_settings",
        ] {
            sync_pg_sequence(manager, tbl).await?;
        }

        // 6. Add tenant_id to all existing tenant-owned tables (default = 1)
        let tenant_tables = [
            "users",
            "routers",
            "app_settings",
            "voucher_templates",
            "finance_accounts",
            "transaction_types",
            "journal_entries",
            "accounting_periods",
            "customer_invoices",
            "customer_payments",
            "olt_devices",
            "network_vlans",
            "app_roles",
            "notification_settings",
            "notification_logs",
        ];

        for tbl in tenant_tables {
            manager
                .alter_table(
                    Table::alter()
                        .table(Alias::new(tbl))
                        .add_column_if_not_exists(integer(Alias::new("tenant_id")).default(1))
                        .to_owned(),
                )
                .await?;
        }

        manager
            .alter_table(
                Table::alter()
                    .table(Users::Table)
                    .add_column_if_not_exists(boolean(Users::IsPlatformAdmin).default(false))
                    .to_owned(),
            )
            .await?;

        // Grant existing tenant #1 admins platform-admin privilege so current setup retains control
        let promote_admin = Query::update()
            .table(Users::Table)
            .value(Users::IsPlatformAdmin, true)
            .and_where(Expr::col(Users::TenantId).eq(1))
            .and_where(Expr::col(Users::Role).eq("admin"))
            .to_owned();
        manager.exec_stmt(promote_admin).await?;

        // 7. Convert single-column unique constraints to per-tenant composite uniques
        let unique_pairs = [
            ("users", "username", "idx_users_tenant_username_uniq"),
            ("routers", "session_name", "idx_routers_tenant_session_uniq"),
            ("app_settings", "key", "idx_app_settings_tenant_key_uniq"),
            ("voucher_templates", "slug", "idx_voucher_tpl_tenant_slug_uniq"),
            ("finance_accounts", "code", "idx_fin_acc_tenant_code_uniq"),
            ("transaction_types", "code", "idx_trx_type_tenant_code_uniq"),
            ("journal_entries", "entry_number", "idx_journal_tenant_num_uniq"),
            ("accounting_periods", "period_key", "idx_acc_period_tenant_key_uniq"),
            ("customer_invoices", "invoice_number", "idx_cust_inv_tenant_num_uniq"),
            ("customer_payments", "payment_number", "idx_cust_pay_tenant_num_uniq"),
            ("app_roles", "slug", "idx_app_roles_tenant_slug_uniq"),
        ];

        for (tbl, col, idx_name) in unique_pairs {
            drop_single_unique_postgres(manager, tbl, col).await?;
            manager
                .create_index(
                    Index::create()
                        .if_not_exists()
                        .name(idx_name)
                        .table(Alias::new(tbl))
                        .col(Alias::new("tenant_id"))
                        .col(Alias::new(col))
                        .unique()
                        .to_owned(),
                )
                .await?;
        }

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(Table::drop().table(PlatformPaymentSettings::Table).if_exists().to_owned())
            .await?;
        manager
            .drop_table(Table::drop().table(SubscriptionInvoices::Table).if_exists().to_owned())
            .await?;
        manager
            .drop_table(Table::drop().table(TenantSubscriptions::Table).if_exists().to_owned())
            .await?;
        manager
            .drop_table(Table::drop().table(Tenants::Table).if_exists().to_owned())
            .await?;
        manager
            .drop_table(Table::drop().table(SubscriptionPlans::Table).if_exists().to_owned())
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum SubscriptionPlans {
    Table,
    Id,
    Code,
    Name,
    Description,
    PriceMonthly,
    PriceYearly,
    TrialDays,
    MaxRouters,
    MaxPppSecrets,
    MaxOlts,
    MaxStaffUsers,
    EnabledModules,
    IsActive,
    IsPublic,
    SortOrder,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum Tenants {
    Table,
    Id,
    CompanyCode,
    CompanyName,
    Subdomain,
    CustomDomain,
    OwnerName,
    Email,
    Phone,
    Address,
    Status,
    TrialEndsAt,
    SuspendedReason,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum TenantSubscriptions {
    Table,
    Id,
    TenantId,
    PlanId,
    BillingCycle,
    Status,
    StartedAt,
    CurrentPeriodStart,
    CurrentPeriodEnd,
    GraceUntil,
    AutoRenew,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum SubscriptionInvoices {
    Table,
    Id,
    TenantId,
    SubscriptionId,
    PlanId,
    InvoiceNumber,
    BillingCycle,
    Amount,
    PaymentMethod,
    QrisPayload,
    PaymentReference,
    Status,
    DueDate,
    PaidAt,
    ProofFilename,
    PayerNotes,
    AdminNotes,
    VerifiedBy,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum PlatformPaymentSettings {
    Table,
    Id,
    BankName,
    BankAccountNo,
    BankAccountName,
    QrisMerchantName,
    QrisStaticString,
    QrisImageFilename,
    PaymentInstructions,
    GraceDays,
    TrialDays,
    BaseDomain,
    AllowSelfRegister,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum Users {
    Table,
    TenantId,
    Role,
    IsPlatformAdmin,
}
