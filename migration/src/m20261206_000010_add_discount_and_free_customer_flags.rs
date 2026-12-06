use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column_if_not_exists(boolean(PppSecrets::IsFree).default(false))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(CustomerPayments::Table)
                    .add_column_if_not_exists(big_integer(CustomerPayments::GrossAmount).default(0))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(CustomerPayments::Table)
                    .add_column_if_not_exists(big_integer(CustomerPayments::DiscountAmount).default(0))
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(CustomerPayments::Table)
                    .drop_column(CustomerPayments::DiscountAmount)
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(CustomerPayments::Table)
                    .drop_column(CustomerPayments::GrossAmount)
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .drop_column(PppSecrets::IsFree)
                    .to_owned(),
            )
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum PppSecrets {
    Table,
    IsFree,
}

#[derive(DeriveIden)]
enum CustomerPayments {
    Table,
    GrossAmount,
    DiscountAmount,
}
