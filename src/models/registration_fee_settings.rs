use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "registration_fee_settings")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub is_enabled: bool,
    pub default_fee: i64,
    pub discount_type: String, // "none" | "fixed" | "percent"
    pub discount_value: i64,
    pub max_discount_amount: Option<i64>,
    pub promo_name: Option<String>,
    pub promo_start_date: Option<String>,
    pub promo_end_date: Option<String>,
    pub revenue_account_code: String,
    pub default_payment_account_id: Option<i32>,
    pub pppoe_auto_username_enabled: bool,
    pub pppoe_username_seq_digits: i32,
    pub pppoe_username_next_seq: i32,
    pub pppoe_username_name_space_mode: String, // "underscore" | "compact"
    pub notes: String,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
