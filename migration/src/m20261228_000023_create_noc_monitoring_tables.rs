use sea_orm_migration::{prelude::*, schema::*};

#[derive(DeriveMigrationName)]
pub struct Migration;

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        // 1. Extend routers table with NOC role, topology parent, geo coordinates & health snapshot
        let router_alters = vec![
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(string(Routers::DeviceRole).default("pop"))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(integer_null(Routers::ParentRouterId))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(string(Routers::LocationName).default(""))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(double_null(Routers::Lat))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(double_null(Routers::Lng))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(string(Routers::HealthStatus).default("unknown"))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(timestamp_with_time_zone_null(
                    Routers::LastHealthCheckedAt,
                ))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(integer_null(Routers::LastLatencyMs))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(integer(Routers::ConsecutiveFailures).default(0))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(integer_null(Routers::LastCpuLoad))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(integer_null(Routers::LastMemoryUsedPct))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(double_null(Routers::LastTemperatureC))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(double_null(Routers::LastVoltageV))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(string(Routers::LastUptime).default(""))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(string(Routers::LastBoardName).default(""))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(string(Routers::LastRosVersion).default(""))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(text_null(Routers::LastHealthError))
                .to_owned(),
            Table::alter()
                .table(Routers::Table)
                .add_column_if_not_exists(boolean(Routers::HotspotEnabled).default(true))
                .to_owned(),
        ];
        for alter in router_alters {
            manager.alter_table(alter).await?;
        }

        // 2. Extend olt_devices with coordinates for Network Map
        manager
            .alter_table(
                Table::alter()
                    .table(OltDevices::Table)
                    .add_column_if_not_exists(double_null(OltDevices::Lat))
                    .to_owned(),
            )
            .await?;
        manager
            .alter_table(
                Table::alter()
                    .table(OltDevices::Table)
                    .add_column_if_not_exists(double_null(OltDevices::Lng))
                    .to_owned(),
            )
            .await?;

        // 3. Extend notification_settings with notify_on_router_down
        manager
            .alter_table(
                Table::alter()
                    .table(NotificationSettings::Table)
                    .add_column_if_not_exists(
                        boolean(NotificationSettings::NotifyOnRouterDown).default(true),
                    )
                    .to_owned(),
            )
            .await?;

        // 4. Historical router metrics time-series
        manager
            .create_table(
                Table::create()
                    .table(RouterMetricSamples::Table)
                    .if_not_exists()
                    .col(pk_auto(RouterMetricSamples::Id))
                    .col(integer(RouterMetricSamples::TenantId).default(1))
                    .col(integer(RouterMetricSamples::RouterId))
                    .col(string(RouterMetricSamples::Status).default("online"))
                    .col(integer_null(RouterMetricSamples::LatencyMs))
                    .col(integer_null(RouterMetricSamples::CpuLoad))
                    .col(integer_null(RouterMetricSamples::MemoryUsedPct))
                    .col(double_null(RouterMetricSamples::TemperatureC))
                    .col(double_null(RouterMetricSamples::VoltageV))
                    .col(big_integer_null(RouterMetricSamples::TxBps))
                    .col(big_integer_null(RouterMetricSamples::RxBps))
                    .col(string(RouterMetricSamples::IfaceName).default(""))
                    .col(integer_null(RouterMetricSamples::PppActiveCount))
                    .col(integer_null(RouterMetricSamples::HotspotActiveCount))
                    .col(
                        timestamp_with_time_zone(RouterMetricSamples::RecordedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx-router-metric-samples-router-time")
                    .table(RouterMetricSamples::Table)
                    .col(RouterMetricSamples::RouterId)
                    .col(RouterMetricSamples::RecordedAt)
                    .to_owned(),
            )
            .await?;

        // 5. Historical OLT ONU optical power samples
        manager
            .create_table(
                Table::create()
                    .table(OltOnuOpticalHistory::Table)
                    .if_not_exists()
                    .col(pk_auto(OltOnuOpticalHistory::Id))
                    .col(integer(OltOnuOpticalHistory::TenantId).default(1))
                    .col(integer(OltOnuOpticalHistory::OltId))
                    .col(integer(OltOnuOpticalHistory::OnuId))
                    .col(string(OltOnuOpticalHistory::PonPort).default(""))
                    .col(string(OltOnuOpticalHistory::OnuIndex).default(""))
                    .col(string(OltOnuOpticalHistory::Status).default("unknown"))
                    .col(double_null(OltOnuOpticalHistory::RxPowerDbm))
                    .col(double_null(OltOnuOpticalHistory::TxPowerDbm))
                    .col(integer_null(OltOnuOpticalHistory::DistanceM))
                    .col(
                        timestamp_with_time_zone(OltOnuOpticalHistory::RecordedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx-olt-onu-optical-history-onu-time")
                    .table(OltOnuOpticalHistory::Table)
                    .col(OltOnuOpticalHistory::OnuId)
                    .col(OltOnuOpticalHistory::RecordedAt)
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx-olt-onu-optical-history-olt-time")
                    .table(OltOnuOpticalHistory::Table)
                    .col(OltOnuOpticalHistory::OltId)
                    .col(OltOnuOpticalHistory::RecordedAt)
                    .to_owned(),
            )
            .await?;

        // 6. Unified NOC Network Incidents
        manager
            .create_table(
                Table::create()
                    .table(NetworkIncidents::Table)
                    .if_not_exists()
                    .col(pk_auto(NetworkIncidents::Id))
                    .col(integer(NetworkIncidents::TenantId).default(1))
                    .col(string(NetworkIncidents::TargetType))
                    .col(integer(NetworkIncidents::TargetId))
                    .col(string(NetworkIncidents::TargetName))
                    .col(integer_null(NetworkIncidents::RouterId))
                    .col(string(NetworkIncidents::Severity).default("warning"))
                    .col(string(NetworkIncidents::EventCode))
                    .col(string(NetworkIncidents::Title))
                    .col(text(NetworkIncidents::Message).default(""))
                    .col(string(NetworkIncidents::Status).default("open"))
                    .col(
                        timestamp_with_time_zone(NetworkIncidents::OpenedAt)
                            .default(Expr::current_timestamp()),
                    )
                    .col(timestamp_with_time_zone_null(
                        NetworkIncidents::AcknowledgedAt,
                    ))
                    .col(string_null(NetworkIncidents::AcknowledgedBy))
                    .col(timestamp_with_time_zone_null(NetworkIncidents::ResolvedAt))
                    .to_owned(),
            )
            .await?;

        manager
            .create_index(
                Index::create()
                    .if_not_exists()
                    .name("idx-network-incidents-tenant-status")
                    .table(NetworkIncidents::Table)
                    .col(NetworkIncidents::TenantId)
                    .col(NetworkIncidents::Status)
                    .col(NetworkIncidents::OpenedAt)
                    .to_owned(),
            )
            .await?;

        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        manager
            .drop_table(
                Table::drop()
                    .table(NetworkIncidents::Table)
                    .if_exists()
                    .to_owned(),
            )
            .await?;
        manager
            .drop_table(
                Table::drop()
                    .table(OltOnuOpticalHistory::Table)
                    .if_exists()
                    .to_owned(),
            )
            .await?;
        manager
            .drop_table(
                Table::drop()
                    .table(RouterMetricSamples::Table)
                    .if_exists()
                    .to_owned(),
            )
            .await?;
        Ok(())
    }
}

#[derive(DeriveIden)]
enum Routers {
    Table,
    DeviceRole,
    ParentRouterId,
    LocationName,
    Lat,
    Lng,
    HealthStatus,
    LastHealthCheckedAt,
    LastLatencyMs,
    ConsecutiveFailures,
    LastCpuLoad,
    LastMemoryUsedPct,
    LastTemperatureC,
    LastVoltageV,
    LastUptime,
    LastBoardName,
    LastRosVersion,
    LastHealthError,
    HotspotEnabled,
}

#[derive(DeriveIden)]
enum OltDevices {
    Table,
    Lat,
    Lng,
}

#[derive(DeriveIden)]
enum NotificationSettings {
    Table,
    NotifyOnRouterDown,
}

#[derive(DeriveIden)]
enum RouterMetricSamples {
    Table,
    Id,
    TenantId,
    RouterId,
    Status,
    LatencyMs,
    CpuLoad,
    MemoryUsedPct,
    TemperatureC,
    VoltageV,
    TxBps,
    RxBps,
    IfaceName,
    PppActiveCount,
    HotspotActiveCount,
    RecordedAt,
}

#[derive(DeriveIden)]
enum OltOnuOpticalHistory {
    Table,
    Id,
    TenantId,
    OltId,
    OnuId,
    PonPort,
    OnuIndex,
    Status,
    RxPowerDbm,
    TxPowerDbm,
    DistanceM,
    RecordedAt,
}

#[derive(DeriveIden)]
enum NetworkIncidents {
    Table,
    Id,
    TenantId,
    TargetType,
    TargetId,
    TargetName,
    RouterId,
    Severity,
    EventCode,
    Title,
    Message,
    Status,
    OpenedAt,
    AcknowledgedAt,
    AcknowledgedBy,
    ResolvedAt,
}
