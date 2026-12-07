use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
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
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
