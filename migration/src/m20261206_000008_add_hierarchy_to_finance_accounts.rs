use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(FinanceAccounts::Table)
                    .add_column_if_not_exists(integer_null(FinanceAccounts::ParentId))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(FinanceAccounts::Table)
                    .add_column_if_not_exists(integer(FinanceAccounts::Level).default(3))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(FinanceAccounts::Table)
                    .add_column_if_not_exists(boolean(FinanceAccounts::IsHeader).default(false))
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(FinanceAccounts::Table)
                    .drop_column(FinanceAccounts::IsHeader)
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(FinanceAccounts::Table)
                    .drop_column(FinanceAccounts::Level)
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(FinanceAccounts::Table)
                    .drop_column(FinanceAccounts::ParentId)
                    .to_owned(),
            )
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum FinanceAccounts {
    Table,
    ParentId,
    Level,
    IsHeader,
}
