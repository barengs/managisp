use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "customer_discounts")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub ppp_secret_id: i32,
    pub name: String,
    pub discount_type: String, // "fixed" | "percent"
    pub discount_value: i64,
    pub max_discount_amount: Option<i64>,
    pub start_period: String,
    pub end_period: Option<String>,
    pub max_cycles: Option<i32>,
    pub used_cycles: i32,
    pub is_active: bool,
    pub notes: String,
    pub created_by: String,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
