use chrono::{DateTime, Datelike, Duration, FixedOffset, NaiveDate, TimeZone, Utc};
use dashmap::DashMap;
use loco_rs::prelude::*;
use sea_orm::{ActiveModelTrait, ColumnTrait, EntityTrait, IntoActiveModel, QueryFilter, Set};
use serde::Serialize;
use std::sync::{Arc, OnceLock};
use tokio::sync::Mutex;

use crate::{
    mikrotik::client::RouterosClient,
    models::{ppp_isolir_logs, ppp_isolir_settings, ppp_secrets, routers, tenants},
    services::router_conn::connect_router,
};

static ISOLIR_LOCKS: OnceLock<DashMap<i32, Arc<Mutex<()>>>> = OnceLock::new();

fn get_isolir_lock(router_id: i32) -> Arc<Mutex<()>> {
    ISOLIR_LOCKS
        .get_or_init(DashMap::new)
        .entry(router_id)
        .or_insert_with(|| Arc::new(Mutex::new(())))
        .clone()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BillingStatus {
    Active,
    GracePeriod,
    OverdueIsolate,
    Isolated,
    Exempt,
    Unconfigured,
}

#[derive(Debug, Serialize)]
pub struct IsolirRunReport {
    pub router_id: i32,
    pub dry_run: bool,
    pub enabled: bool,
    pub evaluated: usize,
    pub overdue_count: usize,
    pub isolated_count: usize,
    pub already_isolated: usize,
    pub exempt_count: usize,
    pub unconfigured_count: usize,
    pub mikrotik_online: bool,
    pub affected_names: Vec<String>,
    pub message: String,
}

pub async fn get_or_create_isolir_settings(
    db: &DatabaseConnection,
    router_id: i32,
) -> Result<ppp_isolir_settings::Model> {
    if let Some(existing) = ppp_isolir_settings::Entity::find()
        .filter(ppp_isolir_settings::Column::RouterId.eq(router_id))
        .one(db)
        .await?
    {
        return Ok(existing);
    }

    let now = Utc::now().fixed_offset();
    let created = ppp_isolir_settings::ActiveModel {
        router_id: Set(router_id),
        enabled: Set(false),
        billing_cycle_type: Set("fixed_date".to_string()),
        default_due_day: Set(20),
        grace_days: Set(3),
        billing_period_days: Set(30),
        isolir_action: Set("change_profile".to_string()),
        isolir_profile: Set("ISOLIR".to_string()),
        isolir_comment_prefix: Set("[ISOLIR]".to_string()),
        auto_kick_active: Set(true),
        check_interval_min: Set(15),
        cutoff_at: Set(None),
        isolate_unpaid_without_date: Set(true),
        last_run_at: Set(None),
        last_run_summary: Set(None),
        updated_at: Set(now),
        ..Default::default()
    }
    .insert(db)
    .await?;

    Ok(created)
}

pub fn evaluate_billing_status(
    secret: &ppp_secrets::Model,
    settings: &ppp_isolir_settings::Model,
    now: DateTime<FixedOffset>,
) -> BillingStatus {
    if secret.is_free || secret.auto_isolir_exempt {
        return BillingStatus::Exempt;
    }
    if secret.is_isolated {
        return BillingStatus::Isolated;
    }

    if settings.billing_cycle_type == "fixed_date" {
        let Some(cutoff) = settings.cutoff_at else {
            return BillingStatus::Unconfigured;
        };
        if let Some(paid_until) = secret.paid_until {
            if paid_until >= cutoff {
                return BillingStatus::Active;
            }
            if now >= cutoff {
                return BillingStatus::OverdueIsolate;
            }
            if now <= paid_until {
                return BillingStatus::Active;
            }
            return BillingStatus::GracePeriod;
        }
        return if settings.isolate_unpaid_without_date {
            if now >= cutoff {
                BillingStatus::OverdueIsolate
            } else {
                BillingStatus::Active
            }
        } else {
            BillingStatus::Unconfigured
        };
    }

    if let Some(paid_until) = secret.paid_until {
        if now <= paid_until {
            return BillingStatus::Active;
        }
        let grace_deadline = paid_until + Duration::days(settings.grace_days.max(0) as i64);
        return if now <= grace_deadline {
            BillingStatus::GracePeriod
        } else {
            BillingStatus::OverdueIsolate
        };
    }

    if settings.billing_cycle_type == "fixed_day" && settings.isolate_unpaid_without_date {
        let now_local = now.date_naive();
        let max_d = days_in_month(now_local.year(), now_local.month());
        let due_day = (settings.default_due_day.clamp(1, 31) as u32).min(max_d);
        let due_date = NaiveDate::from_ymd_opt(now_local.year(), now_local.month(), due_day).unwrap();
        let cutoff_naive = (due_date + Duration::days(settings.grace_days.max(0) as i64))
            .and_hms_opt(0, 0, 0)
            .unwrap();
        let cutoff_dt = now
            .offset()
            .from_local_datetime(&cutoff_naive)
            .single()
            .unwrap_or(now);
        return if now >= cutoff_dt {
            BillingStatus::OverdueIsolate
        } else {
            BillingStatus::Active
        };
    }

    BillingStatus::Unconfigured
}

fn days_in_month(year: i32, month: u32) -> u32 {
    let (ny, nm) = if month == 12 { (year + 1, 1) } else { (year, month + 1) };
    NaiveDate::from_ymd_opt(ny, nm, 1)
        .and_then(|d| d.pred_opt())
        .map(|d| d.day())
        .unwrap_or(28)
}

fn add_months_clamped(year: i32, month: u32, target_day: u32, add_months: i32) -> NaiveDate {
    let total_months = year * 12 + (month as i32 - 1) + add_months;
    let new_year = total_months.div_euclid(12);
    let new_month = (total_months.rem_euclid(12) + 1) as u32;
    let max_d = days_in_month(new_year, new_month);
    let day = target_day.clamp(1, max_d);
    NaiveDate::from_ymd_opt(new_year, new_month, day).unwrap()
}

pub fn compute_next_paid_until(
    now: DateTime<FixedOffset>,
    current_paid_until: Option<DateTime<FixedOffset>>,
    settings: &ppp_isolir_settings::Model,
    user_cycle_day: Option<i32>,
    months: i32,
) -> DateTime<FixedOffset> {
    let months = months.max(1);
    let offset = *now.offset();
    let base = match current_paid_until {
        Some(pu) if pu > now => pu,
        _ => now,
    };

    if settings.billing_cycle_type == "per_user" {
        let added = Duration::days((settings.billing_period_days.max(1) * months) as i64);
        let d = (base + added).date_naive();
        let dt = d.and_hms_opt(23, 59, 59).unwrap();
        return offset.from_local_datetime(&dt).single().unwrap_or(base + added);
    }

    if settings.billing_cycle_type == "fixed_date" {
        if let Some(cutoff) = settings.cutoff_at {
            let anchor = if current_paid_until.is_some_and(|pu| pu >= cutoff && pu > now) {
                current_paid_until.unwrap()
            } else {
                cutoff
            };
            let ad = anchor.date_naive();
            let next_date = add_months_clamped(ad.year(), ad.month(), ad.day(), months);
            let dt = next_date.and_hms_opt(23, 59, 59).unwrap();
            return offset.from_local_datetime(&dt).single().unwrap_or(anchor);
        }
    }

    // fixed_day billing cycle
    let due_day = user_cycle_day
        .unwrap_or(settings.default_due_day)
        .clamp(1, 31) as u32;
    let base_date = base.date_naive();
    let max_this_month = days_in_month(base_date.year(), base_date.month());
    let this_month_due = NaiveDate::from_ymd_opt(
        base_date.year(),
        base_date.month(),
        due_day.min(max_this_month),
    )
    .unwrap();

    let next_date = if base_date < this_month_due && current_paid_until.is_none() {
        if months == 1 {
            this_month_due
        } else {
            add_months_clamped(base_date.year(), base_date.month(), due_day, months - 1)
        }
    } else {
        add_months_clamped(base_date.year(), base_date.month(), due_day, months)
    };

    let dt = next_date.and_hms_opt(23, 59, 59).unwrap();
    offset.from_local_datetime(&dt).single().unwrap_or(base)
}

async fn kick_active_ppp_by_name(cli: &mut RouterosClient, name: &str) {
    if let Ok(rows) = cli.comm("/ppp/active/print", &[("?name", name)]).await {
        for r in rows {
            if let Some(id) = r.get(".id") {
                let _ = cli.comm("/ppp/active/remove", &[(".id", id)]).await;
            }
        }
    }
}

async fn resolve_secret_mikrotik_id(
    cli: &mut RouterosClient,
    secret: &ppp_secrets::Model,
) -> Option<String> {
    if let Some(ref mid) = secret.mikrotik_id {
        return Some(mid.clone());
    }
    cli.comm("/ppp/secret/print", &[("?name", &secret.name)])
        .await
        .ok()
        .and_then(|rows| rows.first().and_then(|r| r.get(".id").cloned()))
}

pub async fn isolate_secret(
    db: &DatabaseConnection,
    router_id: i32,
    secret: ppp_secrets::Model,
    settings: &ppp_isolir_settings::Model,
    reason: &str,
    cli_opt: Option<&mut RouterosClient>,
) -> Result<ppp_secrets::Model> {
    let now = Utc::now().fixed_offset();
    let prev_profile = secret.profile.clone();
    let isolir_profile = if settings.isolir_profile.trim().is_empty() {
        "ISOLIR".to_string()
    } else {
        settings.isolir_profile.clone()
    };

    let use_disable = settings.isolir_action == "disable_secret";
    let new_profile = if use_disable {
        prev_profile.clone()
    } else {
        isolir_profile.clone()
    };
    let new_disabled = if use_disable { true } else { secret.disabled };

    let mut pushed = false;
    if let Some(cli) = cli_opt {
        if let Some(mid) = resolve_secret_mikrotik_id(cli, &secret).await {
            let set_res = if use_disable {
                cli.comm("/ppp/secret/set", &[(".id", &mid), ("disabled", "yes")])
                    .await
            } else {
                cli.comm(
                    "/ppp/secret/set",
                    &[(".id", &mid), ("profile", new_profile.as_str())],
                )
                .await
            };
            if set_res.is_ok() {
                pushed = true;
                if settings.auto_kick_active {
                    kick_active_ppp_by_name(cli, &secret.name).await;
                }
            }
        }
    }

    let original_prof = if secret.original_profile.is_some() {
        secret.original_profile.clone()
    } else if !use_disable && prev_profile != new_profile {
        Some(prev_profile.clone())
    } else {
        None
    };

    let sid = secret.id;
    let sname = secret.name.clone();
    let mut am: ppp_secrets::ActiveModel = secret.into_active_model();
    am.profile = Set(new_profile.clone());
    am.disabled = Set(new_disabled);
    am.is_isolated = Set(true);
    am.isolated_at = Set(Some(now));
    am.original_profile = Set(original_prof);
    am.sync_status = Set(if pushed { "synced" } else { "pending_push" }.to_string());
    if pushed {
        am.last_synced_at = Set(Some(now));
    }
    am.updated_at = Set(now);
    let updated = am.update(db).await?;

    let prev_profile_log = prev_profile.clone();
    ppp_isolir_logs::ActiveModel {
        router_id: Set(router_id),
        ppp_secret_id: Set(Some(sid)),
        secret_name: Set(sname),
        action: Set("isolir".to_string()),
        reason: Set(reason.to_string()),
        previous_profile: Set(Some(prev_profile_log)),
        new_profile: Set(Some(if use_disable {
            "[DISABLED]".to_string()
        } else {
            new_profile
        })),
        created_at: Set(now),
        ..Default::default()
    }
    .insert(db)
    .await?;

    {
        let db_bg = db.clone();
        let sec_bg = updated.clone();
        let reason_bg = reason.to_string();
        let pkg_bg = sec_bg.original_profile.clone().unwrap_or_else(|| prev_profile);
        tokio::spawn(async move {
            use crate::services::notification_service::{
                dispatch_notification_for_event, effective_settings_for_router, render_template,
                DEFAULT_TEMPLATE_ISOLIR,
            };
            if let Ok(cfg) = effective_settings_for_router(&db_bg, Some(router_id)).await {
                let tpl = if cfg.template_isolir.trim().is_empty() {
                    DEFAULT_TEMPLATE_ISOLIR
                } else {
                    cfg.template_isolir.as_str()
                };
                let cust_name = sec_bg
                    .nama_pengguna
                    .as_deref()
                    .filter(|v| !v.trim().is_empty())
                    .unwrap_or(&sec_bg.name);
                let msg = render_template(
                    tpl,
                    &[
                        ("nama", cust_name),
                        ("username", &sec_bg.name),
                        ("paket", &pkg_bg),
                        ("aksi", "TERISOLIR (Dibatasi)"),
                        ("alasan", &reason_bg),
                    ],
                );
                dispatch_notification_for_event(&db_bg, Some(router_id), Some(&sec_bg), "isolir", &msg).await;
            }
        });
    }

    Ok(updated)
}

pub async fn unisolate_secret(
    db: &DatabaseConnection,
    router_id: i32,
    secret: ppp_secrets::Model,
    settings: &ppp_isolir_settings::Model,
    reason: &str,
) -> Result<ppp_secrets::Model> {
    let now = Utc::now().fixed_offset();
    let prev_profile = secret.profile.clone();
    let restored_profile = secret
        .original_profile
        .clone()
        .filter(|p| !p.is_empty() && p != &settings.isolir_profile)
        .unwrap_or_else(|| {
            if secret.profile == settings.isolir_profile {
                "default".to_string()
            } else {
                secret.profile.clone()
            }
        });

    let mut pushed = false;
    if let Ok((_router, mut cli)) = connect_router(db, router_id).await {
        if let Some(mid) = resolve_secret_mikrotik_id(&mut cli, &secret).await {
            if cli
                .comm(
                    "/ppp/secret/set",
                    &[
                        (".id", mid.as_str()),
                        ("profile", restored_profile.as_str()),
                        ("disabled", "no"),
                    ],
                )
                .await
                .is_ok()
            {
                pushed = true;
                if settings.auto_kick_active {
                    kick_active_ppp_by_name(&mut cli, &secret.name).await;
                }
            }
        }
    }

    let sid = secret.id;
    let sname = secret.name.clone();
    let mut am: ppp_secrets::ActiveModel = secret.into_active_model();
    am.profile = Set(restored_profile.clone());
    am.disabled = Set(false);
    am.is_isolated = Set(false);
    am.isolated_at = Set(None);
    am.original_profile = Set(None);
    am.sync_status = Set(if pushed { "synced" } else { "pending_push" }.to_string());
    if pushed {
        am.last_synced_at = Set(Some(now));
    }
    am.updated_at = Set(now);
    let updated = am.update(db).await?;

    ppp_isolir_logs::ActiveModel {
        router_id: Set(router_id),
        ppp_secret_id: Set(Some(sid)),
        secret_name: Set(sname),
        action: Set("unisolir".to_string()),
        reason: Set(reason.to_string()),
        previous_profile: Set(Some(prev_profile)),
        new_profile: Set(Some(restored_profile)),
        created_at: Set(now),
        ..Default::default()
    }
    .insert(db)
    .await?;

    {
        let db_bg = db.clone();
        let sec_bg = updated.clone();
        let reason_bg = reason.to_string();
        tokio::spawn(async move {
            use crate::services::notification_service::{
                dispatch_notification_for_event, effective_settings_for_router, render_template,
                DEFAULT_TEMPLATE_ISOLIR,
            };
            if let Ok(cfg) = effective_settings_for_router(&db_bg, Some(router_id)).await {
                let tpl = if cfg.template_isolir.trim().is_empty() {
                    DEFAULT_TEMPLATE_ISOLIR
                } else {
                    cfg.template_isolir.as_str()
                };
                let cust_name = sec_bg
                    .nama_pengguna
                    .as_deref()
                    .filter(|v| !v.trim().is_empty())
                    .unwrap_or(&sec_bg.name);
                let msg = render_template(
                    tpl,
                    &[
                        ("nama", cust_name),
                        ("username", &sec_bg.name),
                        ("paket", &sec_bg.profile),
                        ("aksi", "AKTIF KEMBALI (Unisolir)"),
                        ("alasan", &reason_bg),
                    ],
                );
                dispatch_notification_for_event(&db_bg, Some(router_id), Some(&sec_bg), "isolir", &msg).await;
            }
        });
    }

    Ok(updated)
}

pub async fn run_auto_isolir_for_router(
    db: &DatabaseConnection,
    router_id: i32,
    dry_run: bool,
) -> Result<IsolirRunReport> {
    let lock = get_isolir_lock(router_id);
    let _guard = lock.lock().await;

    let settings = get_or_create_isolir_settings(db, router_id).await?;
    let secrets = ppp_secrets::Entity::find()
        .filter(ppp_secrets::Column::RouterId.eq(router_id))
        .filter(ppp_secrets::Column::SyncStatus.ne("pending_delete"))
        .all(db)
        .await?;

    let now = Utc::now().fixed_offset();
    let mut evaluated = 0usize;
    let mut overdue_candidates = Vec::new();
    let mut already_isolated = 0usize;
    let mut exempt_count = 0usize;
    let mut unconfigured_count = 0usize;

    for s in secrets {
        evaluated += 1;
        match evaluate_billing_status(&s, &settings, now) {
            BillingStatus::Exempt => exempt_count += 1,
            BillingStatus::Isolated => already_isolated += 1,
            BillingStatus::Unconfigured => unconfigured_count += 1,
            BillingStatus::OverdueIsolate => overdue_candidates.push(s),
            BillingStatus::Active | BillingStatus::GracePeriod => {}
        }
    }

    let overdue_count = overdue_candidates.len();
    let mut isolated_count = 0usize;
    let mut affected_names = Vec::new();
    let mut mikrotik_online = false;

    if dry_run {
        affected_names = overdue_candidates.into_iter().map(|s| s.name).collect();
    } else if !overdue_candidates.is_empty() {
        let mut cli_conn = connect_router(db, router_id).await.ok().map(|(_, c)| c);
        mikrotik_online = cli_conn.is_some();

        for s in overdue_candidates {
            let name = s.name.clone();
            let reason = if settings.billing_cycle_type == "fixed_date" {
                if let Some(cutoff) = settings.cutoff_at {
                    format!(
                        "Auto isolir: melewati tanggal batas pembatasan ({})",
                        cutoff.format("%Y-%m-%d %H:%M")
                    )
                } else {
                    "Auto isolir: melewati tanggal batas pembatasan".to_string()
                }
            } else {
                format!(
                    "Auto isolir: jatuh tempo + grace {} hari terlewati",
                    settings.grace_days
                )
            };
            if isolate_secret(db, router_id, s, &settings, &reason, cli_conn.as_mut())
                .await
                .is_ok()
            {
                isolated_count += 1;
                affected_names.push(name);
            }
        }
    }

    let summary = if dry_run {
        format!(
            "Simulasi: {} jatuh tempo, {} sudah isolir, {} belum diatur periode",
            overdue_count, already_isolated, unconfigured_count
        )
    } else {
        format!(
            "Dieksekusi: {} diisolir ({} kandidat jatuh tempo), {} sudah isolir",
            isolated_count, overdue_count, already_isolated
        )
    };

    if !dry_run {
        let mut am: ppp_isolir_settings::ActiveModel = settings.clone().into_active_model();
        am.last_run_at = Set(Some(now));
        am.last_run_summary = Set(Some(summary.clone()));
        am.updated_at = Set(now);
        am.update(db).await?;
    }

    Ok(IsolirRunReport {
        router_id,
        dry_run,
        enabled: settings.enabled,
        evaluated,
        overdue_count,
        isolated_count,
        already_isolated,
        exempt_count,
        unconfigured_count,
        mikrotik_online,
        affected_names,
        message: summary,
    })
}

pub fn spawn_auto_isolir_loop(db: DatabaseConnection) {
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(60));
        // Skip immediate tick so boot stays responsive
        interval.tick().await;
        loop {
            interval.tick().await;
            let Ok(all_settings) = ppp_isolir_settings::Entity::find()
                .filter(ppp_isolir_settings::Column::Enabled.eq(true))
                .all(&db)
                .await
            else {
                continue;
            };
            let now = Utc::now().fixed_offset();
            for st in all_settings {
                let mins = st.check_interval_min.max(1) as i64;
                let due = match st.last_run_at {
                    None => true,
                    Some(last) => (now - last).num_minutes() >= mins,
                };
                if !due {
                    continue;
                }
                if let Ok(Some(r)) = routers::Entity::find_by_id(st.router_id).one(&db).await {
                    if let Ok(Some(t)) = tenants::Entity::find_by_id(r.tenant_id).one(&db).await {
                        if t.status == "suspended" && t.id != 1 {
                            continue;
                        }
                    }
                }
                let db_clone = db.clone();
                let rid = st.router_id;
                tokio::spawn(async move {
                    match run_auto_isolir_for_router(&db_clone, rid, false).await {
                        Ok(res) if res.isolated_count > 0 => {
                            tracing::info!(
                                router_id = rid,
                                isolated = res.isolated_count,
                                "Auto-isolir PPPoE dijalankan"
                            );
                        }
                        Err(e) => {
                            tracing::warn!(router_id = rid, error = %e, "Auto-isolir PPPoE gagal");
                        }
                        _ => {}
                    }
                });
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn sample_settings(cycle_type: &str, due_day: i32, period_days: i32) -> ppp_isolir_settings::Model {
        let now = Utc.with_ymd_and_hms(2026, 12, 1, 0, 0, 0).unwrap().fixed_offset();
        ppp_isolir_settings::Model {
            id: 1,
            router_id: 1,
            enabled: true,
            billing_cycle_type: cycle_type.to_string(),
            default_due_day: due_day,
            grace_days: 3,
            billing_period_days: period_days,
            isolir_action: "change_profile".to_string(),
            isolir_profile: "ISOLIR".to_string(),
            isolir_comment_prefix: "[ISOLIR]".to_string(),
            auto_kick_active: true,
            check_interval_min: 15,
            cutoff_at: None,
            isolate_unpaid_without_date: true,
            last_run_at: None,
            last_run_summary: None,
            updated_at: now,
        }
    }

    fn sample_secret(paid_until: Option<DateTime<FixedOffset>>, is_isolated: bool, exempt: bool) -> ppp_secrets::Model {
        let now = Utc.with_ymd_and_hms(2026, 12, 1, 0, 0, 0).unwrap().fixed_offset();
        ppp_secrets::Model {
            id: 1,
            router_id: 1,
            mikrotik_id: Some("*1".into()),
            name: "cust01".into(),
            password: "pass".into(),
            service: "pppoe".into(),
            profile: "MEDIUM_5M".into(),
            remote_address: "".into(),
            comment: "".into(),
            disabled: false,
            nama_pengguna: Some("Budi".into()),
            alamat: None,
            no_hp: None,
            telegram_chat_id: None,
            lat: None,
            lang: None,
            monthly_price: Some(150_000),
            billing_cycle_day: None,
            paid_until,
            is_isolated,
            isolated_at: None,
            original_profile: None,
            auto_isolir_exempt: exempt,
            is_free: false,
            credit_balance: 0,
            sync_status: "synced".into(),
            last_synced_at: None,
            updated_at: now,
        }
    }

    #[test]
    fn evaluates_active_grace_overdue_unconfigured_correctly() {
        let now = Utc.with_ymd_and_hms(2026, 12, 10, 12, 0, 0).unwrap().fixed_offset();
        let per_user = sample_settings("per_user", 20, 30);
        assert_eq!(evaluate_billing_status(&sample_secret(None, false, false), &per_user, now), BillingStatus::Unconfigured);
        assert_eq!(evaluate_billing_status(&sample_secret(None, false, true), &per_user, now), BillingStatus::Exempt);
        assert_eq!(evaluate_billing_status(&sample_secret(None, true, false), &per_user, now), BillingStatus::Isolated);

        let active_until = Utc.with_ymd_and_hms(2026, 12, 20, 23, 59, 59).unwrap().fixed_offset();
        assert_eq!(evaluate_billing_status(&sample_secret(Some(active_until), false, false), &per_user, now), BillingStatus::Active);

        let grace_until = Utc.with_ymd_and_hms(2026, 12, 8, 23, 59, 59).unwrap().fixed_offset();
        assert_eq!(evaluate_billing_status(&sample_secret(Some(grace_until), false, false), &per_user, now), BillingStatus::GracePeriod);

        let overdue_until = Utc.with_ymd_and_hms(2026, 12, 6, 23, 59, 59).unwrap().fixed_offset();
        assert_eq!(evaluate_billing_status(&sample_secret(Some(overdue_until), false, false), &per_user, now), BillingStatus::OverdueIsolate);
    }

    #[test]
    fn evaluates_explicit_cutoff_date_for_unpaid_and_paid_users() {
        let mut fixed_date = sample_settings("fixed_date", 20, 30);
        let cutoff = Utc.with_ymd_and_hms(2026, 12, 20, 0, 0, 0).unwrap().fixed_offset();
        fixed_date.cutoff_at = Some(cutoff);
        fixed_date.isolate_unpaid_without_date = true;

        let before_cutoff = Utc.with_ymd_and_hms(2026, 12, 19, 23, 59, 0).unwrap().fixed_offset();
        let on_cutoff = Utc.with_ymd_and_hms(2026, 12, 20, 0, 1, 0).unwrap().fixed_offset();
        let unpaid = sample_secret(None, false, false);
        let paid_past = sample_secret(
            Some(Utc.with_ymd_and_hms(2027, 1, 20, 23, 59, 59).unwrap().fixed_offset()),
            false,
            false,
        );

        assert_eq!(evaluate_billing_status(&unpaid, &fixed_date, before_cutoff), BillingStatus::Active);
        assert_eq!(evaluate_billing_status(&unpaid, &fixed_date, on_cutoff), BillingStatus::OverdueIsolate);
        assert_eq!(evaluate_billing_status(&paid_past, &fixed_date, on_cutoff), BillingStatus::Active);

        let next_paid = compute_next_paid_until(on_cutoff, None, &fixed_date, None, 1);
        assert_eq!((next_paid.year(), next_paid.month(), next_paid.day()), (2027, 1, 20));
    }

    #[test]
    fn computes_fixed_day_and_per_user_cycles_with_month_end_clamp() {
        let fixed_31 = sample_settings("fixed_day", 31, 30);
        let jan_end = Utc.with_ymd_and_hms(2026, 1, 31, 10, 0, 0).unwrap().fixed_offset();
        let next_feb = compute_next_paid_until(jan_end, None, &fixed_31, None, 1);
        assert_eq!((next_feb.year(), next_feb.month(), next_feb.day()), (2026, 2, 28));

        let per_user = sample_settings("per_user", 20, 30);
        let dec_1 = Utc.with_ymd_and_hms(2026, 12, 1, 8, 0, 0).unwrap().fixed_offset();
        let next_30 = compute_next_paid_until(dec_1, None, &per_user, None, 1);
        assert_eq!((next_30.year(), next_30.month(), next_30.day()), (2026, 12, 31));
    }
}
