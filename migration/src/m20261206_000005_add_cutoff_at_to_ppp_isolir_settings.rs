use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(PppIsolirSettings::Table)
                    .add_column(timestamp_with_time_zone_null(PppIsolirSettings::CutoffAt))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PppIsolirSettings::Table)
                    .add_column(boolean(PppIsolirSettings::IsolateUnpaidWithoutDate).default(true))
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        for col in [
            PppIsolirSettings::IsolateUnpaidWithoutDate,
            PppIsolirSettings::CutoffAt,
        ] {
            manager
                .alter_table(
                    Table::alter()
                        .table(PppIsolirSettings::Table)
                        .drop_column(col)
                        .to_owned(),
                )
                .await?;
        }
        Ok(())
    }
}

#[derive(DeriveIden)]
enum PppIsolirSettings {
    Table,
    CutoffAt,
    IsolateUnpaidWithoutDate,
}
