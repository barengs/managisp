use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "ppp_isolir_settings")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub router_id: i32,
    pub enabled: bool,
    pub billing_cycle_type: String,
    pub default_due_day: i32,
    pub grace_days: i32,
    pub billing_period_days: i32,
    pub isolir_action: String,
    pub isolir_profile: String,
    pub isolir_comment_prefix: String,
    pub auto_kick_active: bool,
    pub check_interval_min: i32,
    pub cutoff_at: Option<DateTimeWithTimeZone>,
    pub isolate_unpaid_without_date: bool,
    pub last_run_at: Option<DateTimeWithTimeZone>,
    pub last_run_summary: Option<String>,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
