use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "quick_prints")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub router_id: i32,
    pub package_name: String,
    pub server_name: String,
    pub user_mode: String,
    pub user_length: i32,
    pub prefix: String,
    pub char_set: String,
    pub profile_name: String,
    pub time_limit: String,
    pub data_limit_bytes: i64,
    pub comment: String,
    pub validity: String,
    pub price: f64,
    pub selling_price: f64,
    pub lock_user: bool,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
