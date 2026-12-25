use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "subscription_invoices")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub subscription_id: Option<i32>,
    pub plan_id: i32,
    pub invoice_number: String,
    pub billing_cycle: String,  // "monthly" | "yearly"
    pub amount: i64,
    pub payment_method: String, // "transfer" | "qris" | "mix"
    pub qris_payload: Option<String>,
    pub payment_reference: Option<String>,
    pub status: String,         // "unpaid" | "pending_verification" | "paid" | "void"
    pub due_date: String,
    pub paid_at: Option<DateTimeWithTimeZone>,
    pub proof_filename: Option<String>,
    pub payer_notes: String,
    pub admin_notes: String,
    pub verified_by: Option<String>,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
