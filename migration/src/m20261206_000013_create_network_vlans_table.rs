use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .create_table(
                Table::create()
                    .table(NetworkVlans::Table)
                    .if_not_exists()
                    .col(pk_auto(NetworkVlans::Id))
                    .col(integer_null(NetworkVlans::RouterId))
                    .col(integer(NetworkVlans::VlanId))
                    .col(string(NetworkVlans::Name))
                    .col(string(NetworkVlans::Role).default("infrastructure"))
                    .col(string(NetworkVlans::ParentInterface).default(""))
                    .col(string(NetworkVlans::SwitchDevice).default(""))
                    .col(string(NetworkVlans::TaggedPorts).default(""))
                    .col(string(NetworkVlans::UntaggedPorts).default(""))
                    .col(string(NetworkVlans::IpSubnet).default(""))
                    .col(string(NetworkVlans::MonitorTargetIp).default(""))
                    .col(integer_null(NetworkVlans::PppSecretId))
                    .col(string(NetworkVlans::CustomerName).default(""))
                    .col(string(NetworkVlans::BandwidthLabel).default(""))
                    .col(string(NetworkVlans::Status).default("unknown"))
                    .col(integer_null(NetworkVlans::LastLatencyMs))
                    .col(timestamp_with_time_zone_null(NetworkVlans::LastCheckedAt))
                    .col(text(NetworkVlans::Notes).default(""))
                    .col(
                        timestamp_with_time_zone(NetworkVlans::CreatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(
                        timestamp_with_time_zone(NetworkVlans::UpdatedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(Table::drop().table(NetworkVlans::Table).if_exists().to_owned())
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum NetworkVlans {
    Table,
    Id,
    RouterId,
    VlanId,
    Name,
    Role,
    ParentInterface,
    SwitchDevice,
    TaggedPorts,
    UntaggedPorts,
    IpSubnet,
    MonitorTargetIp,
    PppSecretId,
    CustomerName,
    BandwidthLabel,
    Status,
    LastLatencyMs,
    LastCheckedAt,
    Notes,
    CreatedAt,
    UpdatedAt,
}
