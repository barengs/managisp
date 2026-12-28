use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "notification_settings")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub router_id: Option<i32>,
    pub telegram_enabled: bool,
    #[serde(skip_serializing)]
    pub telegram_bot_token_enc: String,
    pub telegram_default_chat_id: String,
    pub telegram_parse_mode: String,
    pub wa_enabled: bool,
    pub wa_provider: String,
    pub wa_base_url: String,
    pub wa_session_name: String,
    #[serde(skip_serializing)]
    pub wa_api_key_enc: String,
    pub wa_delay_sec: i32,
    pub notify_on_invoice: bool,
    pub notify_on_payment: bool,
    pub notify_on_isolir: bool,
    pub notify_on_olt_los: bool,
    pub notify_on_router_down: bool,
    pub template_invoice: String,
    pub template_payment: String,
    pub template_isolir: String,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
