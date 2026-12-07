use sea_orm::entity::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, DeriveEntityModel, Serialize, Deserialize)]
#[sea_orm(table_name = "journal_entries")]
pub struct Model {
    #[sea_orm(primary_key)]
    pub id: i32,
    pub tenant_id: i32,
    pub entry_number: String,
    pub router_id: Option<i32>,
    pub entry_date: String,
    pub period_key: String,
    pub description: String,
    pub source_type: String,
    pub source_id: Option<i32>,
    pub transaction_type_code: Option<String>,
    pub status: String,
    pub reversed_entry_id: Option<i32>,
    pub attachment_filename: Option<String>,
    pub created_by: String,
    pub voided_by: Option<String>,
    pub void_reason: Option<String>,
    pub voided_at: Option<DateTimeWithTimeZone>,
    pub created_at: DateTimeWithTimeZone,
}

#[derive(Copy, Clone, Debug, EnumIter, DeriveRelation)]
pub enum Relation {}

impl ActiveModelBehavior for ActiveModel {}
