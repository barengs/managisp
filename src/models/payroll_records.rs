use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "payroll_records")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub employee_id: i32,
    pub period_ym: String,
    pub base_salary: i64,
    pub transport_allowance: i64,
    pub meal_allowance: i64,
    pub position_allowance: i64,
    pub overtime_bonus: i64,
    pub deductions_total: i64,
    pub gross_salary: i64,
    pub net_salary: i64,
    pub status: String, // "draft" | "approved" | "paid" | "void"
    pub approved_at: Option<DateTimeWithTimeZone>,
    pub accrual_journal_entry_id: Option<i32>,
    pub paid_at: Option<DateTimeWithTimeZone>,
    pub payment_date: Option<String>, // YYYY-MM-DD
    pub payment_account_id: Option<i32>,
    pub journal_entry_id: Option<i32>,
    pub notes: String,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
