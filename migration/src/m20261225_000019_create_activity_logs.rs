use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .create_table(
                Table::create()
                    .table(UserActivityLogs::Table)
                    .if_not_exists()
                    .col(
                        ColumnDef::new(UserActivityLogs::Id)
                            .integer()
                            .not_null()
                            .auto_increment()
                            .primary_key(),
                    )
                    .col(
                        ColumnDef::new(UserActivityLogs::TenantId)
                            .integer()
                            .not_null()
                            .default(1),
                    )
                    .col(ColumnDef::new(UserActivityLogs::UserId).integer().null())
                    .col(
                        ColumnDef::new(UserActivityLogs::Username)
                            .string_len(100)
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(UserActivityLogs::Role)
                            .string_len(50)
                            .not_null()
                            .default("user"),
                    )
                    .col(
                        ColumnDef::new(UserActivityLogs::Method)
                            .string_len(16)
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(UserActivityLogs::Module)
                            .string_len(64)
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(UserActivityLogs::Action)
                            .string_len(128)
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(UserActivityLogs::Path)
                            .string_len(255)
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(UserActivityLogs::StatusCode)
                            .integer()
                            .not_null()
                            .default(200),
                    )
                    .col(
                        ColumnDef::new(UserActivityLogs::Description)
                            .text()
                            .not_null(),
                    )
                    .col(
                        ColumnDef::new(UserActivityLogs::IpAddress)
                            .string_len(64)
                            .null(),
                    )
                    .col(
                        ColumnDef::new(UserActivityLogs::CreatedAt)
                            .timestamp_with_time_zone()
                            .not_null(),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .name("idx_user_activity_logs_tenant_created")
                    .table(UserActivityLogs::Table)
                    .col(UserActivityLogs::TenantId)
                    .col(UserActivityLogs::CreatedAt)
                    .if_not_exists()
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(Table::drop().table(UserActivityLogs::Table).to_owned())
            .await
    }
}

#[derive(DeriveIden)]
enum UserActivityLogs {
    Table,
    Id,
    TenantId,
    UserId,
    Username,
    Role,
    Method,
    Module,
    Action,
    Path,
    StatusCode,
    Description,
    IpAddress,
    CreatedAt,
}
