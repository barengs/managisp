use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "customer_registrations")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub registration_code: String,
    pub customer_name: String,
    pub phone: String,
    pub email: Option<String>,
    pub address: String,
    pub latitude: Option<f64>,
    pub longitude: Option<f64>,
    pub location_note: Option<String>,
    pub odp_info: Option<String>,
    pub router_id: Option<i32>,
    pub ppp_profile: String,
    pub desired_username: Option<String>,
    pub desired_password: Option<String>,
    pub service_type: String,
    pub registration_fee: i64,
    pub discount_amount: i64,
    pub discount_reason: Option<String>,
    pub net_registration_fee: i64,
    pub payment_mode: String, // "paid_now" | "invoice_unpaid" | "free"
    pub assigned_employee_id: Option<i32>,
    pub assigned_user_id: Option<i32>,
    pub scheduled_at: Option<String>,
    pub field_notes: Option<String>,
    pub ont_serial_number: Option<String>,
    pub cable_length_m: Option<i32>,
    pub odp_port: Option<String>,
    pub status: String, // "registered" | "survey" | "assigned" | "in_progress" | "completed" | "cancelled"
    pub cancel_reason: Option<String>,
    pub ppp_secret_id: Option<i32>,
    pub invoice_id: Option<i32>,
    pub journal_entry_id: Option<i32>,
    pub created_by_user_id: Option<i32>,
    pub completed_at: Option<DateTimeWithTimeZone>,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
