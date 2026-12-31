use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .create_table(
                Table::create()
                    .table(RecurringExpenses::Table)
                    .if_not_exists()
                    .col(pk_auto(RecurringExpenses::Id))
                    .col(integer(RecurringExpenses::TenantId).default(1))
                    .col(integer_null(RecurringExpenses::RouterId))
                    .col(string(RecurringExpenses::Name))
                    .col(string(RecurringExpenses::Pattern)) // fixed | variable | prepaid
                    .col(integer(RecurringExpenses::ExpenseAccountId))
                    .col(integer(RecurringExpenses::PaymentAccountId))
                    .col(integer_null(RecurringExpenses::PrepaidAccountId))
                    .col(big_integer(RecurringExpenses::DefaultAmount).default(0))
                    .col(big_integer_null(RecurringExpenses::TotalAmount))
                    .col(integer_null(RecurringExpenses::TotalMonths))
                    .col(integer_null(RecurringExpenses::InitialJournalEntryId))
                    .col(integer(RecurringExpenses::DueDay).default(1))
                    .col(string(RecurringExpenses::StartPeriod)) // YYYY-MM
                    .col(string_null(RecurringExpenses::EndPeriod)) // YYYY-MM
                    .col(string(RecurringExpenses::ExecutionMode).default("manual")) // manual | auto
                    .col(text(RecurringExpenses::Notes).default(""))
                    .col(boolean(RecurringExpenses::Active).default(true))
                    .col(string(RecurringExpenses::CreatedBy).default("admin"))
                    .col(
                        timestamp_with_time_zone(RecurringExpenses::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(RecurringExpenses::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_recurring_expenses_router")
                            .from(RecurringExpenses::Table, RecurringExpenses::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::SetNull),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_recurring_expenses_expense_acc")
                            .from(RecurringExpenses::Table, RecurringExpenses::ExpenseAccountId)
                            .to(FinanceAccounts::Table, FinanceAccounts::Id)
                            .on_delete(ForeignKeyAction::Restrict),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_recurring_expenses_payment_acc")
                            .from(RecurringExpenses::Table, RecurringExpenses::PaymentAccountId)
                            .to(FinanceAccounts::Table, FinanceAccounts::Id)
                            .on_delete(ForeignKeyAction::Restrict),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_recurring_expenses_prepaid_acc")
                            .from(RecurringExpenses::Table, RecurringExpenses::PrepaidAccountId)
                            .to(FinanceAccounts::Table, FinanceAccounts::Id)
                            .on_delete(ForeignKeyAction::SetNull),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_recurring_expenses_tenant_active")
                    .table(RecurringExpenses::Table)
                    .col(RecurringExpenses::TenantId)
                    .col(RecurringExpenses::Active)
                    .to_owned(),
            )
            .await?;

        manager
            .create_table(
                Table::create()
                    .table(RecurringExpenseLogs::Table)
                    .if_not_exists()
                    .col(pk_auto(RecurringExpenseLogs::Id))
                    .col(integer(RecurringExpenseLogs::TenantId).default(1))
                    .col(integer(RecurringExpenseLogs::RecurringExpenseId))
                    .col(string(RecurringExpenseLogs::PeriodKey)) // YYYY-MM
                    .col(string(RecurringExpenseLogs::Status).default("posted")) // posted | skipped
                    .col(big_integer(RecurringExpenseLogs::Amount).default(0))
                    .col(string(RecurringExpenseLogs::EntryDate)) // YYYY-MM-DD
                    .col(integer_null(RecurringExpenseLogs::JournalEntryId))
                    .col(text(RecurringExpenseLogs::Notes).default(""))
                    .col(string(RecurringExpenseLogs::ExecutedBy).default("admin"))
                    .col(
                        timestamp_with_time_zone(RecurringExpenseLogs::ExecutedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_recurring_logs_expense")
                            .from(
                                RecurringExpenseLogs::Table,
                                RecurringExpenseLogs::RecurringExpenseId,
                            )
                            .to(RecurringExpenses::Table, RecurringExpenses::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_recurring_logs_journal")
                            .from(
                                RecurringExpenseLogs::Table,
                                RecurringExpenseLogs::JournalEntryId,
                            )
                            .to(JournalEntries::Table, JournalEntries::Id)
                            .on_delete(ForeignKeyAction::SetNull),
                    )
                    .to_owned(),
            )
            .await?;

        // Unique lock: guarantees anti-duplicate posting per (recurring_expense_id, period_key)
        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .unique()
                    .name("idx_recurring_expense_logs_unique_period")
                    .table(RecurringExpenseLogs::Table)
                    .col(RecurringExpenseLogs::RecurringExpenseId)
                    .col(RecurringExpenseLogs::PeriodKey)
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_recurring_expense_logs_tenant_period")
                    .table(RecurringExpenseLogs::Table)
                    .col(RecurringExpenseLogs::TenantId)
                    .col(RecurringExpenseLogs::PeriodKey)
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(Table::drop().table(RecurringExpenseLogs::Table).to_owned())
            .await?;
        manager
            .drop_table(Table::drop().table(RecurringExpenses::Table).to_owned())
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum RecurringExpenses {
    Table,
    Id,
    TenantId,
    RouterId,
    Name,
    Pattern,
    ExpenseAccountId,
    PaymentAccountId,
    PrepaidAccountId,
    DefaultAmount,
    TotalAmount,
    TotalMonths,
    InitialJournalEntryId,
    DueDay,
    StartPeriod,
    EndPeriod,
    ExecutionMode,
    Notes,
    Active,
    CreatedBy,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum RecurringExpenseLogs {
    Table,
    Id,
    TenantId,
    RecurringExpenseId,
    PeriodKey,
    Status,
    Amount,
    EntryDate,
    JournalEntryId,
    Notes,
    ExecutedBy,
    ExecutedAt,
}

#[derive(DeriveIden)]
enum Routers {
    Table,
    Id,
}

#[derive(DeriveIden)]
enum FinanceAccounts {
    Table,
    Id,
}

#[derive(DeriveIden)]
enum JournalEntries {
    Table,
    Id,
}
