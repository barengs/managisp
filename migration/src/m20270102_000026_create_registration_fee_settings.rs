use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .create_table(
                Table::create()
                    .table(RegistrationFeeSettings::Table)
                    .if_not_exists()
                    .col(pk_auto(RegistrationFeeSettings::Id))
                    .col(integer(RegistrationFeeSettings::TenantId).default(1))
                    .col(boolean(RegistrationFeeSettings::IsEnabled).default(false))
                    .col(big_integer(RegistrationFeeSettings::DefaultFee).default(0))
                    .col(string(RegistrationFeeSettings::DiscountType).default("none")) // none | fixed | percent
                    .col(big_integer(RegistrationFeeSettings::DiscountValue).default(0))
                    .col(big_integer_null(RegistrationFeeSettings::MaxDiscountAmount))
                    .col(string_null(RegistrationFeeSettings::PromoName))
                    .col(string_null(RegistrationFeeSettings::PromoStartDate)) // YYYY-MM-DD
                    .col(string_null(RegistrationFeeSettings::PromoEndDate)) // YYYY-MM-DD
                    .col(string(RegistrationFeeSettings::RevenueAccountCode).default("4103"))
                    .col(integer_null(RegistrationFeeSettings::DefaultPaymentAccountId))
                    .col(text(RegistrationFeeSettings::Notes).default(""))
                    .col(
                        timestamp_with_time_zone(RegistrationFeeSettings::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(RegistrationFeeSettings::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .unique()
                    .name("idx_reg_fee_settings_tenant_uniq")
                    .table(RegistrationFeeSettings::Table)
                    .col(RegistrationFeeSettings::TenantId)
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(Table::drop().table(RegistrationFeeSettings::Table).to_owned())
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum RegistrationFeeSettings {
    Table,
    Id,
    TenantId,
    IsEnabled,
    DefaultFee,
    DiscountType,
    DiscountValue,
    MaxDiscountAmount,
    PromoName,
    PromoStartDate,
    PromoEndDate,
    RevenueAccountCode,
    DefaultPaymentAccountId,
    Notes,
    CreatedAt,
    UpdatedAt,
}
