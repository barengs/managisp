use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "ppp_secrets")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub router_id: i32,
    pub mikrotik_id: Option<String>,
    pub name: String,
    pub password: String,
    pub service: String,
    pub profile: String,
    pub remote_address: String,
    pub comment: String,
    pub disabled: bool,
    pub nama_pengguna: Option<String>,
    pub alamat: Option<String>,
    pub no_hp: Option<String>,
    pub telegram_chat_id: Option<String>,
    pub lat: Option<f64>,
    pub lang: Option<f64>,
    pub monthly_price: Option<i64>,
    pub billing_cycle_day: Option<i32>,
    pub paid_until: Option<DateTimeWithTimeZone>,
    pub is_isolated: bool,
    pub isolated_at: Option<DateTimeWithTimeZone>,
    pub original_profile: Option<String>,
    pub auto_isolir_exempt: bool,
    pub is_free: bool,
    pub credit_balance: i64,
    pub sync_status: String,
    pub last_synced_at: Option<DateTimeWithTimeZone>,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
