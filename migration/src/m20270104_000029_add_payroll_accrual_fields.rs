use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(PayrollRecords::Table)
                    .add_column_if_not_exists(integer_null(PayrollRecords::AccrualJournalEntryId))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PayrollRecords::Table)
                    .add_column_if_not_exists(timestamp_with_time_zone_null(
                        PayrollRecords::ApprovedAt,
                    ))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PayrollRecords::Table)
                    .add_column_if_not_exists(string_null(PayrollRecords::PaymentDate))
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(PayrollRecords::Table)
                    .drop_column(PayrollRecords::PaymentDate)
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PayrollRecords::Table)
                    .drop_column(PayrollRecords::ApprovedAt)
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PayrollRecords::Table)
                    .drop_column(PayrollRecords::AccrualJournalEntryId)
                    .to_owned(),
            )
            .await?;

        Ok(())
    }
}

#[derive(DeriveIden)]
enum PayrollRecords {
    Table,
    AccrualJournalEntryId,
    ApprovedAt,
    PaymentDate,
}
