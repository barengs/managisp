use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(Users::Table)
                    .add_column_if_not_exists(string(Users::FullName).default(""))
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(Users::Table)
                    .add_column_if_not_exists(string(Users::Phone).default(""))
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(Users::Table)
                    .add_column_if_not_exists(boolean(Users::Active).default(true))
                    .to_owned(),
            )
            .await?;

        manager
            .create_table(
                Table::create()
                    .table(AppRoles::Table)
                    .if_not_exists()
                    .col(pk_auto(AppRoles::Id))
                    .col(string_uniq(AppRoles::Slug))
                    .col(string(AppRoles::Name))
                    .col(string(AppRoles::Description).default(""))
                    .col(boolean(AppRoles::IsSystem).default(false))
                    .col(
                        timestamp_with_time_zone(AppRoles::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(AppRoles::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_table(
                Table::create()
                    .table(AppMenus::Table)
                    .if_not_exists()
                    .col(pk_auto(AppMenus::Id))
                    .col(string_uniq(AppMenus::Code))
                    .col(string(AppMenus::Name))
                    .col(string(AppMenus::GroupName))
                    .col(string(AppMenus::PathPattern))
                    .col(string(AppMenus::IconName).default("Layers"))
                    .col(integer(AppMenus::SortOrder).default(10))
                    .col(boolean(AppMenus::IsActive).default(true))
                    .col(boolean(AppMenus::IsSystem).default(false))
                    .col(
                        timestamp_with_time_zone(AppMenus::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(AppMenus::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_table(
                Table::create()
                    .table(RoleMenuPermissions::Table)
                    .if_not_exists()
                    .col(pk_auto(RoleMenuPermissions::Id))
                    .col(integer(RoleMenuPermissions::RoleId))
                    .col(integer(RoleMenuPermissions::MenuId))
                    .col(boolean(RoleMenuPermissions::CanView).default(false))
                    .col(boolean(RoleMenuPermissions::CanCreate).default(false))
                    .col(boolean(RoleMenuPermissions::CanEdit).default(false))
                    .col(boolean(RoleMenuPermissions::CanDelete).default(false))
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx-role-menu-permissions-unique")
                    .table(RoleMenuPermissions::Table)
                    .col(RoleMenuPermissions::RoleId)
                    .col(RoleMenuPermissions::MenuId)
                    .unique()
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(
                Table::drop()
                    .table(RoleMenuPermissions::Table)
                    .if_exists()
                    .to_owned(),
            )
            .await?;
        manager
            .drop_table(Table::drop().table(AppMenus::Table).if_exists().to_owned())
            .await?;
        manager
            .drop_table(Table::drop().table(AppRoles::Table).if_exists().to_owned())
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(Users::Table)
                    .drop_column(Users::Active)
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(Users::Table)
                    .drop_column(Users::Phone)
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(Users::Table)
                    .drop_column(Users::FullName)
                    .to_owned(),
            )
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum Users {
    Table,
    FullName,
    Phone,
    Active,
}

#[derive(DeriveIden)]
enum AppRoles {
    Table,
    Id,
    Slug,
    Name,
    Description,
    IsSystem,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum AppMenus {
    Table,
    Id,
    Code,
    Name,
    GroupName,
    PathPattern,
    IconName,
    SortOrder,
    IsActive,
    IsSystem,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum RoleMenuPermissions {
    Table,
    Id,
    RoleId,
    MenuId,
    CanView,
    CanCreate,
    CanEdit,
    CanDelete,
}
