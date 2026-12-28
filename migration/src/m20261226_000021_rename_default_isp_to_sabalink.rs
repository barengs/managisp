use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let update = Query::update()
            .table(Tenants::Table)
            .value(Tenants::CompanyName, "SabaLink")
            .and_where(Expr::col(Tenants::CompanyCode).eq("default"))
            .and_where(Expr::col(Tenants::CompanyName).like("Default ISP%"))
            .to_owned();
        manager.exec_stmt(update).await?;
        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let update = Query::update()
            .table(Tenants::Table)
            .value(Tenants::CompanyName, "Default ISP (Utama)")
            .and_where(Expr::col(Tenants::CompanyCode).eq("default"))
            .and_where(Expr::col(Tenants::CompanyName).eq("SabaLink"))
            .to_owned();
        manager.exec_stmt(update).await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum Tenants {
    Table,
    CompanyCode,
    CompanyName,
}
