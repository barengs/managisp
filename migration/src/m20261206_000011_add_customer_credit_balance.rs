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
                    .add_column_if_not_exists(big_integer(PppSecrets::CreditBalance).default(0))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(CustomerPayments::Table)
                    .add_column_if_not_exists(big_integer(CustomerPayments::CreditAdded).default(0))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(CustomerPayments::Table)
                    .add_column_if_not_exists(big_integer(CustomerPayments::CreditUsed).default(0))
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
                    .drop_column(CustomerPayments::CreditUsed)
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(CustomerPayments::Table)
                    .drop_column(CustomerPayments::CreditAdded)
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .drop_column(PppSecrets::CreditBalance)
                    .to_owned(),
            )
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum PppSecrets {
    Table,
    CreditBalance,
}

#[derive(DeriveIden)]
enum CustomerPayments {
    Table,
    CreditAdded,
    CreditUsed,
}
