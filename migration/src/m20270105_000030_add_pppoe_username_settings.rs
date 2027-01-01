use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(RegistrationFeeSettings::Table)
                    .add_column_if_not_exists(
                        boolean(RegistrationFeeSettings::PppoeAutoUsernameEnabled).default(true),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(RegistrationFeeSettings::Table)
                    .add_column_if_not_exists(
                        integer(RegistrationFeeSettings::PppoeUsernameSeqDigits).default(3),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(RegistrationFeeSettings::Table)
                    .add_column_if_not_exists(
                        integer(RegistrationFeeSettings::PppoeUsernameNextSeq).default(1),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(RegistrationFeeSettings::Table)
                    .add_column_if_not_exists(
                        string(RegistrationFeeSettings::PppoeUsernameNameSpaceMode)
                            .default("underscore"),
                    )
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .alter_table(
                Table::alter()
                    .table(RegistrationFeeSettings::Table)
                    .drop_column(RegistrationFeeSettings::PppoeUsernameNameSpaceMode)
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(RegistrationFeeSettings::Table)
                    .drop_column(RegistrationFeeSettings::PppoeUsernameNextSeq)
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(RegistrationFeeSettings::Table)
                    .drop_column(RegistrationFeeSettings::PppoeUsernameSeqDigits)
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(RegistrationFeeSettings::Table)
                    .drop_column(RegistrationFeeSettings::PppoeAutoUsernameEnabled)
                    .to_owned(),
            )
            .await?;

        Ok(())
    }
}

#[derive(DeriveIden)]
enum RegistrationFeeSettings {
    Table,
    PppoeAutoUsernameEnabled,
    PppoeUsernameSeqDigits,
    PppoeUsernameNextSeq,
    PppoeUsernameNameSpaceMode,
}
