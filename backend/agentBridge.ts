import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface AgentMonitor {
  index: number;
  width: number;
  height: number;
  left: number;
  top: number;
  label: string;
}

export interface AgentConnectionInfo {
  connected: boolean;
  hostname: string | null;
  platform: string | null;
  agent_version: string | null;
  connected_at: number | null;
  monitors: AgentMonitor[];
  last_frame_at: number | null;
}

export interface AgentEndpointTarget {
  wsUrl: string;
  httpBaseUrl: string;
}

const SAFE_HOST_RE = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/;
const SAFE_AGENT_KEY_RE = /^[A-Za-z0-9_-]{16,128}$/;

export function sanitizeAgentTarget(
  reqProto: string,
  reqHost: string,
  configuredAppUrl?: string
): AgentEndpointTarget {
  const configured = String(configuredAppUrl || '').trim().replace(/\/+$/, '');
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        SAFE_HOST_RE.test(parsed.host)
      ) {
        const wsProto = parsed.protocol === 'https:' ? 'wss' : 'ws';
        const httpBaseUrl = `${parsed.protocol}//${parsed.host}`;
        return {
          wsUrl: `${wsProto}://${parsed.host}/ws/agent`,
          httpBaseUrl,
        };
      }
    } catch {
      // Fall through to request host
    }
  }

  const cleanProto = reqProto.toLowerCase() === 'https' ? 'https' : 'http';
  const candidateHost = String(reqHost || '').trim();
  const safeHost = SAFE_HOST_RE.test(candidateHost) ? candidateHost : 'localhost:3000';
  const wsProto = cleanProto === 'https' ? 'wss' : 'ws';

  return {
    wsUrl: `${wsProto}://${safeHost}/ws/agent`,
    httpBaseUrl: `${cleanProto}://${safeHost}`,
  };
}

export class AgentBridge {
  private agentKey: string;
  private info: AgentConnectionInfo;

  constructor(initialKey?: string) {
    const candidate = String(initialKey || '').trim();
    this.agentKey = SAFE_AGENT_KEY_RE.test(candidate)
      ? candidate
      : crypto.randomBytes(24).toString('base64url');

    this.info = {
      connected: false,
      hostname: null,
      platform: null,
      agent_version: null,
      connected_at: null,
      monitors: [],
      last_frame_at: null,
    };
  }

  getKey(): string {
    return this.agentKey;
  }

  verifyKey(candidate: string): boolean {
    const clean = String(candidate || '').trim();
    if (!clean || clean.length !== this.agentKey.length) return false;
    const a = Buffer.from(clean, 'utf8');
    const b = Buffer.from(this.agentKey, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  rotateKey(): string {
    this.agentKey = crypto.randomBytes(24).toString('base64url');
    this.markDisconnected();
    return this.agentKey;
  }

  markConnected(meta: {
    hostname?: unknown;
    platform?: unknown;
    agent_version?: unknown;
    monitors?: unknown;
  }): AgentConnectionInfo {
    const hostname = String(meta.hostname || 'PC Ajanı').slice(0, 64);
    const platform = String(meta.platform || 'Masaüstü').slice(0, 64);
    const agentVersion = String(meta.agent_version || '1.0.0').slice(0, 24);
    const monitors = this.normalizeMonitors(meta.monitors);

    this.info = {
      connected: true,
      hostname,
      platform,
      agent_version: agentVersion,
      connected_at: Date.now() / 1000,
      monitors,
      last_frame_at: this.info.last_frame_at,
    };
    return this.getPublicStatus();
  }

  markDisconnected(): AgentConnectionInfo {
    this.info = {
      connected: false,
      hostname: null,
      platform: null,
      agent_version: null,
      connected_at: null,
      monitors: [],
      last_frame_at: null,
    };
    return this.getPublicStatus();
  }

  markFrameReceived(): void {
    if (this.info.connected) {
      this.info.last_frame_at = Date.now();
    }
  }

  hasFreshFrames(maxAgeMs = 3500): boolean {
    return Boolean(
      this.info.connected &&
        this.info.last_frame_at !== null &&
        Date.now() - this.info.last_frame_at < maxAgeMs
    );
  }

  getPublicStatus(): AgentConnectionInfo {
    return {
      ...this.info,
      monitors: this.info.monitors.map((m) => ({ ...m })),
    };
  }

  getMonitors(): AgentMonitor[] | null {
    if (!this.info.connected || this.info.monitors.length === 0) return null;
    return this.info.monitors.map((m) => ({ ...m }));
  }

  private normalizeMonitors(raw: unknown): AgentMonitor[] {
    if (!Array.isArray(raw)) return [];
    const result: AgentMonitor[] = [];
    for (let i = 0; i < Math.min(raw.length, 8); i++) {
      const item = raw[i];
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const width = Math.max(320, Math.min(7680, Math.round(Number(obj.width) || 1920)));
      const height = Math.max(240, Math.min(4320, Math.round(Number(obj.height) || 1080)));
      const left = Math.round(Number(obj.left) || 0);
      const top = Math.round(Number(obj.top) || 0);
      const index = Math.max(1, Math.min(8, Math.round(Number(obj.index) || i + 1)));
      const label =
        typeof obj.label === 'string' && obj.label.trim()
          ? obj.label.trim().slice(0, 48)
          : `Ekran ${index} (${width}×${height})`;
      result.push({ index, width, height, left, top, label });
    }
    return result;
  }
}

export function generateAgentPythonScript(options?: {
  wsUrl?: string;
  agentKey?: string;
}): string {
  const wsUrl =
    options?.wsUrl && /^wss?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?\/ws\/agent$/.test(options.wsUrl)
      ? options.wsUrl
      : 'wss://deck.nyxvion.com/ws/agent';
  const agentKey =
    options?.agentKey && SAFE_AGENT_KEY_RE.test(options.agentKey) ? options.agentKey : '';

  return `#!/usr/bin/env python3
"""
Nyxvion Decks — Masaüstü PC Ajanı (v1.0.0)
Gerçek bilgisayar ekranını, fare/klavye/medya ve makro komutlarını güvenli
WebSocket tüneli üzerinden Nyxvion Decks konsoluna bağlar.

Kurulum:
  pip install websockets pyautogui mss pillow psutil

Çalıştırma:
  python nyxvion_agent.py --url "${wsUrl}" --key "<AJAN_ANAHTARI>"
"""

import argparse
import asyncio
import inspect
import io
import json
import os
import platform
import socket
import struct
import subprocess
import sys
import time
import webbrowser

try:
    import websockets
except ImportError:
    print("[Nyxvion Ajanı] 'websockets' paketi eksik. Kurulum: pip install websockets pyautogui mss pillow psutil")
    sys.exit(1)

try:
    import pyautogui
    pyautogui.FAILSAFE = False
    pyautogui.PAUSE = 0
except Exception:
    pyautogui = None

try:
    import mss
    from PIL import Image
except Exception:
    mss = None
    Image = None

try:
    import psutil
except Exception:
    psutil = None

AGENT_VERSION = "1.0.0"
DEFAULT_WS_URL = ${JSON.stringify(wsUrl)}
DEFAULT_AGENT_KEY = ${JSON.stringify(agentKey)}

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


def normalize_key(raw: str) -> str:
    k = str(raw or "").strip().lower()
    k = KEY_ALIASES.get(k, k)
    if len(k) == 1 and k.isprintable():
        return k
    if k in ALLOWED_SPECIAL_KEYS:
        return k
    return ""


def open_mss():
    factory = getattr(mss, "MSS", None) or getattr(mss, "mss", None)
    return factory()


def list_real_monitors():
    if mss is None:
        if pyautogui is not None:
            w, h = pyautogui.size()
            return [{"index": 1, "width": w, "height": h, "left": 0, "top": 0, "label": f"Ekran 1 ({w}x{h})"}]
        return [{"index": 1, "width": 1920, "height": 1080, "left": 0, "top": 0, "label": "Ekran 1"}]

    monitors = []
    with open_mss() as sct:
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
    clamped_x = max(0.0, min(1.0, float(nx)))
    clamped_y = max(0.0, min(1.0, float(ny)))
    return int(b["left"] + clamped_x * b["width"]), int(b["top"] + clamped_y * b["height"])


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


def handle_control_command(msg: dict, state: dict):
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

    if pyautogui is None:
        return

    monitors = state["monitors"]
    active_mon = state["monitor"]

    if cmd_type == "mouse.move":
        dx = float(payload.get("dx") or 0)
        dy = float(payload.get("dy") or 0)
        sens = max(0.2, min(5.0, float(payload.get("sensitivity", 1.4))))
        accel = bool(payload.get("acceleration", True))
        speed = (dx * dx + dy * dy) ** 0.5
        gain = sens * (1.0 + min(speed / 28.0, 1.8) if accel else 1.0)
        pyautogui.moveRel(int(dx * gain), int(dy * gain), _pause=False)
        return

    if cmd_type == "mouse.move_abs":
        px, py = map_normalized_point(monitors, active_mon, payload.get("x", 0.5), payload.get("y", 0.5))
        pyautogui.moveTo(px, py, _pause=False)
        return

    if cmd_type == "mouse.click":
        btn = str(payload.get("button") or "left")
        if btn not in ("left", "right", "middle"):
            btn = "left"
        count = max(1, min(3, int(payload.get("count") or 1)))
        pyautogui.click(button=btn, clicks=count, _pause=False)
        return

    if cmd_type == "mouse.down":
        btn = str(payload.get("button") or "left")
        if btn in ("left", "right", "middle"):
            pyautogui.mouseDown(button=btn, _pause=False)
        return

    if cmd_type == "mouse.up":
        btn = str(payload.get("button") or "left")
        if btn in ("left", "right", "middle"):
            pyautogui.mouseUp(button=btn, _pause=False)
        return

    if cmd_type == "mouse.scroll":
        dy = float(payload.get("dy") or 0)
        if abs(dy) > 0.01:
            pyautogui.scroll(int(dy * 45), _pause=False)
        return

    if cmd_type == "screen.touch_tap":
        px, py = map_normalized_point(monitors, active_mon, payload.get("x", 0.5), payload.get("y", 0.5))
        btn = str(payload.get("button") or "left")
        if btn not in ("left", "right", "middle"):
            btn = "left"
        count = max(1, min(2, int(payload.get("count") or 1)))
        pyautogui.click(x=px, y=py, button=btn, clicks=count, _pause=False)
        return

    if cmd_type == "screen.touch_down":
        px, py = map_normalized_point(monitors, active_mon, payload.get("x", 0.5), payload.get("y", 0.5))
        btn = str(payload.get("button") or "left")
        if btn in ("left", "right", "middle"):
            pyautogui.moveTo(px, py, _pause=False)
            pyautogui.mouseDown(button=btn, _pause=False)
        return

    if cmd_type == "screen.touch_move":
        px, py = map_normalized_point(monitors, active_mon, payload.get("x", 0.5), payload.get("y", 0.5))
        pyautogui.moveTo(px, py, _pause=False)
        return

    if cmd_type == "screen.touch_up":
        btn = str(payload.get("button") or "left")
        if btn in ("left", "right", "middle"):
            pyautogui.mouseUp(button=btn, _pause=False)
        return

    if cmd_type == "keyboard.type":
        text = str(payload.get("text") or "")[:500]
        if text:
            pyautogui.write(text, interval=0.005)
        return

    if cmd_type == "keyboard.tap":
        key = normalize_key(payload.get("key") or "")
        if key:
            pyautogui.press(key, _pause=False)
        return

    if cmd_type == "keyboard.hotkey":
        raw_keys = payload.get("keys")
        if isinstance(raw_keys, list):
            keys = [normalize_key(k) for k in raw_keys[:6]]
            keys = [k for k in keys if k]
            if keys:
                pyautogui.hotkey(*keys, _pause=False)
        return

    if cmd_type == "media.action":
        act = str(payload.get("action") or "")
        mapping = {
            "play_pause": "playpause",
            "next": "nexttrack",
            "prev": "prevtrack",
            "stop": "stop",
        }
        if act in mapping:
            pyautogui.press(mapping[act], _pause=False)
        return

    if cmd_type == "media.mute":
        pyautogui.press("volumemute", _pause=False)
        return

    if cmd_type == "media.volume":
        if "delta" in payload:
            delta = int(payload.get("delta") or 0)
            key = "volumeup" if delta >= 0 else "volumedown"
            for _ in range(min(10, max(1, abs(delta) // 2))):
                pyautogui.press(key, _pause=False)
        return

    if cmd_type == "deck.execute":
        action = payload.get("action") if isinstance(payload.get("action"), dict) else {}
        act_type = str(action.get("type") or "")
        if act_type == "hotkey" and isinstance(action.get("keys"), list):
            keys = [normalize_key(k) for k in action["keys"][:6]]
            keys = [k for k in keys if k]
            if keys:
                pyautogui.hotkey(*keys, _pause=False)
        elif act_type == "text":
            txt = str(action.get("text") or "")[:500]
            if txt:
                pyautogui.write(txt, interval=0.005)
        elif act_type == "url":
            url = str(action.get("url") or "").strip()
            if url.startswith(("https://", "http://")):
                webbrowser.open(url)
        return

    if cmd_type == "power.execute":
        execute_safe_power(
            str(payload.get("action") or ""),
            bool(payload.get("confirmed")),
            int(payload.get("delay_seconds") or 5),
        )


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
    if mss is None or Image is None:
        return None
    with open_mss() as sct:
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


async def run_agent(ws_url: str, agent_key: str):
    if not agent_key:
        print("[Nyxvion Ajanı] Hata: Ajan anahtarı boş. --key parametresi ile anahtarınızı girin.")
        sys.exit(1)

    state = {
        "monitor": 1,
        "fps": 24,
        "quality": 65,
        "max_width": 1280,
        "monitors": list_real_monitors(),
        "streaming": True,
    }
    cpu_hist = []
    mem_hist = []

    connect_sig = inspect.signature(websockets.connect)
    header_kw = "additional_headers" if "additional_headers" in connect_sig.parameters else "extra_headers"

    backoff = 2
    while True:
        try:
            print(f"[Nyxvion Ajanı] Bağlanılıyor: {ws_url}")
            headers = {"Authorization": f"Bearer {agent_key}"}
            async with websockets.connect(
                ws_url,
                max_size=8 * 1024 * 1024,
                ping_interval=20,
                ping_timeout=20,
                **{header_kw: headers},
            ) as ws:
                backoff = 2
                state["monitors"] = list_real_monitors()
                await ws.send(json.dumps({
                    "type": "agent.hello",
                    "payload": {
                        "hostname": socket.gethostname(),
                        "platform": f"{platform.system()} {platform.release()}",
                        "agent_version": AGENT_VERSION,
                        "monitors": state["monitors"],
                    },
                }))
                print(f"[Nyxvion Ajanı] Bağlandı! Bilgisayar: {socket.gethostname()} ({len(state['monitors'])} ekran)")

                stop_event = asyncio.Event()

                async def recv_loop():
                    try:
                        async for raw in ws:
                            if isinstance(raw, str):
                                msg = json.loads(raw)
                                if msg.get("type") == "agent.stream_demand":
                                    state["streaming"] = bool(msg.get("payload", {}).get("active", True))
                                else:
                                    await asyncio.to_thread(handle_control_command, msg, state)
                    finally:
                        stop_event.set()

                async def screen_loop():
                    frame_id = 0
                    while not stop_event.is_set():
                        if state["streaming"] and mss is not None and Image is not None:
                            t0 = time.monotonic()
                            frame_id += 1
                            packet = await asyncio.to_thread(capture_nx_frame, state, frame_id)
                            if packet is not None:
                                await ws.send(packet)
                            target_dt = 1.0 / max(5, min(30, int(state["fps"])))
                            elapsed = time.monotonic() - t0
                            await asyncio.sleep(max(0.01, target_dt - elapsed))
                        else:
                            await asyncio.sleep(0.25)

                async def telemetry_loop():
                    while not stop_event.is_set():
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

        except websockets.exceptions.InvalidStatus as exc:
            print(f"[Nyxvion Ajanı] Sunucu bağlantıyı reddetti ({exc}). Anahtarınızı kontrol edin.")
            await asyncio.sleep(5)
        except websockets.exceptions.ConnectionClosed as exc:
            if exc.code == 4001:
                print("[Nyxvion Ajanı] Anahtar geçersiz veya yenilendi (4001). Yeni başlatıcı indirin.")
                return
            print(f"[Nyxvion Ajanı] Bağlantı koptu ({exc.code}), {backoff} sn içinde yeniden deneniyor...")
            await asyncio.sleep(backoff)
            backoff = min(15, backoff * 2)
        except KeyboardInterrupt:
            print("\\n[Nyxvion Ajanı] Kapatıldı.")
            return
        except Exception as exc:
            print(f"[Nyxvion Ajanı] Bağlantı hatası: {exc} — {backoff} sn sonra yeniden deneniyor...")
            await asyncio.sleep(backoff)
            backoff = min(15, backoff * 2)


def main():
    parser = argparse.ArgumentParser(description="Nyxvion Decks Masaüstü PC Ajanı")
    parser.add_argument("--url", default=os.environ.get("NYXVION_WS_URL") or DEFAULT_WS_URL)
    parser.add_argument("--key", default=os.environ.get("NYXVION_AGENT_KEY") or DEFAULT_AGENT_KEY)
    args = parser.parse_args()
    asyncio.run(run_agent(args.url, args.key))


if __name__ == "__main__":
    main()
`;
}

export function generateWindowsBatScript(options: {
  wsUrl: string;
  httpBaseUrl: string;
  agentKey: string;
}): string {
  const wsUrl = /^wss?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?\/ws\/agent$/.test(options.wsUrl)
    ? options.wsUrl
    : 'wss://deck.nyxvion.com/ws/agent';
  const httpBaseUrl = /^https?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(options.httpBaseUrl)
    ? options.httpBaseUrl
    : 'https://deck.nyxvion.com';
  const agentKey = SAFE_AGENT_KEY_RE.test(options.agentKey) ? options.agentKey : '';

  return [
    '@echo off',
    'chcp 65001 >nul',
    'title Nyxvion Decks — PC Ajani',
    'echo ============================================================',
    'echo   NYXVION DECKS — MASAUSTU PC AJANI',
    'echo   Ekran, fare, klavye ve makro kontrol koprusu baslatiliyor',
    'echo ============================================================',
    'echo.',
    'where python >nul 2>nul',
    'if %errorlevel% neq 0 (',
    '  echo [HATA] Python 3 bulunamadi.',
    '  echo Lutfen https://www.python.org/downloads/ adresinden Python 3 kurun',
    '  echo ve kurulum sirasinda "Add Python to PATH" secenegini isaretleyin.',
    '  pause',
    '  exit /b 1',
    ')',
    'set "NYX_DIR=%LOCALAPPDATA%\\NyxvionDecks"',
    'if not exist "%NYX_DIR%" mkdir "%NYX_DIR%"',
    'echo [1/3] Gerekli kutuphaneler kontrol ediliyor...',
    'python -m pip install --quiet --upgrade websockets pyautogui mss pillow psutil',
    'echo [2/3] Guncel Nyxvion PC Ajani indiriliyor...',
    `curl -fsSL "${httpBaseUrl}/api/agent/public/nyxvion_agent.py" -o "%NYX_DIR%\\nyxvion_agent.py"`,
    'if %errorlevel% neq 0 (',
    '  echo [HATA] Ajan dosyasi indirilemedi. Internet baglantinizi kontrol edin.',
    '  pause',
    '  exit /b 1',
    ')',
    'echo [3/3] Nyxvion Decks sunucusuna baglaniliyor...',
    `python "%NYX_DIR%\\nyxvion_agent.py" --url "${wsUrl}" --key "${agentKey}"`,
    'pause',
    '',
  ].join('\r\n');
}

export function validateExeDownloadUrl(raw?: string): string | null {
  const value = String(raw || '').trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Buffer(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  name: string;
  data: Buffer;
}

export function createStoreZip(entries: ZipEntryInput[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const cleanName = entry.name.replace(/^\/+/, '');
    const nameBuf = Buffer.from(cleanName, 'utf8');
    const data = entry.data;
    const crc = crc32Buffer(data);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // local file header signature
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(0, 8); // store (no compression)
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // central dir header signature
    centralHeader.writeUInt16LE(20, 4); // version made by
    centralHeader.writeUInt16LE(20, 6); // version needed
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(0, 10); // store
    centralHeader.writeUInt16LE(0, 12); // mod time
    centralHeader.writeUInt16LE(0, 14); // mod date
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(data.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + data.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // end of central dir signature
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

export function buildDesktopAppZip(options: {
  desktopDir: string;
  wsUrl: string;
  agentKey?: string;
}): Buffer {
  const wsUrl = /^wss?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?\/ws\/agent$/.test(options.wsUrl)
    ? options.wsUrl
    : 'wss://deck.nyxvion.com/ws/agent';
  const agentKey =
    options.agentKey && SAFE_AGENT_KEY_RE.test(options.agentKey) ? options.agentKey : '';

  const files = ['nyxvion_desktop.py', 'requirements.txt', 'build_exe.bat', 'nyxvion.ico', 'logo.png'];
  const entries: ZipEntryInput[] = [];

  for (const filename of files) {
    const fullPath = path.join(options.desktopDir, filename);
    if (fs.existsSync(fullPath)) {
      entries.push({
        name: `NyxvionDecks-Desktop/${filename}`,
        data: fs.readFileSync(fullPath),
      });
    }
  }

  const preConfig: Record<string, unknown> = {
    ws_url: wsUrl,
    minimize_to_tray: true,
    auto_connect: true,
  };
  if (agentKey) {
    preConfig.agent_key = agentKey;
  }
  entries.push({
    name: 'NyxvionDecks-Desktop/config.json',
    data: Buffer.from(JSON.stringify(preConfig, null, 2), 'utf8'),
  });

  const readme = [
    'NYXVION DECKS — BAGIMSIZ WINDOWS MASAUSTU UYGULAMASI (.EXE)',
    '===========================================================',
    '',
    '1) TEK TIKLA .EXE OLUSTURMA:',
    '   - Bu klasordeki "build_exe.bat" dosyasina cift tiklayin.',
    '   - Otomatik olarak "dist\\NyxvionDecks.exe" dosyasi olusturulur.',
    '   - Uygulamayi actiginizda ekranda SADECE bu bilgisayara ozel',
    '     QR kod ve 6 haneli PIN otomatik olarak olusur.',
    '',
    '2) DOGUDAN CALISTIRMA (DERLEMEDEN):',
    '   pip install -r requirements.txt',
    '   python nyxvion_desktop.py',
    '',
    '3) OZELLIKLER:',
    '   - Her bilgisayara ozel izole oda, tek kullanimlik QR kod ve 6 haneli PIN',
    '   - Karanlik Nyxvion arayuzu (siyah terminal penceresi yok)',
    '   - Win32 donanim duzeyinde akici fare kontrolu',
    '   - Sistem tepsisinde (system tray) arka planda calisma ve Windows ile otomatik baslatma',
    '',
  ].join('\r\n');

  entries.push({
    name: 'NyxvionDecks-Desktop/KURULUM.txt',
    data: Buffer.from(readme, 'utf8'),
  });

  return createStoreZip(entries);
}

function walkDirFiles(rootDir: string, currentDir = rootDir): string[] {
  if (!fs.existsSync(currentDir)) return [];
  const results: string[] = [];
  for (const item of fs.readdirSync(currentDir, { withFileTypes: true })) {
    if (item.name === 'build' || item.name === '.gradle' || item.name.startsWith('.')) {
      continue;
    }
    const full = path.join(currentDir, item.name);
    if (item.isDirectory()) {
      results.push(...walkDirFiles(rootDir, full));
    } else if (item.isFile()) {
      results.push(path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
  return results;
}

export function buildAndroidApkZip(options: { mobileDir: string; httpBaseUrl?: string }): Buffer {
  const entries: ZipEntryInput[] = [];
  const relFiles = walkDirFiles(options.mobileDir);

  for (const relPath of relFiles) {
    const fullPath = path.join(options.mobileDir, relPath);
    entries.push({
      name: `NyxvionDecks-Android-APK/${relPath}`,
      data: fs.readFileSync(fullPath),
    });
  }

  const baseUrl =
    options.httpBaseUrl && /^https?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(options.httpBaseUrl)
      ? options.httpBaseUrl
      : 'https://deck.nyxvion.com';

  const readme = [
    'NYXVION DECKS — ANDROID MOBIL UYGULAMASI (.APK)',
    '===============================================',
    '',
    '1) EN KOLAY YOL (GITHUB ACTIONS ILE KURULUMSUZ .APK):',
    '   - Projenizi GitHub reponuza gonderin.',
    '   - Actions -> "Build NyxvionDecks Android APK" -> "Run workflow" tiklayin.',
    '   - 2 dakika icinde hazir "NyxvionDecks.apk" dosyasini indirip telefonunuza kurun.',
    '',
    '2) ANDROID STUDIO VEYA GRADLE ILE YEREL DERLEME:',
    '   - Bu klasoru Android Studio ile acip Build -> Build APK(s) secin,',
    '   - veya JDK 17 + Android SDK kuruluysa "build_apk.bat" dosyasini calistirin.',
    '',
    `3) SUNUCU ADRESI: ${baseUrl}`,
    '   - Uygulama dogrudan tam ekran karanlik modda acilir ve',
    '     kamera izniyle PC ekranindaki QR kodu okutup aninda baglanir.',
    '',
  ].join('\r\n');

  entries.push({
    name: 'NyxvionDecks-Android-APK/KURULUM.txt',
    data: Buffer.from(readme, 'utf8'),
  });

  return createStoreZip(entries);
}


