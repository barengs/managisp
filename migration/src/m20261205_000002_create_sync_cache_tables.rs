use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        // 1. Add sync scheduling & status columns to routers (one column per ALTER for SQLite + Postgres compatibility)
        manager
            .alter_table(
                Table::alter()
                    .table(Routers::Table)
                    .add_column(integer(Routers::SyncIntervalSec).default(300))
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(Routers::Table)
                    .add_column(timestamp_with_time_zone_null(Routers::LastSyncedAt))
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(Routers::Table)
                    .add_column(string(Routers::LastSyncStatus).default("never"))
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(Routers::Table)
                    .add_column(text_null(Routers::LastSyncError))
                    .to_owned(),
            )
            .await?;

        // 2. hotspot_profiles
        manager
            .create_table(
                Table::create()
                    .table(HotspotProfiles::Table)
                    .if_not_exists()
                    .col(pk_auto(HotspotProfiles::Id))
                    .col(integer(HotspotProfiles::RouterId))
                    .col(string_null(HotspotProfiles::MikrotikId))
                    .col(string(HotspotProfiles::Name))
                    .col(string(HotspotProfiles::AddressPool).default("none"))
                    .col(string(HotspotProfiles::SharedUsers).default("1"))
                    .col(string(HotspotProfiles::RateLimit).default(""))
                    .col(string(HotspotProfiles::ParentQueue).default("none"))
                    .col(string(HotspotProfiles::Expmode).default("0"))
                    .col(string(HotspotProfiles::Validity).default(""))
                    .col(double(HotspotProfiles::Price).default(0.0))
                    .col(double(HotspotProfiles::SellingPrice).default(0.0))
                    .col(string(HotspotProfiles::LockUser).default("Disable"))
                    .col(boolean(HotspotProfiles::MonitorActive).default(false))
                    .col(string(HotspotProfiles::SyncStatus).default("synced"))
                    .col(timestamp_with_time_zone_null(HotspotProfiles::LastSyncedAt))
                    .col(timestamp_with_time_zone(HotspotProfiles::UpdatedAt).default(Expr::current_timestamp()))
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_hotspot_profiles_router")
                            .from(HotspotProfiles::Table, HotspotProfiles::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .name("idx_hotspot_profiles_router_name")
                    .table(HotspotProfiles::Table)
                    .col(HotspotProfiles::RouterId)
                    .col(HotspotProfiles::Name)
                    .unique()
                    .to_owned(),
            )
            .await?;

        // 3. hotspot_vouchers (Hotspot Users & Vouchers cached in DB)
        manager
            .create_table(
                Table::create()
                    .table(HotspotVouchers::Table)
                    .if_not_exists()
                    .col(pk_auto(HotspotVouchers::Id))
                    .col(integer(HotspotVouchers::RouterId))
                    .col(string_null(HotspotVouchers::MikrotikId))
                    .col(string(HotspotVouchers::Server).default("all"))
                    .col(string(HotspotVouchers::Name))
                    .col(string(HotspotVouchers::Password).default(""))
                    .col(string(HotspotVouchers::Profile).default("default"))
                    .col(string(HotspotVouchers::MacAddress).default(""))
                    .col(string(HotspotVouchers::Uptime).default("0s"))
                    .col(big_integer(HotspotVouchers::BytesIn).default(0))
                    .col(big_integer(HotspotVouchers::BytesOut).default(0))
                    .col(string(HotspotVouchers::LimitUptime).default(""))
                    .col(big_integer(HotspotVouchers::LimitBytesTotal).default(0))
                    .col(string(HotspotVouchers::Comment).default(""))
                    .col(boolean(HotspotVouchers::Disabled).default(false))
                    .col(string(HotspotVouchers::SyncStatus).default("synced"))
                    .col(timestamp_with_time_zone_null(HotspotVouchers::LastSyncedAt))
                    .col(timestamp_with_time_zone(HotspotVouchers::UpdatedAt).default(Expr::current_timestamp()))
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_hotspot_vouchers_router")
                            .from(HotspotVouchers::Table, HotspotVouchers::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .name("idx_hotspot_vouchers_router_name")
                    .table(HotspotVouchers::Table)
                    .col(HotspotVouchers::RouterId)
                    .col(HotspotVouchers::Name)
                    .unique()
                    .to_owned(),
            )
            .await?;

        // 4. ppp_profiles
        manager
            .create_table(
                Table::create()
                    .table(PppProfiles::Table)
                    .if_not_exists()
                    .col(pk_auto(PppProfiles::Id))
                    .col(integer(PppProfiles::RouterId))
                    .col(string_null(PppProfiles::MikrotikId))
                    .col(string(PppProfiles::Name))
                    .col(string(PppProfiles::LocalAddress).default(""))
                    .col(string(PppProfiles::RemoteAddress).default(""))
                    .col(string(PppProfiles::RateLimit).default(""))
                    .col(string(PppProfiles::SyncStatus).default("synced"))
                    .col(timestamp_with_time_zone_null(PppProfiles::LastSyncedAt))
                    .col(timestamp_with_time_zone(PppProfiles::UpdatedAt).default(Expr::current_timestamp()))
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_ppp_profiles_router")
                            .from(PppProfiles::Table, PppProfiles::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .name("idx_ppp_profiles_router_name")
                    .table(PppProfiles::Table)
                    .col(PppProfiles::RouterId)
                    .col(PppProfiles::Name)
                    .unique()
                    .to_owned(),
            )
            .await?;

        // 5. ppp_secrets
        manager
            .create_table(
                Table::create()
                    .table(PppSecrets::Table)
                    .if_not_exists()
                    .col(pk_auto(PppSecrets::Id))
                    .col(integer(PppSecrets::RouterId))
                    .col(string_null(PppSecrets::MikrotikId))
                    .col(string(PppSecrets::Name))
                    .col(string(PppSecrets::Password).default(""))
                    .col(string(PppSecrets::Service).default("pppoe"))
                    .col(string(PppSecrets::Profile).default("default"))
                    .col(string(PppSecrets::RemoteAddress).default(""))
                    .col(string(PppSecrets::Comment).default(""))
                    .col(boolean(PppSecrets::Disabled).default(false))
                    .col(string(PppSecrets::SyncStatus).default("synced"))
                    .col(timestamp_with_time_zone_null(PppSecrets::LastSyncedAt))
                    .col(timestamp_with_time_zone(PppSecrets::UpdatedAt).default(Expr::current_timestamp()))
                    .foreign_key(
                        ForeignKey::create()
                            .name("fk_ppp_secrets_router")
                            .from(PppSecrets::Table, PppSecrets::RouterId)
                            .to(Routers::Table, Routers::Id)
                            .on_delete(ForeignKeyAction::Cascade),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .name("idx_ppp_secrets_router_name")
                    .table(PppSecrets::Table)
                    .col(PppSecrets::RouterId)
                    .col(PppSecrets::Name)
                    .unique()
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager.drop_table(Table::drop().table(PppSecrets::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(PppProfiles::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(HotspotVouchers::Table).to_owned()).await?;
        manager.drop_table(Table::drop().table(HotspotProfiles::Table).to_owned()).await?;

        for col in [
            Routers::LastSyncError,
            Routers::LastSyncStatus,
            Routers::LastSyncedAt,
            Routers::SyncIntervalSec,
        ] {
            manager
                .alter_table(Table::alter().table(Routers::Table).drop_column(col).to_owned())
                .await?;
        }
        Ok(())
    }
}

#[derive(DeriveIden)]
enum Routers {
    Table,
    Id,
    SyncIntervalSec,
    LastSyncedAt,
    LastSyncStatus,
    LastSyncError,
}

#[derive(DeriveIden)]
enum HotspotProfiles {
    Table,
    Id,
    RouterId,
    MikrotikId,
    Name,
    AddressPool,
    SharedUsers,
    RateLimit,
    ParentQueue,
    Expmode,
    Validity,
    Price,
    SellingPrice,
    LockUser,
    MonitorActive,
    SyncStatus,
    LastSyncedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum HotspotVouchers {
    Table,
    Id,
    RouterId,
    MikrotikId,
    Server,
    Name,
    Password,
    Profile,
    MacAddress,
    Uptime,
    BytesIn,
    BytesOut,
    LimitUptime,
    LimitBytesTotal,
    Comment,
    Disabled,
    SyncStatus,
    LastSyncedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum PppProfiles {
    Table,
    Id,
    RouterId,
    MikrotikId,
    Name,
    LocalAddress,
    RemoteAddress,
    RateLimit,
    SyncStatus,
    LastSyncedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum PppSecrets {
    Table,
    Id,
    RouterId,
    MikrotikId,
    Name,
    Password,
    Service,
    Profile,
    RemoteAddress,
    Comment,
    Disabled,
    SyncStatus,
    LastSyncedAt,
    UpdatedAt,
}
