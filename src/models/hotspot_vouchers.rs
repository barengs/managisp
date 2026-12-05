use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "hotspot_vouchers")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub router_id: i32,
    pub mikrotik_id: Option<String>,
    pub server: String,
    pub name: String,
    pub password: String,
    pub profile: String,
    pub mac_address: String,
    pub uptime: String,
    pub bytes_in: i64,
    pub bytes_out: i64,
    pub limit_uptime: String,
    pub limit_bytes_total: i64,
    pub comment: String,
    pub disabled: bool,
    pub sync_status: String,
    pub last_synced_at: Option<DateTimeWithTimeZone>,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
