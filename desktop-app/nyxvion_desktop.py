#!/usr/bin/env python3
"""
Nyxvion Decks — Bağımsız Masaüstü Uygulaması (v1.2.0)
- Sıfır ayar (Zero-Config): Açıldığı anda kendine özel oda, QR kod ve 6 haneli PIN üretir.
- Her bilgisayarın kodu kendine özeldir; başka kullanıcılar ekranınızı göremez.
- Windows'ta donanım seviyesi Win32 user32.mouse_event ile ultra akıcı fare kontrolü.
- Sağ alt sistem tepsisi (system tray) + Windows ile otomatik başlatma desteği.
"""

import asyncio
import ctypes
import inspect
import io
import json
import os
import platform
import queue
import secrets
import socket
import struct
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path
import tkinter as tk

try:
    import websockets
except ImportError:
    websockets = None

try:
    import pyautogui
    pyautogui.FAILSAFE = False
    pyautogui.PAUSE = 0
except Exception:
    pyautogui = None

try:
    import mss
    from PIL import Image, ImageTk
except Exception:
    mss = None
    Image = None
    ImageTk = None

try:
    import qrcode
except Exception:
    qrcode = None

try:
    import psutil
except Exception:
    psutil = None

try:
    import pystray
except Exception:
    pystray = None

IS_WINDOWS = platform.system().lower() == "windows"
APP_NAME = "Nyxvion Decks"
APP_VERSION = "1.2.0"
DEFAULT_WS_URL = "wss://deck.nyxvion.com/ws/agent"
PORTAL_URL = "https://deck.nyxvion.com"

BG = "#09090b"
SURFACE = "#111113"
INSET = "#17171a"
BORDER = "#27272a"
TEXT = "#ececee"
MUTED = "#a1a1aa"
DIM = "#6c6c78"
GREEN = "#4ade80"
AMBER = "#fbbf24"
RED = "#f87171"

KEY_ALIASES = {
    "return": "enter",
    "escape": "esc",
    "control": "ctrl",
    "cmd": "win",
    "meta": "win",
    "arrowup": "up",
    "arrowdown": "down",
    "arrowleft": "left",
    "arrowright": "right",
    "pageup": "pageup",
    "pagedown": "pagedown",
    " ": "space",
}

ALLOWED_SPECIAL_KEYS = {
    "enter", "esc", "tab", "backspace", "delete", "space", "home", "end",
    "pageup", "pagedown", "up", "down", "left", "right", "insert", "printscreen",
    "ctrl", "alt", "shift", "win", "volumeup", "volumedown", "volumemute",
    "playpause", "nexttrack", "prevtrack", "stop",
    "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12",
}

# Win32 native mouse constants for sub-millisecond silky cursor control
MOUSEEVENTF_MOVE = 0x0001
MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
MOUSEEVENTF_RIGHTDOWN = 0x0008
MOUSEEVENTF_RIGHTUP = 0x0010
MOUSEEVENTF_MIDDLEDOWN = 0x0020
MOUSEEVENTF_MIDDLEUP = 0x0040
MOUSEEVENTF_WHEEL = 0x0800
_USER32 = ctypes.windll.user32 if IS_WINDOWS else None


def open_mss():
    if mss is None:
        return None
    factory = getattr(mss, "MSS", None) or getattr(mss, "mss", None)
    return factory() if factory else None


def resource_path(rel_name: str) -> Path:
    base = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    return base / rel_name


def get_app_data_dir() -> Path:
    if IS_WINDOWS:
        root = Path(os.environ.get("APPDATA") or Path.home())
    else:
        root = Path.home() / ".config"
    cfg_dir = root / "NyxvionDecks"
    cfg_dir.mkdir(parents=True, exist_ok=True)
    return cfg_dir


def load_or_create_config() -> dict:
    defaults = {
        "ws_url": DEFAULT_WS_URL,
        "machine_id": f"pc_{secrets.token_hex(8)}",
        "machine_secret": secrets.token_urlsafe(24),
        "minimize_to_tray": True,
    }
    local_cfg = (
        Path(sys.executable).resolve().parent / "config.json"
        if getattr(sys, "frozen", False)
        else Path(__file__).resolve().parent / "config.json"
    )
    user_cfg = get_app_data_dir() / "desktop_config.json"

    for candidate in (local_cfg, user_cfg):
        if candidate.exists():
            try:
                data = json.loads(candidate.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    if isinstance(data.get("ws_url"), str) and data["ws_url"].startswith(("wss://", "ws://")):
                        defaults["ws_url"] = data["ws_url"]
                    if isinstance(data.get("machine_id"), str) and len(data["machine_id"]) >= 8:
                        defaults["machine_id"] = data["machine_id"]
                    if isinstance(data.get("machine_secret"), str) and len(data["machine_secret"]) >= 16:
                        defaults["machine_secret"] = data["machine_secret"]
                    if "minimize_to_tray" in data:
                        defaults["minimize_to_tray"] = bool(data["minimize_to_tray"])
            except Exception:
                pass

    save_config(defaults)
    return defaults


def save_config(cfg: dict) -> None:
    try:
        (get_app_data_dir() / "desktop_config.json").write_text(
            json.dumps(cfg, indent=2), encoding="utf-8"
        )
    except Exception:
        pass


def get_windows_autostart() -> bool:
    if not IS_WINDOWS:
        return False
    try:
        import winreg
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            0,
            winreg.KEY_READ,
        ) as key:
            winreg.QueryValueEx(key, "NyxvionDecks")
            return True
    except Exception:
        return False


def set_windows_autostart(enabled: bool) -> bool:
    if not IS_WINDOWS:
        return False
    try:
        import winreg
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Run",
            0,
            winreg.KEY_SET_VALUE,
        ) as key:
            if enabled:
                exe = (
                    sys.executable
                    if getattr(sys, "frozen", False)
                    else f'"{sys.executable}" "{Path(__file__).resolve()}"'
                )
                winreg.SetValueEx(key, "NyxvionDecks", 0, winreg.REG_SZ, exe)
            else:
                try:
                    winreg.DeleteValue(key, "NyxvionDecks")
                except FileNotFoundError:
                    pass
        return True
    except Exception:
        return False


def normalize_key(raw: str) -> str:
    k = str(raw or "").strip().lower()
    k = KEY_ALIASES.get(k, k)
    if len(k) == 1 and k.isprintable():
        return k
    if k in ALLOWED_SPECIAL_KEYS:
        return k
    return ""


def list_real_monitors():
    sct_ctx = open_mss()
    if sct_ctx is None:
        if pyautogui is not None:
            w, h = pyautogui.size()
            return [{"index": 1, "width": w, "height": h, "left": 0, "top": 0, "label": f"Ekran 1 ({w}x{h})"}]
        return [{"index": 1, "width": 1920, "height": 1080, "left": 0, "top": 0, "label": "Ekran 1"}]

    monitors = []
    with sct_ctx as sct:
        for idx, mon in enumerate(sct.monitors[1:], start=1):
            monitors.append({
                "index": idx,
                "width": int(mon["width"]),
                "height": int(mon["height"]),
                "left": int(mon["left"]),
                "top": int(mon["top"]),
                "label": f"Ekran {idx} ({mon['width']}x{mon['height']})",
            })
    return monitors


def get_monitor_bounds(monitors, monitor_index: int):
    if not monitors:
        if pyautogui is not None:
            w, h = pyautogui.size()
            return {"left": 0, "top": 0, "width": w, "height": h}
        return {"left": 0, "top": 0, "width": 1920, "height": 1080}
    for m in monitors:
        if m["index"] == monitor_index:
            return m
    return monitors[0]


def map_normalized_point(monitors, monitor_index: int, nx: float, ny: float):
    b = get_monitor_bounds(monitors, monitor_index)
    cx = max(0.0, min(1.0, float(nx)))
    cy = max(0.0, min(1.0, float(ny)))
    return int(b["left"] + cx * b["width"]), int(b["top"] + cy * b["height"])


def native_move_rel(dx_int: int, dy_int: int):
    if _USER32 is not None:
        _USER32.mouse_event(MOUSEEVENTF_MOVE, int(dx_int), int(dy_int), 0, 0)
    elif pyautogui is not None:
        pyautogui.moveRel(int(dx_int), int(dy_int), _pause=False)


def native_move_abs(px: int, py: int):
    if _USER32 is not None:
        _USER32.SetCursorPos(int(px), int(py))
    elif pyautogui is not None:
        pyautogui.moveTo(int(px), int(py), _pause=False)


def native_mouse_down(btn: str):
    if _USER32 is not None:
        flag = MOUSEEVENTF_RIGHTDOWN if btn == "right" else MOUSEEVENTF_MIDDLEDOWN if btn == "middle" else MOUSEEVENTF_LEFTDOWN
        _USER32.mouse_event(flag, 0, 0, 0, 0)
    elif pyautogui is not None:
        pyautogui.mouseDown(button=btn, _pause=False)


def native_mouse_up(btn: str):
    if _USER32 is not None:
        flag = MOUSEEVENTF_RIGHTUP if btn == "right" else MOUSEEVENTF_MIDDLEUP if btn == "middle" else MOUSEEVENTF_LEFTUP
        _USER32.mouse_event(flag, 0, 0, 0, 0)
    elif pyautogui is not None:
        pyautogui.mouseUp(button=btn, _pause=False)


def native_click(btn: str, count: int = 1):
    for _ in range(max(1, min(3, count))):
        native_mouse_down(btn)
        native_mouse_up(btn)


def native_scroll(dy: float):
    if _USER32 is not None:
        delta = int(round(dy * 90))
        if delta != 0:
            _USER32.mouse_event(MOUSEEVENTF_WHEEL, 0, 0, delta, 0)
    elif pyautogui is not None:
        pyautogui.scroll(int(dy * 45), _pause=False)


def execute_safe_power(action: str, confirmed: bool, delay_seconds: int):
    if not confirmed and action != "abort":
        return "Onay olmadan güç komutu engellendi"
    system_name = platform.system().lower()
    delay = max(0, min(300, int(delay_seconds or 5)))

    try:
        if system_name == "windows":
            if action == "lock":
                subprocess.run(["rundll32.exe", "user32.dll,LockWorkStation"], shell=False, check=False)
                return "Windows oturumu kilitlendi"
            if action == "sleep":
                subprocess.run(["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0"], shell=False, check=False)
                return "Uyku modu başlatıldı"
            if action == "restart":
                subprocess.run(["shutdown", "/r", "/t", str(delay)], shell=False, check=False)
                return f"Yeniden başlatma ({delay} sn)"
            if action == "shutdown":
                subprocess.run(["shutdown", "/s", "/t", str(delay)], shell=False, check=False)
                return f"Kapatma ({delay} sn)"
            if action == "abort":
                subprocess.run(["shutdown", "/a"], shell=False, check=False)
                return "Bekleyen güç işlemi iptal edildi"
        elif system_name == "darwin":
            if action == "lock":
                subprocess.run(["pmset", "displaysleepnow"], shell=False, check=False)
                return "Ekran kilitlendi"
            if action == "sleep":
                subprocess.run(["pmset", "sleepnow"], shell=False, check=False)
                return "Uyku modu başlatıldı"
        else:
            if action == "lock":
                subprocess.run(["loginctl", "lock-session"], shell=False, check=False)
                return "Oturum kilitlendi"
            if action == "sleep":
                subprocess.run(["systemctl", "suspend"], shell=False, check=False)
                return "Uyku modu başlatıldı"
    except Exception as exc:
        return f"Güç komutu hatası: {exc}"
    return "Desteklenmeyen güç komutu"


def handle_control_command(msg: dict, state: dict, log_fn):
    cmd_type = str(msg.get("type") or "")
    payload = msg.get("payload") if isinstance(msg.get("payload"), dict) else {}

    if cmd_type == "screen.config":
        if "monitor" in payload:
            state["monitor"] = max(1, int(payload["monitor"]))
        if "fps" in payload:
            state["fps"] = max(5, min(60, int(payload["fps"])))
        if "quality" in payload:
            state["quality"] = max(25, min(92, int(payload["quality"])))
        if "max_width" in payload:
            state["max_width"] = max(480, min(1920, int(payload["max_width"])))
        return

    monitors = state["monitors"]
    active_mon = state["monitor"]

    if cmd_type == "mouse.move":
        dx = float(payload.get("dx") or 0)
        dy = float(payload.get("dy") or 0)
        sens = max(0.2, min(5.0, float(payload.get("sensitivity", 1.5))))
        accel = bool(payload.get("acceleration", True))
        speed = (dx * dx + dy * dy) ** 0.5
        # Smooth progressive acceleration curve with sub-pixel remainder tracking
        gain = sens * (1.0 + min((speed / 18.0) ** 1.25, 2.2) if accel else 1.0)
        fx = dx * gain + state["rem_x"]
        fy = dy * gain + state["rem_y"]
        ix = int(round(fx))
        iy = int(round(fy))
        state["rem_x"] = fx - ix
        state["rem_y"] = fy - iy
        if ix != 0 or iy != 0:
            native_move_rel(ix, iy)
        return

    if cmd_type == "mouse.move_abs":
        px, py = map_normalized_point(monitors, active_mon, payload.get("x", 0.5), payload.get("y", 0.5))
        native_move_abs(px, py)
        return

    if cmd_type == "mouse.click":
        btn = str(payload.get("button") or "left")
        if btn not in ("left", "right", "middle"):
            btn = "left"
        count = max(1, min(3, int(payload.get("count") or 1)))
        native_click(btn, count)
        return

    if cmd_type == "mouse.down":
        btn = str(payload.get("button") or "left")
        if btn in ("left", "right", "middle"):
            native_mouse_down(btn)
        return

    if cmd_type == "mouse.up":
        btn = str(payload.get("button") or "left")
        if btn in ("left", "right", "middle"):
            native_mouse_up(btn)
        return

    if cmd_type == "mouse.scroll":
        dy = float(payload.get("dy") or 0)
        if abs(dy) > 0.01:
            native_scroll(dy)
        return

    if cmd_type == "screen.touch_tap":
        px, py = map_normalized_point(monitors, active_mon, payload.get("x", 0.5), payload.get("y", 0.5))
        btn = str(payload.get("button") or "left")
        if btn not in ("left", "right", "middle"):
            btn = "left"
        count = max(1, min(2, int(payload.get("count") or 1)))
        native_move_abs(px, py)
        native_click(btn, count)
        return

    if cmd_type == "screen.touch_down":
        px, py = map_normalized_point(monitors, active_mon, payload.get("x", 0.5), payload.get("y", 0.5))
        btn = str(payload.get("button") or "left")
        if btn in ("left", "right", "middle"):
            native_move_abs(px, py)
            native_mouse_down(btn)
        return

    if cmd_type == "screen.touch_move":
        px, py = map_normalized_point(monitors, active_mon, payload.get("x", 0.5), payload.get("y", 0.5))
        native_move_abs(px, py)
        return

    if cmd_type == "screen.touch_up":
        btn = str(payload.get("button") or "left")
        if btn in ("left", "right", "middle"):
            native_mouse_up(btn)
        return

    if pyautogui is None:
        return

    if cmd_type == "keyboard.type":
        text = str(payload.get("text") or "")[:500]
        if text:
            pyautogui.write(text, interval=0.002)
    elif cmd_type == "keyboard.tap":
        key = normalize_key(payload.get("key") or "")
        if key:
            pyautogui.press(key, _pause=False)
    elif cmd_type == "keyboard.hotkey":
        raw_keys = payload.get("keys")
        if isinstance(raw_keys, list):
            keys = [normalize_key(k) for k in raw_keys[:6]]
            keys = [k for k in keys if k]
            if keys:
                pyautogui.hotkey(*keys, _pause=False)
    elif cmd_type == "media.action":
        mapping = {
            "play_pause": "playpause",
            "next": "nexttrack",
            "prev": "prevtrack",
            "stop": "stop",
        }
        act = str(payload.get("action") or "")
        if act in mapping:
            pyautogui.press(mapping[act], _pause=False)
    elif cmd_type == "media.mute":
        pyautogui.press("volumemute", _pause=False)
    elif cmd_type == "media.volume":
        if "delta" in payload:
            delta = int(payload.get("delta") or 0)
            key = "volumeup" if delta >= 0 else "volumedown"
            for _ in range(min(10, max(1, abs(delta) // 2))):
                pyautogui.press(key, _pause=False)
    elif cmd_type == "deck.execute":
        action = payload.get("action") if isinstance(payload.get("action"), dict) else {}
        act_type = str(action.get("type") or "")
        label = str(payload.get("label") or act_type)
        if act_type == "hotkey" and isinstance(action.get("keys"), list):
            keys = [normalize_key(k) for k in action["keys"][:6]]
            keys = [k for k in keys if k]
            if keys:
                pyautogui.hotkey(*keys, _pause=False)
                log_fn(f"Makro: {label}")
        elif act_type == "text":
            txt = str(action.get("text") or "")[:500]
            if txt:
                pyautogui.write(txt, interval=0.002)
                log_fn(f"Metin: {label}")
        elif act_type == "url":
            url = str(action.get("url") or "").strip()
            if url.startswith(("https://", "http://")):
                webbrowser.open(url)
                log_fn(f"Açıldı: {url}")
    elif cmd_type == "power.execute":
        res = execute_safe_power(
            str(payload.get("action") or ""),
            bool(payload.get("confirmed")),
            int(payload.get("delay_seconds") or 5),
        )
        log_fn(res)


def collect_telemetry(cpu_hist: list, mem_hist: list):
    if psutil is None:
        return None
    cpu_pct = round(float(psutil.cpu_percent(interval=None)), 1)
    vm = psutil.virtual_memory()
    mem_pct = round(float(vm.percent), 1)
    cpu_hist.append(cpu_pct)
    mem_hist.append(mem_pct)
    if len(cpu_hist) > 30:
        cpu_hist.pop(0)
    if len(mem_hist) > 30:
        mem_hist.pop(0)
    freq = psutil.cpu_freq()
    batt = psutil.sensors_battery() if hasattr(psutil, "sensors_battery") else None
    return {
        "ts": time.time(),
        "uptime_sec": int(time.time() - psutil.boot_time()),
        "cpu": {
            "percent": cpu_pct,
            "cores_logical": psutil.cpu_count(logical=True) or 1,
            "freq_mhz": int(freq.current) if freq else None,
            "history": list(cpu_hist),
        },
        "memory": {
            "percent": mem_pct,
            "used_gb": round(vm.used / (1024 ** 3), 2),
            "total_gb": round(vm.total / (1024 ** 3), 2),
            "history": list(mem_hist),
        },
        "gpu": None,
        "battery": (
            {"percent": round(float(batt.percent), 1), "plugged": bool(batt.power_plugged)}
            if batt is not None
            else None
        ),
    }


def capture_nx_frame(state: dict, frame_id: int):
    sct_ctx = open_mss()
    if sct_ctx is None or Image is None:
        return None
    with sct_ctx as sct:
        mons = sct.monitors[1:]
        if not mons:
            return None
        idx = max(1, min(len(mons), int(state["monitor"])))
        grab = sct.grab(mons[idx - 1])
        img = Image.frombytes("RGB", grab.size, grab.bgra, "raw", "BGRX")
        max_w = int(state["max_width"])
        if img.width > max_w:
            ratio = max_w / float(img.width)
            new_h = max(1, int(img.height * ratio))
            img = img.resize((max_w, new_h), Image.Resampling.BILINEAR)
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=int(state["quality"]), optimize=False)
        jpeg_bytes = buf.getvalue()
        header = struct.pack(">2sIHHH", b"NX", frame_id & 0xFFFFFFFF, img.width, img.height, 0)
        return header + jpeg_bytes


class RoomAgentWorker:
    def __init__(self, ui_queue: queue.Queue):
        self.ui_queue = ui_queue
        self._stop_flag = threading.Event()
        self._thread = None
        self._loop = None
        self._ws = None

    def _emit(self, event_type: str, payload):
        self.ui_queue.put((event_type, payload))

    def _log(self, msg: str):
        ts = time.strftime("%H:%M:%S")
        self._emit("log", f"{ts} · {msg}")

    def start(self, cfg: dict):
        self._stop_flag.clear()
        self._thread = threading.Thread(target=self._run_thread, args=(cfg,), daemon=True)
        self._thread.start()

    def request_new_pin(self):
        if self._loop and self._ws and self._loop.is_running():
            asyncio.run_coroutine_threadsafe(
                self._ws.send(json.dumps({"type": "agent.refresh_pin"})), self._loop
            )

    def stop(self):
        self._stop_flag.set()
        if self._loop and self._loop.is_running():
            self._loop.call_soon_threadsafe(self._loop.stop)

    def _run_thread(self, cfg: dict):
        if websockets is None:
            self._emit("status", ("error", "websockets paketi eksik"))
            return
        self._loop = asyncio.new_event_loop()
        asyncio.set_event_loop(self._loop)
        try:
            self._loop.run_until_complete(self._async_main(cfg))
        except RuntimeError:
            pass
        finally:
            try:
                self._loop.close()
            except Exception:
                pass
            self._loop = None
            self._ws = None

    async def _async_main(self, cfg: dict):
        ws_url = str(cfg.get("ws_url") or DEFAULT_WS_URL)
        sep = "&" if "?" in ws_url else "?"
        room_ws_url = f"{ws_url}{sep}mode=room"

        state = {
            "monitor": 1,
            "fps": 28,
            "quality": 65,
            "max_width": 1280,
            "monitors": list_real_monitors(),
            "streaming": False,
            "rem_x": 0.0,
            "rem_y": 0.0,
        }
        cpu_hist = []
        mem_hist = []

        backoff = 2
        while not self._stop_flag.is_set():
            try:
                self._emit("status", ("connecting", "Nyxvion bulutuna bağlanılıyor..."))
                async with websockets.connect(
                    room_ws_url,
                    max_size=8 * 1024 * 1024,
                    ping_interval=20,
                    ping_timeout=20,
                ) as ws:
                    self._ws = ws
                    backoff = 2
                    state["monitors"] = list_real_monitors()
                    host = socket.gethostname()
                    await ws.send(json.dumps({
                        "type": "agent.register",
                        "payload": {
                            "machine_id": cfg["machine_id"],
                            "machine_secret": cfg["machine_secret"],
                            "hostname": host,
                            "platform": f"{platform.system()} {platform.release()}",
                            "agent_version": APP_VERSION,
                            "monitors": state["monitors"],
                        },
                    }))
                    self._emit(
                        "status",
                        ("connected", f"Hazır · {host} ({len(state['monitors'])} ekran)"),
                    )
                    self._log(f"Özel PC odası açıldı: {host} ({len(state['monitors'])} ekran)")

                    stop_conn = asyncio.Event()

                    async def recv_loop():
                        try:
                            async for raw in ws:
                                if self._stop_flag.is_set():
                                    break
                                if isinstance(raw, str):
                                    msg = json.loads(raw)
                                    mtype = msg.get("type")
                                    payload = msg.get("payload") if isinstance(msg.get("payload"), dict) else {}
                                    if mtype == "agent.pairing":
                                        self._emit("pairing", payload)
                                    elif mtype == "agent.clients":
                                        self._emit("clients", payload)
                                    elif mtype == "agent.stream_demand":
                                        state["streaming"] = bool(payload.get("active", False))
                                    elif mtype in ("mouse.move", "mouse.move_abs", "mouse.click", "mouse.down", "mouse.up", "mouse.scroll", "screen.touch_move", "screen.touch_down", "screen.touch_up", "screen.touch_tap"):
                                        # Execute native mouse directly on event loop thread for sub-ms zero-jitter feel!
                                        handle_control_command(msg, state, self._log)
                                    else:
                                        await asyncio.to_thread(handle_control_command, msg, state, self._log)
                        finally:
                            stop_conn.set()

                    async def screen_loop():
                        frame_id = 0
                        while not stop_conn.is_set() and not self._stop_flag.is_set():
                            if state["streaming"] and mss is not None and Image is not None:
                                t0 = time.monotonic()
                                frame_id += 1
                                packet = await asyncio.to_thread(capture_nx_frame, state, frame_id)
                                if packet is not None:
                                    await ws.send(packet)
                                target_dt = 1.0 / max(5, min(30, int(state["fps"])))
                                await asyncio.sleep(max(0.01, target_dt - (time.monotonic() - t0)))
                            else:
                                await asyncio.sleep(0.2)

                    async def telemetry_loop():
                        while not stop_conn.is_set() and not self._stop_flag.is_set():
                            snap = await asyncio.to_thread(collect_telemetry, cpu_hist, mem_hist)
                            if snap is not None:
                                await ws.send(json.dumps({"type": "agent.telemetry", "payload": snap}))
                            await asyncio.sleep(1.5)

                    tasks = [
                        asyncio.create_task(recv_loop()),
                        asyncio.create_task(screen_loop()),
                        asyncio.create_task(telemetry_loop()),
                    ]
                    done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                    for p in pending:
                        p.cancel()
                    for d in done:
                        if not d.cancelled() and d.exception():
                            raise d.exception()
            except Exception as exc:
                self._ws = None
                if self._stop_flag.is_set():
                    break
                self._emit("status", ("reconnecting", f"Yeniden bağlanılıyor ({backoff} sn)..."))
                self._log(f"Bağlantı yenileniyor: {exc}")
                await asyncio.sleep(backoff)
                backoff = min(15, backoff * 2)


class NyxvionDesktopApp:
    def __init__(self):
        self.cfg = load_or_create_config()
        self.ui_queue = queue.Queue()
        self.worker = RoomAgentWorker(self.ui_queue)
        self.tray_icon = None
        self.logo_photo = None
        self.qr_photo = None

        self.root = tk.Tk()
        self.root.title(f"{APP_NAME} — Masaüstü")
        self.root.geometry("560x560")
        self.root.minsize(500, 520)
        self.root.configure(bg=BG)
        self.root.protocol("WM_DELETE_WINDOW", self.on_window_close)

        ico_path = resource_path("nyxvion.ico")
        if ico_path.exists() and IS_WINDOWS:
            try:
                self.root.iconbitmap(str(ico_path))
            except Exception:
                pass

        self._build_ui()
        self._poll_queue()
        self.worker.start(self.cfg)

    def _build_ui(self):
        container = tk.Frame(self.root, bg=BG, padx=22, pady=18)
        container.pack(fill="both", expand=True)

        # Header
        header = tk.Frame(container, bg=BG)
        header.pack(fill="x", pady=(0, 14))

        brand_row = tk.Frame(header, bg=BG)
        brand_row.pack(side="left")

        logo_file = resource_path("logo.png")
        if Image is not None and ImageTk is not None and logo_file.exists():
            try:
                im = Image.open(logo_file).convert("RGBA").resize((24, 24), Image.Resampling.LANCZOS)
                self.logo_photo = ImageTk.PhotoImage(im)
                tk.Label(brand_row, image=self.logo_photo, bg=BG).pack(side="left", padx=(0, 10))
            except Exception:
                pass

        tk.Label(brand_row, text="Nyxvion Decks", fg=TEXT, bg=BG, font=("Segoe UI", 14, "bold")).pack(side="left")

        tk.Button(
            header,
            text="deck.nyxvion.com",
            command=lambda: webbrowser.open(PORTAL_URL),
            bg=INSET,
            fg=TEXT,
            activebackground="#232329",
            activeforeground=TEXT,
            relief="flat",
            bd=0,
            padx=12,
            pady=6,
            cursor="hand2",
            font=("Segoe UI", 9),
        ).pack(side="right")

        # Status Bar
        status_card = tk.Frame(container, bg=SURFACE, highlightbackground=BORDER, highlightthickness=1, padx=14, pady=11)
        status_card.pack(fill="x", pady=(0, 14))

        self.status_dot = tk.Canvas(status_card, width=10, height=10, bg=SURFACE, highlightthickness=0)
        self.status_dot.pack(side="left", padx=(0, 10))
        self._dot_oval = self.status_dot.create_oval(1, 1, 9, 9, fill=AMBER, outline="")

        self.status_label = tk.Label(
            status_card, text="Bağlanılıyor...", fg=TEXT, bg=SURFACE, font=("Segoe UI", 10, "bold")
        )
        self.status_label.pack(side="left")

        self.clients_label = tk.Label(
            status_card, text="Bağlı Cihaz: 0", fg=MUTED, bg=SURFACE, font=("Consolas", 9)
        )
        self.clients_label.pack(side="right")

        # Main QR + Private PIN Card (Unique per PC!)
        qr_card = tk.Frame(container, bg=SURFACE, highlightbackground=BORDER, highlightthickness=1, padx=18, pady=16)
        qr_card.pack(fill="x", pady=(0, 14))

        left_qr = tk.Frame(qr_card, bg=INSET, highlightbackground=BORDER, highlightthickness=1, width=176, height=176)
        left_qr.pack(side="left", padx=(0, 18))
        left_qr.pack_propagate(False)

        self.qr_label = tk.Label(
            left_qr, text="QR\nHazırlanıyor...", fg=DIM, bg=INSET, font=("Segoe UI", 9)
        )
        self.qr_label.pack(expand=True, fill="both")

        right_info = tk.Frame(qr_card, bg=SURFACE)
        right_info.pack(side="left", fill="both", expand=True)

        tk.Label(
            right_info, text="BU BİLGİSAYARA ÖZEL EŞLEŞTİRME", fg=DIM, bg=SURFACE, font=("Segoe UI", 8, "bold")
        ).pack(anchor="w")

        tk.Label(
            right_info,
            text="Telefonundaki Nyxvion uygulamasından\nQR kodu okut veya 6 haneli PIN'i gir:",
            fg=MUTED,
            bg=SURFACE,
            justify="left",
            font=("Segoe UI", 9),
        ).pack(anchor="w", pady=(4, 10))

        self.pin_label = tk.Label(
            right_info, text="— — — — — —", fg=TEXT, bg=SURFACE, font=("Consolas", 24, "bold")
        )
        self.pin_label.pack(anchor="w", pady=(0, 12))

        tk.Button(
            right_info,
            text="Yeni QR / PIN Üret",
            command=self.worker.request_new_pin,
            bg=TEXT,
            fg=BG,
            activebackground="#d4d4d8",
            activeforeground=BG,
            relief="flat",
            padx=14,
            pady=7,
            cursor="hand2",
            font=("Segoe UI", 9, "bold"),
        ).pack(anchor="w")

        # Settings row
        opts = tk.Frame(container, bg=SURFACE, highlightbackground=BORDER, highlightthickness=1, padx=14, pady=10)
        opts.pack(fill="x", pady=(0, 14))

        self.autostart_var = tk.BooleanVar(value=get_windows_autostart())
        tk.Checkbutton(
            opts,
            text="Windows ile otomatik başlat",
            variable=self.autostart_var,
            command=self._on_toggle_autostart,
            bg=SURFACE,
            fg=MUTED,
            selectcolor=INSET,
            activebackground=SURFACE,
            activeforeground=TEXT,
            font=("Segoe UI", 9),
        ).pack(side="left")

        self.tray_var = tk.BooleanVar(value=bool(self.cfg.get("minimize_to_tray", True)))
        tk.Checkbutton(
            opts,
            text="Kapatınca sağ alt tepsiye küçült",
            variable=self.tray_var,
            command=self._save_opts,
            bg=SURFACE,
            fg=MUTED,
            selectcolor=INSET,
            activebackground=SURFACE,
            activeforeground=TEXT,
            font=("Segoe UI", 9),
        ).pack(side="right")

        # Activity Log
        tk.Label(container, text="CANLI DURUM GÜNLÜĞÜ", fg=DIM, bg=BG, font=("Segoe UI", 8, "bold")).pack(anchor="w", pady=(0, 4))
        self.log_box = tk.Text(
            container,
            height=6,
            bg=SURFACE,
            fg=MUTED,
            relief="flat",
            highlightbackground=BORDER,
            highlightthickness=1,
            font=("Consolas", 9),
            padx=10,
            pady=8,
            state="disabled",
        )
        self.log_box.pack(fill="both", expand=True)

    def _on_toggle_autostart(self):
        set_windows_autostart(bool(self.autostart_var.get()))

    def _save_opts(self):
        self.cfg["minimize_to_tray"] = bool(self.tray_var.get())
        save_config(self.cfg)

    def _render_qr(self, url: str):
        if qrcode is None or Image is None or ImageTk is None:
            self.qr_label.configure(text="QR için:\npip install qrcode")
            return
        try:
            qr = qrcode.QRCode(box_size=6, border=2)
            qr.add_data(url)
            qr.make(fit=True)
            img = qr.make_image(fill_color="#ececee", back_color="#17171a").convert("RGB")
            img = img.resize((164, 164), Image.Resampling.NEAREST)
            self.qr_photo = ImageTk.PhotoImage(img)
            self.qr_label.configure(image=self.qr_photo, text="")
        except Exception:
            self.qr_label.configure(text="QR oluşturulamadı")

    def _append_log(self, line: str):
        self.log_box.configure(state="normal")
        self.log_box.insert("end", line + "\n")
        self.log_box.see("end")
        self.log_box.configure(state="disabled")

    def _poll_queue(self):
        while True:
            try:
                ev_type, payload = self.ui_queue.get_nowait()
            except queue.Empty:
                break
            if ev_type == "log":
                self._append_log(str(payload))
            elif ev_type == "status":
                kind, text = payload
                color = GREEN if kind == "connected" else RED if kind == "error" else AMBER
                self.status_dot.itemconfig(self._dot_oval, fill=color)
                self.status_label.configure(text=text)
            elif ev_type == "pairing":
                pin = str(payload.get("pin") or "")
                pair_url = str(payload.get("pair_url") or "")
                if len(pin) == 6:
                    self.pin_label.configure(text=f"{pin[:3]} {pin[3:]}")
                if pair_url:
                    self._render_qr(pair_url)
            elif ev_type == "clients":
                cnt = int(payload.get("count") or 0)
                self.clients_label.configure(
                    text=f"Bağlı Cihaz: {cnt}", fg=GREEN if cnt > 0 else MUTED
                )
        self.root.after(100, self._poll_queue)

    def _show_from_tray(self):
        if self.tray_icon:
            try:
                self.tray_icon.stop()
            except Exception:
                pass
            self.tray_icon = None
        self.root.after(0, self.root.deiconify)

    def _quit_completely(self):
        self.worker.stop()
        if self.tray_icon:
            try:
                self.tray_icon.stop()
            except Exception:
                pass
            self.tray_icon = None
        self.root.after(0, self.root.destroy)

    def on_window_close(self):
        self._save_opts()
        if self.tray_var.get() and pystray is not None and Image is not None:
            self.root.withdraw()
            logo_file = resource_path("logo.png")
            tray_img = (
                Image.open(logo_file).convert("RGBA").resize((64, 64), Image.Resampling.LANCZOS)
                if logo_file.exists()
                else Image.new("RGBA", (64, 64), (236, 236, 238, 255))
            )
            menu = pystray.Menu(
                pystray.MenuItem("Pencereyi Aç", lambda: self._show_from_tray(), default=True),
                pystray.MenuItem("deck.nyxvion.com", lambda: webbrowser.open(PORTAL_URL)),
                pystray.MenuItem("Çıkış", lambda: self._quit_completely()),
            )
            self.tray_icon = pystray.Icon("NyxvionDecks", tray_img, APP_NAME, menu)
            threading.Thread(target=self.tray_icon.run, daemon=True).start()
        else:
            self._quit_completely()

    def run(self):
        self.root.mainloop()


if __name__ == "__main__":
    NyxvionDesktopApp().run()
