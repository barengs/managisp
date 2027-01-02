use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "printers")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub name: String,
    pub location: Option<String>,
    pub connection_category: String, // "wireless" | "wired"
    pub connection_type: String,     // "wifi_tcp" | "webbluetooth" | "lan_tcp" | "webusb" | "webserial" | "browser"
    pub host: Option<String>,
    pub port: i32,
    pub baud_rate: i32,
    pub device_meta_json: Option<String>,
    pub paper_size: String, // "58mm" | "80mm" | "a5" | "a4"
    pub font_size: String,  // "small" | "normal" | "large"
    pub margin_mm: i32,
    pub copies: i32,
    pub feed_lines: i32,
    pub auto_cut: bool,
    pub auto_open_after_payment: bool,
    pub auto_print_after_payment: bool,
    pub show_cashier: bool,
    pub show_notes: bool,
    pub show_discount_breakdown: bool,
    pub show_credit_balance: bool,
    pub show_journal_ref: bool,
    pub header_title: String,
    pub header_address: String,
    pub header_phone: String,
    pub footer_message: String,
    pub is_default: bool,
    pub is_active: bool,
    pub last_status: String, // "online" | "paired" | "offline" | "unverified"
    pub last_latency_ms: Option<i32>,
    pub last_error: Option<String>,
    pub last_synced_at: Option<DateTimeWithTimeZone>,
    pub created_at: DateTimeWithTimeZone,
    pub updated_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
