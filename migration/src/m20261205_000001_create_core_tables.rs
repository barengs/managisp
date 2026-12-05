use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        // 1. users (Admin accounts with Argon2id hash)
        manager
            .create_table(
                Table::create()
                    .table(Users::Table)
                    .if_not_exists()
                    .col(pk_auto(Users::Id))
                    .col(string_uniq(Users::Pid))
                    .col(string_uniq(Users::Username))
                    .col(string(Users::PasswordHash))
                    .col(string(Users::Role).default("admin"))
                    .col(timestamp_with_time_zone(Users::CreatedAt).default(Expr::current_timestamp()))
                    .col(timestamp_with_time_zone(Users::UpdatedAt).default(Expr::current_timestamp()))
                    .to_owned(),
            )
            .await?;

        // 2. routers (Multi-router sessions replacing include/config.php)
        manager
            .create_table(
                Table::create()
                    .table(Routers::Table)
                    .if_not_exists()
                    .col(pk_auto(Routers::Id))
                    .col(string_uniq(Routers::SessionName))
                    .col(string(Routers::Host))
                    .col(integer(Routers::Port).default(8728))
                    .col(boolean(Routers::UseSsl).default(false))
                    .col(string(Routers::ApiUser))
                    .col(text(Routers::ApiPasswordEnc))
                    .col(string(Routers::HotspotName))
                    .col(string(Routers::DnsName))
                    .col(string(Routers::Currency).default("Rp"))
                    .col(integer(Routers::AutoReloadSec).default(10))
                    .col(integer(Routers::TrafficIface).default(1))
                    .col(integer(Routers::IdleTimeoutMin).default(10))
                    .col(boolean(Routers::LiveReport).default(true))
                    .col(text(Routers::InfoLanding).default(""))
                    .col(string_null(Routers::LogoFilename))
                    .col(timestamp_with_time_zone(Routers::CreatedAt).default(Expr::current_timestamp()))
                    .col(timestamp_with_time_zone(Routers::UpdatedAt).default(Expr::current_timestamp()))
                    .to_owned(),
            )
            .await?;

        // 3. app_settings (Theme, language, QR Bluetooth, etc.)
        manager
            .create_table(
                Table::create()
                    .table(AppSettings::Table)
                    .if_not_exists()
                    .col(pk_auto(AppSettings::Id))
                    .col(string_uniq(AppSettings::Key))
                    .col(text(AppSettings::Value))
                    .col(timestamp_with_time_zone(AppSettings::UpdatedAt).default(Expr::current_timestamp()))
                    .to_owned(),
            )
            .await?;

        // 4. voucher_batches (Replacing voucher/temp.php with full history)
        manager
            .create_table(
                Table::create()
                    .table(VoucherBatches::Table)
                    .if_not_exists()
                    .col(pk_auto(VoucherBatches::Id))
                    .col(integer(VoucherBatches::RouterId))
                    .col(string(VoucherBatches::BatchCode))
                    .col(string(VoucherBatches::UserMode))
                    .col(integer(VoucherBatches::Qty))
                    .col(string(VoucherBatches::ProfileName))
                    .col(string(VoucherBatches::ServerName))
                    .col(string(VoucherBatches::Validity).default(""))
                    .col(double(VoucherBatches::Price).default(0.0))
                    .col(double(VoucherBatches::SellingPrice).default(0.0))
                    .col(string(VoucherBatches::TimeLimit).default("0"))
                    .col(big_integer(VoucherBatches::DataLimitBytes).default(0))
                    .col(boolean(VoucherBatches::LockUser).default(false))
                    .col(string(VoucherBatches::Comment).default(""))
                    .col(timestamp_with_time_zone(VoucherBatches::CreatedAt).default(Expr::current_timestamp()))
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_voucher_batches_router")
                            .from(VoucherBatches::Table, VoucherBatches::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        // 5. quick_prints (Replacing /system/script QuickPrintMikhmon)
        manager
            .create_table(
                Table::create()
                    .table(QuickPrints::Table)
                    .if_not_exists()
                    .col(pk_auto(QuickPrints::Id))
                    .col(integer(QuickPrints::RouterId))
                    .col(string(QuickPrints::PackageName))
                    .col(string(QuickPrints::ServerName).default("all"))
                    .col(string(QuickPrints::UserMode).default("vc"))
                    .col(integer(QuickPrints::UserLength).default(6))
                    .col(string(QuickPrints::Prefix).default(""))
                    .col(string(QuickPrints::CharSet).default("mix"))
                    .col(string(QuickPrints::ProfileName))
                    .col(string(QuickPrints::TimeLimit).default("0"))
                    .col(big_integer(QuickPrints::DataLimitBytes).default(0))
                    .col(string(QuickPrints::Comment).default(""))
                    .col(string(QuickPrints::Validity).default(""))
                    .col(double(QuickPrints::Price).default(0.0))
                    .col(double(QuickPrints::SellingPrice).default(0.0))
                    .col(boolean(QuickPrints::LockUser).default(false))
                    .col(timestamp_with_time_zone(QuickPrints::CreatedAt).default(Expr::current_timestamp()))
                    .col(timestamp_with_time_zone(QuickPrints::UpdatedAt).default(Expr::current_timestamp()))
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_quick_prints_router")
                            .from(QuickPrints::Table, QuickPrints::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        // 6. voucher_templates (Safe declarative templates replacing template*.php)
        manager
            .create_table(
                Table::create()
                    .table(VoucherTemplates::Table)
                    .if_not_exists()
                    .col(pk_auto(VoucherTemplates::Id))
                    .col(string_uniq(VoucherTemplates::Slug))
                    .col(string(VoucherTemplates::Name))
                    .col(text(VoucherTemplates::HtmlBody))
                    .col(text(VoucherTemplates::CssBody))
                    .col(boolean(VoucherTemplates::IsDefault).default(false))
                    .col(timestamp_with_time_zone(VoucherTemplates::UpdatedAt).default(Expr::current_timestamp()))
                    .to_owned(),
            )
            .await?;

        // 7. sales_records (Synced from MikroTik /system/script comment=mikhmon)
        manager
            .create_table(
                Table::create()
                    .table(SalesRecords::Table)
                    .if_not_exists()
                    .col(pk_auto(SalesRecords::Id))
                    .col(integer(SalesRecords::RouterId))
                    .col(string_null(SalesRecords::MikrotikScriptId))
                    .col(string(SalesRecords::SaleDate))
                    .col(string(SalesRecords::SaleTime))
                    .col(string(SalesRecords::MonthKey))
                    .col(string(SalesRecords::Username))
                    .col(double(SalesRecords::Price).default(0.0))
                    .col(string(SalesRecords::IpAddress).default(""))
                    .col(string(SalesRecords::MacAddress).default(""))
                    .col(string(SalesRecords::Validity).default(""))
                    .col(string(SalesRecords::ProfileName).default(""))
                    .col(string(SalesRecords::Comment).default(""))
                    .col(timestamp_with_time_zone(SalesRecords::CreatedAt).default(Expr::current_timestamp()))
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_sales_records_router")
                            .from(SalesRecords::Table, SalesRecords::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .name("idx_sales_records_unique")
                    .table(SalesRecords::Table)
                    .col(SalesRecords::RouterId)
                    .col(SalesRecords::SaleDate)
                    .col(SalesRecords::SaleTime)
                    .col(SalesRecords::Username)
                    .unique()
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager.drop_table(Table::drop().table(SalesRecords::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(VoucherTemplates::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(QuickPrints::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(VoucherBatches::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(AppSettings::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(Routers::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(Users::Table).to_owned()).await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum Users {
    Table,
    Id,
    Pid,
    Username,
    PasswordHash,
    Role,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum Routers {
    Table,
    Id,
    SessionName,
    Host,
    Port,
    UseSsl,
    ApiUser,
    ApiPasswordEnc,
    HotspotName,
    DnsName,
    Currency,
    AutoReloadSec,
    TrafficIface,
    IdleTimeoutMin,
    LiveReport,
    InfoLanding,
    LogoFilename,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum AppSettings {
    Table,
    Id,
    Key,
    Value,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum VoucherBatches {
    Table,
    Id,
    RouterId,
    BatchCode,
    UserMode,
    Qty,
    ProfileName,
    ServerName,
    Validity,
    Price,
    SellingPrice,
    TimeLimit,
    DataLimitBytes,
    LockUser,
    Comment,
    CreatedAt,
}

#[derive(DeriveIden)]
enum QuickPrints {
    Table,
    Id,
    RouterId,
    PackageName,
    ServerName,
    UserMode,
    UserLength,
    Prefix,
    CharSet,
    ProfileName,
    TimeLimit,
    DataLimitBytes,
    Comment,
    Validity,
    Price,
    SellingPrice,
    LockUser,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum VoucherTemplates {
    Table,
    Id,
    Slug,
    Name,
    HtmlBody,
    CssBody,
    IsDefault,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum SalesRecords {
    Table,
    Id,
    RouterId,
    MikrotikScriptId,
    SaleDate,
    SaleTime,
    MonthKey,
    Username,
    Price,
    IpAddress,
    MacAddress,
    Validity,
    ProfileName,
    Comment,
    CreatedAt,
}
