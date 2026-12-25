use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "network_vlans")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub router_id: Option<i32>,
    pub vlan_id: i32,
    pub name: String,
    pub role: String, // "customer" | "infrastructure" | "management"
    pub parent_interface: String,
    pub switch_device: String,
    pub tagged_ports: String,
    pub untagged_ports: String,
    pub ip_subnet: String,
    pub monitor_target_ip: String,
    pub ppp_secret_id: Option<i32>,
    pub customer_name: String,
    pub bandwidth_label: String,
    pub status: String, // "up" | "down" | "disabled" | "unknown"
    pub last_latency_ms: Option<i32>,
    pub last_checked_at: Option<DateTimeWithTimeZone>,
    pub notes: String,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
