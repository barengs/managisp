use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        // 1. Master Karyawan & Pengaturan Gaji
        manager
            .create_table(
                Table::create()
                    .table(Employees::Table)
                    .if_not_exists()
                    .col(pk_auto(Employees::Id))
                    .col(integer(Employees::TenantId).default(1))
                    .col(integer_null(Employees::UserId))
                    .col(string(Employees::EmployeeCode))
                    .col(string(Employees::FullName))
                    .col(string(Employees::Position).default("Teknisi"))
                    .col(string_null(Employees::Department))
                    .col(string(Employees::Phone).default(""))
                    .col(string(Employees::BankName).default(""))
                    .col(string(Employees::BankAccountNumber).default(""))
                    .col(string(Employees::BankAccountHolder).default(""))
                    .col(string(Employees::EmploymentStatus).default("active")) // active | inactive
                    .col(string(Employees::JoinDate).default(""))
                    .col(big_integer(Employees::BaseSalary).default(0))
                    .col(big_integer(Employees::TransportAllowance).default(0))
                    .col(big_integer(Employees::MealAllowance).default(0))
                    .col(big_integer(Employees::PositionAllowance).default(0))
                    .col(big_integer(Employees::DefaultDeduction).default(0))
                    .col(integer_null(Employees::PaymentAccountId))
                    .col(text(Employees::Notes).default(""))
                    .col(
                        timestamp_with_time_zone(Employees::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(Employees::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .unique()
                    .name("idx_employees_tenant_code_uniq")
                    .table(Employees::Table)
                    .col(Employees::TenantId)
                    .col(Employees::EmployeeCode)
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_employees_tenant_status")
                    .table(Employees::Table)
                    .col(Employees::TenantId)
                    .col(Employees::EmploymentStatus)
                    .to_owned(),
            )
            .await?;

        // 2. Penggajian Bulanan per Karyawan
        manager
            .create_table(
                Table::create()
                    .table(PayrollRecords::Table)
                    .if_not_exists()
                    .col(pk_auto(PayrollRecords::Id))
                    .col(integer(PayrollRecords::TenantId).default(1))
                    .col(integer(PayrollRecords::EmployeeId))
                    .col(string(PayrollRecords::PeriodYm)) // YYYY-MM
                    .col(big_integer(PayrollRecords::BaseSalary).default(0))
                    .col(big_integer(PayrollRecords::TransportAllowance).default(0))
                    .col(big_integer(PayrollRecords::MealAllowance).default(0))
                    .col(big_integer(PayrollRecords::PositionAllowance).default(0))
                    .col(big_integer(PayrollRecords::OvertimeBonus).default(0))
                    .col(big_integer(PayrollRecords::DeductionsTotal).default(0))
                    .col(big_integer(PayrollRecords::GrossSalary).default(0))
                    .col(big_integer(PayrollRecords::NetSalary).default(0))
                    .col(string(PayrollRecords::Status).default("draft")) // draft | paid | void
                    .col(timestamp_with_time_zone_null(PayrollRecords::PaidAt))
                    .col(integer_null(PayrollRecords::PaymentAccountId))
                    .col(integer_null(PayrollRecords::JournalEntryId))
                    .col(text(PayrollRecords::Notes).default(""))
                    .col(
                        timestamp_with_time_zone(PayrollRecords::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(PayrollRecords::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_payroll_records_employee")
                            .from(PayrollRecords::Table, PayrollRecords::EmployeeId)
                            .to(Employees::Table, Employees::Id)
                            .on_delete(ForeignKeyAction::Restrict),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_payroll_tenant_period")
                    .table(PayrollRecords::Table)
                    .col(PayrollRecords::TenantId)
                    .col(PayrollRecords::PeriodYm)
                    .to_owned(),
            )
            .await?;

        // Partial unique index (SQLite & PostgreSQL compatible):
        // Prevents duplicate active (draft/paid) payroll for the same employee in the same month,
        // while allowing re-generation if an earlier record was voided.
        manager
            .get_connection()
            .execute_unprepared(
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_payroll_unique_active_period \
                 ON payroll_records (tenant_id, employee_id, period_ym) \
                 WHERE status <> 'void'",
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(Table::drop().table(PayrollRecords::Table).to_owned())
            .await?;
        manager
            .drop_table(Table::drop().table(Employees::Table).to_owned())
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum Employees {
    Table,
    Id,
    TenantId,
    UserId,
    EmployeeCode,
    FullName,
    Position,
    Department,
    Phone,
    BankName,
    BankAccountNumber,
    BankAccountHolder,
    EmploymentStatus,
    JoinDate,
    BaseSalary,
    TransportAllowance,
    MealAllowance,
    PositionAllowance,
    DefaultDeduction,
    PaymentAccountId,
    Notes,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum PayrollRecords {
    Table,
    Id,
    TenantId,
    EmployeeId,
    PeriodYm,
    BaseSalary,
    TransportAllowance,
    MealAllowance,
    PositionAllowance,
    OvertimeBonus,
    DeductionsTotal,
    GrossSalary,
    NetSalary,
    Status,
    PaidAt,
    PaymentAccountId,
    JournalEntryId,
    Notes,
    CreatedAt,
    UpdatedAt,
}
