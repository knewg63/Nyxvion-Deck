use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::ffi::OsStr;
use std::os::windows::ffi::OsStrExt;
use std::os::windows::process::CommandExt;
use std::process::Command;
use std::sync::Mutex;
use tokio_tungstenite::tungstenite::Message;
use windows::core::{PCWSTR, PWSTR};
use windows::Win32::Foundation::{BOOL, HWND};
use windows::Win32::Graphics::Dwm::{
    DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE,
    DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND,
};
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{
    eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator, PlaySoundW, SND_ASYNC,
    SND_FILENAME,
};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED};
use windows::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData};
use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
use windows::Win32::System::Power::SetSuspendState;
use windows::Win32::System::Registry::{
    RegCloseKey, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW, RegSetValueExW, HKEY,
    HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_SZ,
};
use windows::Win32::System::Shutdown::LockWorkStation;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, INPUT_MOUSE, KEYBDINPUT, KEYBD_EVENT_FLAGS,
    KEYEVENTF_KEYUP, KEYEVENTF_UNICODE, MOUSEEVENTF_ABSOLUTE, MOUSEEVENTF_HWHEEL,
    MOUSEEVENTF_LEFTDOWN, MOUSEEVENTF_LEFTUP, MOUSEEVENTF_MIDDLEDOWN, MOUSEEVENTF_MIDDLEUP,
    MOUSEEVENTF_MOVE, MOUSEEVENTF_RIGHTDOWN, MOUSEEVENTF_RIGHTUP, MOUSEEVENTF_VIRTUALDESK,
    MOUSEEVENTF_WHEEL, MOUSEINPUT, MOUSE_EVENT_FLAGS, VIRTUAL_KEY, VK_BACK, VK_CAPITAL, VK_CONTROL,
    VK_DELETE, VK_DOWN, VK_END, VK_ESCAPE, VK_F1, VK_F10, VK_F11, VK_F12, VK_F2, VK_F3, VK_F4,
    VK_F5, VK_F6, VK_F7, VK_F8, VK_F9, VK_HOME, VK_INSERT, VK_LCONTROL, VK_LEFT, VK_LMENU,
    VK_LSHIFT, VK_LWIN, VK_MEDIA_NEXT_TRACK, VK_MEDIA_PLAY_PAUSE, VK_MEDIA_PREV_TRACK,
    VK_MEDIA_STOP, VK_MENU, VK_NEXT, VK_PRIOR, VK_RCONTROL, VK_RETURN, VK_RIGHT, VK_RMENU,
    VK_RSHIFT, VK_SHIFT, VK_SNAPSHOT, VK_SPACE, VK_TAB, VK_UP, VK_VOLUME_DOWN, VK_VOLUME_MUTE,
    VK_VOLUME_UP,
};
use windows::Win32::UI::Controls::Dialogs::{
    GetOpenFileNameW, OFN_FILEMUSTEXIST, OFN_NOCHANGEDIR, OFN_PATHMUSTEXIST, OPENFILENAMEW,
};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::{
    GetSystemMetrics, SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN, SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN,
    SW_SHOWNORMAL,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const CF_UNICODETEXT: u32 = 13;

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
}

pub struct InputState {
    rem: Mutex<(f64, f64, f64, f64)>, // rem_x, rem_y, scroll_x, scroll_y
}

impl InputState {
    pub fn new() -> Self {
        Self {
            rem: Mutex::new((0.0, 0.0, 0.0, 0.0)),
        }
    }

    fn send_mouse(flags: MOUSE_EVENT_FLAGS, dx: i32, dy: i32, data: u32) {
        let input = INPUT {
            r#type: INPUT_MOUSE,
            Anonymous: INPUT_0 {
                mi: MOUSEINPUT {
                    dx,
                    dy,
                    mouseData: data,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        unsafe {
            SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
        }
    }

    pub fn move_relative(&self, dx: f64, dy: f64, sensitivity: f64, acceleration: bool) {
        let sens = sensitivity.clamp(0.1, 8.0);
        let mut sx = dx * sens;
        let mut sy = dy * sens;
        if acceleration {
            let mag = (dx * dx + dy * dy).sqrt();
            let accel = 1.0 + (mag * 0.035).min(1.85);
            sx *= accel;
            sy *= accel;
        }
        let (step_x, step_y) = {
            let mut g = self.rem.lock().unwrap();
            g.0 += sx;
            g.1 += sy;
            let ix = g.0.trunc() as i32;
            let iy = g.1.trunc() as i32;
            g.0 -= ix as f64;
            g.1 -= iy as f64;
            (ix, iy)
        };
        if step_x != 0 || step_y != 0 {
            Self::send_mouse(MOUSEEVENTF_MOVE, step_x, step_y, 0);
        }
    }

    pub fn move_absolute_on_monitor(&self, norm_x: f64, norm_y: f64, left: i32, top: i32, width: i32, height: i32) {
        let nx = norm_x.clamp(0.0, 1.0);
        let ny = norm_y.clamp(0.0, 1.0);
        let px = left as f64 + nx * (width.max(1) - 1) as f64;
        let py = top as f64 + ny * (height.max(1) - 1) as f64;

        unsafe {
            let vx = GetSystemMetrics(SM_XVIRTUALSCREEN) as f64;
            let vy = GetSystemMetrics(SM_YVIRTUALSCREEN) as f64;
            let vw = GetSystemMetrics(SM_CXVIRTUALSCREEN).max(1) as f64;
            let vh = GetSystemMetrics(SM_CYVIRTUALSCREEN).max(1) as f64;

            let abs_x = (((px - vx) * 65535.0) / (vw - 1.0).max(1.0)).round().clamp(0.0, 65535.0) as i32;
            let abs_y = (((py - vy) * 65535.0) / (vh - 1.0).max(1.0)).round().clamp(0.0, 65535.0) as i32;

            Self::send_mouse(
                MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK,
                abs_x,
                abs_y,
                0,
            );
        }
    }

    pub fn mouse_down(&self, button: &str) {
        let flag = match button.to_lowercase().as_str() {
            "right" => MOUSEEVENTF_RIGHTDOWN,
            "middle" => MOUSEEVENTF_MIDDLEDOWN,
            _ => MOUSEEVENTF_LEFTDOWN,
        };
        Self::send_mouse(flag, 0, 0, 0);
    }

    pub fn mouse_up(&self, button: &str) {
        let flag = match button.to_lowercase().as_str() {
            "right" => MOUSEEVENTF_RIGHTUP,
            "middle" => MOUSEEVENTF_MIDDLEUP,
            _ => MOUSEEVENTF_LEFTUP,
        };
        Self::send_mouse(flag, 0, 0, 0);
    }

    pub fn click(&self, button: &str, count: u32) {
        let n = count.clamp(1, 3);
        for _ in 0..n {
            self.mouse_down(button);
            self.mouse_up(button);
        }
    }

    pub fn scroll(&self, dx: f64, dy: f64) {
        let (sx, sy) = {
            let mut g = self.rem.lock().unwrap();
            g.2 += dx * 40.0;
            g.3 += dy * 40.0;
            let ix = g.2.trunc() as i32;
            let iy = g.3.trunc() as i32;
            g.2 -= ix as f64;
            g.3 -= iy as f64;
            (ix, iy)
        };
        if sy != 0 {
            Self::send_mouse(MOUSEEVENTF_WHEEL, 0, 0, sy as u32);
        }
        if sx != 0 {
            Self::send_mouse(MOUSEEVENTF_HWHEEL, 0, 0, sx as u32);
        }
    }

    fn send_vk(vk: VIRTUAL_KEY, keyup: bool) {
        let flags = if keyup { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) };
        let input = INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: vk,
                    wScan: 0,
                    dwFlags: flags,
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        };
        unsafe {
            SendInput(&[input], std::mem::size_of::<INPUT>() as i32);
        }
    }

    pub fn type_text(&self, text: &str) {
        for ch in text.encode_utf16() {
            let down = INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(0),
                        wScan: ch,
                        dwFlags: KEYEVENTF_UNICODE,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            };
            let up = INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VIRTUAL_KEY(0),
                        wScan: ch,
                        dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            };
            unsafe {
                SendInput(&[down, up], std::mem::size_of::<INPUT>() as i32);
            }
        }
    }

    fn resolve_vk(name: &str) -> Option<VIRTUAL_KEY> {
        match name.trim().to_lowercase().as_str() {
            "enter" | "return" => Some(VK_RETURN),
            "backspace" => Some(VK_BACK),
            "tab" => Some(VK_TAB),
            "esc" | "escape" => Some(VK_ESCAPE),
            "space" | " " => Some(VK_SPACE),
            "up" | "arrowup" => Some(VK_UP),
            "down" | "arrowdown" => Some(VK_DOWN),
            "left" | "arrowleft" => Some(VK_LEFT),
            "right" | "arrowright" => Some(VK_RIGHT),
            "home" => Some(VK_HOME),
            "end" => Some(VK_END),
            "pageup" | "page_up" => Some(VK_PRIOR),
            "pagedown" | "page_down" => Some(VK_NEXT),
            "delete" | "del" => Some(VK_DELETE),
            "insert" => Some(VK_INSERT),
            "caps_lock" => Some(VK_CAPITAL),
            "print_screen" | "printscreen" => Some(VK_SNAPSHOT),
            "ctrl" | "control" => Some(VK_CONTROL),
            "ctrl_l" => Some(VK_LCONTROL),
            "ctrl_r" => Some(VK_RCONTROL),
            "alt" => Some(VK_MENU),
            "alt_l" => Some(VK_LMENU),
            "alt_r" => Some(VK_RMENU),
            "shift" => Some(VK_SHIFT),
            "shift_l" => Some(VK_LSHIFT),
            "shift_r" => Some(VK_RSHIFT),
            "win" | "cmd" | "super" | "meta" => Some(VK_LWIN),
            "f1" => Some(VK_F1),
            "f2" => Some(VK_F2),
            "f3" => Some(VK_F3),
            "f4" => Some(VK_F4),
            "f5" => Some(VK_F5),
            "f6" => Some(VK_F6),
            "f7" => Some(VK_F7),
            "f8" => Some(VK_F8),
            "f9" => Some(VK_F9),
            "f10" => Some(VK_F10),
            "f11" => Some(VK_F11),
            "f12" => Some(VK_F12),
            "play_pause" | "playpause" | "play" | "pause" => Some(VK_MEDIA_PLAY_PAUSE),
            "next" | "nexttrack" => Some(VK_MEDIA_NEXT_TRACK),
            "prev" | "previous" | "prevtrack" => Some(VK_MEDIA_PREV_TRACK),
            "stop" => Some(VK_MEDIA_STOP),
            "volumeup" => Some(VK_VOLUME_UP),
            "volumedown" => Some(VK_VOLUME_DOWN),
            "volumemute" => Some(VK_VOLUME_MUTE),
            s if s.len() == 1 => {
                let b = s.as_bytes()[0];
                if b.is_ascii_alphanumeric() {
                    Some(VIRTUAL_KEY(b.to_ascii_uppercase() as u16))
                } else {
                    None
                }
            }
            _ => None,
        }
    }

    pub fn tap_key(&self, key: &str) {
        if let Some(vk) = Self::resolve_vk(key) {
            Self::send_vk(vk, false);
            Self::send_vk(vk, true);
        } else if key.chars().count() == 1 {
            self.type_text(key);
        }
    }

    pub fn hotkey(&self, keys: &[String]) {
        let vks: Vec<VIRTUAL_KEY> = keys.iter().filter_map(|k| Self::resolve_vk(k)).collect();
        if vks.is_empty() {
            return;
        }
        for &vk in &vks {
            Self::send_vk(vk, false);
        }
        for &vk in vks.iter().rev() {
            Self::send_vk(vk, true);
        }
    }
}

// ----------------------------------------------------------------------
// Native Windows Core Audio (IAudioEndpointVolume)
// ----------------------------------------------------------------------
fn with_endpoint_volume<F, R>(f: F) -> Option<R>
where
    F: FnOnce(&IAudioEndpointVolume) -> windows::core::Result<R>,
{
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let res = (|| -> windows::core::Result<R> {
            let enumerator: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let device = enumerator.GetDefaultAudioEndpoint(eRender, eMultimedia)?;
            let endpoint: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None)?;
            f(&endpoint)
        })();
        CoUninitialize();
        res.ok()
    }
}

pub fn get_audio_state() -> Value {
    if let Some((vol, muted)) = with_endpoint_volume(|ep| unsafe {
        let v = (ep.GetMasterVolumeLevelScalar()? * 100.0).round().clamp(0.0, 100.0) as i32;
        let m = ep.GetMute()?.as_bool();
        Ok((v, m))
    }) {
        json!({ "volume": vol, "muted": muted, "supported": true })
    } else {
        json!({ "volume": 50, "muted": false, "supported": false })
    }
}

pub fn set_volume(level: i32) -> Value {
    let clamped = level.clamp(0, 100);
    if let Some(muted) = with_endpoint_volume(|ep| unsafe {
        ep.SetMasterVolumeLevelScalar((clamped as f32) / 100.0, std::ptr::null())?;
        Ok(ep.GetMute()?.as_bool())
    }) {
        json!({ "volume": clamped, "muted": muted, "supported": true })
    } else {
        json!({ "volume": clamped, "muted": false, "supported": false })
    }
}

pub fn step_volume(delta: i32) -> Value {
    let cur = get_audio_state()["volume"].as_i64().unwrap_or(50) as i32;
    set_volume(cur + delta)
}

pub fn set_mute(target: Option<bool>) -> Value {
    if let Some((vol, muted)) = with_endpoint_volume(|ep| unsafe {
        let next = match target {
            Some(v) => v,
            None => !ep.GetMute()?.as_bool(),
        };
        ep.SetMute(BOOL(if next { 1 } else { 0 }), std::ptr::null())?;
        let v = (ep.GetMasterVolumeLevelScalar()? * 100.0).round().clamp(0.0, 100.0) as i32;
        Ok((v, next))
    }) {
        json!({ "volume": vol, "muted": muted, "supported": true })
    } else {
        get_audio_state()
    }
}

// ----------------------------------------------------------------------
// Power Management & Shell Actions
// ----------------------------------------------------------------------
pub fn execute_power(action: &str, confirmed: bool, delay_seconds: i64) -> Value {
    if !confirmed && action != "abort" {
        return json!({ "action": action, "executed": false, "message": "Onay gerekli" });
    }
    let delay = delay_seconds.clamp(0, 60).to_string();
    match action {
        "lock" => unsafe {
            let ok = LockWorkStation().is_ok();
            json!({ "action": "lock", "executed": ok, "message": "Ekran kilitlendi" })
        },
        "sleep" => unsafe {
            let _ = SetSuspendState(false, true, false);
            json!({ "action": "sleep", "executed": true, "message": "Uyku moduna geçiliyor" })
        },
        "shutdown" => {
            let _ = Command::new("shutdown")
                .args(["/s", "/t", &delay])
                .creation_flags(CREATE_NO_WINDOW)
                .status();
            json!({ "action": "shutdown", "executed": true, "message": format!("{}sn içinde kapatılacak", delay) })
        }
        "restart" => {
            let _ = Command::new("shutdown")
                .args(["/r", "/t", &delay])
                .creation_flags(CREATE_NO_WINDOW)
                .status();
            json!({ "action": "restart", "executed": true, "message": format!("{}sn içinde yeniden başlatılacak", delay) })
        }
        "abort" => {
            let _ = Command::new("shutdown")
                .arg("/a")
                .creation_flags(CREATE_NO_WINDOW)
                .status();
            json!({ "action": "abort", "executed": true, "message": "Zamanlayıcı iptal edildi" })
        }
        _ => json!({ "action": action, "executed": false, "message": "Bilinmeyen güç komutu" }),
    }
}

pub fn shell_open(target: &str) {
    let op = to_wide("open");
    let file = to_wide(target);
    unsafe {
        ShellExecuteW(
            HWND::default(),
            PCWSTR(op.as_ptr()),
            PCWSTR(file.as_ptr()),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
    }
}

pub fn play_sound_file(path: &str) {
    if path.to_lowercase().ends_with(".wav") {
        let wide = to_wide(path);
        unsafe {
            let _ = PlaySoundW(PCWSTR(wide.as_ptr()), None, SND_FILENAME | SND_ASYNC);
        }
    } else {
        shell_open(path);
    }
}

pub async fn switch_obs_scene(obs_url: &str, password: &str, scene_name: &str) {
    let url = if obs_url.trim().is_empty() {
        "ws://127.0.0.1:4455"
    } else {
        obs_url.trim()
    };
    let Ok((mut ws, _)) = tokio_tungstenite::connect_async(url).await else {
        return;
    };
    let Some(Ok(Message::Text(hello_txt))) = ws.next().await else {
        return;
    };
    let Ok(hello) = serde_json::from_str::<Value>(&hello_txt) else {
        return;
    };

    let mut identify_d = json!({ "rpcVersion": 1 });
    if let Some(auth) = hello.pointer("/d/authentication") {
        if !password.is_empty() {
            let salt = auth["salt"].as_str().unwrap_or("");
            let challenge = auth["challenge"].as_str().unwrap_or("");
            let mut h1 = Sha256::new();
            h1.update(format!("{}{}", password, salt).as_bytes());
            let secret = base64::engine::general_purpose::STANDARD.encode(h1.finalize());
            let mut h2 = Sha256::new();
            h2.update(format!("{}{}", secret, challenge).as_bytes());
            let auth_str = base64::engine::general_purpose::STANDARD.encode(h2.finalize());
            identify_d["authentication"] = Value::String(auth_str);
        }
    }

    let _ = ws.send(Message::Text(json!({ "op": 1, "d": identify_d }).to_string().into())).await;
    let _ = ws.next().await;
    let req = json!({
        "op": 6,
        "d": {
            "requestType": "SetCurrentProgramScene",
            "requestId": "nyx_obs",
            "requestData": { "sceneName": scene_name }
        }
    });
    let _ = ws.send(Message::Text(req.to_string().into())).await;
    let _ = ws.next().await;
}

// ----------------------------------------------------------------------
// Desktop Window Helpers: Dark Titlebar, Clipboard, Auto-Start
// ----------------------------------------------------------------------
pub fn enable_dark_titlebar(hwnd_raw: isize) {
    let hwnd = HWND(hwnd_raw as *mut _);
    let dark: BOOL = BOOL(1);
    let corner = DWMWCP_ROUND;
    let border_color: u32 = 0x0026_2020; // subtle dark graphite border (COLORREF 0x00BBGGRR)
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_USE_IMMERSIVE_DARK_MODE,
            &dark as *const _ as *const _,
            std::mem::size_of::<BOOL>() as u32,
        );
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE,
            &corner as *const _ as *const _,
            std::mem::size_of_val(&corner) as u32,
        );
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR,
            &border_color as *const _ as *const _,
            std::mem::size_of::<u32>() as u32,
        );
    }
}

pub fn copy_to_clipboard(text: &str) {
    let wide = to_wide(text);
    let byte_len = wide.len() * std::mem::size_of::<u16>();
    unsafe {
        if OpenClipboard(HWND::default()).is_ok() {
            let _ = EmptyClipboard();
            if let Ok(hmem) = GlobalAlloc(GMEM_MOVEABLE, byte_len) {
                let ptr = GlobalLock(hmem) as *mut u16;
                if !ptr.is_null() {
                    std::ptr::copy_nonoverlapping(wide.as_ptr(), ptr, wide.len());
                    let _ = GlobalUnlock(hmem);
                    let _ = SetClipboardData(CF_UNICODETEXT, windows::Win32::Foundation::HANDLE(hmem.0));
                }
            }
            let _ = CloseClipboard();
        }
    }
}

const RUN_SUBKEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
const RUN_VALUE_NAME: &str = "NyxvionDecks";

pub fn is_autostart_enabled() -> bool {
    let subkey = to_wide(RUN_SUBKEY);
    let val_name = to_wide(RUN_VALUE_NAME);
    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(subkey.as_ptr()), 0, KEY_READ, &mut hkey).is_err() {
            return false;
        }
        let exists = RegQueryValueExW(hkey, PCWSTR(val_name.as_ptr()), None, None, None, None).is_ok();
        let _ = RegCloseKey(hkey);
        exists
    }
}

pub fn set_autostart(enabled: bool) -> bool {
    let subkey = to_wide(RUN_SUBKEY);
    let val_name = to_wide(RUN_VALUE_NAME);
    unsafe {
        let mut hkey = HKEY::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(subkey.as_ptr()), 0, KEY_WRITE, &mut hkey).is_err() {
            return false;
        }
        let ok = if enabled {
            if let Ok(exe) = std::env::current_exe() {
                let cmd = format!("\"{}\"", exe.display());
                let wide = to_wide(&cmd);
                let bytes = std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2);
                RegSetValueExW(hkey, PCWSTR(val_name.as_ptr()), 0, REG_SZ, Some(bytes)).is_ok()
            } else {
                false
            }
        } else {
            RegDeleteValueW(hkey, PCWSTR(val_name.as_ptr())).is_ok()
        };
        let _ = RegCloseKey(hkey);
        ok
    }
}

pub fn default_downloads_dir() -> std::path::PathBuf {
    let base = std::env::var_os("USERPROFILE")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::path::PathBuf::from("."));
    base.join("Downloads").join("NyxvionDecks")
}

pub fn pick_open_file(owner_hwnd: isize) -> Option<String> {
    let mut buf = vec![0u16; 4096];
    let filter: Vec<u16> = OsStr::new("Tum Dosyalar (*.*)\0*.*\0")
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let title = to_wide("Nyxvion Decks - Gonderilecek Dosyayi Sec");
    let mut ofn = OPENFILENAMEW {
        lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: HWND(owner_hwnd as *mut _),
        lpstrFilter: PCWSTR(filter.as_ptr()),
        nFilterIndex: 1,
        lpstrFile: PWSTR(buf.as_mut_ptr()),
        nMaxFile: buf.len() as u32,
        lpstrTitle: PCWSTR(title.as_ptr()),
        Flags: OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR,
        ..Default::default()
    };
    let ok = unsafe { GetOpenFileNameW(&mut ofn).as_bool() };
    if !ok {
        return None;
    }
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let path = String::from_utf16_lossy(&buf[..end]).trim().to_string();
    if path.is_empty() {
        None
    } else {
        Some(path)
    }
}
