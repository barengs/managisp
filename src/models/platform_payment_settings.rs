use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "platform_payment_settings")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub bank_name: String,
    pub bank_account_no: String,
    pub bank_account_name: String,
    pub qris_merchant_name: String,
    pub qris_static_string: String,
    pub qris_image_filename: Option<String>,
    pub payment_instructions: String,
    pub grace_days: i32,
    pub trial_days: i32,
    pub base_domain: String,
    pub allow_self_register: bool,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
