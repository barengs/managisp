use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .create_table(
                Table::create()
                    .table(Printers::Table)
                    .if_not_exists()
                    .col(pk_auto(Printers::Id))
                    .col(integer(Printers::TenantId).default(1))
                    .col(string(Printers::Name))
                    .col(string_null(Printers::Location))
                    .col(string(Printers::ConnectionCategory).default("wired")) // wireless | wired
                    .col(string(Printers::ConnectionType).default("browser")) // wifi_tcp | webbluetooth | lan_tcp | webusb | webserial | browser
                    .col(string_null(Printers::Host))
                    .col(integer(Printers::Port).default(9100))
                    .col(integer(Printers::BaudRate).default(9600))
                    .col(text_null(Printers::DeviceMetaJson))
                    .col(string(Printers::PaperSize).default("58mm"))
                    .col(string(Printers::FontSize).default("normal"))
                    .col(integer(Printers::MarginMm).default(2))
                    .col(integer(Printers::Copies).default(1))
                    .col(integer(Printers::FeedLines).default(3))
                    .col(boolean(Printers::AutoCut).default(true))
                    .col(boolean(Printers::AutoOpenAfterPayment).default(true))
                    .col(boolean(Printers::AutoPrintAfterPayment).default(false))
                    .col(boolean(Printers::ShowCashier).default(true))
                    .col(boolean(Printers::ShowNotes).default(true))
                    .col(boolean(Printers::ShowDiscountBreakdown).default(true))
                    .col(boolean(Printers::ShowCreditBalance).default(true))
                    .col(boolean(Printers::ShowJournalRef).default(true))
                    .col(string(Printers::HeaderTitle).default(""))
                    .col(string(Printers::HeaderAddress).default(""))
                    .col(string(Printers::HeaderPhone).default(""))
                    .col(
                        text(Printers::FooterMessage)
                            .default("Terima kasih atas pembayaran Anda.\nSimpan struk ini sebagai bukti sah."),
                    )
                    .col(boolean(Printers::IsDefault).default(false))
                    .col(boolean(Printers::IsActive).default(true))
                    .col(string(Printers::LastStatus).default("unverified")) // online | paired | offline | unverified
                    .col(integer_null(Printers::LastLatencyMs))
                    .col(text_null(Printers::LastError))
                    .col(timestamp_with_time_zone_null(Printers::LastSyncedAt))
                    .col(
                        timestamp_with_time_zone(Printers::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(Printers::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_printers_tenant_default")
                    .table(Printers::Table)
                    .col(Printers::TenantId)
                    .col(Printers::IsDefault)
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_printers_tenant_category")
                    .table(Printers::Table)
                    .col(Printers::TenantId)
                    .col(Printers::ConnectionCategory)
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(Table::drop().table(Printers::Table).if_exists().to_owned())
            .await
    }
}

#[derive(DeriveIden)]
enum Printers {
    Table,
    Id,
    TenantId,
    Name,
    Location,
    ConnectionCategory,
    ConnectionType,
    Host,
    Port,
    BaudRate,
    DeviceMetaJson,
    PaperSize,
    FontSize,
    MarginMm,
    Copies,
    FeedLines,
    AutoCut,
    AutoOpenAfterPayment,
    AutoPrintAfterPayment,
    ShowCashier,
    ShowNotes,
    ShowDiscountBreakdown,
    ShowCreditBalance,
    ShowJournalRef,
    HeaderTitle,
    HeaderAddress,
    HeaderPhone,
    FooterMessage,
    IsDefault,
    IsActive,
    LastStatus,
    LastLatencyMs,
    LastError,
    LastSyncedAt,
    CreatedAt,
    UpdatedAt,
}
