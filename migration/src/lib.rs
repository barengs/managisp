pub use sea_orm_migration::prelude::*;

mod m20261205_000001_create_core_tables;
mod m20261205_000002_create_sync_cache_tables;
mod m20261205_000003_add_customer_fields_to_ppp_secrets;
mod m20261206_000004_create_ppp_isolir_and_billing;
mod m20261206_000005_add_cutoff_at_to_ppp_isolir_settings;
mod m20261206_000006_create_accounting_and_billing_tables;
mod m20261206_000007_create_transaction_types_and_coa_mapping;
mod m20261206_000008_add_hierarchy_to_finance_accounts;
mod m20261206_000009_add_monthly_price_to_ppp_profiles;
mod m20261206_000010_add_discount_and_free_customer_flags;
mod m20261206_000011_add_customer_credit_balance;
mod m20261206_000012_create_olt_tables;
mod m20261206_000013_create_network_vlans_table;
mod m20261206_000014_create_rbac_tables;
mod m20261206_000015_add_parent_id_to_app_menus;
mod m20261206_000016_create_notification_tables;
mod m20261207_000017_compact_voucher_templates;
mod m20261207_000018_create_multi_tenant_saas;
mod m20261225_000019_create_activity_logs;
mod m20261225_000020_add_pre_billing_discount;
mod m20261226_000021_rename_default_isp_to_sabalink;
mod m20261228_000022_create_app_menu_groups;
mod m20261228_000023_create_noc_monitoring_tables;
mod m20261231_000024_create_recurring_expenses;
mod m20270101_000025_create_customer_discounts;
mod m20270102_000026_create_registration_fee_settings;
mod m20270102_000027_create_payroll_tables;
mod m20270103_000028_create_customer_registrations;
mod m20270104_000029_add_payroll_accrual_fields;
mod m20270105_000030_add_pppoe_username_settings;
mod m20270106_000031_create_printers_table;

pub struct Migrator;

#[async_trait::async_trait]
impl MigratorTrait for Migrator {
    fn migrations() -> Vec<Box<dyn MigrationTrait>> {
        vec![
            Box::new(m20261205_000001_create_core_tables::Migration),
            Box::new(m20261205_000002_create_sync_cache_tables::Migration),
            Box::new(m20261205_000003_add_customer_fields_to_ppp_secrets::Migration),
            Box::new(m20261206_000004_create_ppp_isolir_and_billing::Migration),
            Box::new(m20261206_000005_add_cutoff_at_to_ppp_isolir_settings::Migration),
            Box::new(m20261206_000006_create_accounting_and_billing_tables::Migration),
            Box::new(m20261206_000007_create_transaction_types_and_coa_mapping::Migration),
            Box::new(m20261206_000008_add_hierarchy_to_finance_accounts::Migration),
            Box::new(m20261206_000009_add_monthly_price_to_ppp_profiles::Migration),
            Box::new(m20261206_000010_add_discount_and_free_customer_flags::Migration),
            Box::new(m20261206_000011_add_customer_credit_balance::Migration),
            Box::new(m20261206_000012_create_olt_tables::Migration),
            Box::new(m20261206_000013_create_network_vlans_table::Migration),
            Box::new(m20261206_000014_create_rbac_tables::Migration),
            Box::new(m20261206_000015_add_parent_id_to_app_menus::Migration),
            Box::new(m20261206_000016_create_notification_tables::Migration),
            Box::new(m20261207_000017_compact_voucher_templates::Migration),
            Box::new(m20261207_000018_create_multi_tenant_saas::Migration),
            Box::new(m20261225_000019_create_activity_logs::Migration),
            Box::new(m20261225_000020_add_pre_billing_discount::Migration),
            Box::new(m20261226_000021_rename_default_isp_to_sabalink::Migration),
            Box::new(m20261228_000022_create_app_menu_groups::Migration),
            Box::new(m20261228_000023_create_noc_monitoring_tables::Migration),
            Box::new(m20261231_000024_create_recurring_expenses::Migration),
            Box::new(m20270101_000025_create_customer_discounts::Migration),
            Box::new(m20270102_000026_create_registration_fee_settings::Migration),
            Box::new(m20270102_000027_create_payroll_tables::Migration),
            Box::new(m20270103_000028_create_customer_registrations::Migration),
            Box::new(m20270104_000029_add_payroll_accrual_fields::Migration),
            Box::new(m20270105_000030_add_pppoe_username_settings::Migration),
            Box::new(m20270106_000031_create_printers_table::Migration),
        ]
    }
}
