use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .create_table(
                Table::create()
                    .table(AppMenuGroups::Table)
                    .if_not_exists()
                    .col(pk_auto(AppMenuGroups::Id))
                    .col(string_uniq(AppMenuGroups::Code))
                    .col(string(AppMenuGroups::Name))
                    .col(string(AppMenuGroups::Scope).default("global"))
                    .col(integer(AppMenuGroups::SortOrder).default(10))
                    .col(boolean(AppMenuGroups::IsCollapsible).default(false))
                    .col(boolean(AppMenuGroups::IsActive).default(true))
                    .col(boolean(AppMenuGroups::IsSystem).default(false))
                    .col(
                        timestamp_with_time_zone(AppMenuGroups::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(AppMenuGroups::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(AppMenus::Table)
                    .add_column_if_not_exists(integer_null(AppMenus::GroupId))
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(AppMenus::Table)
                    .drop_column(AppMenus::GroupId)
                    .to_owned(),
            )
            .await?;
        manager
            .drop_table(
                Table::drop()
                    .table(AppMenuGroups::Table)
                    .if_exists()
                    .to_owned(),
            )
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum AppMenuGroups {
    Table,
    Id,
    Code,
    Name,
    Scope,
    SortOrder,
    IsCollapsible,
    IsActive,
    IsSystem,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum AppMenus {
    Table,
    GroupId,
}
