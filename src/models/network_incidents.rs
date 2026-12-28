use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "network_incidents")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub target_type: String, // "router" | "vlan" | "olt" | "onu"
    pub target_id: i32,
    pub target_name: String,
    pub router_id: Option<i32>,
    pub severity: String, // "critical" | "warning" | "info"
    pub event_code: String,
    pub title: String,
    pub message: String,
    pub status: String, // "open" | "acknowledged" | "resolved"
    pub opened_at: DateTimeWithTimeZone,
    pub acknowledged_at: Option<DateTimeWithTimeZone>,
    pub acknowledged_by: Option<String>,
    pub resolved_at: Option<DateTimeWithTimeZone>,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
