use base64::{engine::general_purpose::STANDARD, Engine};
use sha2::{Digest, Sha256};
use std::env;

/// Loads `.env` and maps Laravel-style environment variables (`DB_CONNECTION`,
/// `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, `DB_PASSWORD`, `APP_ENV`,
/// `APP_KEY`, `APP_URL`, `APP_PORT`) into Loco / SeaORM variables before the
/// async runtime spawns worker threads.
pub fn init_env() {
    dotenvy::dotenv().ok();

    let vars = collect_env_overrides(|k| env::var(k).ok());
    // SAFETY: Called synchronously at the start of main() before Tokio spawns any threads.
    unsafe {
        for (k, v) in vars {
            env::set_var(k, v);
        }
    }
}

pub fn build_database_url<F>(get: &F) -> Option<String>
where
    F: Fn(&str) -> Option<String>,
{
    if let Some(existing) = get("DATABASE_URL").filter(|s| !s.trim().is_empty()) {
        return Some(existing);
    }

    let conn = get("DB_CONNECTION")
        .unwrap_or_else(|| "sqlite".to_string())
        .to_lowercase();

    match conn.as_str() {
        "sqlite" | "sqlite3" => {
            let db = get("DB_DATABASE")
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "managisp_dev.sqlite".to_string());
            if db == ":memory:" || db == "sqlite::memory:" {
                Some("sqlite::memory:".to_string())
            } else if db.starts_with("sqlite://") {
                Some(db)
            } else {
                Some(format!("sqlite://{db}?mode=rwc"))
            }
        }
        "pgsql" | "postgres" | "postgresql" => {
            let host = get("DB_HOST").filter(|s| !s.is_empty()).unwrap_or_else(|| "127.0.0.1".into());
            let port = get("DB_PORT").filter(|s| !s.is_empty()).unwrap_or_else(|| "5432".into());
            let db = get("DB_DATABASE").filter(|s| !s.is_empty()).unwrap_or_else(|| "managisp".into());
            let user = get("DB_USERNAME").filter(|s| !s.is_empty()).unwrap_or_else(|| "postgres".into());
            let pass = get("DB_PASSWORD").unwrap_or_default();
            if pass.is_empty() {
                Some(format!("postgres://{user}@{host}:{port}/{db}"))
            } else {
                Some(format!("postgres://{user}:{pass}@{host}:{port}/{db}"))
            }
        }
        _ => None,
    }
}

fn collect_env_overrides<F>(get: F) -> Vec<(&'static str, String)>
where
    F: Fn(&str) -> Option<String>,
{
    let mut out = Vec::new();

    if let Some(db_url) = build_database_url(&get) {
        if get("DATABASE_URL").filter(|s| !s.is_empty()).is_none() {
            out.push(("DATABASE_URL", db_url));
        }
    }

    if get("LOCO_ENV").filter(|s| !s.is_empty()).is_none() {
        if let Some(app_env) = get("APP_ENV").filter(|s| !s.is_empty()) {
            let lower = app_env.to_lowercase();
            let mapped = match lower.as_str() {
                "local" | "dev" | "development" => "development",
                "prod" | "production" => "production",
                "test" | "testing" => "test",
                other => other,
            };
            out.push(("LOCO_ENV", mapped.to_string()));
        }
    }

    if let Some(app_key) = get("APP_KEY").filter(|s| !s.is_empty()) {
        if get("MANAGISP_MASTER_KEY").filter(|s| !s.is_empty()).is_none() {
            out.push(("MANAGISP_MASTER_KEY", app_key.clone()));
        }
        if get("JWT_SECRET").filter(|s| !s.is_empty()).is_none() {
            let mut hasher = Sha256::new();
            hasher.update(app_key.as_bytes());
            let derived = STANDARD.encode(hasher.finalize());
            out.push(("JWT_SECRET", derived));
        }
    }

    if get("APP_HOST").filter(|s| !s.is_empty()).is_none() {
        if let Some(app_url) = get("APP_URL").filter(|s| !s.is_empty()) {
            out.push(("APP_HOST", app_url));
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[test]
    fn builds_sqlite_and_postgres_urls_from_laravel_env() {
        let sqlite_map = HashMap::from([
            ("DB_CONNECTION", "sqlite"),
            ("DB_DATABASE", "storage/managisp.sqlite"),
        ]);
        let url = build_database_url(&|k| sqlite_map.get(k).map(|s| (*s).to_string()));
        assert_eq!(url.as_deref(), Some("sqlite://storage/managisp.sqlite?mode=rwc"));

        let pg_map = HashMap::from([
            ("DB_CONNECTION", "pgsql"),
            ("DB_HOST", "127.0.0.1"),
            ("DB_PORT", "5432"),
            ("DB_DATABASE", "managisp_prod"),
            ("DB_USERNAME", "managisp"),
            ("DB_PASSWORD", "secret123"),
        ]);
        let pg_url = build_database_url(&|k| pg_map.get(k).map(|s| (*s).to_string()));
        assert_eq!(
            pg_url.as_deref(),
            Some("postgres://managisp:secret123@127.0.0.1:5432/managisp_prod")
        );
    }
}
