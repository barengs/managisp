pub mod snmp;
pub mod telnet;
pub mod vendors;

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OltVendor {
    Vsol,
    Jolink,
    Hioso,
    Global,
    Hsgq,
    Cdata,
    Zte,
    Huawei,
}

impl OltVendor {
    pub fn from_str_id(raw: &str) -> Option<Self> {
        match raw.trim().to_lowercase().replace(['-', '_', ' '], "").as_str() {
            "vsol" => Some(Self::Vsol),
            "jolink" => Some(Self::Jolink),
            "hioso" => Some(Self::Hioso),
            "global" => Some(Self::Global),
            "hsgq" => Some(Self::Hsgq),
            "cdata" => Some(Self::Cdata),
            "zte" => Some(Self::Zte),
            "huawei" => Some(Self::Huawei),
            _ => None,
        }
    }

    pub fn id(self) -> &'static str {
        match self {
            Self::Vsol => "vsol",
            Self::Jolink => "jolink",
            Self::Hioso => "hioso",
            Self::Global => "global",
            Self::Hsgq => "hsgq",
            Self::Cdata => "cdata",
            Self::Zte => "zte",
            Self::Huawei => "huawei",
        }
    }

    pub fn display_name(self) -> &'static str {
        match self {
            Self::Vsol => "V-SOL (VSol)",
            Self::Jolink => "Jo-Link",
            Self::Hioso => "HIOSO",
            Self::Global => "GLOBAL",
            Self::Hsgq => "HSGQ",
            Self::Cdata => "C-DATA",
            Self::Zte => "ZTE",
            Self::Huawei => "Huawei",
        }
    }

    pub fn all() -> &'static [Self] {
        &[
            Self::Vsol,
            Self::Jolink,
            Self::Hioso,
            Self::Global,
            Self::Hsgq,
            Self::Cdata,
            Self::Zte,
            Self::Huawei,
        ]
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct OltVendorMeta {
    pub id: String,
    pub name: String,
    pub supported_modes: Vec<String>,
    pub default_snmp_port: i32,
    pub default_cli_port: i32,
    pub enterprise_oid: String,
    pub sample_models: String,
    pub cli_presets: Vec<OltCliPreset>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct OltCliPreset {
    pub label: String,
    pub command: String,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct OltOnuSample {
    pub pon_port: String,
    pub onu_index: String,
    pub identifier: String,
    pub name: String,
    pub status: String, // "online" | "offline" | "los" | "dying_gasp" | "unknown"
    pub rx_power_dbm: Option<f64>,
    pub tx_power_dbm: Option<f64>,
    pub distance_m: Option<i32>,
    pub last_reason: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct OltConnectionTestResult {
    pub ok: bool,
    pub vendor: String,
    pub host: String,
    pub snmp_ok: bool,
    pub snmp_latency_ms: Option<u128>,
    pub sys_name: Option<String>,
    pub sys_descr: Option<String>,
    pub sys_uptime: Option<String>,
    pub cli_tcp_ok: bool,
    pub cli_login_ok: bool,
    pub cli_latency_ms: Option<u128>,
    pub cli_banner: Option<String>,
    pub pon_ports_detected: Vec<String>,
    pub message: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct OltPollOutput {
    pub ok: bool,
    pub pon_port_count: usize,
    pub onu_online_count: usize,
    pub onu_offline_count: usize,
    pub onus: Vec<OltOnuSample>,
    pub raw_summary: String,
    pub sys_descr: Option<String>,
}
