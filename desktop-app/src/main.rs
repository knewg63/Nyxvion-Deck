#![windows_subsystem = "windows"]

mod deck_store;
mod file_transfer;
mod identity;
mod relay;
mod screen;
mod win_control;

use deck_store::DeckButton;

use base64::Engine;
use identity::{app_data_dir, load_or_create_identity};
use relay::{run_relay_loop, RelayUiCmd, UiState};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tao::dpi::LogicalSize;
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::platform::windows::{WindowBuilderExtWindows, WindowExtWindows};
use tao::window::{Icon as WindowIcon, ResizeDirection, WindowBuilder};
use tokio::sync::mpsc;
use tray_icon::menu::{Menu, MenuEvent, MenuItem};
use tray_icon::{Icon as TrayIconImg, TrayIconBuilder, TrayIconEvent};
use win_control::{copy_to_clipboard, enable_dark_titlebar, pick_open_file};
use wry::{WebContext, WebViewBuilder};

const LOGO_PNG: &[u8] = include_bytes!("../logo.png");
const UI_HTML_TEMPLATE: &str = include_str!("ui.html");

enum UserEvent {
    StateChanged(UiState),
    TrayShow,
    TrayRefreshPin,
    TrayQuit,
    WinDrag,
    WinMin,
    WinToggleMax,
    WinClose,
    WinResize(ResizeDirection),
}

fn load_rgba_icon() -> Option<(Vec<u8>, u32, u32)> {
    let img = image::load_from_memory(LOGO_PNG).ok()?.into_rgba8();
    let (w, h) = img.dimensions();
    Some((img.into_raw(), w, h))
}

fn main() {
    let identity = load_or_create_identity();
    let minimize_flag = Arc::new(AtomicBool::new(identity.minimize_to_tray));

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();

    let mut win_builder = WindowBuilder::new()
        .with_title("Nyxvion Decks")
        .with_inner_size(LogicalSize::new(1280.0, 800.0))
        .with_min_inner_size(LogicalSize::new(1040.0, 680.0))
        .with_decorations(false)
        .with_undecorated_shadow(true)
        .with_resizable(true);

    let rgba_icon = load_rgba_icon();
    if let Some((ref bytes, w, h)) = rgba_icon {
        if let Ok(icon) = WindowIcon::from_rgba(bytes.clone(), w, h) {
            win_builder = win_builder.with_window_icon(Some(icon));
        }
    }

    let window = win_builder
        .build(&event_loop)
        .expect("Failed to create desktop window");

    enable_dark_titlebar(window.hwnd());

    // System Tray setup
    let tray_menu = Menu::new();
    let item_show = MenuItem::new("Nyxvion Decks'i Aç", true, None);
    let item_pin = MenuItem::new("QR / PIN Yenile", true, None);
    let item_quit = MenuItem::new("Çıkış", true, None);
    let _ = tray_menu.append(&item_show);
    let _ = tray_menu.append(&item_pin);
    let _ = tray_menu.append(&item_quit);

    let _tray_icon = rgba_icon
        .as_ref()
        .and_then(|(bytes, w, h)| TrayIconImg::from_rgba(bytes.clone(), *w, *h).ok())
        .and_then(|icon| {
            TrayIconBuilder::new()
                .with_menu(Box::new(tray_menu))
                .with_tooltip("Nyxvion Decks")
                .with_icon(icon)
                .build()
                .ok()
        });

    let id_show = item_show.id().clone();
    let id_pin = item_pin.id().clone();
    let id_quit = item_quit.id().clone();

    let menu_proxy = proxy.clone();
    MenuEvent::set_event_handler(Some(move |ev: MenuEvent| {
        if ev.id == id_show {
            let _ = menu_proxy.send_event(UserEvent::TrayShow);
        } else if ev.id == id_pin {
            let _ = menu_proxy.send_event(UserEvent::TrayRefreshPin);
        } else if ev.id == id_quit {
            let _ = menu_proxy.send_event(UserEvent::TrayQuit);
        }
    }));

    let tray_click_proxy = proxy.clone();
    TrayIconEvent::set_event_handler(Some(move |ev: TrayIconEvent| {
        if matches!(ev, TrayIconEvent::DoubleClick { .. } | TrayIconEvent::Click { .. }) {
            let _ = tray_click_proxy.send_event(UserEvent::TrayShow);
        }
    }));

    let (ui_cmd_tx, ui_cmd_rx) = mpsc::unbounded_channel::<RelayUiCmd>();
    let latest_state: Arc<Mutex<Option<UiState>>> = Arc::new(Mutex::new(None));

    let logo_b64 = base64::engine::general_purpose::STANDARD.encode(LOGO_PNG);
    let rendered_html = UI_HTML_TEMPLATE.replace(
        "__LOGO_DATA_URI__",
        &format!("data:image/png;base64,{}", logo_b64),
    );

    let ipc_tx = ui_cmd_tx.clone();
    let ipc_proxy = proxy.clone();
    let ipc_latest = latest_state.clone();
    let owner_hwnd = window.hwnd();
    let picker_busy = Arc::new(AtomicBool::new(false));

    let mut web_context = WebContext::new(Some(app_data_dir().join("WebView2")));
    let webview = WebViewBuilder::with_web_context(&mut web_context)
        .with_html(&rendered_html)
        .with_background_color((9, 9, 11, 255))
        .with_ipc_handler(move |req| {
            let body = req.body();
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(body) {
                match v["cmd"].as_str().unwrap_or("") {
                    "refresh_pin" => {
                        let _ = ipc_tx.send(RelayUiCmd::RefreshPin);
                    }
                    "reconnect" => {
                        let _ = ipc_tx.send(RelayUiCmd::Reconnect);
                    }
                    "copy" => {
                        if let Some(t) = v["text"].as_str() {
                            copy_to_clipboard(t);
                        }
                    }
                    "autostart" => {
                        let _ = ipc_tx.send(RelayUiCmd::SetAutostart(
                            v["enabled"].as_bool().unwrap_or(false),
                        ));
                    }
                    "minimize_to_tray" => {
                        let _ = ipc_tx.send(RelayUiCmd::SetMinimizeToTray(
                            v["enabled"].as_bool().unwrap_or(true),
                        ));
                    }
                    "set_relay_url" => {
                        if let Some(url) = v["url"].as_str() {
                            let _ = ipc_tx.send(RelayUiCmd::SetRelayUrl(url.to_string()));
                        }
                    }
                    "reset_identity" => {
                        let _ = ipc_tx.send(RelayUiCmd::ResetIdentity);
                    }
                    "set_volume" => {
                        if let Some(lvl) = v["level"].as_i64() {
                            let _ = ipc_tx.send(RelayUiCmd::SetVolume(lvl as i32));
                        }
                    }
                    "mute" => {
                        let _ = ipc_tx.send(RelayUiCmd::ToggleMute);
                    }
                    "media" => {
                        if let Some(act) = v["action"].as_str() {
                            let _ = ipc_tx.send(RelayUiCmd::MediaAction(act.to_string()));
                        }
                    }
                    "stream_preset" => {
                        let _ = ipc_tx.send(RelayUiCmd::SetStreamPreset {
                            monitor: v["monitor"].as_u64().map(|x| x as usize),
                            fps: v["fps"].as_u64().map(|x| x as u32),
                            quality: v["quality"].as_u64().map(|x| x as u8),
                            max_width: v["max_width"].as_u64().map(|x| x as u32),
                        });
                    }
                    "refresh_monitors" => {
                        let _ = ipc_tx.send(RelayUiCmd::RefreshMonitors);
                    }
                    "clear_logs" => {
                        let _ = ipc_tx.send(RelayUiCmd::ClearLogs);
                    }
                    "deck_upsert" => {
                        if let Ok(button) = serde_json::from_value::<DeckButton>(v["button"].clone()) {
                            let profile_id = v["profile_id"].as_str().unwrap_or("").to_string();
                            let _ = ipc_tx.send(RelayUiCmd::DeckUpsertButton { profile_id, button });
                        }
                    }
                    "deck_delete_slot" => {
                        let profile_id = v["profile_id"].as_str().unwrap_or("").to_string();
                        if let Some(slot) = v["slot"].as_u64() {
                            let _ = ipc_tx.send(RelayUiCmd::DeckDeleteSlot {
                                profile_id,
                                slot: slot as usize,
                            });
                        }
                    }
                    "deck_move_slot" => {
                        let profile_id = v["profile_id"].as_str().unwrap_or("").to_string();
                        if let (Some(from_slot), Some(to_slot)) =
                            (v["from_slot"].as_u64(), v["to_slot"].as_u64())
                        {
                            let _ = ipc_tx.send(RelayUiCmd::DeckMoveSlot {
                                profile_id,
                                from_slot: from_slot as usize,
                                to_slot: to_slot as usize,
                            });
                        }
                    }
                    "deck_resize" => {
                        if let (Some(rows), Some(cols)) = (v["rows"].as_u64(), v["cols"].as_u64()) {
                            let _ = ipc_tx.send(RelayUiCmd::DeckResize {
                                rows: rows as usize,
                                cols: cols as usize,
                            });
                        }
                    }
                    "deck_create_profile" => {
                        let name = v["name"].as_str().unwrap_or("Yeni Profil").to_string();
                        let rows = v["rows"].as_u64().unwrap_or(3) as usize;
                        let cols = v["cols"].as_u64().unwrap_or(5) as usize;
                        let _ = ipc_tx.send(RelayUiCmd::DeckCreateProfile { name, rows, cols });
                    }
                    "deck_delete_profile" => {
                        let profile_id = v["profile_id"].as_str().unwrap_or("").to_string();
                        let _ = ipc_tx.send(RelayUiCmd::DeckDeleteProfile { profile_id });
                    }
                    "deck_activate_profile" => {
                        let profile_id = v["profile_id"].as_str().unwrap_or("").to_string();
                        let _ = ipc_tx.send(RelayUiCmd::DeckActivateProfile { profile_id });
                    }
                    "deck_test_slot" => {
                        if let Some(slot) = v["slot"].as_u64() {
                            let _ = ipc_tx.send(RelayUiCmd::DeckTestSlot {
                                slot: slot as usize,
                            });
                        }
                    }
                    "ready" => {
                        if let Some(st) = ipc_latest.lock().unwrap().clone() {
                            let _ = ipc_proxy.send_event(UserEvent::StateChanged(st));
                        }
                    }
                    "pick_send_file" => {
                        if !picker_busy.swap(true, Ordering::SeqCst) {
                            let tx = ipc_tx.clone();
                            let busy = picker_busy.clone();
                            let hwnd = owner_hwnd;
                            std::thread::spawn(move || {
                                if let Some(path) = pick_open_file(hwnd) {
                                    let _ = tx.send(RelayUiCmd::SendFilePath(path));
                                }
                                busy.store(false, Ordering::SeqCst);
                            });
                        }
                    }
                    "send_file_bytes" => {
                        if let (Some(name), Some(data_b64)) =
                            (v["name"].as_str(), v["data_b64"].as_str())
                        {
                            let _ = ipc_tx.send(RelayUiCmd::SendFileBytes {
                                name: name.to_string(),
                                data_b64: data_b64.to_string(),
                            });
                        }
                    }
                    "open_receive_folder" => {
                        let _ = ipc_tx.send(RelayUiCmd::OpenReceiveFolder);
                    }
                    "open_transfer_file" => {
                        if let Some(path) = v["path"].as_str() {
                            let _ = ipc_tx.send(RelayUiCmd::OpenTransferFile(path.to_string()));
                        }
                    }
                    "clear_transfers" => {
                        let _ = ipc_tx.send(RelayUiCmd::ClearTransfers);
                    }
                    "win_drag" => {
                        let _ = ipc_proxy.send_event(UserEvent::WinDrag);
                    }
                    "win_min" => {
                        let _ = ipc_proxy.send_event(UserEvent::WinMin);
                    }
                    "win_max" => {
                        let _ = ipc_proxy.send_event(UserEvent::WinToggleMax);
                    }
                    "win_close" => {
                        let _ = ipc_proxy.send_event(UserEvent::WinClose);
                    }
                    "win_resize" => {
                        let dir = match v["dir"].as_str().unwrap_or("") {
                            "n" => Some(ResizeDirection::North),
                            "s" => Some(ResizeDirection::South),
                            "e" => Some(ResizeDirection::East),
                            "w" => Some(ResizeDirection::West),
                            "ne" => Some(ResizeDirection::NorthEast),
                            "nw" => Some(ResizeDirection::NorthWest),
                            "se" => Some(ResizeDirection::SouthEast),
                            "sw" => Some(ResizeDirection::SouthWest),
                            _ => None,
                        };
                        if let Some(d) = dir {
                            let _ = ipc_proxy.send_event(UserEvent::WinResize(d));
                        }
                    }
                    _ => {}
                }
            }
        })
        .build(&window)
        .expect("Failed to initialize Edge WebView2");

    // Start Tokio relay runtime on background thread
    let relay_latest = latest_state.clone();
    let relay_proxy = proxy.clone();
    let relay_min_flag = minimize_flag.clone();
    std::thread::spawn(move || {
        let rt = tokio::runtime::Builder::new_multi_thread()
            .enable_all()
            .build()
            .expect("Failed to start Tokio runtime");
        rt.block_on(async move {
            let on_state = Arc::new(move |st: UiState| {
                *relay_latest.lock().unwrap() = Some(st.clone());
                let _ = relay_proxy.send_event(UserEvent::StateChanged(st));
            });
            run_relay_loop(identity, ui_cmd_rx, relay_min_flag, on_state).await;
        });
    });

    let event_tx = ui_cmd_tx.clone();
    let close_min_flag = minimize_flag.clone();
    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        match event {
            Event::UserEvent(UserEvent::StateChanged(st)) => {
                if let Ok(json_str) = serde_json::to_string(&st) {
                    let _ = webview.evaluate_script(&format!(
                        "window.applyState && window.applyState({});",
                        json_str
                    ));
                }
            }
            Event::UserEvent(UserEvent::TrayShow) => {
                window.set_visible(true);
                window.set_minimized(false);
                window.set_focus();
            }
            Event::UserEvent(UserEvent::TrayRefreshPin) => {
                let _ = event_tx.send(RelayUiCmd::RefreshPin);
            }
            Event::UserEvent(UserEvent::TrayQuit) => {
                *control_flow = ControlFlow::Exit;
            }
            Event::UserEvent(UserEvent::WinDrag) => {
                let _ = window.drag_window();
            }
            Event::UserEvent(UserEvent::WinMin) => {
                window.set_minimized(true);
            }
            Event::UserEvent(UserEvent::WinToggleMax) => {
                window.set_maximized(!window.is_maximized());
            }
            Event::UserEvent(UserEvent::WinClose) => {
                if close_min_flag.load(Ordering::Relaxed) {
                    window.set_visible(false);
                } else {
                    *control_flow = ControlFlow::Exit;
                }
            }
            Event::UserEvent(UserEvent::WinResize(dir)) => {
                let _ = window.drag_resize_window(dir);
            }
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                if close_min_flag.load(Ordering::Relaxed) {
                    window.set_visible(false);
                } else {
                    *control_flow = ControlFlow::Exit;
                }
            }
            _ => {}
        }
    });
}
