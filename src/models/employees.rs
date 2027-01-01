use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "employees")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub user_id: Option<i32>,
    pub employee_code: String,
    pub full_name: String,
    pub position: String,
    pub department: Option<String>,
    pub phone: String,
    pub bank_name: String,
    pub bank_account_number: String,
    pub bank_account_holder: String,
    pub employment_status: String, // "active" | "inactive"
    pub join_date: String,
    pub base_salary: i64,
    pub transport_allowance: i64,
    pub meal_allowance: i64,
    pub position_allowance: i64,
    pub default_deduction: i64,
    pub payment_account_id: Option<i32>,
    pub notes: String,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
