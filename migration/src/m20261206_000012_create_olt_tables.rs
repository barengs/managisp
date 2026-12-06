use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .create_table(
                Table::create()
                    .table(OltDevices::Table)
                    .if_not_exists()
                    .col(pk_auto(OltDevices::Id))
                    .col(integer_null(OltDevices::RouterId))
                    .col(string(OltDevices::Name))
                    .col(string(OltDevices::Vendor))
                    .col(string(OltDevices::PonMode).default("GPON"))
                    .col(string(OltDevices::Model).default(""))
                    .col(string(OltDevices::Host))
                    .col(string(OltDevices::ManagementProtocol).default("snmp_telnet"))
                    .col(integer(OltDevices::SnmpPort).default(161))
                    .col(string(OltDevices::SnmpCommunity).default("public"))
                    .col(integer(OltDevices::CliPort).default(23))
                    .col(string(OltDevices::CliUsername).default(""))
                    .col(text(OltDevices::CliPasswordEnc).default(""))
                    .col(text(OltDevices::EnablePasswordEnc).default(""))
                    .col(text(OltDevices::Notes).default(""))
                    .col(timestamp_with_time_zone_null(OltDevices::LastPolledAt))
                    .col(string(OltDevices::LastStatus).default("never"))
                    .col(text_null(OltDevices::LastMessage))
                    .col(integer(OltDevices::PonPortCount).default(0))
                    .col(integer(OltDevices::OnuOnlineCount).default(0))
                    .col(integer(OltDevices::OnuOfflineCount).default(0))
                    .col(
                        timestamp_with_time_zone(OltDevices::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(OltDevices::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_table(
                Table::create()
                    .table(OltOnus::Table)
                    .if_not_exists()
                    .col(pk_auto(OltOnus::Id))
                    .col(integer(OltOnus::OltId))
                    .col(integer_null(OltOnus::RouterId))
                    .col(integer_null(OltOnus::PppSecretId))
                    .col(string(OltOnus::PonPort))
                    .col(string(OltOnus::OnuIndex))
                    .col(string(OltOnus::Identifier).default(""))
                    .col(string(OltOnus::Name).default(""))
                    .col(string(OltOnus::Status).default("unknown"))
                    .col(double_null(OltOnus::RxPowerDbm))
                    .col(double_null(OltOnus::TxPowerDbm))
                    .col(integer_null(OltOnus::DistanceM))
                    .col(string_null(OltOnus::LastReason))
                    .col(
                        timestamp_with_time_zone(OltOnus::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx-olt-onus-olt-port-idx")
                    .table(OltOnus::Table)
                    .col(OltOnus::OltId)
                    .col(OltOnus::PonPort)
                    .col(OltOnus::OnuIndex)
                    .unique()
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(Table::drop().table(OltOnus::Table).if_exists().to_owned())
            .await?;
        manager
            .drop_table(Table::drop().table(OltDevices::Table).if_exists().to_owned())
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum OltDevices {
    Table,
    Id,
    RouterId,
    Name,
    Vendor,
    PonMode,
    Model,
    Host,
    ManagementProtocol,
    SnmpPort,
    SnmpCommunity,
    CliPort,
    CliUsername,
    CliPasswordEnc,
    EnablePasswordEnc,
    Notes,
    LastPolledAt,
    LastStatus,
    LastMessage,
    PonPortCount,
    OnuOnlineCount,
    OnuOfflineCount,
    CreatedAt,
    UpdatedAt,
}

#[derive(DeriveIden)]
enum OltOnus {
    Table,
    Id,
    OltId,
    RouterId,
    PppSecretId,
    PonPort,
    OnuIndex,
    Identifier,
    Name,
    Status,
    RxPowerDbm,
    TxPowerDbm,
    DistanceM,
    LastReason,
    UpdatedAt,
}
