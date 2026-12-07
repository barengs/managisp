use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "customer_payments")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub router_id: i32,
    pub ppp_secret_id: i32,
    pub secret_name: String,
    pub invoice_id: Option<i32>,
    pub payment_number: String,
    pub gross_amount: i64,
    pub discount_amount: i64,
    pub credit_added: i64,
    pub credit_used: i64,
    pub amount: i64,
    pub payment_method: String,
    pub cash_account_id: i32,
    pub paid_at: DateTimeWithTimeZone,
    pub received_by: String,
    pub notes: String,
    pub attachment_filename: Option<String>,
    pub journal_entry_id: Option<i32>,
    pub status: String,
    pub created_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
