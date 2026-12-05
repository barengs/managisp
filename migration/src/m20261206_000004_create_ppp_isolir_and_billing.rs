use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        // 1. ppp_isolir_settings (1 row per router)
        manager
            .create_table(
                Table::create()
                    .table(PppIsolirSettings::Table)
                    .if_not_exists()
                    .col(pk_auto(PppIsolirSettings::Id))
                    .col(integer_uniq(PppIsolirSettings::RouterId))
                    .col(boolean(PppIsolirSettings::Enabled).default(false))
                    .col(string(PppIsolirSettings::BillingCycleType).default("fixed_day"))
                    .col(integer(PppIsolirSettings::DefaultDueDay).default(20))
                    .col(integer(PppIsolirSettings::GraceDays).default(3))
                    .col(integer(PppIsolirSettings::BillingPeriodDays).default(30))
                    .col(string(PppIsolirSettings::IsolirAction).default("change_profile"))
                    .col(string(PppIsolirSettings::IsolirProfile).default("ISOLIR"))
                    .col(string(PppIsolirSettings::IsolirCommentPrefix).default("[ISOLIR]"))
                    .col(boolean(PppIsolirSettings::AutoKickActive).default(true))
                    .col(integer(PppIsolirSettings::CheckIntervalMin).default(15))
                    .col(timestamp_with_time_zone_null(PppIsolirSettings::LastRunAt))
                    .col(text_null(PppIsolirSettings::LastRunSummary))
                    .col(
                        timestamp_with_time_zone(PppIsolirSettings::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_ppp_isolir_settings_router")
                            .from(PppIsolirSettings::Table, PppIsolirSettings::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        // 2. ppp_isolir_logs (audit log isolir / unisolir / perpanjangan periode)
        manager
            .create_table(
                Table::create()
                    .table(PppIsolirLogs::Table)
                    .if_not_exists()
                    .col(pk_auto(PppIsolirLogs::Id))
                    .col(integer(PppIsolirLogs::RouterId))
                    .col(integer_null(PppIsolirLogs::PppSecretId))
                    .col(string(PppIsolirLogs::SecretName))
                    .col(string(PppIsolirLogs::Action))
                    .col(string(PppIsolirLogs::Reason).default(""))
                    .col(string_null(PppIsolirLogs::PreviousProfile))
                    .col(string_null(PppIsolirLogs::NewProfile))
                    .col(
                        timestamp_with_time_zone(PppIsolirLogs::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_ppp_isolir_logs_router")
                            .from(PppIsolirLogs::Table, PppIsolirLogs::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .name("idx_ppp_isolir_logs_router_created")
                    .table(PppIsolirLogs::Table)
                    .col(PppIsolirLogs::RouterId)
                    .col(PppIsolirLogs::CreatedAt)
                    .to_owned(),
            )
            .await?;

        // 3. Billing period & isolir state columns on ppp_secrets (1 alter_table per column for SQLite+Postgres compatibility)
        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column(big_integer_null(PppSecrets::MonthlyPrice))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column(integer_null(PppSecrets::BillingCycleDay))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column(timestamp_with_time_zone_null(PppSecrets::PaidUntil))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column(boolean(PppSecrets::IsIsolated).default(false))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column(timestamp_with_time_zone_null(PppSecrets::IsolatedAt))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column(string_null(PppSecrets::OriginalProfile))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column(boolean(PppSecrets::AutoIsolirExempt).default(false))
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        for col in [
            PppSecrets::AutoIsolirExempt,
            PppSecrets::OriginalProfile,
            PppSecrets::IsolatedAt,
            PppSecrets::IsIsolated,
            PppSecrets::PaidUntil,
            PppSecrets::BillingCycleDay,
            PppSecrets::MonthlyPrice,
        ] {
            manager
                .alter_table(Table::alter().table(PppSecrets::Table).drop_column(col).to_owned())
                .await?;
        }

        manager
            .drop_table(Table::drop().table(PppIsolirLogs::Table).to_owned())
            .await?;
        manager
            .drop_table(Table::drop().table(PppIsolirSettings::Table).to_owned())
            .await?;

        Ok(())
    }
}

#[derive(DeriveIden)]
enum Routers {
    Table,
    Id,
}

#[derive(DeriveIden)]
enum PppIsolirSettings {
    Table,
    Id,
    RouterId,
    Enabled,
    BillingCycleType,
    DefaultDueDay,
    GraceDays,
    BillingPeriodDays,
    IsolirAction,
    IsolirProfile,
    IsolirCommentPrefix,
    AutoKickActive,
    CheckIntervalMin,
    LastRunAt,
    LastRunSummary,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum PppIsolirLogs {
    Table,
    Id,
    RouterId,
    PppSecretId,
    SecretName,
    Action,
    Reason,
    PreviousProfile,
    NewProfile,
    CreatedAt,
}

#[derive(DeriveIden)]
enum PppSecrets {
    Table,
    MonthlyPrice,
    BillingCycleDay,
    PaidUntil,
    IsIsolated,
    IsolatedAt,
    OriginalProfile,
    AutoIsolirExempt,
}
