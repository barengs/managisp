use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "olt_devices")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub router_id: Option<i32>,
    pub name: String,
    pub vendor: String,
    pub pon_mode: String,
    pub model: String,
    pub host: String,
    pub management_protocol: String,
    pub snmp_port: i32,
    pub snmp_community: String,
    pub cli_port: i32,
    pub cli_username: String,
    #[serde(skip_serializing)]
    pub cli_password_enc: String,
    #[serde(skip_serializing)]
    pub enable_password_enc: String,
    pub notes: String,
    pub lat: Option<f64>,
    pub lng: Option<f64>,
    pub last_polled_at: Option<DateTimeWithTimeZone>,
    pub last_status: String,
    pub last_message: Option<String>,
    pub pon_port_count: i32,
    pub onu_online_count: i32,
    pub onu_offline_count: i32,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
