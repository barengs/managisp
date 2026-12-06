use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "sales_records")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub router_id: i32,
    pub mikrotik_script_id: Option<String>,
    pub sale_date: String,
    pub sale_time: String,
    pub month_key: String,
    pub username: String,
    pub price: f64,
    pub ip_address: String,
    pub mac_address: String,
    pub validity: String,
    pub profile_name: String,
    pub comment: String,
    pub journal_entry_id: Option<i32>,
    pub created_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
