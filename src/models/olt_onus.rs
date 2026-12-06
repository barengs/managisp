use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "olt_onus")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub olt_id: i32,
    pub router_id: Option<i32>,
    pub ppp_secret_id: Option<i32>,
    pub pon_port: String,
    pub onu_index: String,
    pub identifier: String,
    pub name: String,
    pub status: String,
    pub rx_power_dbm: Option<f64>,
    pub tx_power_dbm: Option<f64>,
    pub distance_m: Option<i32>,
    pub last_reason: Option<String>,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
