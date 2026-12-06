use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(PppProfiles::Table)
                    .add_column_if_not_exists(big_integer_null(PppProfiles::MonthlyPrice))
                    .to_owned(),
            )
            .await
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(PppProfiles::Table)
                    .drop_column(PppProfiles::MonthlyPrice)
                    .to_owned(),
            )
            .await
    }
}

#[derive(DeriveIden)]
enum PppProfiles {
    Table,
    MonthlyPrice,
}
