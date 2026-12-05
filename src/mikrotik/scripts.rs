use rand::Rng;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ProfileMetadata {
    pub expmode: String,
    pub price: f64,
    pub validity: String,
    pub selling_price: f64,
    pub lock_user: String,
}

impl Default for ProfileMetadata {
    fn default() -> Self {
        Self {
            expmode: "0".to_string(),
            price: 0.0,
            validity: String::new(),
            selling_price: 0.0,
            lock_user: "Disable".to_string(),
        }
    }
}

/// Parses Mikhmon's `:put (",<expmode>,<price>,<validity>,<sprice>,,<lock>,")` header from RouterOS `on-login`.
pub fn parse_profile_on_login(on_login: &str) -> ProfileMetadata {
    let parts: Vec<&str> = on_login.split(',').collect();
    if parts.len() < 7 {
        return ProfileMetadata::default();
    }
    let expmode = if parts[1].is_empty() {
        "0".to_string()
    } else {
        parts[1].to_string()
    };
    let price = parts[2].trim().parse::<f64>().unwrap_or(0.0);
    let validity = parts[3].trim().to_string();
    let selling_price = parts[4].trim().parse::<f64>().unwrap_or(0.0);
    let lock_user = if parts[6].trim().is_empty() {
        "Disable".to_string()
    } else {
        parts[6].trim().to_string()
    };
    ProfileMetadata {
        expmode,
        price,
        validity,
        selling_price,
        lock_user,
    }
}

/// Builds the RouterOS `on-login` script compatible with MIKHMON v3.20 semantics.
pub fn build_profile_on_login(
    profile_name: &str,
    expmode: &str,
    price: &str,
    validity: &str,
    sprice: &str,
    lock_user: &str,
) -> (String, Option<&'static str>) {
    let price_val = if price.trim().is_empty() { "0" } else { price.trim() };
    let sprice_val = if sprice.trim().is_empty() { "0" } else { sprice.trim() };
    let lock_script = if lock_user.eq_ignore_ascii_case("Enable") {
        r#"; [:local mac $"mac-address"; /ip hotspot user set mac-address=$mac [find where name=$user]]"#
    } else {
        ""
    };

    let record_script = format!(
        r#"; :local mac $"mac-address"; :local time [/system clock get time ]; /system script add name="$date-|-$time-|-$user-|-{price_val}-|-$address-|-$mac-|-{validity}-|-{profile_name}-|-$comment" owner="$month$year" source="$date" comment="mikhmon""#
    );

    let base_onlogin = format!(
        r#":put (",{expmode},{price_val},{validity},{sprice_val},,{lock_user},"); {{:local comment [ /ip hotspot user get [/ip hotspot user find where name="$user"] comment]; :local ucode [:pic $comment 0 2]; :if ($ucode = "vc" or $ucode = "up" or $comment = "") do={{ :local date [ /system clock get date ];:local year [ :pick $date 7 11 ];:local month [ :pick $date 0 3 ]; /sys sch add name="$user" disable=no start-date=$date interval="{validity}"; :delay 5s; :local exp [ /sys sch get [ /sys sch find where name="$user" ] next-run]; :local getxp [len $exp]; :if ($getxp = 15) do={{ :local d [:pic $exp 0 6]; :local t [:pic $exp 7 16]; :local s ("/"); :local exp ("$d$s$year $t"); /ip hotspot user set comment="$exp" [find where name="$user"];}}; :if ($getxp = 8) do={{ /ip hotspot user set comment="$date $exp" [find where name="$user"];}}; :if ($getxp > 15) do={{ /ip hotspot user set comment="$exp" [find where name="$user"];}};:delay 5s; /sys sch remove [find where name="$user"]"#
    );

    match expmode {
        "rem" => (format!("{base_onlogin}{lock_script}}}}}"), Some("remove")),
        "ntf" => (
            format!("{base_onlogin}{lock_script}}}}}"),
            Some("set limit-uptime=1s"),
        ),
        "remc" => (
            format!("{base_onlogin}{record_script}{lock_script}}}}}"),
            Some("remove"),
        ),
        "ntfc" => (
            format!("{base_onlogin}{record_script}{lock_script}}}}}"),
            Some("set limit-uptime=1s"),
        ),
        "0" if price_val != "0" => (
            format!(r#":put (",,{price_val},,,noexp,{lock_user},"){lock_script}"#),
            None,
        ),
        _ => (String::new(), None),
    }
}

/// Builds the periodic RouterOS `/system/scheduler` monitor script for a profile.
/// Fixes the v3.20 edge case where `$expd < $today and $expt = $curtime` skipped removal for 1 minute.
pub fn build_profile_bgservice(profile_name: &str, mode_cmd: &str) -> String {
    format!(
        r#":local dateint do={{:local montharray ( "jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec" );:local days [ :pick $d 4 6 ];:local month [ :pick $d 0 3 ];:local year [ :pick $d 7 11 ];:local monthint ([ :find $montharray $month]);:local month ($monthint + 1);:if ( [len $month] = 1) do={{:local zero ("0");:return [:tonum ("$year$zero$month$days")];}} else={{:return [:tonum ("$year$month$days")];}}}}; :local timeint do={{ :local hours [ :pick $t 0 2 ]; :local minutes [ :pick $t 3 5 ]; :return ($hours * 60 + $minutes) ; }}; :local date [ /system clock get date ]; :local time [ /system clock get time ]; :local today [$dateint d=$date] ; :local curtime [$timeint t=$time] ; :foreach i in [ /ip hotspot user find where profile="{profile_name}" ] do={{ :local comment [ /ip hotspot user get $i comment]; :local name [ /ip hotspot user get $i name]; :local gettime [:pic $comment 12 20]; :if ([:pic $comment 3] = "/" and [:pic $comment 6] = "/") do={{:local expd [$dateint d=$comment] ; :local expt [$timeint t=$gettime] ; :if (($expd < $today) or ($expd = $today and $expt <= $curtime)) do={{ [ /ip hotspot user {mode_cmd} $i ]; [ /ip hotspot active remove [find where user=$name] ];}}}}}}"#
    )
}

pub fn random_scheduler_timing() -> (String, String) {
    let mut rng = rand::rng();
    let start_h = rng.random_range(1..=5);
    let start_m = rng.random_range(10..=59);
    let start_s = rng.random_range(10..=59);
    let int_s = rng.random_range(10..=59);
    (
        format!("0{start_h}:{start_m:02}:{start_s:02}"),
        format!("00:02:{int_s:02}"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_profile_on_login_metadata() {
        let (script, mode) = build_profile_on_login("3Jam", "remc", "5000", "3h", "7000", "Enable");
        assert_eq!(mode, Some("remove"));
        let parsed = parse_profile_on_login(&script);
        assert_eq!(parsed.expmode, "remc");
        assert_eq!(parsed.price, 5000.0);
        assert_eq!(parsed.validity, "3h");
        assert_eq!(parsed.selling_price, 7000.0);
        assert_eq!(parsed.lock_user, "Enable");
    }

    #[test]
    fn bgservice_fixes_midnight_equality_bug() {
        let bg = build_profile_bgservice("3Jam", "remove");
        assert!(bg.contains("($expd < $today) or ($expd = $today and $expt <= $curtime)"));
    }
}
