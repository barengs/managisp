use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "hotspot_profiles")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub router_id: i32,
    pub mikrotik_id: Option<String>,
    pub name: String,
    pub address_pool: String,
    pub shared_users: String,
    pub rate_limit: String,
    pub parent_queue: String,
    pub expmode: String,
    pub validity: String,
    pub price: f64,
    pub selling_price: f64,
    pub lock_user: String,
    pub monitor_active: bool,
    pub sync_status: String,
    pub last_synced_at: Option<DateTimeWithTimeZone>,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
