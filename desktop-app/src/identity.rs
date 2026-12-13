use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

pub const DEFAULT_RELAY_URL: &str = "wss://deck.nyxvion.com/ws/agent?mode=room";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub machine_id: String,
    pub machine_secret: String,
    #[serde(default = "default_relay_url")]
    pub relay_url: String,
    #[serde(default = "default_true")]
    pub minimize_to_tray: bool,
}

fn default_relay_url() -> String {
    DEFAULT_RELAY_URL.to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone)]
pub struct HostIdentity {
    pub machine_id: String,
    pub machine_secret: String,
    pub hostname: String,
    pub platform: String,
    pub relay_url: String,
    pub minimize_to_tray: bool,
}

pub fn app_data_dir() -> PathBuf {
    let base = std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    let dir = base.join("NyxvionDecks");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn random_hex(bytes_len: usize) -> String {
    let mut buf = vec![0u8; bytes_len];
    rand::thread_rng().fill_bytes(&mut buf);
    buf.iter().map(|b| format!("{:02x}", b)).collect()
}

fn valid_machine_id(s: &str) -> bool {
    (8..=64).contains(&s.len())
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub fn save_config(cfg: &AppConfig) {
    let path = app_data_dir().join("identity.json");
    if let Ok(json) = serde_json::to_string_pretty(cfg) {
        let tmp = path.with_extension("json.tmp");
        if fs::write(&tmp, json).is_ok() {
            let _ = fs::rename(&tmp, &path);
        }
    }
}

pub fn reset_identity(current_relay: &str, minimize_to_tray: bool) -> HostIdentity {
    let fresh = AppConfig {
        machine_id: format!("pc_{}", random_hex(8)),
        machine_secret: random_hex(24),
        relay_url: if current_relay.starts_with("wss://") || current_relay.starts_with("ws://") {
            current_relay.to_string()
        } else {
            DEFAULT_RELAY_URL.to_string()
        },
        minimize_to_tray,
    };
    save_config(&fresh);
    build_host_identity(fresh)
}

pub fn load_or_create_identity() -> HostIdentity {
    let path = app_data_dir().join("identity.json");
    let mut loaded: Option<AppConfig> = None;

    if let Ok(raw) = fs::read_to_string(&path) {
        if let Ok(mut parsed) = serde_json::from_str::<AppConfig>(&raw) {
            if valid_machine_id(&parsed.machine_id) && parsed.machine_secret.len() >= 16 {
                if !(parsed.relay_url.starts_with("wss://") || parsed.relay_url.starts_with("ws://")) {
                    parsed.relay_url = DEFAULT_RELAY_URL.to_string();
                }
                loaded = Some(parsed);
            }
        }
    }

    let cfg = loaded.unwrap_or_else(|| {
        let fresh = AppConfig {
            machine_id: format!("pc_{}", random_hex(8)),
            machine_secret: random_hex(24),
            relay_url: DEFAULT_RELAY_URL.to_string(),
            minimize_to_tray: true,
        };
        save_config(&fresh);
        fresh
    });

    build_host_identity(cfg)
}

fn build_host_identity(cfg: AppConfig) -> HostIdentity {
    let hostname = std::env::var("COMPUTERNAME")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "NYXVION-PC".to_string());

    let platform = sysinfo::System::long_os_version().unwrap_or_else(|| "Windows 11".to_string());

    HostIdentity {
        machine_id: cfg.machine_id,
        machine_secret: cfg.machine_secret,
        hostname,
        platform,
        relay_url: cfg.relay_url,
        minimize_to_tray: cfg.minimize_to_tray,
    }
}
