use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .create_table(
                Table::create()
                    .table(CustomerDiscounts::Table)
                    .if_not_exists()
                    .col(pk_auto(CustomerDiscounts::Id))
                    .col(integer(CustomerDiscounts::TenantId).default(1))
                    .col(integer(CustomerDiscounts::PppSecretId))
                    .col(string(CustomerDiscounts::Name))
                    .col(string(CustomerDiscounts::DiscountType)) // fixed | percent
                    .col(big_integer(CustomerDiscounts::DiscountValue).default(0))
                    .col(big_integer_null(CustomerDiscounts::MaxDiscountAmount))
                    .col(string(CustomerDiscounts::StartPeriod)) // YYYY-MM
                    .col(string_null(CustomerDiscounts::EndPeriod)) // YYYY-MM
                    .col(integer_null(CustomerDiscounts::MaxCycles))
                    .col(integer(CustomerDiscounts::UsedCycles).default(0))
                    .col(boolean(CustomerDiscounts::IsActive).default(true))
                    .col(text(CustomerDiscounts::Notes).default(""))
                    .col(string(CustomerDiscounts::CreatedBy).default("admin"))
                    .col(
                        timestamp_with_time_zone(CustomerDiscounts::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(CustomerDiscounts::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_customer_discounts_ppp_secret")
                            .from(CustomerDiscounts::Table, CustomerDiscounts::PppSecretId)
                            .to(PppSecrets::Table, PppSecrets::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_customer_discounts_tenant_secret")
                    .table(CustomerDiscounts::Table)
                    .col(CustomerDiscounts::TenantId)
                    .col(CustomerDiscounts::PppSecretId)
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_customer_discounts_tenant_active")
                    .table(CustomerDiscounts::Table)
                    .col(CustomerDiscounts::TenantId)
                    .col(CustomerDiscounts::IsActive)
                    .to_owned(),
            )
            .await?;

        // Audit trail column on customer_invoices (nullable, idempotent)
        manager
            .alter_table(
                Table::alter()
                    .table(CustomerInvoices::Table)
                    .add_column_if_not_exists(integer_null(CustomerInvoices::CustomerDiscountId))
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(CustomerInvoices::Table)
                    .drop_column(CustomerInvoices::CustomerDiscountId)
                    .to_owned(),
            )
            .await?;
        manager
            .drop_table(Table::drop().table(CustomerDiscounts::Table).to_owned())
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum CustomerDiscounts {
    Table,
    Id,
    TenantId,
    PppSecretId,
    Name,
    DiscountType,
    DiscountValue,
    MaxDiscountAmount,
    StartPeriod,
    EndPeriod,
    MaxCycles,
    UsedCycles,
    IsActive,
    Notes,
    CreatedBy,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum CustomerInvoices {
    Table,
    CustomerDiscountId,
}

#[derive(DeriveIden)]
enum PppSecrets {
    Table,
    Id,
}
