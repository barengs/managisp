use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column_if_not_exists(string_null(PppSecrets::TelegramChatId))
                    .to_owned(),
            )
            .await?;

        manager
            .create_table(
                Table::create()
                    .table(NotificationSettings::Table)
                    .if_not_exists()
                    .col(pk_auto(NotificationSettings::Id))
                    .col(integer_null(NotificationSettings::RouterId))
                    .col(boolean(NotificationSettings::TelegramEnabled).default(false))
                    .col(text(NotificationSettings::TelegramBotTokenEnc).default(""))
                    .col(string(NotificationSettings::TelegramDefaultChatId).default(""))
                    .col(string(NotificationSettings::TelegramParseMode).default("HTML"))
                    .col(boolean(NotificationSettings::WaEnabled).default(false))
                    .col(string(NotificationSettings::WaProvider).default("waha"))
                    .col(string(NotificationSettings::WaBaseUrl).default("http://127.0.0.1:3000"))
                    .col(string(NotificationSettings::WaSessionName).default("default"))
                    .col(text(NotificationSettings::WaApiKeyEnc).default(""))
                    .col(integer(NotificationSettings::WaDelaySec).default(6))
                    .col(boolean(NotificationSettings::NotifyOnInvoice).default(true))
                    .col(boolean(NotificationSettings::NotifyOnPayment).default(true))
                    .col(boolean(NotificationSettings::NotifyOnIsolir).default(true))
                    .col(boolean(NotificationSettings::NotifyOnOltLos).default(true))
                    .col(text(NotificationSettings::TemplateInvoice).default(""))
                    .col(text(NotificationSettings::TemplatePayment).default(""))
                    .col(text(NotificationSettings::TemplateIsolir).default(""))
                    .col(
                        timestamp_with_time_zone(NotificationSettings::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_table(
                Table::create()
                    .table(NotificationLogs::Table)
                    .if_not_exists()
                    .col(pk_auto(NotificationLogs::Id))
                    .col(integer_null(NotificationLogs::RouterId))
                    .col(integer_null(NotificationLogs::PppSecretId))
                    .col(string(NotificationLogs::Channel))
                    .col(string(NotificationLogs::EventType))
                    .col(string(NotificationLogs::Recipient))
                    .col(text(NotificationLogs::Message))
                    .col(string(NotificationLogs::Status))
                    .col(text_null(NotificationLogs::ErrorMessage))
                    .col(
                        timestamp_with_time_zone(NotificationLogs::SentAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(
                Table::drop()
                    .table(NotificationLogs::Table)
                    .if_exists()
                    .to_owned(),
            )
            .await?;
        manager
            .drop_table(
                Table::drop()
                    .table(NotificationSettings::Table)
                    .if_exists()
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .drop_column(PppSecrets::TelegramChatId)
                    .to_owned(),
            )
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum PppSecrets {
    Table,
    TelegramChatId,
}

#[derive(DeriveIden)]
enum NotificationSettings {
    Table,
    Id,
    RouterId,
    TelegramEnabled,
    TelegramBotTokenEnc,
    TelegramDefaultChatId,
    TelegramParseMode,
    WaEnabled,
    WaProvider,
    WaBaseUrl,
    WaSessionName,
    WaApiKeyEnc,
    WaDelaySec,
    NotifyOnInvoice,
    NotifyOnPayment,
    NotifyOnIsolir,
    NotifyOnOltLos,
    TemplateInvoice,
    TemplatePayment,
    TemplateIsolir,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum NotificationLogs {
    Table,
    Id,
    RouterId,
    PppSecretId,
    Channel,
    EventType,
    Recipient,
    Message,
    Status,
    ErrorMessage,
    SentAt,
}
