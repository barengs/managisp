use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "tenants")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub company_code: String,
    pub company_name: String,
    pub subdomain: Option<String>,
    pub custom_domain: Option<String>,
    pub owner_name: String,
    pub email: String,
    pub phone: String,
    pub address: String,
    pub status: String, // "trial" | "active" | "grace" | "suspended"
    pub trial_ends_at: Option<DateTimeWithTimeZone>,
    pub suspended_reason: Option<String>,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
