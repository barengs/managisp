use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .create_table(
                Table::create()
                    .table(TransactionTypes::Table)
                    .if_not_exists()
                    .col(pk_auto(TransactionTypes::Id))
                    .col(string_uniq(TransactionTypes::Code))
                    .col(string(TransactionTypes::Name))
                    .col(string(TransactionTypes::Category)) // income, expense, transfer, adjustment
                    .col(integer(TransactionTypes::DebitAccountId))
                    .col(integer(TransactionTypes::CreditAccountId))
                    .col(string(TransactionTypes::DescriptionTemplate).default(""))
                    .col(boolean(TransactionTypes::Active).default(true))
                    .col(
                        timestamp_with_time_zone(TransactionTypes::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(TransactionTypes::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_transaction_types_debit_account")
                            .from(TransactionTypes::Table, TransactionTypes::DebitAccountId)
                            .to(FinanceAccounts::Table, FinanceAccounts::Id)
                            .on_delete(ForeignKeyAction::Restrict),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_transaction_types_credit_account")
                            .from(TransactionTypes::Table, TransactionTypes::CreditAccountId)
                            .to(FinanceAccounts::Table, FinanceAccounts::Id)
                            .on_delete(ForeignKeyAction::Restrict),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(JournalEntries::Table)
                    .add_column(string_null(JournalEntries::TransactionTypeCode))
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(JournalEntries::Table)
                    .drop_column(JournalEntries::TransactionTypeCode)
                    .to_owned(),
            )
            .await?;
        manager
            .drop_table(Table::drop().table(TransactionTypes::Table).to_owned())
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum FinanceAccounts {
    Table,
    Id,
}

#[derive(DeriveIden)]
enum JournalEntries {
    Table,
    TransactionTypeCode,
}

#[derive(DeriveIden)]
enum TransactionTypes {
    Table,
    Id,
    Code,
    Name,
    Category,
    DebitAccountId,
    CreditAccountId,
    DescriptionTemplate,
    Active,
    CreatedAt,
    UpdatedAt,
}
