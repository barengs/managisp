use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "customer_invoices")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub router_id: i32,
    pub ppp_secret_id: i32,
    pub secret_name: String,
    pub invoice_number: String,
    pub period_key: String,
    pub due_date: String,
    pub gross_amount: i64,
    pub discount_amount: i64,
    pub amount: i64,
    pub paid_amount: i64,
    pub status: String,
    pub notes: String,
    pub customer_discount_id: Option<i32>,
    pub journal_entry_id: Option<i32>,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
