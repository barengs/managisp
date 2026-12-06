use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        // 1. finance_accounts (Chart of Accounts)
        manager
            .create_table(
                Table::create()
                    .table(FinanceAccounts::Table)
                    .if_not_exists()
                    .col(pk_auto(FinanceAccounts::Id))
                    .col(string_uniq(FinanceAccounts::Code))
                    .col(string(FinanceAccounts::Name))
                    .col(string(FinanceAccounts::AccountType)) // asset, liability, equity, revenue, expense
                    .col(string(FinanceAccounts::NormalBalance)) // debit, credit
                    .col(boolean(FinanceAccounts::IsCashBank).default(false))
                    .col(boolean(FinanceAccounts::IsSystem).default(false))
                    .col(boolean(FinanceAccounts::Active).default(true))
                    .col(
                        timestamp_with_time_zone(FinanceAccounts::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        // 2. journal_entries
        manager
            .create_table(
                Table::create()
                    .table(JournalEntries::Table)
                    .if_not_exists()
                    .col(pk_auto(JournalEntries::Id))
                    .col(string_uniq(JournalEntries::EntryNumber))
                    .col(integer_null(JournalEntries::RouterId))
                    .col(string(JournalEntries::EntryDate)) // YYYY-MM-DD
                    .col(string(JournalEntries::PeriodKey)) // YYYY-MM
                    .col(text(JournalEntries::Description))
                    .col(string(JournalEntries::SourceType)) // manual_income, manual_expense, cash_transfer, ppp_invoice, ppp_payment, hotspot_sale, reversal
                    .col(integer_null(JournalEntries::SourceId))
                    .col(string(JournalEntries::Status).default("posted")) // posted, voided
                    .col(integer_null(JournalEntries::ReversedEntryId))
                    .col(string_null(JournalEntries::AttachmentFilename))
                    .col(string(JournalEntries::CreatedBy).default("admin"))
                    .col(string_null(JournalEntries::VoidedBy))
                    .col(text_null(JournalEntries::VoidReason))
                    .col(timestamp_with_time_zone_null(JournalEntries::VoidedAt))
                    .col(
                        timestamp_with_time_zone(JournalEntries::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_journal_entries_router")
                            .from(JournalEntries::Table, JournalEntries::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::SetNull),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .name("idx_journal_entries_period_date")
                    .table(JournalEntries::Table)
                    .col(JournalEntries::PeriodKey)
                    .col(JournalEntries::EntryDate)
                    .to_owned(),
            )
            .await?;

        // 3. journal_lines
        manager
            .create_table(
                Table::create()
                    .table(JournalLines::Table)
                    .if_not_exists()
                    .col(pk_auto(JournalLines::Id))
                    .col(integer(JournalLines::JournalEntryId))
                    .col(integer(JournalLines::AccountId))
                    .col(big_integer(JournalLines::Debit).default(0))
                    .col(big_integer(JournalLines::Credit).default(0))
                    .col(string(JournalLines::Memo).default(""))
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_journal_lines_entry")
                            .from(JournalLines::Table, JournalLines::JournalEntryId)
                            .to(JournalEntries::Table, JournalEntries::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_journal_lines_account")
                            .from(JournalLines::Table, JournalLines::AccountId)
                            .to(FinanceAccounts::Table, FinanceAccounts::Id)
                            .on_delete(ForeignKeyAction::Restrict),
                    )
                    .to_owned(),
            )
            .await?;

        // 4. customer_invoices
        manager
            .create_table(
                Table::create()
                    .table(CustomerInvoices::Table)
                    .if_not_exists()
                    .col(pk_auto(CustomerInvoices::Id))
                    .col(integer(CustomerInvoices::RouterId))
                    .col(integer(CustomerInvoices::PppSecretId))
                    .col(string(CustomerInvoices::SecretName))
                    .col(string_uniq(CustomerInvoices::InvoiceNumber))
                    .col(string(CustomerInvoices::PeriodKey)) // YYYY-MM
                    .col(string(CustomerInvoices::DueDate)) // YYYY-MM-DD
                    .col(big_integer(CustomerInvoices::Amount))
                    .col(big_integer(CustomerInvoices::PaidAmount).default(0))
                    .col(string(CustomerInvoices::Status).default("unpaid")) // unpaid, partial, paid, overdue, void
                    .col(text(CustomerInvoices::Notes).default(""))
                    .col(integer_null(CustomerInvoices::JournalEntryId))
                    .col(
                        timestamp_with_time_zone(CustomerInvoices::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(CustomerInvoices::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_customer_invoices_router")
                            .from(CustomerInvoices::Table, CustomerInvoices::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_customer_invoices_secret")
                            .from(CustomerInvoices::Table, CustomerInvoices::PppSecretId)
                            .to(PppSecrets::Table, PppSecrets::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .name("idx_customer_invoices_router_period")
                    .table(CustomerInvoices::Table)
                    .col(CustomerInvoices::RouterId)
                    .col(CustomerInvoices::PeriodKey)
                    .to_owned(),
            )
            .await?;

        // 5. customer_payments
        manager
            .create_table(
                Table::create()
                    .table(CustomerPayments::Table)
                    .if_not_exists()
                    .col(pk_auto(CustomerPayments::Id))
                    .col(integer(CustomerPayments::RouterId))
                    .col(integer(CustomerPayments::PppSecretId))
                    .col(string(CustomerPayments::SecretName))
                    .col(integer_null(CustomerPayments::InvoiceId))
                    .col(string_uniq(CustomerPayments::PaymentNumber))
                    .col(big_integer(CustomerPayments::Amount))
                    .col(string(CustomerPayments::PaymentMethod).default("cash")) // cash, transfer, qris
                    .col(integer(CustomerPayments::CashAccountId))
                    .col(
                        timestamp_with_time_zone(CustomerPayments::PaidAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(string(CustomerPayments::ReceivedBy).default("admin"))
                    .col(text(CustomerPayments::Notes).default(""))
                    .col(string_null(CustomerPayments::AttachmentFilename))
                    .col(integer_null(CustomerPayments::JournalEntryId))
                    .col(string(CustomerPayments::Status).default("posted")) // posted, voided
                    .col(
                        timestamp_with_time_zone(CustomerPayments::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_customer_payments_router")
                            .from(CustomerPayments::Table, CustomerPayments::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_customer_payments_secret")
                            .from(CustomerPayments::Table, CustomerPayments::PppSecretId)
                            .to(PppSecrets::Table, PppSecrets::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        // 6. accounting_periods
        manager
            .create_table(
                Table::create()
                    .table(AccountingPeriods::Table)
                    .if_not_exists()
                    .col(pk_auto(AccountingPeriods::Id))
                    .col(string_uniq(AccountingPeriods::PeriodKey))
                    .col(boolean(AccountingPeriods::IsClosed).default(false))
                    .col(string_null(AccountingPeriods::ClosedBy))
                    .col(timestamp_with_time_zone_null(AccountingPeriods::ClosedAt))
                    .to_owned(),
            )
            .await?;

        // 7. sales_records.journal_entry_id (for idempotent hotspot sales booking)
        manager
            .alter_table(
                Table::alter()
                    .table(SalesRecords::Table)
                    .add_column(integer_null(SalesRecords::JournalEntryId))
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(SalesRecords::Table)
                    .drop_column(SalesRecords::JournalEntryId)
                    .to_owned(),
            )
            .await?;
        manager.drop_table(Table::drop().table(AccountingPeriods::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(CustomerPayments::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(CustomerInvoices::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(JournalLines::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(JournalEntries::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(FinanceAccounts::Table).to_owned()).await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum Routers {
    Table,
    Id,
}

#[derive(DeriveIden)]
enum PppSecrets {
    Table,
    Id,
}

#[derive(DeriveIden)]
enum SalesRecords {
    Table,
    JournalEntryId,
}

#[derive(DeriveIden)]
enum FinanceAccounts {
    Table,
    Id,
    Code,
    Name,
    AccountType,
    NormalBalance,
    IsCashBank,
    IsSystem,
    Active,
    CreatedAt,
}

#[derive(DeriveIden)]
enum JournalEntries {
    Table,
    Id,
    EntryNumber,
    RouterId,
    EntryDate,
    PeriodKey,
    Description,
    SourceType,
    SourceId,
    Status,
    ReversedEntryId,
    AttachmentFilename,
    CreatedBy,
    VoidedBy,
    VoidReason,
    VoidedAt,
    CreatedAt,
}

#[derive(DeriveIden)]
enum JournalLines {
    Table,
    Id,
    JournalEntryId,
    AccountId,
    Debit,
    Credit,
    Memo,
}

#[derive(DeriveIden)]
enum CustomerInvoices {
    Table,
    Id,
    RouterId,
    PppSecretId,
    SecretName,
    InvoiceNumber,
    PeriodKey,
    DueDate,
    Amount,
    PaidAmount,
    Status,
    Notes,
    JournalEntryId,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum CustomerPayments {
    Table,
    Id,
    RouterId,
    PppSecretId,
    SecretName,
    InvoiceId,
    PaymentNumber,
    Amount,
    PaymentMethod,
    CashAccountId,
    PaidAt,
    ReceivedBy,
    Notes,
    AttachmentFilename,
    JournalEntryId,
    Status,
    CreatedAt,
}

#[derive(DeriveIden)]
enum AccountingPeriods {
    Table,
    Id,
    PeriodKey,
    IsClosed,
    ClosedBy,
    ClosedAt,
}
