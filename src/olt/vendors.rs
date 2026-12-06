use super::{
    snmp::{snmp_get, snmp_walk},
    telnet::TelnetClient,
    OltCliPreset, OltConnectionTestResult, OltOnuSample, OltPollOutput, OltVendor, OltVendorMeta,
};
use std::collections::HashMap;
use std::time::Instant;

pub fn vendor_catalog() -> Vec<OltVendorMeta> {
    OltVendor::all()
        .iter()
        .map(|&v| vendor_meta(v))
        .collect()
}

pub fn vendor_meta(vendor: OltVendor) -> OltVendorMeta {
    match vendor {
        OltVendor::Vsol => OltVendorMeta {
            id: vendor.id().into(),
            name: vendor.display_name().into(),
            supported_modes: vec!["EPON".into(), "GPON".into()],
            default_snmp_port: 161,
            default_cli_port: 23,
            enterprise_oid: "1.3.6.1.4.1.37950".into(),
            sample_models: "V1600D4/D8/D16, V1600G1/G2, V2801".into(),
            cli_presets: vec![
                OltCliPreset { label: "Cek Status EPON ONU".into(), command: "show epon onu-info".into() },
                OltCliPreset { label: "Cek Status GPON ONU".into(), command: "show gpon onu state".into() },
                OltCliPreset { label: "Cek Redaman Optik".into(), command: "show onu optical-transceiver-diagnosis".into() },
                OltCliPreset { label: "Cek Versi Sistem".into(), command: "show version".into() },
            ],
        },
        OltVendor::Jolink => OltVendorMeta {
            id: vendor.id().into(),
            name: vendor.display_name().into(),
            supported_modes: vec!["EPON".into(), "GPON".into()],
            default_snmp_port: 161,
            default_cli_port: 23,
            enterprise_oid: "1.3.6.1.4.1.34592".into(),
            sample_models: "Jo-Link EPON 4/8 Port, Jo-Link GPON OLT".into(),
            cli_presets: vec![
                OltCliPreset { label: "Cek Status ONU".into(), command: "show epon onu-info".into() },
                OltCliPreset { label: "Cek Status GPON".into(), command: "show gpon onu state".into() },
                OltCliPreset { label: "Cek Redaman DDM".into(), command: "show onu optical-transceiver-diagnosis".into() },
                OltCliPreset { label: "Cek Versi Sistem".into(), command: "show version".into() },
            ],
        },
        OltVendor::Hioso => OltVendorMeta {
            id: vendor.id().into(),
            name: vendor.display_name().into(),
            supported_modes: vec!["EPON".into()],
            default_snmp_port: 161,
            default_cli_port: 23,
            enterprise_oid: "1.3.6.1.4.1.25355".into(),
            sample_models: "HA7302CST, HA7304, HA7308".into(),
            cli_presets: vec![
                OltCliPreset { label: "Cek Semua ONU".into(), command: "show onu info all".into() },
                OltCliPreset { label: "Cek Optik DDM".into(), command: "show epon optical-ddm".into() },
                OltCliPreset { label: "Cek System Info".into(), command: "show system".into() },
            ],
        },
        OltVendor::Global => OltVendorMeta {
            id: vendor.id().into(),
            name: vendor.display_name().into(),
            supported_modes: vec!["EPON".into(), "GPON".into()],
            default_snmp_port: 161,
            default_cli_port: 23,
            enterprise_oid: "1.3.6.1.4.1.37950".into(),
            sample_models: "GLOBAL EPON 4/8 Port, GLOBAL GPON OLT".into(),
            cli_presets: vec![
                OltCliPreset { label: "Cek ONU EPON".into(), command: "show epon onu-info".into() },
                OltCliPreset { label: "Cek ONU GPON".into(), command: "show gpon onu state".into() },
                OltCliPreset { label: "Cek Redaman Optik".into(), command: "show onu optical-transceiver-diagnosis".into() },
                OltCliPreset { label: "Cek Versi".into(), command: "show version".into() },
            ],
        },
        OltVendor::Hsgq => OltVendorMeta {
            id: vendor.id().into(),
            name: vendor.display_name().into(),
            supported_modes: vec!["EPON".into(), "GPON".into()],
            default_snmp_port: 161,
            default_cli_port: 23,
            enterprise_oid: "1.3.6.1.4.1.50224".into(),
            sample_models: "HSGQ-E04, HSGQ-E08, HSGQ-G08, HSGQ-XE04".into(),
            cli_presets: vec![
                OltCliPreset { label: "Cek ONU EPON".into(), command: "show onu-info".into() },
                OltCliPreset { label: "Cek ONU GPON".into(), command: "show gpon onu-info".into() },
                OltCliPreset { label: "Cek Redaman DDM".into(), command: "show optical-ddm".into() },
                OltCliPreset { label: "Cek System".into(), command: "show version".into() },
            ],
        },
        OltVendor::Cdata => OltVendorMeta {
            id: vendor.id().into(),
            name: vendor.display_name().into(),
            supported_modes: vec!["EPON".into(), "GPON".into()],
            default_snmp_port: 161,
            default_cli_port: 23,
            enterprise_oid: "1.3.6.1.4.1.17409".into(),
            sample_models: "FD1104S, FD1204S, FD1608S, FD1616GS".into(),
            cli_presets: vec![
                OltCliPreset { label: "Cek ONT GPON (Slot 0)".into(), command: "show ont info 0 all".into() },
                OltCliPreset { label: "Cek ONT EPON".into(), command: "show epon ont-info".into() },
                OltCliPreset { label: "Cek Unregistered ONT".into(), command: "show ont autofind 0 all".into() },
                OltCliPreset { label: "Cek Optik ONT".into(), command: "show ont optical-info 0 all".into() },
            ],
        },
        OltVendor::Zte => OltVendorMeta {
            id: vendor.id().into(),
            name: vendor.display_name().into(),
            supported_modes: vec!["GPON".into(), "EPON".into()],
            default_snmp_port: 161,
            default_cli_port: 23,
            enterprise_oid: "1.3.6.1.4.1.3902".into(),
            sample_models: "ZXA10 C300, C320, C600, C620, C650".into(),
            cli_presets: vec![
                OltCliPreset { label: "Cek State GPON ONU".into(), command: "show gpon onu state".into() },
                OltCliPreset { label: "Cek ONU Unconfigured".into(), command: "show gpon onu uncfg".into() },
                OltCliPreset { label: "Cek Redaman RX".into(), command: "show pon power onu-rx gpon-olt_1/1/1".into() },
                OltCliPreset { label: "Cek Card / Slot".into(), command: "show card".into() },
            ],
        },
        OltVendor::Huawei => OltVendorMeta {
            id: vendor.id().into(),
            name: vendor.display_name().into(),
            supported_modes: vec!["GPON".into(), "EPON".into(), "XGPON".into()],
            default_snmp_port: 161,
            default_cli_port: 23,
            enterprise_oid: "1.3.6.1.4.1.2011".into(),
            sample_models: "MA5608T, MA5683T, MA5800-X2/X7/X15".into(),
            cli_presets: vec![
                OltCliPreset { label: "Cek ONT (Frame 0 All)".into(), command: "display ont info 0 all".into() },
                OltCliPreset { label: "Cek ONT Autofind".into(), command: "display ont autofind all".into() },
                OltCliPreset { label: "Cek Optik ONT".into(), command: "display ont optical-info 0 all".into() },
                OltCliPreset { label: "Cek Board".into(), command: "display board 0".into() },
            ],
        },
    }
}

pub fn pre_commands_for_vendor(vendor: OltVendor) -> Vec<&'static str> {
    match vendor {
        OltVendor::Zte => vec!["terminal length 0"],
        OltVendor::Huawei => vec!["scroll 512", "undo smart"],
        OltVendor::Hioso => vec!["config"],
        OltVendor::Cdata => vec!["config"],
        _ => vec![],
    }
}

pub fn poll_commands_for_vendor(vendor: OltVendor, pon_mode: &str) -> Vec<&'static str> {
    let is_epon = pon_mode.eq_ignore_ascii_case("EPON");
    match vendor {
        OltVendor::Vsol => {
            if is_epon {
                vec!["show epon onu-info", "show epon active-onu", "show onu optical-transceiver-diagnosis"]
            } else {
                vec!["show gpon onu state", "show onu optical-transceiver-diagnosis"]
            }
        }
        OltVendor::Jolink => {
            if is_epon {
                vec!["show epon onu-info", "show onu info", "show onu optical-transceiver-diagnosis"]
            } else {
                vec!["show gpon onu state", "show ont info 0 all", "show onu optical-transceiver-diagnosis"]
            }
        }
        OltVendor::Hioso => vec!["show onu info all", "show epon optical-ddm"],
        OltVendor::Global => {
            if is_epon {
                vec!["show epon onu-info", "show onu state", "show onu optical-transceiver-diagnosis"]
            } else {
                vec!["show gpon onu state", "show onu optical-transceiver-diagnosis"]
            }
        }
        OltVendor::Hsgq => {
            if is_epon {
                vec!["show onu-info", "show epon onu-info", "show optical-ddm"]
            } else {
                vec!["show gpon onu-info", "show onu-info", "show optical-ddm"]
            }
        }
        OltVendor::Cdata => {
            if is_epon {
                vec!["show epon ont-info", "show ont info 0 all", "show ont optical-info 0 all"]
            } else {
                vec!["show ont info 0 all", "display ont info 0 all", "show ont optical-info 0 all"]
            }
        }
        OltVendor::Zte => {
            if is_epon {
                vec!["show epon onu state"]
            } else {
                vec!["show gpon onu state", "show gpon onu baseinfo"]
            }
        }
        OltVendor::Huawei => vec!["display ont info 0 all", "display ont optical-info 0 all"],
    }
}

pub fn normalize_onu_status(raw: &str) -> (String, Option<String>) {
    let lower = raw.trim().to_lowercase();
    if lower.contains("dying") || lower.contains("dyinggasp") || lower.contains("poweroff") || lower.contains("power-off") {
        return ("dying_gasp".into(), Some("Dying Gasp (Listrik pelanggan mati)".into()));
    }
    if lower.contains("los") || lower.contains("losi") || lower.contains("lofi") {
        return ("los".into(), Some("LOS (Kabel FO putus / redaman hilang)".into()));
    }
    if lower.contains("working")
        || lower.contains("online")
        || lower == "up"
        || lower.contains("active")
        || lower.contains("normal")
    {
        return ("online".into(), None);
    }
    if lower.contains("offline")
        || lower.contains("down")
        || lower.contains("authfail")
        || lower.contains("disable")
        || lower.contains("inactive")
        || lower.contains("syncmib")
    {
        return ("offline".into(), Some(raw.trim().to_string()));
    }
    ("unknown".into(), None)
}

fn looks_like_mac_or_sn(tok: &str) -> bool {
    let clean = tok.trim();
    if clean.len() < 8 {
        return false;
    }
    // MAC xx:xx:xx:xx:xx:xx or xxxx.xxxx.xxxx, or GPON SN 12/16 chars e.g. ZTEG..., HWTC...
    let is_colon_mac = clean.matches(':').count() == 5 && clean.len() == 17;
    let is_dot_mac = clean.matches('.').count() == 2 && clean.len() == 14;
    let is_dash_mac = clean.matches('-').count() == 5 && clean.len() == 17;
    let is_sn = clean.len() >= 12
        && clean.len() <= 20
        && clean.chars().all(|c| c.is_ascii_alphanumeric())
        && clean.chars().any(|c| c.is_ascii_digit());
    is_colon_mac || is_dot_mac || is_dash_mac || is_sn
}

fn parse_dbm_token(tok: &str) -> Option<f64> {
    let cleaned = tok
        .trim()
        .trim_end_matches("dBm")
        .trim_end_matches("dbm")
        .trim();
    let v = cleaned.parse::<f64>().ok()?;
    if (-45.0..=10.0).contains(&v) {
        Some((v * 100.0).round() / 100.0)
    } else {
        None
    }
}

/// Parses multi-vendor OLT ONU state & optical diagnostic outputs into normalized ONU records.
pub fn parse_cli_onu_outputs(vendor: OltVendor, outputs: &[&str]) -> Vec<OltOnuSample> {
    let mut map: HashMap<(String, String), OltOnuSample> = HashMap::new();

    for raw in outputs {
        for line in raw.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty()
                || trimmed.starts_with("---")
                || trimmed.starts_with("===")
                || trimmed.starts_with("OnuIndex")
                || trimmed.starts_with("ONU-ID")
                || trimmed.starts_with("F/S/P")
                || trimmed.starts_with("Total")
            {
                continue;
            }

            let tokens: Vec<&str> = trimmed.split_whitespace().collect();
            if tokens.len() < 3 {
                continue;
            }

            // Detect port:onu pattern (e.g. gpon-onu_1/1/1:1, 0/1/1:2, EPON0/1:3, PON1/1)
            let mut pon_port = String::new();
            let mut onu_idx = String::new();

            if let Some((left, right)) = tokens[0].split_once(':') {
                if left.contains('/') || left.to_lowercase().contains("pon") {
                    pon_port = left
                        .trim_start_matches("gpon-onu_")
                        .trim_start_matches("epon-onu_")
                        .to_string();
                    onu_idx = right.to_string();
                }
            } else if tokens.len() >= 4
                && (tokens[0].contains('/') || tokens[0].to_lowercase().contains("pon"))
                && tokens[1].chars().all(|c| c.is_ascii_digit())
            {
                // Huawei / C-Data style: "0/ 1/1   1   48575443...  online ..." or "0/1/1 1 ..."
                pon_port = tokens[0].to_string();
                onu_idx = tokens[1].to_string();
            } else if vendor == OltVendor::Zte
                && tokens[0].chars().all(|c| c.is_ascii_digit())
                && tokens[1].chars().all(|c| c.is_ascii_digit())
            {
                pon_port = format!("0/{}", tokens[0]);
                onu_idx = tokens[1].to_string();
            }

            if pon_port.is_empty() || onu_idx.is_empty() {
                continue;
            }

            let key = (pon_port.clone(), onu_idx.clone());
            let entry = map.entry(key).or_insert_with(|| OltOnuSample {
                pon_port: pon_port.clone(),
                onu_index: onu_idx.clone(),
                status: "unknown".into(),
                ..Default::default()
            });

            let mut dbm_values = Vec::new();
            for (idx, tok) in tokens.iter().enumerate().skip(1) {
                if entry.identifier.is_empty() && looks_like_mac_or_sn(tok) {
                    entry.identifier = (*tok).to_string();
                    continue;
                }
                if idx + 1 < tokens.len() && tokens[idx + 1].eq_ignore_ascii_case("dBm") {
                    if let Some(dbm) = parse_dbm_token(tok) {
                        dbm_values.push(dbm);
                        continue;
                    }
                } else if tok.to_lowercase().ends_with("dbm") {
                    if let Some(dbm) = parse_dbm_token(tok) {
                        dbm_values.push(dbm);
                        continue;
                    }
                } else if tok.contains('.') && tok.starts_with('-') {
                    if let Some(dbm) = parse_dbm_token(tok) {
                        dbm_values.push(dbm);
                        continue;
                    }
                }

                let (norm_st, reason) = normalize_onu_status(tok);
                if norm_st != "unknown" {
                    entry.status = norm_st;
                    if reason.is_some() {
                        entry.last_reason = reason;
                    } else if entry.status == "online" {
                        entry.last_reason = None;
                    }
                }
            }

            if let Some(&rx) = dbm_values.first() {
                if entry.rx_power_dbm.is_none() {
                    entry.rx_power_dbm = Some(rx);
                }
            }
            if let Some(&tx) = dbm_values.get(1) {
                if entry.tx_power_dbm.is_none() {
                    entry.tx_power_dbm = Some(tx);
                }
            }

            // Capture human description from last token if it's not a keyword/number
            if entry.name.is_empty() {
                if let Some(last) = tokens.last() {
                    let (st_check, _) = normalize_onu_status(last);
                    if st_check == "unknown"
                        && !looks_like_mac_or_sn(last)
                        && parse_dbm_token(last).is_none()
                        && !last.eq_ignore_ascii_case("dBm")
                        && !last.chars().all(|c| c.is_ascii_digit())
                        && last.len() >= 2
                    {
                        entry.name = (*last).to_string();
                    }
                }
            }
        }
    }

    let mut out: Vec<OltOnuSample> = map.into_values().collect();
    out.sort_by(|a, b| {
        a.pon_port
            .cmp(&b.pon_port)
            .then_with(|| {
                let na = a.onu_index.parse::<u32>().unwrap_or(u32::MAX);
                let nb = b.onu_index.parse::<u32>().unwrap_or(u32::MAX);
                na.cmp(&nb).then_with(|| a.onu_index.cmp(&b.onu_index))
            })
    });
    out
}

pub async fn test_olt_connection(
    vendor: OltVendor,
    host: &str,
    protocol: &str,
    snmp_port: i32,
    snmp_community: &str,
    cli_port: i32,
    cli_username: &str,
    cli_password: &str,
    enable_password: Option<&str>,
) -> OltConnectionTestResult {
    let want_snmp = protocol == "snmp" || protocol == "snmp_telnet";
    let want_cli = protocol == "telnet" || protocol == "snmp_telnet";

    let mut snmp_ok = false;
    let mut snmp_latency_ms = None;
    let mut sys_name = None;
    let mut sys_descr = None;
    let mut sys_uptime = None;
    let mut pon_ports = Vec::new();
    let mut diagnostics = Vec::new();

    if want_snmp {
        let t0 = Instant::now();
        match snmp_get(
            host,
            snmp_port,
            snmp_community,
            &[
                "1.3.6.1.2.1.1.1.0", // sysDescr
                "1.3.6.1.2.1.1.3.0", // sysUpTime
                "1.3.6.1.2.1.1.5.0", // sysName
            ],
            2500,
        )
        .await
        {
            Ok(pairs) => {
                snmp_ok = true;
                snmp_latency_ms = Some(t0.elapsed().as_millis());
                for (oid, val) in pairs {
                    if oid == "1.3.6.1.2.1.1.1.0" {
                        sys_descr = val.as_text();
                    } else if oid == "1.3.6.1.2.1.1.3.0" {
                        sys_uptime = val.as_text();
                    } else if oid == "1.3.6.1.2.1.1.5.0" {
                        sys_name = val.as_text();
                    }
                }
                // Walk ifDescr cleanly (max 64 interfaces) to detect PON ports
                if let Ok(ifaces) = snmp_walk(host, snmp_port, snmp_community, "1.3.6.1.2.1.2.2.1.2", 64, 2500).await {
                    for (_oid, v) in ifaces {
                        if let Some(name) = v.as_text() {
                            let l = name.to_lowercase();
                            if l.contains("pon") || l.contains("gpon") || l.contains("epon") || l.contains("olt") {
                                pon_ports.push(name);
                            }
                        }
                    }
                }
            }
            Err(e) => diagnostics.push(format!("SNMP: {e}")),
        }
    }

    let mut cli_tcp_ok = false;
    let mut cli_login_ok = false;
    let mut cli_latency_ms = None;
    let mut cli_banner = None;

    if want_cli {
        let t0 = Instant::now();
        match TelnetClient::connect(host, cli_port, 3000).await {
            Ok(mut cli) => {
                cli_tcp_ok = true;
                let pre = pre_commands_for_vendor(vendor);
                match cli
                    .login(cli_username, cli_password, enable_password, &pre)
                    .await
                {
                    Ok(banner) => {
                        cli_login_ok = true;
                        cli_latency_ms = Some(t0.elapsed().as_millis());
                        cli_banner = Some(banner);
                    }
                    Err(e) => {
                        cli_latency_ms = Some(t0.elapsed().as_millis());
                        diagnostics.push(format!("Telnet Login: {e}"));
                    }
                }
            }
            Err(e) => diagnostics.push(format!("Telnet: {e}")),
        }
    }

    let ok = match protocol {
        "snmp" => snmp_ok,
        "telnet" => cli_login_ok,
        _ => snmp_ok || cli_login_ok,
    };

    let message = if ok {
        let mut parts = Vec::new();
        if snmp_ok {
            parts.push(format!(
                "SNMP OK ({}ms)",
                snmp_latency_ms.unwrap_or(0)
            ));
        }
        if cli_login_ok {
            parts.push(format!(
                "Telnet CLI OK ({}ms)",
                cli_latency_ms.unwrap_or(0)
            ));
        } else if !diagnostics.is_empty() {
            parts.push(diagnostics.join(" | "));
        }
        parts.join(" • ")
    } else {
        format!(
            "Tidak dapat terhubung ke OLT {} via VPN: {}. Pastikan route VPN MikroTik -> subnet OLT & firewall mengizinkan akses.",
            host,
            diagnostics.join(" | ")
        )
    };

    OltConnectionTestResult {
        ok,
        vendor: vendor.id().into(),
        host: host.into(),
        snmp_ok,
        snmp_latency_ms,
        sys_name,
        sys_descr,
        sys_uptime,
        cli_tcp_ok,
        cli_login_ok,
        cli_latency_ms,
        cli_banner,
        pon_ports_detected: pon_ports,
        message,
    }
}

pub async fn poll_olt_device(
    vendor: OltVendor,
    pon_mode: &str,
    host: &str,
    protocol: &str,
    snmp_port: i32,
    snmp_community: &str,
    cli_port: i32,
    cli_username: &str,
    cli_password: &str,
    enable_password: Option<&str>,
) -> OltPollOutput {
    let want_snmp = protocol == "snmp" || protocol == "snmp_telnet";
    let want_cli = protocol == "telnet" || protocol == "snmp_telnet";

    let mut sys_descr = None;
    let mut pon_port_count = 0usize;
    let mut cli_raw_outputs: Vec<String> = Vec::new();
    let mut errors = Vec::new();

    if want_snmp {
        if let Ok(pairs) = snmp_get(host, snmp_port, snmp_community, &["1.3.6.1.2.1.1.1.0"], 2000).await {
            sys_descr = pairs.into_iter().next().and_then(|(_, v)| v.as_text());
        }
        if let Ok(ifaces) = snmp_walk(host, snmp_port, snmp_community, "1.3.6.1.2.1.2.2.1.2", 64, 2000).await {
            pon_port_count = ifaces
                .into_iter()
                .filter_map(|(_, v)| v.as_text())
                .filter(|n| {
                    let l = n.to_lowercase();
                    l.contains("pon") || l.contains("gpon") || l.contains("epon") || l.contains("olt")
                })
                .count();
        }
    }

    if want_cli && !cli_username.is_empty() {
        match TelnetClient::connect(host, cli_port, 3500).await {
            Ok(mut cli) => {
                let pre = pre_commands_for_vendor(vendor);
                match cli.login(cli_username, cli_password, enable_password, &pre).await {
                    Ok(_) => {
                        for cmd in poll_commands_for_vendor(vendor, pon_mode) {
                            if let Ok(resp) = cli.exec(cmd, 4500).await {
                                cli_raw_outputs.push(resp);
                            }
                        }
                    }
                    Err(e) => errors.push(e),
                }
            }
            Err(e) => errors.push(e),
        }
    }

    let refs: Vec<&str> = cli_raw_outputs.iter().map(String::as_str).collect();
    let onus = parse_cli_onu_outputs(vendor, &refs);

    if pon_port_count == 0 && !onus.is_empty() {
        let unique_ports: std::collections::HashSet<&str> =
            onus.iter().map(|o| o.pon_port.as_str()).collect();
        pon_port_count = unique_ports.len();
    }

    let onu_online_count = onus.iter().filter(|o| o.status == "online").count();
    let onu_offline_count = onus.iter().filter(|o| o.status != "online").count();
    let ok = sys_descr.is_some() || !cli_raw_outputs.is_empty();

    let raw_summary = if ok {
        format!(
            "Sync {} OK: {} PON terdeteksi, {} ONU online, {} ONU offline/LOS",
            vendor.display_name(),
            pon_port_count,
            onu_online_count,
            onu_offline_count
        )
    } else {
        format!("Sync OLT gagal: {}", errors.join(" | "))
    };

    OltPollOutput {
        ok,
        pon_port_count,
        onu_online_count,
        onu_offline_count,
        onus,
        raw_summary,
        sys_descr,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_all_eight_olt_vendors() {
        let names = ["vsol", "Jo-Link", "HIOSO", "GLOBAL", "HSGQ", "C-DATA", "ZTE", "Huawei"];
        for n in names {
            assert!(OltVendor::from_str_id(n).is_some(), "vendor {n} must resolve");
        }
        assert_eq!(vendor_catalog().len(), 8);
    }

    #[test]
    fn parses_multi_vendor_onu_outputs() {
        let zte_sample = "\
gpon-onu_1/1/1:1   ZTEG12345678   working   -19.45 dBm   Budi_Rumah
gpon-onu_1/1/1:2   ZTEG87654321   LOS       -         Andi_Warung
gpon-onu_1/1/2:1   ZTEG11223344   DyingGasp -24.10 dBm   Sari_Kios
";
        let rows = parse_cli_onu_outputs(OltVendor::Zte, &[zte_sample]);
        assert_eq!(rows.len(), 3);
        assert_eq!(rows[0].pon_port, "1/1/1");
        assert_eq!(rows[0].onu_index, "1");
        assert_eq!(rows[0].identifier, "ZTEG12345678");
        assert_eq!(rows[0].status, "online");
        assert_eq!(rows[0].rx_power_dbm, Some(-19.45));
        assert_eq!(rows[0].name, "Budi_Rumah");

        assert_eq!(rows[1].status, "los");
        assert_eq!(rows[2].status, "dying_gasp");

        let epon_sample = "\
EPON0/1:1   a4:2b:8c:11:22:33   Online   -18.20 dBm   Toko_Berkah
EPON0/1:2   b0:11:22:33:44:55   Offline  -            Pak_Hendra
";
        let erows = parse_cli_onu_outputs(OltVendor::Vsol, &[epon_sample]);
        assert_eq!(erows.len(), 2);
        assert_eq!(erows[0].identifier, "a4:2b:8c:11:22:33");
        assert_eq!(erows[0].status, "online");
        assert_eq!(erows[1].status, "offline");
    }
}
