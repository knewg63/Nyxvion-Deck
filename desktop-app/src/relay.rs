use base64::Engine;
use crate::deck_store::{
    load_deck_store, save_deck_store, DeckAction, DeckButton, DeckStore,
};
use crate::file_transfer::{
    sanitize_filename, FileTransferItem, IncomingRegistry, CHUNK_RAW_BYTES, MAX_TRANSFER_BYTES,
};
use crate::identity::{reset_identity, save_config, AppConfig, HostIdentity};
use crate::screen::{capture_nx_frame, get_monitor, list_monitors, MonitorInfo};
use crate::win_control::{
    default_downloads_dir, execute_power, get_audio_state, is_autostart_enabled, play_sound_file,
    set_autostart, set_mute, set_volume, shell_open, step_volume, switch_obs_scene, InputState,
};
use std::io::Read;
use futures_util::{SinkExt, StreamExt};
use qrcode::render::svg;
use qrcode::QrCode;
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::VecDeque;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use sysinfo::System;
use tokio::sync::{mpsc, Notify};
use tokio_tungstenite::tungstenite::Message;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize)]
pub struct ActivityEvent {
    pub time: String,
    pub kind: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct UiState {
    pub connection: String,
    pub hostname: String,
    pub platform: String,
    pub machine_id: String,
    pub relay_url: String,
    pub pin: String,
    pub pair_url: String,
    pub qr_svg: String,
    pub expires_in: u64,
    pub clients_count: u64,
    pub streaming: bool,
    pub frames_sent: u64,
    pub active_monitor: usize,
    pub stream_fps: u32,
    pub stream_quality: u8,
    pub stream_max_width: u32,
    pub monitors: Vec<MonitorInfo>,
    pub cpu_percent: f32,
    pub cpu_cores: usize,
    pub cpu_freq_mhz: u64,
    pub cpu_history: Vec<f32>,
    pub ram_percent: f32,
    pub ram_used_gb: f64,
    pub ram_total_gb: f64,
    pub ram_history: Vec<f32>,
    pub gpu_name: Option<String>,
    pub gpu_percent: Option<f32>,
    pub gpu_vram_used: Option<f64>,
    pub gpu_vram_total: Option<f64>,
    pub gpu_temp: Option<f64>,
    pub audio_volume: i32,
    pub audio_muted: bool,
    pub uptime_sec: u64,
    pub autostart: bool,
    pub minimize_to_tray: bool,
    pub deck: DeckStore,
    pub receive_dir: String,
    pub transfers: Vec<FileTransferItem>,
    pub events: Vec<ActivityEvent>,
    pub error: String,
}

#[derive(Debug, Clone)]
pub enum RelayUiCmd {
    RefreshPin,
    Reconnect,
    SetAutostart(bool),
    SetMinimizeToTray(bool),
    SetRelayUrl(String),
    ResetIdentity,
    SetVolume(i32),
    ToggleMute,
    MediaAction(String),
    SetStreamPreset {
        monitor: Option<usize>,
        fps: Option<u32>,
        quality: Option<u8>,
        max_width: Option<u32>,
    },
    RefreshMonitors,
    ClearLogs,
    DeckUpsertButton {
        profile_id: String,
        button: DeckButton,
    },
    DeckDeleteSlot {
        profile_id: String,
        slot: usize,
    },
    DeckMoveSlot {
        profile_id: String,
        from_slot: usize,
        to_slot: usize,
    },
    DeckResize {
        rows: usize,
        cols: usize,
    },
    DeckCreateProfile {
        name: String,
        rows: usize,
        cols: usize,
    },
    DeckDeleteProfile {
        profile_id: String,
    },
    DeckActivateProfile {
        profile_id: String,
    },
    DeckTestSlot {
        slot: usize,
    },
    SendFilePath(String),
    SendFileBytes {
        name: String,
        data_b64: String,
    },
    OpenReceiveFolder,
    OpenTransferFile(String),
    ClearTransfers,
}

#[derive(Debug, Clone)]
struct StreamConfig {
    monitor: usize,
    fps: u32,
    quality: u8,
    max_width: u32,
}

fn now_hms() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    // Approximate local UTC+3 or simple HH:MM:SS fallback
    let h = (secs / 3600) % 24;
    let m = (secs / 60) % 60;
    let s = secs % 60;
    format!("{:02}:{:02}:{:02}", h, m, s)
}

fn render_qr_svg(url: &str) -> String {
    if url.is_empty() {
        return String::new();
    }
    match QrCode::new(url.as_bytes()) {
        Ok(code) => code
            .render::<svg::Color>()
            .min_dimensions(200, 200)
            .quiet_zone(true)
            .dark_color(svg::Color("#09090b"))
            .light_color(svg::Color("#ffffff"))
            .build(),
        Err(_) => String::new(),
    }
}

fn query_nvidia_gpu() -> Option<Value> {
    let out = Command::new("nvidia-smi")
        .args([
            "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu",
            "--format=csv,noheader,nounits",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    let line = text.lines().next()?.trim();
    let parts: Vec<&str> = line.split(',').map(|s| s.trim()).collect();
    if parts.len() < 5 {
        return None;
    }
    Some(json!({
        "name": parts[0],
        "utilization_percent": parts[1].parse::<f64>().unwrap_or(0.0),
        "vram_used_mb": parts[2].parse::<f64>().unwrap_or(0.0),
        "vram_total_mb": parts[3].parse::<f64>().unwrap_or(0.0),
        "temperature_c": parts[4].parse::<f64>().unwrap_or(0.0),
    }))
}

fn push_event(state: &Arc<Mutex<UiState>>, kind: &str, detail: impl Into<String>) {
    let mut s = state.lock().unwrap();
    s.events.insert(
        0,
        ActivityEvent {
            time: now_hms(),
            kind: kind.to_string(),
            detail: detail.into(),
        },
    );
    if s.events.len() > 25 {
        s.events.truncate(25);
    }
}

fn upsert_transfer(state: &Arc<Mutex<UiState>>, item: FileTransferItem) {
    let mut s = state.lock().unwrap();
    if let Some(ex) = s.transfers.iter_mut().find(|t| t.id == item.id) {
        *ex = item;
    } else {
        s.transfers.insert(0, item);
        if s.transfers.len() > 30 {
            s.transfers.truncate(30);
        }
    }
}

fn update_transfer_progress(
    state: &Arc<Mutex<UiState>>,
    transfer_id: &str,
    transferred: u64,
    status: Option<&str>,
    saved_path: Option<String>,
    err: Option<String>,
) -> bool {
    let mut s = state.lock().unwrap();
    let Some(ex) = s.transfers.iter_mut().find(|t| t.id == transfer_id) else {
        return false;
    };
    let prev_pct = ex.percent;
    ex.transferred_bytes = transferred;
    ex.percent = if ex.size_bytes == 0 {
        100
    } else {
        ((transferred as f64 / ex.size_bytes as f64) * 100.0)
            .round()
            .clamp(0.0, 100.0) as u8
    };
    if let Some(st) = status {
        ex.status = st.to_string();
    }
    if let Some(sp) = saved_path {
        ex.saved_path = sp;
    }
    if let Some(e) = err {
        ex.error = e;
    }
    status.is_some() || ex.percent >= prev_pct.saturating_add(5) || ex.percent == 100
}

async fn send_file_from_disk(
    path: String,
    state: Arc<Mutex<UiState>>,
    active_tx: Arc<Mutex<Option<mpsc::Sender<Message>>>>,
    emit: Arc<dyn Fn() + Send + Sync>,
) {
    let tx_opt = active_tx.lock().unwrap().clone();
    let clients_n = state.lock().unwrap().clients_count;
    let file_name = std::path::Path::new(&path)
        .file_name()
        .and_then(|s| s.to_str())
        .map(sanitize_filename)
        .unwrap_or_else(|| "dosya.bin".to_string());
    let tid = format!(
        "tx_{}_{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0),
        rand::random::<u16>()
    );

    let meta = match std::fs::metadata(&path) {
        Ok(m) if m.is_file() => m,
        Ok(_) => {
            upsert_transfer(
                &state,
                FileTransferItem {
                    id: tid,
                    name: file_name,
                    direction: "send".into(),
                    size_bytes: 0,
                    transferred_bytes: 0,
                    percent: 0,
                    status: "error".into(),
                    saved_path: path,
                    peer: "Mobil".into(),
                    error: "Yalnızca normal dosyalar gönderilebilir".into(),
                    time: now_hms(),
                },
            );
            emit();
            return;
        }
        Err(e) => {
            upsert_transfer(
                &state,
                FileTransferItem {
                    id: tid,
                    name: file_name,
                    direction: "send".into(),
                    size_bytes: 0,
                    transferred_bytes: 0,
                    percent: 0,
                    status: "error".into(),
                    saved_path: path,
                    peer: "Mobil".into(),
                    error: format!("Dosya okunamadı: {}", e),
                    time: now_hms(),
                },
            );
            emit();
            return;
        }
    };

    let size_bytes = meta.len();
    if size_bytes > MAX_TRANSFER_BYTES {
        upsert_transfer(
            &state,
            FileTransferItem {
                id: tid,
                name: file_name,
                direction: "send".into(),
                size_bytes,
                transferred_bytes: 0,
                percent: 0,
                status: "error".into(),
                saved_path: path,
                peer: "Mobil".into(),
                error: "Dosya boyutu 64 MB sınırını aşıyor".into(),
                time: now_hms(),
            },
        );
        emit();
        return;
    }

    let Some(tx) = tx_opt else {
        upsert_transfer(
            &state,
            FileTransferItem {
                id: tid,
                name: file_name,
                direction: "send".into(),
                size_bytes,
                transferred_bytes: 0,
                percent: 0,
                status: "error".into(),
                saved_path: path,
                peer: "Mobil".into(),
                error: "Sunucu bağlantısı yok".into(),
                time: now_hms(),
            },
        );
        emit();
        return;
    };

    if clients_n == 0 {
        upsert_transfer(
            &state,
            FileTransferItem {
                id: tid,
                name: file_name,
                direction: "send".into(),
                size_bytes,
                transferred_bytes: 0,
                percent: 0,
                status: "error".into(),
                saved_path: path,
                peer: "Mobil".into(),
                error: "Önce mobil cihaz bağlayın".into(),
                time: now_hms(),
            },
        );
        push_event(&state, "file", "Dosya gönderilemedi: bağlı mobil cihaz yok");
        emit();
        return;
    }

    let total_chunks = ((size_bytes as usize) + CHUNK_RAW_BYTES - 1) / CHUNK_RAW_BYTES;
    upsert_transfer(
        &state,
        FileTransferItem {
            id: tid.clone(),
            name: file_name.clone(),
            direction: "send".into(),
            size_bytes,
            transferred_bytes: 0,
            percent: 0,
            status: "transferring".into(),
            saved_path: path.clone(),
            peer: format!("{} cihaz", clients_n),
            error: String::new(),
            time: now_hms(),
        },
    );
    push_event(&state, "file", format!("Gönderiliyor: {}", file_name));
    emit();

    let offer = json!({
        "type": "file.offer",
        "payload": {
            "transfer_id": tid,
            "name": file_name,
            "size": size_bytes,
            "total_chunks": total_chunks,
            "from": "pc"
        }
    });
    if tx.send(Message::Text(offer.to_string().into())).await.is_err() {
        update_transfer_progress(&state, &tid, 0, Some("error"), None, Some("Bağlantı kesildi".into()));
        emit();
        return;
    }

    let mut file = match std::fs::File::open(&path) {
        Ok(f) => f,
        Err(e) => {
            update_transfer_progress(&state, &tid, 0, Some("error"), None, Some(format!("Açılamadı: {}", e)));
            emit();
            return;
        }
    };

    let mut buf = vec![0u8; CHUNK_RAW_BYTES];
    let mut idx = 0usize;
    let mut sent_total = 0u64;
    loop {
        let n = match file.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) => {
                update_transfer_progress(&state, &tid, sent_total, Some("error"), None, Some(format!("Okuma hatası: {}", e)));
                emit();
                return;
            }
        };
        let b64 = base64::engine::general_purpose::STANDARD.encode(&buf[..n]);
        let chunk_msg = json!({
            "type": "file.chunk",
            "payload": {
                "transfer_id": tid,
                "index": idx,
                "data_b64": b64
            }
        });
        if tx.send(Message::Text(chunk_msg.to_string().into())).await.is_err() {
            update_transfer_progress(&state, &tid, sent_total, Some("error"), None, Some("Bağlantı koptu".into()));
            emit();
            return;
        }
        sent_total += n as u64;
        idx += 1;
        if update_transfer_progress(&state, &tid, sent_total, None, None, None) {
            emit();
        }
        tokio::time::sleep(Duration::from_millis(3)).await;
    }

    let comp_msg = json!({
        "type": "file.complete",
        "payload": {
            "transfer_id": tid,
            "name": file_name,
            "size": size_bytes
        }
    });
    let _ = tx.send(Message::Text(comp_msg.to_string().into())).await;
    update_transfer_progress(&state, &tid, size_bytes, Some("completed"), None, None);
    push_event(&state, "file", format!("Gönderildi: {}", file_name));
    emit();
}

async fn send_file_from_bytes(
    raw_name: String,
    data_b64: String,
    state: Arc<Mutex<UiState>>,
    active_tx: Arc<Mutex<Option<mpsc::Sender<Message>>>>,
    emit: Arc<dyn Fn() + Send + Sync>,
) {
    let raw = match base64::engine::general_purpose::STANDARD.decode(data_b64.trim()) {
        Ok(b) => b,
        Err(e) => {
            push_event(&state, "error", format!("Dosya verisi çözülemedi: {}", e));
            emit();
            return;
        }
    };
    let clean = sanitize_filename(&raw_name);
    let tmp_dir = std::env::temp_dir().join("nyxvion_drop_cache");
    let _ = std::fs::create_dir_all(&tmp_dir);
    let tmp_path = tmp_dir.join(format!("{}_{}", rand::random::<u32>(), clean));
    if let Err(e) = std::fs::write(&tmp_path, &raw) {
        push_event(&state, "error", format!("Geçici dosya yazılamadı: {}", e));
        emit();
        return;
    }
    send_file_from_disk(tmp_path.to_string_lossy().into_owned(), state, active_tx, emit).await;
    let _ = std::fs::remove_file(&tmp_path);
}

fn execute_deck_action(
    action: &DeckAction,
    label: &str,
    input: &InputState,
    state: &Arc<Mutex<UiState>>,
    active_tx: &Arc<Mutex<Option<mpsc::Sender<Message>>>>,
    emit: &Arc<dyn Fn() + Send + Sync>,
) {
    let kind = action.kind.as_str();
    push_event(state, "deck", format!("Makro: {} ({})", label, kind));
    match kind {
        "hotkey" => {
            if !action.keys.is_empty() {
                input.hotkey(&action.keys);
            }
        }
        "text" => {
            if !action.value.is_empty() {
                input.type_text(&action.value);
            }
        }
        "url" | "app" => {
            let target = action.value.trim();
            if !target.is_empty() {
                shell_open(target);
            }
        }
        "sound" => {
            let target = action.value.trim();
            if !target.is_empty() {
                play_sound_file(target);
            }
        }
        "obs" => {
            let url = action
                .obs_host
                .clone()
                .filter(|u| !u.trim().is_empty())
                .unwrap_or_else(|| "ws://127.0.0.1:4455".to_string());
            let pw = action.obs_password.clone().unwrap_or_default();
            let scene = action.value.trim().to_string();
            if !scene.is_empty() {
                tokio::spawn(async move {
                    switch_obs_scene(&url, &pw, &scene).await;
                });
            }
        }
        "media" => match action.value.as_str() {
            "mute" => {
                let res = set_mute(None);
                {
                    let mut s = state.lock().unwrap();
                    s.audio_volume = res["volume"].as_i64().unwrap_or(s.audio_volume as i64) as i32;
                    s.audio_muted = res["muted"].as_bool().unwrap_or(false);
                }
                if let Some(tx) = active_tx.lock().unwrap().clone() {
                    let _ = tx.try_send(Message::Text(
                        json!({"type":"media.state","payload":res}).to_string().into(),
                    ));
                }
            }
            "vol_up" => {
                let res = step_volume(5);
                {
                    let mut s = state.lock().unwrap();
                    s.audio_volume = res["volume"].as_i64().unwrap_or(s.audio_volume as i64) as i32;
                    s.audio_muted = res["muted"].as_bool().unwrap_or(false);
                }
                if let Some(tx) = active_tx.lock().unwrap().clone() {
                    let _ = tx.try_send(Message::Text(
                        json!({"type":"media.state","payload":res}).to_string().into(),
                    ));
                }
            }
            "vol_down" => {
                let res = step_volume(-5);
                {
                    let mut s = state.lock().unwrap();
                    s.audio_volume = res["volume"].as_i64().unwrap_or(s.audio_volume as i64) as i32;
                    s.audio_muted = res["muted"].as_bool().unwrap_or(false);
                }
                if let Some(tx) = active_tx.lock().unwrap().clone() {
                    let _ = tx.try_send(Message::Text(
                        json!({"type":"media.state","payload":res}).to_string().into(),
                    ));
                }
            }
            other if !other.is_empty() => {
                input.tap_key(other);
            }
            _ => {}
        },
        "power" => {
            let act = action.value.trim();
            if !act.is_empty() {
                let res = execute_power(act, true, 5);
                push_event(
                    state,
                    "power",
                    format!("Güç: {}", res["message"].as_str().unwrap_or(act)),
                );
            }
        }
        "widget" => {
            if action.value.trim() == "volume" {
                let res = set_mute(None);
                {
                    let mut s = state.lock().unwrap();
                    s.audio_volume = res["volume"].as_i64().unwrap_or(s.audio_volume as i64) as i32;
                    s.audio_muted = res["muted"].as_bool().unwrap_or(false);
                }
                if let Some(tx) = active_tx.lock().unwrap().clone() {
                    let _ = tx.try_send(Message::Text(
                        json!({"type":"media.state","payload":res}).to_string().into(),
                    ));
                }
            }
        }
        _ => {}
    }
    emit();
}

pub async fn run_relay_loop(
    initial_identity: HostIdentity,
    mut ui_cmd_rx: mpsc::UnboundedReceiver<RelayUiCmd>,
    minimize_flag: Arc<AtomicBool>,
    on_state: Arc<dyn Fn(UiState) + Send + Sync>,
) {
    let identity = Arc::new(Mutex::new(initial_identity.clone()));
    let input = Arc::new(InputState::new());
    let started_at = Instant::now();
    let frames_sent = Arc::new(AtomicU64::new(0));
    let stream_cfg = Arc::new(Mutex::new(StreamConfig {
        monitor: 1,
        fps: 30,
        quality: 65,
        max_width: 1280,
    }));

    let init_audio = get_audio_state();
    let init_monitors = list_monitors();
    let init_deck = load_deck_store();
    let recv_dir = default_downloads_dir();
    let _ = std::fs::create_dir_all(&recv_dir);
    let incoming_files = Arc::new(Mutex::new(IncomingRegistry::new(recv_dir.clone())));
    minimize_flag.store(initial_identity.minimize_to_tray, Ordering::Relaxed);

    let state = Arc::new(Mutex::new(UiState {
        connection: "connecting".into(),
        hostname: initial_identity.hostname.clone(),
        platform: initial_identity.platform.clone(),
        machine_id: initial_identity.machine_id.clone(),
        relay_url: initial_identity.relay_url.clone(),
        pin: "------".into(),
        pair_url: String::new(),
        qr_svg: String::new(),
        expires_in: 0,
        clients_count: 0,
        streaming: false,
        frames_sent: 0,
        active_monitor: 1,
        stream_fps: 30,
        stream_quality: 65,
        stream_max_width: 1280,
        monitors: init_monitors,
        cpu_percent: 0.0,
        cpu_cores: 1,
        cpu_freq_mhz: 0,
        cpu_history: vec![0.0; 24],
        ram_percent: 0.0,
        ram_used_gb: 0.0,
        ram_total_gb: 0.0,
        ram_history: vec![0.0; 24],
        gpu_name: None,
        gpu_percent: None,
        gpu_vram_used: None,
        gpu_vram_total: None,
        gpu_temp: None,
        audio_volume: init_audio["volume"].as_i64().unwrap_or(50) as i32,
        audio_muted: init_audio["muted"].as_bool().unwrap_or(false),
        uptime_sec: 0,
        autostart: is_autostart_enabled(),
        minimize_to_tray: initial_identity.minimize_to_tray,
        deck: init_deck,
        receive_dir: recv_dir.to_string_lossy().into_owned(),
        transfers: Vec::new(),
        events: vec![ActivityEvent {
            time: now_hms(),
            kind: "system".into(),
            detail: "Nyxvion Decks Native (Rust) başlatıldı".into(),
        }],
        error: String::new(),
    }));

    let emit: Arc<dyn Fn() + Send + Sync> = {
        let state = state.clone();
        let on_state = on_state.clone();
        Arc::new(move || {
            let snap = state.lock().unwrap().clone();
            on_state(snap);
        })
    };
    emit();

    // Shared outgoing WS sender updated whenever a relay session is active
    let active_tx: Arc<Mutex<Option<mpsc::Sender<Message>>>> = Arc::new(Mutex::new(None));
    let reconnect_notify = Arc::new(Notify::new());
    let force_reconnect = Arc::new(AtomicBool::new(false));

    // Dedicated UI command processor (works immediately even when offline or reconnecting)
    {
        let state = state.clone();
        let identity = identity.clone();
        let stream_cfg = stream_cfg.clone();
        let minimize_flag = minimize_flag.clone();
        let input = input.clone();
        let emit = emit.clone();
        let active_tx = active_tx.clone();
        let reconnect_notify = reconnect_notify.clone();
        let force_reconnect = force_reconnect.clone();
        tokio::spawn(async move {
            while let Some(ui_cmd) = ui_cmd_rx.recv().await {
                match ui_cmd {
                    RelayUiCmd::RefreshPin => {
                        push_event(&state, "auth", "Yeni QR / PIN talep edildi");
                        if let Some(tx) = active_tx.lock().unwrap().clone() {
                            let _ = tx.try_send(Message::Text(
                                json!({"type":"agent.refresh_pin","payload":{}}).to_string().into(),
                            ));
                        }
                        emit();
                    }
                    RelayUiCmd::Reconnect => {
                        force_reconnect.store(true, Ordering::Relaxed);
                        reconnect_notify.notify_waiters();
                    }
                    RelayUiCmd::SetAutostart(enabled) => {
                        let _ = set_autostart(enabled);
                        state.lock().unwrap().autostart = is_autostart_enabled();
                        push_event(
                            &state,
                            "config",
                            if enabled { "Otomatik başlatma açıldı" } else { "Otomatik başlatma kapatıldı" },
                        );
                        emit();
                    }
                    RelayUiCmd::SetMinimizeToTray(enabled) => {
                        minimize_flag.store(enabled, Ordering::Relaxed);
                        {
                            let mut id = identity.lock().unwrap();
                            id.minimize_to_tray = enabled;
                            save_config(&AppConfig {
                                machine_id: id.machine_id.clone(),
                                machine_secret: id.machine_secret.clone(),
                                relay_url: id.relay_url.clone(),
                                minimize_to_tray: enabled,
                            });
                        }
                        state.lock().unwrap().minimize_to_tray = enabled;
                        emit();
                    }
                    RelayUiCmd::SetRelayUrl(new_url) => {
                        let clean = new_url.trim().to_string();
                        if clean.starts_with("wss://") || clean.starts_with("ws://") {
                            let mut id = identity.lock().unwrap();
                            id.relay_url = clean.clone();
                            save_config(&AppConfig {
                                machine_id: id.machine_id.clone(),
                                machine_secret: id.machine_secret.clone(),
                                relay_url: clean,
                                minimize_to_tray: id.minimize_to_tray,
                            });
                            force_reconnect.store(true, Ordering::Relaxed);
                            reconnect_notify.notify_waiters();
                        }
                    }
                    RelayUiCmd::ResetIdentity => {
                        let (url, tray) = {
                            let id = identity.lock().unwrap();
                            (id.relay_url.clone(), id.minimize_to_tray)
                        };
                        let fresh = reset_identity(&url, tray);
                        *identity.lock().unwrap() = fresh;
                        push_event(&state, "auth", "Cihaz kimliği sıfırlandı, yeniden bağlanılıyor");
                        force_reconnect.store(true, Ordering::Relaxed);
                        reconnect_notify.notify_waiters();
                    }
                    RelayUiCmd::SetVolume(lvl) => {
                        let res = set_volume(lvl);
                        {
                            let mut s = state.lock().unwrap();
                            s.audio_volume = res["volume"].as_i64().unwrap_or(lvl as i64) as i32;
                            s.audio_muted = res["muted"].as_bool().unwrap_or(false);
                        }
                        if let Some(tx) = active_tx.lock().unwrap().clone() {
                            let _ = tx.try_send(Message::Text(
                                json!({"type":"media.state","payload":res}).to_string().into(),
                            ));
                        }
                        emit();
                    }
                    RelayUiCmd::ToggleMute => {
                        let res = set_mute(None);
                        {
                            let mut s = state.lock().unwrap();
                            s.audio_volume = res["volume"].as_i64().unwrap_or(s.audio_volume as i64) as i32;
                            s.audio_muted = res["muted"].as_bool().unwrap_or(false);
                        }
                        if let Some(tx) = active_tx.lock().unwrap().clone() {
                            let _ = tx.try_send(Message::Text(
                                json!({"type":"media.state","payload":res}).to_string().into(),
                            ));
                        }
                        emit();
                    }
                    RelayUiCmd::MediaAction(act) => {
                        input.tap_key(&act);
                        push_event(&state, "media", format!("Medya tuşu: {}", act));
                        emit();
                    }
                    RelayUiCmd::SetStreamPreset { monitor, fps, quality, max_width } => {
                        let mut c = stream_cfg.lock().unwrap();
                        if let Some(m) = monitor { c.monitor = m.max(1); }
                        if let Some(f) = fps { c.fps = f.clamp(10, 60); }
                        if let Some(q) = quality { c.quality = q.clamp(25, 92); }
                        if let Some(mw) = max_width { c.max_width = mw.clamp(480, 1920); }
                        {
                            let mut s = state.lock().unwrap();
                            s.active_monitor = c.monitor;
                            s.stream_fps = c.fps;
                            s.stream_quality = c.quality;
                            s.stream_max_width = c.max_width;
                        }
                        emit();
                    }
                    RelayUiCmd::RefreshMonitors => {
                        let mons = list_monitors();
                        let cur_id = identity.lock().unwrap().clone();
                        state.lock().unwrap().monitors = mons.clone();
                        if let Some(tx) = active_tx.lock().unwrap().clone() {
                            let hello = json!({
                                "type": "agent.hello",
                                "payload": {
                                    "hostname": cur_id.hostname,
                                    "platform": cur_id.platform,
                                    "agent_version": "2.1.0",
                                    "monitors": mons,
                                }
                            });
                            let _ = tx.try_send(Message::Text(hello.to_string().into()));
                        }
                        push_event(&state, "screen", format!("{} monitör algılandı", mons.len()));
                        emit();
                    }
                    RelayUiCmd::ClearLogs => {
                        state.lock().unwrap().events.clear();
                        emit();
                    }
                    RelayUiCmd::DeckUpsertButton { profile_id, button } => {
                        let label = button.label.clone();
                        let res = {
                            let mut s = state.lock().unwrap();
                            let r = s.deck.upsert_button(&profile_id, button);
                            if r.is_ok() {
                                let _ = save_deck_store(&s.deck);
                            }
                            r
                        };
                        if res.is_ok() {
                            push_event(&state, "deck", format!("Tuş güncellendi: {}", label));
                        }
                        emit();
                    }
                    RelayUiCmd::DeckDeleteSlot { profile_id, slot } => {
                        let res = {
                            let mut s = state.lock().unwrap();
                            let r = s.deck.delete_slot(&profile_id, slot);
                            if r.is_ok() {
                                let _ = save_deck_store(&s.deck);
                            }
                            r
                        };
                        if res.is_ok() {
                            push_event(&state, "deck", format!("Slot #{} temizlendi", slot + 1));
                        }
                        emit();
                    }
                    RelayUiCmd::DeckMoveSlot { profile_id, from_slot, to_slot } => {
                        let res = {
                            let mut s = state.lock().unwrap();
                            let r = s.deck.move_or_swap(&profile_id, from_slot, to_slot);
                            if r.is_ok() {
                                let _ = save_deck_store(&s.deck);
                            }
                            r
                        };
                        if res.is_ok() {
                            push_event(
                                &state,
                                "deck",
                                format!("Slot #{} ↔ #{} taşındı", from_slot + 1, to_slot + 1),
                            );
                        }
                        emit();
                    }
                    RelayUiCmd::DeckResize { rows, cols } => {
                        let res = {
                            let mut s = state.lock().unwrap();
                            let r = s.deck.resize_active(rows, cols);
                            if r.is_ok() {
                                let _ = save_deck_store(&s.deck);
                            }
                            r
                        };
                        if res.is_ok() {
                            push_event(&state, "deck", format!("Deck boyutu: {}×{}", rows, cols));
                        }
                        emit();
                    }
                    RelayUiCmd::DeckCreateProfile { name, rows, cols } => {
                        {
                            let mut s = state.lock().unwrap();
                            s.deck.create_profile(&name, rows, cols);
                            let _ = save_deck_store(&s.deck);
                        }
                        push_event(&state, "deck", format!("Yeni profil: {}", name));
                        emit();
                    }
                    RelayUiCmd::DeckDeleteProfile { profile_id } => {
                        let res = {
                            let mut s = state.lock().unwrap();
                            let r = s.deck.delete_profile(&profile_id);
                            if r.is_ok() {
                                let _ = save_deck_store(&s.deck);
                            }
                            r
                        };
                        if res.is_ok() {
                            push_event(&state, "deck", "Profil silindi");
                        }
                        emit();
                    }
                    RelayUiCmd::DeckActivateProfile { profile_id } => {
                        let res = {
                            let mut s = state.lock().unwrap();
                            let r = s.deck.set_active(&profile_id);
                            if r.is_ok() {
                                let _ = save_deck_store(&s.deck);
                            }
                            r
                        };
                        if res.is_ok() {
                            push_event(&state, "deck", "Aktif profil değiştirildi");
                        }
                        emit();
                    }
                    RelayUiCmd::DeckTestSlot { slot } => {
                        let btn_opt = {
                            let s = state.lock().unwrap();
                            s.deck.get_slot(slot).cloned()
                        };
                        if let Some(btn) = btn_opt {
                            execute_deck_action(&btn.action, &btn.label, &input, &state, &active_tx, &emit);
                        }
                    }
                    RelayUiCmd::SendFilePath(path) => {
                        let st = state.clone();
                        let tx = active_tx.clone();
                        let em = emit.clone();
                        tokio::spawn(async move {
                            send_file_from_disk(path, st, tx, em).await;
                        });
                    }
                    RelayUiCmd::SendFileBytes { name, data_b64 } => {
                        let st = state.clone();
                        let tx = active_tx.clone();
                        let em = emit.clone();
                        tokio::spawn(async move {
                            send_file_from_bytes(name, data_b64, st, tx, em).await;
                        });
                    }
                    RelayUiCmd::OpenReceiveFolder => {
                        let dir = state.lock().unwrap().receive_dir.clone();
                        let _ = std::fs::create_dir_all(&dir);
                        shell_open(&dir);
                    }
                    RelayUiCmd::OpenTransferFile(path) => {
                        let p = path.trim();
                        if !p.is_empty() && std::path::Path::new(p).exists() {
                            shell_open(p);
                        }
                    }
                    RelayUiCmd::ClearTransfers => {
                        state.lock().unwrap().transfers.clear();
                        emit();
                    }
                }
            }
        });
    }

    // Continuous local hardware telemetry loop (works even offline + forwards to relay when connected)
    {
        let state = state.clone();
        let emit = emit.clone();
        let active_tx = active_tx.clone();
        let frames_sent = frames_sent.clone();
        tokio::spawn(async move {
            let mut sys = System::new_all();
            let mut cpu_hist: VecDeque<f32> = VecDeque::from(vec![0.0; 24]);
            let mut ram_hist: VecDeque<f32> = VecDeque::from(vec![0.0; 24]);
            let has_nvidia = tokio::task::spawn_blocking(query_nvidia_gpu)
                .await
                .ok()
                .flatten()
                .is_some();

            // Prime CPU sample
            tokio::time::sleep(Duration::from_millis(250)).await;

            loop {
                sys.refresh_cpu_usage();
                sys.refresh_memory();

                let cpu_pct = (sys.global_cpu_usage() * 10.0).round() / 10.0;
                let total_mem = sys.total_memory().max(1) as f64;
                let used_mem = sys.used_memory() as f64;
                let ram_pct = ((used_mem / total_mem) * 1000.0).round() / 10.0;
                let used_gb = ((used_mem / 1_073_741_824.0) * 100.0).round() / 100.0;
                let total_gb = ((total_mem / 1_073_741_824.0) * 100.0).round() / 100.0;
                let cores = sys.cpus().len().max(1);
                let freq_mhz = sys.cpus().first().map(|c| c.frequency()).unwrap_or(0);

                cpu_hist.pop_front();
                cpu_hist.push_back(cpu_pct);
                ram_hist.pop_front();
                ram_hist.push_back(ram_pct as f32);

                let gpu = if has_nvidia {
                    tokio::task::spawn_blocking(query_nvidia_gpu)
                        .await
                        .ok()
                        .flatten()
                } else {
                    None
                };

                let audio = tokio::task::spawn_blocking(get_audio_state)
                    .await
                    .unwrap_or_else(|_| json!({"volume": 50, "muted": false}));

                let uptime = started_at.elapsed().as_secs();
                {
                    let mut s = state.lock().unwrap();
                    s.cpu_percent = cpu_pct;
                    s.cpu_cores = cores;
                    s.cpu_freq_mhz = freq_mhz;
                    s.cpu_history = cpu_hist.iter().copied().collect();
                    s.ram_percent = ram_pct as f32;
                    s.ram_used_gb = used_gb;
                    s.ram_total_gb = total_gb;
                    s.ram_history = ram_hist.iter().copied().collect();
                    s.gpu_name = gpu.as_ref().and_then(|g| g["name"].as_str().map(String::from));
                    s.gpu_percent = gpu.as_ref().and_then(|g| g["utilization_percent"].as_f64()).map(|v| v as f32);
                    s.gpu_vram_used = gpu.as_ref().and_then(|g| g["vram_used_mb"].as_f64());
                    s.gpu_vram_total = gpu.as_ref().and_then(|g| g["vram_total_mb"].as_f64());
                    s.gpu_temp = gpu.as_ref().and_then(|g| g["temperature_c"].as_f64());
                    s.audio_volume = audio["volume"].as_i64().unwrap_or(s.audio_volume as i64) as i32;
                    s.audio_muted = audio["muted"].as_bool().unwrap_or(s.audio_muted);
                    s.uptime_sec = uptime;
                    s.frames_sent = frames_sent.load(Ordering::Relaxed);
                }
                emit();

                let tx_opt = active_tx.lock().unwrap().clone();
                if let Some(tx) = tx_opt {
                    let ts = SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .map(|d| d.as_secs_f64())
                        .unwrap_or(0.0);
                    let payload = json!({
                        "type": "agent.telemetry",
                        "payload": {
                            "ts": ts,
                            "uptime_sec": uptime,
                            "cpu": {
                                "percent": cpu_pct,
                                "cores_logical": cores,
                                "freq_mhz": freq_mhz,
                                "history": cpu_hist,
                            },
                            "memory": {
                                "percent": ram_pct,
                                "used_gb": used_gb,
                                "total_gb": total_gb,
                                "history": ram_hist,
                            },
                            "gpu": gpu,
                            "battery": Value::Null,
                        }
                    });
                    let _ = tx.try_send(Message::Text(payload.to_string().into()));
                }

                tokio::time::sleep(Duration::from_millis(1500)).await;
            }
        });
    }

    let mut backoff_sec = 2u64;

    loop {
        force_reconnect.store(false, Ordering::Relaxed);
        let cur_id = identity.lock().unwrap().clone();
        {
            let mut s = state.lock().unwrap();
            s.connection = "connecting".into();
            s.relay_url = cur_id.relay_url.clone();
            s.machine_id = cur_id.machine_id.clone();
            s.error.clear();
        }
        push_event(&state, "network", format!("Bağlanılıyor: {}", cur_id.relay_url));
        emit();

        let connect_result = tokio::time::timeout(
            Duration::from_secs(12),
            tokio_tungstenite::connect_async(&cur_id.relay_url),
        )
        .await;

        match connect_result {
            Ok(Ok((ws_stream, _))) => {
                backoff_sec = 2;
                let (mut ws_write, mut ws_read) = ws_stream.split();
                let (out_tx, mut out_rx) = mpsc::channel::<Message>(24);
                *active_tx.lock().unwrap() = Some(out_tx.clone());

                let writer_task = tokio::spawn(async move {
                    while let Some(msg) = out_rx.recv().await {
                        if ws_write.send(msg).await.is_err() {
                            break;
                        }
                    }
                });

                let monitors = list_monitors();
                {
                    let mut s = state.lock().unwrap();
                    s.monitors = monitors.clone();
                    s.connection = "connected".into();
                    s.error.clear();
                }
                push_event(&state, "network", "deck.nyxvion.com odasına bağlandı");
                emit();

                let reg_msg = json!({
                    "type": "agent.register",
                    "payload": {
                        "machine_id": cur_id.machine_id,
                        "machine_secret": cur_id.machine_secret,
                        "hostname": cur_id.hostname,
                        "platform": cur_id.platform,
                        "agent_version": "2.1.0",
                        "monitors": monitors,
                    }
                });
                let _ = out_tx.send(Message::Text(reg_msg.to_string().into())).await;

                let stream_active = Arc::new(AtomicBool::new(false));
                let mut stream_task: Option<tokio::task::JoinHandle<()>> = None;

                loop {
                    tokio::select! {
                        _ = reconnect_notify.notified() => {
                            if force_reconnect.load(Ordering::Relaxed) {
                                break;
                            }
                        }
                        incoming = ws_read.next() => {
                            let Some(Ok(msg)) = incoming else {
                                break;
                            };
                            let Message::Text(txt) = msg else {
                                if matches!(msg, Message::Close(_)) {
                                    break;
                                }
                                continue;
                            };
                            let Ok(parsed) = serde_json::from_str::<Value>(&txt) else {
                                continue;
                            };
                            let msg_type = parsed["type"].as_str().unwrap_or("");
                            let payload = &parsed["payload"];

                            match msg_type {
                                "agent.pairing" => {
                                    let pin = payload["pin"].as_str().unwrap_or("------").to_string();
                                    let pair_url = payload["pair_url"].as_str().unwrap_or("").to_string();
                                    let expires_in = payload["expires_in"].as_u64().unwrap_or(600);
                                    let qr_svg = render_qr_svg(&pair_url);
                                    {
                                        let mut s = state.lock().unwrap();
                                        s.pin = pin.clone();
                                        s.pair_url = pair_url;
                                        s.qr_svg = qr_svg;
                                        s.expires_in = expires_in;
                                        s.error.clear();
                                    }
                                    push_event(&state, "auth", format!("Yeni eşleştirme PIN hazır ({})", pin));
                                    emit();
                                }
                                "agent.clients" => {
                                    let count = payload["count"].as_u64().unwrap_or(0);
                                    state.lock().unwrap().clients_count = count;
                                    push_event(&state, "client", format!("Aktif mobil cihaz sayısı: {}", count));
                                    emit();
                                }
                                "agent.stream_demand" => {
                                    let active = payload["active"].as_bool().unwrap_or(false);
                                    if active && !stream_active.load(Ordering::Relaxed) {
                                        stream_active.store(true, Ordering::Relaxed);
                                        state.lock().unwrap().streaming = true;
                                        push_event(&state, "screen", "Canlı ekran yayını başlatıldı");
                                        emit();

                                        let flag = stream_active.clone();
                                        let cfg = stream_cfg.clone();
                                        let tx = out_tx.clone();
                                        let fcount = frames_sent.clone();
                                        stream_task = Some(tokio::spawn(async move {
                                            let mut frame_id: u32 = 0;
                                            while flag.load(Ordering::Relaxed) {
                                                let t0 = Instant::now();
                                                let c = cfg.lock().unwrap().clone();
                                                frame_id = frame_id.wrapping_add(1);
                                                let fid = frame_id;
                                                let frame_res = tokio::task::spawn_blocking(move || {
                                                    let mon = get_monitor(c.monitor);
                                                    capture_nx_frame(&mon, fid, c.quality, c.max_width)
                                                }).await;

                                                if let Ok(Ok(packet)) = frame_res {
                                                    if tx.try_send(Message::Binary(packet.into())).is_ok() {
                                                        fcount.fetch_add(1, Ordering::Relaxed);
                                                    }
                                                } else {
                                                    tokio::time::sleep(Duration::from_millis(350)).await;
                                                    continue;
                                                }

                                                let target = Duration::from_secs_f64(1.0 / (c.fps.clamp(10, 60) as f64));
                                                let elapsed = t0.elapsed();
                                                if target > elapsed {
                                                    tokio::time::sleep(target - elapsed).await;
                                                }
                                            }
                                        }));
                                    } else if !active {
                                        stream_active.store(false, Ordering::Relaxed);
                                        if let Some(h) = stream_task.take() {
                                            h.abort();
                                        }
                                        state.lock().unwrap().streaming = false;
                                        push_event(&state, "screen", "Ekran yayını durduruldu");
                                        emit();
                                    }
                                }
                                "screen.config" => {
                                    let mut c = stream_cfg.lock().unwrap();
                                    if let Some(m) = payload["monitor"].as_u64() { c.monitor = m.max(1) as usize; }
                                    if let Some(f) = payload["fps"].as_u64() { c.fps = (f as u32).clamp(10, 60); }
                                    if let Some(q) = payload["quality"].as_u64() { c.quality = (q as u8).clamp(25, 92); }
                                    if let Some(mw) = payload["max_width"].as_u64() { c.max_width = (mw as u32).clamp(480, 1920); }
                                    {
                                        let mut s = state.lock().unwrap();
                                        s.active_monitor = c.monitor;
                                        s.stream_fps = c.fps;
                                        s.stream_quality = c.quality;
                                        s.stream_max_width = c.max_width;
                                    }
                                    emit();
                                }
                                "mouse.move" => {
                                    input.move_relative(
                                        payload["dx"].as_f64().unwrap_or(0.0),
                                        payload["dy"].as_f64().unwrap_or(0.0),
                                        payload["sensitivity"].as_f64().unwrap_or(1.4),
                                        payload["acceleration"].as_bool().unwrap_or(true),
                                    );
                                }
                                "mouse.move_abs" => {
                                    let mon = get_monitor(stream_cfg.lock().unwrap().monitor);
                                    input.move_absolute_on_monitor(
                                        payload["x"].as_f64().unwrap_or(0.5),
                                        payload["y"].as_f64().unwrap_or(0.5),
                                        mon.left, mon.top, mon.width, mon.height,
                                    );
                                }
                                "mouse.click" => {
                                    let btn = payload["button"].as_str().unwrap_or("left");
                                    input.click(btn, payload["count"].as_u64().unwrap_or(1) as u32);
                                }
                                "mouse.down" => input.mouse_down(payload["button"].as_str().unwrap_or("left")),
                                "mouse.up" => input.mouse_up(payload["button"].as_str().unwrap_or("left")),
                                "mouse.scroll" => input.scroll(
                                    payload["dx"].as_f64().unwrap_or(0.0),
                                    payload["dy"].as_f64().unwrap_or(0.0),
                                ),
                                "screen.touch_tap" | "screen.touch_down" | "screen.touch_move" | "screen.touch_up" => {
                                    let x = payload["x"].as_f64().unwrap_or(0.5);
                                    let y = payload["y"].as_f64().unwrap_or(0.5);
                                    let btn = payload["button"].as_str().unwrap_or("left");
                                    let mon = get_monitor(stream_cfg.lock().unwrap().monitor);
                                    match msg_type {
                                        "screen.touch_tap" => {
                                            input.move_absolute_on_monitor(x, y, mon.left, mon.top, mon.width, mon.height);
                                            input.click(btn, payload["count"].as_u64().unwrap_or(1) as u32);
                                        }
                                        "screen.touch_down" => {
                                            input.move_absolute_on_monitor(x, y, mon.left, mon.top, mon.width, mon.height);
                                            input.mouse_down(btn);
                                        }
                                        "screen.touch_move" => {
                                            input.move_absolute_on_monitor(x, y, mon.left, mon.top, mon.width, mon.height);
                                        }
                                        "screen.touch_up" => input.mouse_up(btn),
                                        _ => {}
                                    }
                                }
                                "keyboard.type" => {
                                    if let Some(t) = payload["text"].as_str() {
                                        input.type_text(t);
                                        push_event(&state, "input", format!("Metin yazıldı ({} karakter)", t.chars().count()));
                                        emit();
                                    }
                                }
                                "keyboard.tap" => {
                                    if let Some(k) = payload["key"].as_str() {
                                        input.tap_key(k);
                                    }
                                }
                                "keyboard.hotkey" => {
                                    if let Some(arr) = payload["keys"].as_array() {
                                        let keys: Vec<String> = arr.iter().filter_map(|v| v.as_str().map(String::from)).collect();
                                        input.hotkey(&keys);
                                        push_event(&state, "input", format!("Kısayol: {}", keys.join("+")));
                                        emit();
                                    }
                                }
                                "media.action" => {
                                    if let Some(act) = payload["action"].as_str() {
                                        input.tap_key(act);
                                        push_event(&state, "media", format!("Medya: {}", act));
                                        emit();
                                    }
                                }
                                "media.volume" => {
                                    let res = if let Some(lvl) = payload["level"].as_i64() {
                                        set_volume(lvl as i32)
                                    } else if let Some(delta) = payload["delta"].as_i64() {
                                        step_volume(delta as i32)
                                    } else {
                                        get_audio_state()
                                    };
                                    {
                                        let mut s = state.lock().unwrap();
                                        s.audio_volume = res["volume"].as_i64().unwrap_or(s.audio_volume as i64) as i32;
                                        s.audio_muted = res["muted"].as_bool().unwrap_or(false);
                                    }
                                    let _ = out_tx.send(Message::Text(json!({"type":"media.state","payload":res}).to_string().into())).await;
                                    emit();
                                }
                                "media.mute" => {
                                    let res = set_mute(payload["muted"].as_bool());
                                    {
                                        let mut s = state.lock().unwrap();
                                        s.audio_volume = res["volume"].as_i64().unwrap_or(s.audio_volume as i64) as i32;
                                        s.audio_muted = res["muted"].as_bool().unwrap_or(false);
                                    }
                                    let _ = out_tx.send(Message::Text(json!({"type":"media.state","payload":res}).to_string().into())).await;
                                    emit();
                                }
                                "deck.execute" => {
                                    let label = payload["label"].as_str().unwrap_or("Makro").to_string();
                                    let btn_id = payload["button_id"].as_str().unwrap_or("");
                                    let action = &payload["action"];
                                    let kind = action["type"]
                                        .as_str()
                                        .or_else(|| action["kind"].as_str())
                                        .unwrap_or("")
                                        .to_string();
                                    if !kind.is_empty() {
                                        let keys: Vec<String> = action["keys"]
                                            .as_array()
                                            .map(|arr| arr.iter().filter_map(|v| v.as_str().map(String::from)).collect())
                                            .unwrap_or_default();
                                        let value = action["value"]
                                            .as_str()
                                            .or_else(|| action["text"].as_str())
                                            .or_else(|| action["scene_name"].as_str())
                                            .or_else(|| action["target"].as_str())
                                            .unwrap_or("")
                                            .to_string();
                                        let parsed_act = DeckAction {
                                            kind,
                                            value,
                                            keys,
                                            obs_host: action["obs_url"]
                                                .as_str()
                                                .or_else(|| action["obs_host"].as_str())
                                                .map(String::from),
                                            obs_password: action["obs_password"].as_str().map(String::from),
                                        };
                                        execute_deck_action(&parsed_act, &label, &input, &state, &active_tx, &emit);
                                    } else if !btn_id.is_empty() {
                                        let found = {
                                            let s = state.lock().unwrap();
                                            s.deck.profiles.iter()
                                                .flat_map(|p| p.buttons.iter())
                                                .find(|b| b.id == btn_id)
                                                .cloned()
                                        };
                                        if let Some(btn) = found {
                                            execute_deck_action(&btn.action, &btn.label, &input, &state, &active_tx, &emit);
                                        }
                                    }
                                }
                                "power.execute" => {
                                    let act = payload["action"].as_str().unwrap_or("");
                                    let confirmed = payload["confirmed"].as_bool().unwrap_or(false);
                                    let delay = payload["delay_seconds"].as_i64().unwrap_or(5);
                                    let res = execute_power(act, confirmed, delay);
                                    push_event(&state, "power", format!("Güç: {}", res["message"].as_str().unwrap_or(act)));
                                    let _ = out_tx.send(Message::Text(json!({"type":"power.result","payload":res}).to_string().into())).await;
                                    emit();
                                }
                                "file.offer" => {
                                    let tid = payload["transfer_id"].as_str().unwrap_or("").to_string();
                                    let raw_name = payload["name"].as_str().unwrap_or("dosya.bin");
                                    let size = payload["size"].as_u64().unwrap_or(0);
                                    let peer = payload["from_device_name"].as_str().unwrap_or("Mobil").to_string();
                                    let res = incoming_files.lock().unwrap().begin_offer(&tid, raw_name, size, &peer);
                                    match res {
                                        Ok((clean_name, final_path)) => {
                                            upsert_transfer(
                                                &state,
                                                FileTransferItem {
                                                    id: tid.clone(),
                                                    name: clean_name.clone(),
                                                    direction: "receive".into(),
                                                    size_bytes: size,
                                                    transferred_bytes: 0,
                                                    percent: 0,
                                                    status: "transferring".into(),
                                                    saved_path: final_path.to_string_lossy().into_owned(),
                                                    peer,
                                                    error: String::new(),
                                                    time: now_hms(),
                                                },
                                            );
                                            push_event(&state, "file", format!("Dosya alınıyor: {}", clean_name));
                                            emit();
                                        }
                                        Err(e) => {
                                            let ack = json!({"type":"file.ack","payload":{"transfer_id":tid,"status":"error","message":e}});
                                            let _ = out_tx.send(Message::Text(ack.to_string().into())).await;
                                        }
                                    }
                                }
                                "file.chunk" => {
                                    let tid = payload["transfer_id"].as_str().unwrap_or("");
                                    let b64 = payload["data_b64"].as_str().unwrap_or("");
                                    let res = incoming_files.lock().unwrap().append_chunk(tid, b64);
                                    match res {
                                        Ok((rx, _exp)) => {
                                            if update_transfer_progress(&state, tid, rx, None, None, None) {
                                                emit();
                                            }
                                        }
                                        Err(e) => {
                                            incoming_files.lock().unwrap().cancel(tid);
                                            update_transfer_progress(&state, tid, 0, Some("error"), None, Some(e));
                                            emit();
                                        }
                                    }
                                }
                                "file.complete" => {
                                    let tid = payload["transfer_id"].as_str().unwrap_or("");
                                    let res = incoming_files.lock().unwrap().complete(tid);
                                    match res {
                                        Ok((clean_name, saved_path, total)) => {
                                            let saved_str = saved_path.to_string_lossy().into_owned();
                                            update_transfer_progress(&state, tid, total, Some("completed"), Some(saved_str), None);
                                            push_event(&state, "file", format!("Dosya alındı: {}", clean_name));
                                            let ack = json!({"type":"file.ack","payload":{"transfer_id":tid,"status":"completed","name":clean_name}});
                                            let _ = out_tx.send(Message::Text(ack.to_string().into())).await;
                                            emit();
                                        }
                                        Err(e) => {
                                            update_transfer_progress(&state, tid, 0, Some("error"), None, Some(e.clone()));
                                            let ack = json!({"type":"file.ack","payload":{"transfer_id":tid,"status":"error","message":e}});
                                            let _ = out_tx.send(Message::Text(ack.to_string().into())).await;
                                            emit();
                                        }
                                    }
                                }
                                "file.cancel" => {
                                    let tid = payload["transfer_id"].as_str().unwrap_or("");
                                    incoming_files.lock().unwrap().cancel(tid);
                                    update_transfer_progress(&state, tid, 0, Some("canceled"), None, Some("İptal edildi".into()));
                                    emit();
                                }
                                "file.ack" => {
                                    let tid = payload["transfer_id"].as_str().unwrap_or("");
                                    let st = payload["status"].as_str().unwrap_or("completed");
                                    let msg = payload["message"].as_str().map(String::from);
                                    let done_bytes = state.lock().unwrap().transfers.iter().find(|t| t.id == tid).map(|t| t.size_bytes).unwrap_or(0);
                                    update_transfer_progress(&state, tid, done_bytes, Some(st), None, msg);
                                    emit();
                                }
                                _ => {}
                            }
                        }
                    }
                }

                *active_tx.lock().unwrap() = None;
                stream_active.store(false, Ordering::Relaxed);
                if let Some(h) = stream_task.take() {
                    h.abort();
                }
                writer_task.abort();
                if force_reconnect.load(Ordering::Relaxed) {
                    backoff_sec = 1;
                    continue;
                }
            }
            Ok(Err(err)) => {
                let msg = format!("Sunucu bağlantısı başarısız: {}", err);
                state.lock().unwrap().error = msg.chars().take(84).collect();
                push_event(&state, "error", msg);
            }
            Err(_) => {
                let msg = "Bağlantı zaman aşımına uğradı (12sn)";
                state.lock().unwrap().error = msg.into();
                push_event(&state, "error", msg);
            }
        }

        {
            let mut s = state.lock().unwrap();
            s.connection = "reconnecting".into();
            s.streaming = false;
        }
        emit();

        tokio::select! {
            _ = tokio::time::sleep(Duration::from_secs(backoff_sec)) => {}
            _ = reconnect_notify.notified() => {
                backoff_sec = 1;
            }
        }
        backoff_sec = (backoff_sec * 2).min(15);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_live_tls_handshake_with_deck_nyxvion_com() {
        let (mut ws, _) = tokio::time::timeout(
            Duration::from_secs(10),
            tokio_tungstenite::connect_async("wss://deck.nyxvion.com/ws/agent?mode=room"),
        )
        .await
        .expect("connect timeout")
        .expect("native-tls websocket connect failed");

        let reg = json!({
            "type": "agent.register",
            "payload": {
                "machine_id": "pc_rusttest123456",
                "machine_secret": "rusttestsecret1234567890abcdef",
                "hostname": "RUST-TEST",
                "platform": "Windows 11",
                "agent_version": "2.1.0",
                "monitors": [{ "index": 1, "width": 1920, "height": 1080, "left": 0, "top": 0, "label": "Ekran 1 (1920x1080)" }]
            }
        });
        ws.send(Message::Text(reg.to_string().into())).await.expect("send register");

        let first = tokio::time::timeout(Duration::from_secs(6), ws.next())
            .await
            .expect("recv timeout")
            .expect("stream ended")
            .expect("ws frame err");

        let Message::Text(txt) = first else {
            panic!("expected text frame");
        };
        let parsed: Value = serde_json::from_str(&txt).expect("valid json");
        assert_eq!(parsed["type"].as_str(), Some("agent.pairing"));
        let pin = parsed["payload"]["pin"].as_str().unwrap_or("");
        assert_eq!(pin.len(), 6, "expected 6-digit PIN, got: {}", txt);
        let pair_url = parsed["payload"]["pair_url"].as_str().unwrap_or("");
        assert!(pair_url.contains("?pair="), "expected pair_url, got: {}", pair_url);
    }
}
