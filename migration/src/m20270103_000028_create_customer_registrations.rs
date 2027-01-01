use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .create_table(
                Table::create()
                    .table(CustomerRegistrations::Table)
                    .if_not_exists()
                    .col(pk_auto(CustomerRegistrations::Id))
                    .col(integer(CustomerRegistrations::TenantId).default(1))
                    .col(string(CustomerRegistrations::RegistrationCode))
                    .col(string(CustomerRegistrations::CustomerName))
                    .col(string(CustomerRegistrations::Phone).default(""))
                    .col(string_null(CustomerRegistrations::Email))
                    .col(text(CustomerRegistrations::Address).default(""))
                    .col(double_null(CustomerRegistrations::Latitude))
                    .col(double_null(CustomerRegistrations::Longitude))
                    .col(string_null(CustomerRegistrations::LocationNote))
                    .col(string_null(CustomerRegistrations::OdpInfo))
                    .col(integer_null(CustomerRegistrations::RouterId))
                    .col(string(CustomerRegistrations::PppProfile).default(""))
                    .col(string_null(CustomerRegistrations::DesiredUsername))
                    .col(string_null(CustomerRegistrations::DesiredPassword))
                    .col(string(CustomerRegistrations::ServiceType).default("pppoe"))
                    // Biaya pendaftaran & diskon
                    .col(big_integer(CustomerRegistrations::RegistrationFee).default(0))
                    .col(big_integer(CustomerRegistrations::DiscountAmount).default(0))
                    .col(string_null(CustomerRegistrations::DiscountReason))
                    .col(big_integer(CustomerRegistrations::NetRegistrationFee).default(0))
                    .col(string(CustomerRegistrations::PaymentMode).default("paid_now")) // paid_now | invoice_unpaid | free
                    // Delegasi teknisi & lapangan
                    .col(integer_null(CustomerRegistrations::AssignedEmployeeId))
                    .col(integer_null(CustomerRegistrations::AssignedUserId))
                    .col(string_null(CustomerRegistrations::ScheduledAt))
                    .col(text_null(CustomerRegistrations::FieldNotes))
                    .col(string_null(CustomerRegistrations::OntSerialNumber))
                    .col(integer_null(CustomerRegistrations::CableLengthM))
                    .col(string_null(CustomerRegistrations::OdpPort))
                    // Status & jejak aktivasi
                    .col(string(CustomerRegistrations::Status).default("registered")) // registered | survey | assigned | in_progress | completed | cancelled
                    .col(text_null(CustomerRegistrations::CancelReason))
                    .col(integer_null(CustomerRegistrations::PppSecretId))
                    .col(integer_null(CustomerRegistrations::InvoiceId))
                    .col(integer_null(CustomerRegistrations::JournalEntryId))
                    .col(integer_null(CustomerRegistrations::CreatedByUserId))
                    .col(timestamp_with_time_zone_null(CustomerRegistrations::CompletedAt))
                    .col(
                        timestamp_with_time_zone(CustomerRegistrations::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(CustomerRegistrations::UpdatedAt)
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
                    .name("idx_cust_reg_tenant_code_uniq")
                    .table(CustomerRegistrations::Table)
                    .col(CustomerRegistrations::TenantId)
                    .col(CustomerRegistrations::RegistrationCode)
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_cust_reg_tenant_status")
                    .table(CustomerRegistrations::Table)
                    .col(CustomerRegistrations::TenantId)
                    .col(CustomerRegistrations::Status)
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_cust_reg_tenant_assigned_emp")
                    .table(CustomerRegistrations::Table)
                    .col(CustomerRegistrations::TenantId)
                    .col(CustomerRegistrations::AssignedEmployeeId)
                    .to_owned(),
            )
            .await?;

        manager
            .create_table(
                Table::create()
                    .table(CustomerRegistrationLogs::Table)
                    .if_not_exists()
                    .col(pk_auto(CustomerRegistrationLogs::Id))
                    .col(integer(CustomerRegistrationLogs::TenantId).default(1))
                    .col(integer(CustomerRegistrationLogs::RegistrationId))
                    .col(string_null(CustomerRegistrationLogs::FromStatus))
                    .col(string(CustomerRegistrationLogs::ToStatus))
                    .col(integer_null(CustomerRegistrationLogs::ActorUserId))
                    .col(string(CustomerRegistrationLogs::ActorName).default("system"))
                    .col(text(CustomerRegistrationLogs::Note).default(""))
                    .col(
                        timestamp_with_time_zone(CustomerRegistrationLogs::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_cust_reg_logs_reg")
                            .from(
                                CustomerRegistrationLogs::Table,
                                CustomerRegistrationLogs::RegistrationId,
                            )
                            .to(CustomerRegistrations::Table, CustomerRegistrations::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx_cust_reg_logs_reg_id")
                    .table(CustomerRegistrationLogs::Table)
                    .col(CustomerRegistrationLogs::RegistrationId)
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(Table::drop().table(CustomerRegistrationLogs::Table).to_owned())
            .await?;
        manager
            .drop_table(Table::drop().table(CustomerRegistrations::Table).to_owned())
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum CustomerRegistrations {
    Table,
    Id,
    TenantId,
    RegistrationCode,
    CustomerName,
    Phone,
    Email,
    Address,
    Latitude,
    Longitude,
    LocationNote,
    OdpInfo,
    RouterId,
    PppProfile,
    DesiredUsername,
    DesiredPassword,
    ServiceType,
    RegistrationFee,
    DiscountAmount,
    DiscountReason,
    NetRegistrationFee,
    PaymentMode,
    AssignedEmployeeId,
    AssignedUserId,
    ScheduledAt,
    FieldNotes,
    OntSerialNumber,
    CableLengthM,
    OdpPort,
    Status,
    CancelReason,
    PppSecretId,
    InvoiceId,
    JournalEntryId,
    CreatedByUserId,
    CompletedAt,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum CustomerRegistrationLogs {
    Table,
    Id,
    TenantId,
    RegistrationId,
    FromStatus,
    ToStatus,
    ActorUserId,
    ActorName,
    Note,
    CreatedAt,
}
