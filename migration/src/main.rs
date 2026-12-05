use sea_orm_migration::prelude::*;
use std::env;

fn init_migration_env() {
    dotenvy::dotenv().ok();
    if env::var("DATABASE_URL").ok().filter(|s| !s.is_empty()).is_some() {
        return;
    }
    let conn = env::var("DB_CONNECTION")
        .unwrap_or_else(|_| "sqlite".to_string())
        .to_lowercase();
    let url = match conn.as_str() {
        "pgsql" | "postgres" | "postgresql" => {
            let host = env::var("DB_HOST").unwrap_or_else(|_| "127.0.0.1".into());
            let port = env::var("DB_PORT").unwrap_or_else(|_| "5432".into());
            let db = env::var("DB_DATABASE").unwrap_or_else(|_| "managisp".into());
            let user = env::var("DB_USERNAME").unwrap_or_else(|_| "postgres".into());
            let pass = env::var("DB_PASSWORD").unwrap_or_default();
            if pass.is_empty() {
                format!("postgres://{user}@{host}:{port}/{db}")
            } else {
                format!("postgres://{user}:{pass}@{host}:{port}/{db}")
            }
        }
        _ => {
            let db = env::var("DB_DATABASE").unwrap_or_else(|_| "managisp_dev.sqlite".into());
            if db.starts_with("sqlite://") {
                db
            } else {
                format!("sqlite://{db}?mode=rwc")
            }
        }
    };
    // SAFETY: Called before tokio runtime starts.
    unsafe { env::set_var("DATABASE_URL", url) };
}

fn main() {
    init_migration_env();
    tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .unwrap()
        .block_on(cli::run_cli(migration::Migrator));
}
