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
                    .add_column(string_null(PppSecrets::NamaPengguna))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column(text_null(PppSecrets::Alamat))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column(string_null(PppSecrets::NoHp))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column(double_null(PppSecrets::Lat))
                    .to_owned(),
            )
            .await?;

        manager
            .alter_table(
                Table::alter()
                    .table(PppSecrets::Table)
                    .add_column(double_null(PppSecrets::Lang))
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        for col in [
            PppSecrets::Lang,
            PppSecrets::Lat,
            PppSecrets::NoHp,
            PppSecrets::Alamat,
            PppSecrets::NamaPengguna,
        ] {
            manager
                .alter_table(Table::alter().table(PppSecrets::Table).drop_column(col).to_owned())
                .await?;
        }
        Ok(())
    }
}

#[derive(DeriveIden)]
enum PppSecrets {
    Table,
    NamaPengguna,
    Alamat,
    NoHp,
    Lat,
    Lang,
}
