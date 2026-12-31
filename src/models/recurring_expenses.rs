use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "recurring_expenses")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub router_id: Option<i32>,
    pub name: String,
    pub pattern: String, // "fixed" | "variable" | "prepaid"
    pub expense_account_id: i32,
    pub payment_account_id: i32,
    pub prepaid_account_id: Option<i32>,
    pub default_amount: i64,
    pub total_amount: Option<i64>,
    pub total_months: Option<i32>,
    pub initial_journal_entry_id: Option<i32>,
    pub due_day: i32,
    pub start_period: String,
    pub end_period: Option<String>,
    pub execution_mode: String, // "manual" | "auto"
    pub notes: String,
    pub active: bool,
    pub created_by: String,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
