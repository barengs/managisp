use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "routers")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub session_name: String,
    pub host: String,
    pub port: i32,
    pub use_ssl: bool,
    pub api_user: String,
    #[serde(skip_serializing)]
    pub api_password_enc: String,
    pub hotspot_name: String,
    pub dns_name: String,
    pub currency: String,
    pub auto_reload_sec: i32,
    pub traffic_iface: i32,
    pub idle_timeout_min: i32,
    pub live_report: bool,
    pub info_landing: String,
    pub logo_filename: Option<String>,
    pub sync_interval_sec: i32,
    pub last_synced_at: Option<DateTimeWithTimeZone>,
    pub last_sync_status: String,
    pub last_sync_error: Option<String>,
    pub device_role: String,
    pub parent_router_id: Option<i32>,
    pub location_name: String,
    pub lat: Option<f64>,
    pub lng: Option<f64>,
    pub health_status: String,
    pub last_health_checked_at: Option<DateTimeWithTimeZone>,
    pub last_latency_ms: Option<i32>,
    pub consecutive_failures: i32,
    pub last_cpu_load: Option<i32>,
    pub last_memory_used_pct: Option<i32>,
    pub last_temperature_c: Option<f64>,
    pub last_voltage_v: Option<f64>,
    pub last_uptime: String,
    pub last_board_name: String,
    pub last_ros_version: String,
    pub last_health_error: Option<String>,
    pub hotspot_enabled: bool,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
