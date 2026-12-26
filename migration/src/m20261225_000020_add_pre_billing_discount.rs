use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(CustomerInvoices::Table)
                    .add_column_if_not_exists(big_integer(CustomerInvoices::GrossAmount).default(0))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(CustomerInvoices::Table)
                    .add_column_if_not_exists(big_integer(CustomerInvoices::DiscountAmount).default(0))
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
                    .drop_column(CustomerInvoices::DiscountAmount)
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(CustomerInvoices::Table)
                    .drop_column(CustomerInvoices::GrossAmount)
                    .to_owned(),
            )
            .await?;

        Ok(())
    }
}

#[derive(DeriveIden)]
enum CustomerInvoices {
    Table,
    GrossAmount,
    DiscountAmount,
}
