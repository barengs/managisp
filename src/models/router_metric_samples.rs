use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "router_metric_samples")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub router_id: i32,
    pub status: String,
    pub latency_ms: Option<i32>,
    pub cpu_load: Option<i32>,
    pub memory_used_pct: Option<i32>,
    pub temperature_c: Option<f64>,
    pub voltage_v: Option<f64>,
    pub tx_bps: Option<i64>,
    pub rx_bps: Option<i64>,
    pub iface_name: String,
    pub ppp_active_count: Option<i32>,
    pub hotspot_active_count: Option<i32>,
    pub recorded_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
