"""Nyxvion Decks Desktop Server entry point."""

from __future__ import annotations

import asyncio
import logging
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from server.api.routes_auth import router as auth_router
from server.api.routes_deck import router as deck_router
from server.api.routes_screen import router as screen_router
from server.api.ws_router import router as ws_router
from server.config import CLIENT_DIST_DIR, settings
from server.core.qr_generator import build_pairing_url, render_terminal_qr
from server.core.security import SecurityManager
from server.core.ws_manager import WebSocketManager
from server.modules.input_controller import InputController
from server.modules.media_controller import MediaController
from server.modules.power_manager import PowerManager
from server.modules.screen_streamer import ScreenStreamer
from server.modules.stream_deck import StreamDeckManager
from server.modules.system_monitor import SystemMonitor

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
)
logger = logging.getLogger("nyxvion.main")


_PHASE1_DIAGNOSTIC_HTML = """<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
  <title>Nyxvion Decks — Phase 1 Console</title>
  <style>
    body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:#0A0A0F; color:#E2E8F0; padding:16px; }
    .card { background:#13131F; border:1px solid #2A2A40; border-radius:14px; padding:16px; margin-bottom:14px; }
    h1 { margin:0 0 4px; font-size:1.25rem; color:#22D3EE; letter-spacing:0.06em; }
    .muted { color:#94A3B8; font-size:0.85rem; }
    button { background:#8B5CF6; color:white; border:none; border-radius:10px; padding:10px 14px; font-weight:600; cursor:pointer; }
    button.secondary { background:#1E293B; border:1px solid #334155; }
    button.danger { background:#DC2626; }
    .row { display:flex; gap:8px; flex-wrap:wrap; margin-top:10px; }
    #pad { height:180px; background:#07070B; border:1px dashed #38BDF8; border-radius:12px; display:flex; align-items:center; justify-content:center; touch-action:none; user-select:none; color:#64748B; }
    input[type=range] { width:100%; accent-color:#22D3EE; }
  </style>
</head>
<body>
  <div class="card">
    <h1>NYXVION DECKS</h1>
    <div id="status" class="muted">Initializing pairing...</div>
  </div>
  <div class="card">
    <div class="muted">Touchpad Test (Drag = Move, Tap = Left Click)</div>
    <div id="pad" style="margin-top:8px;">TOUCHPAD AREA</div>
  </div>
  <div class="card">
    <div class="muted">Media & Volume</div>
    <input id="vol" type="range" min="0" max="100" value="50" style="margin-top:10px;" />
    <div class="row">
      <button class="secondary" onclick="send('media.action',{action:'prev'})">Prev</button>
      <button onclick="send('media.action',{action:'play_pause'})">Play / Pause</button>
      <button class="secondary" onclick="send('media.action',{action:'next'})">Next</button>
      <button class="secondary" onclick="send('media.mute',{})">Mute</button>
    </div>
  </div>
  <div class="card">
    <div class="muted" id="stats">CPU: --% | RAM: --%</div>
  </div>
  <script>
    const statusEl = document.getElementById('status');
    const volEl = document.getElementById('vol');
    const statsEl = document.getElementById('stats');
    let ws = null;

    function send(type, payload) {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type, payload }));
      }
    }

    async function init() {
      const params = new URLSearchParams(location.search);
      const pairToken = params.get('pair');
      let jwt = localStorage.getItem('nyxvion_jwt');

      if (pairToken) {
        const res = await fetch('/api/auth/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pair_token: pairToken, device_name: navigator.platform || 'Mobile Browser' })
        });
        if (res.ok) {
          const data = await res.json();
          jwt = data.access_token;
          localStorage.setItem('nyxvion_jwt', jwt);
          history.replaceState({}, '', '/');
        } else {
          const err = await res.json();
          statusEl.textContent = 'Pairing failed: ' + (err.detail || res.status);
          return;
        }
      }

      if (!jwt) {
        statusEl.textContent = 'Not paired. Scan the QR code on your PC.';
        return;
      }

      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(jwt)}`);
      ws.onopen = () => { statusEl.textContent = 'Connected to PC'; };
      ws.onclose = (e) => { statusEl.textContent = `Disconnected (${e.code})`; };
      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'welcome') {
          volEl.value = msg.payload.audio.volume;
        } else if (msg.type === 'media.state') {
          volEl.value = msg.payload.volume;
        } else if (msg.type === 'system.telemetry') {
          const t = msg.payload;
          statsEl.textContent = `CPU: ${t.cpu.percent}% | RAM: ${t.memory.percent}%` + (t.gpu ? ` | GPU: ${t.gpu.utilization_percent}%` : '');
        }
      };
    }

    volEl.addEventListener('input', (e) => send('media.volume', { level: Number(e.target.value) }));

    const pad = document.getElementById('pad');
    let lastX = null, lastY = null, moved = false;
    pad.addEventListener('touchstart', (e) => {
      if (e.touches.length === 1) {
        lastX = e.touches[0].clientX; lastY = e.touches[0].clientY; moved = false;
      }
    });
    pad.addEventListener('touchmove', (e) => {
      e.preventDefault();
      if (e.touches.length === 1 && lastX !== null) {
        const dx = e.touches[0].clientX - lastX;
        const dy = e.touches[0].clientY - lastY;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) moved = true;
        lastX = e.touches[0].clientX; lastY = e.touches[0].clientY;
        send('mouse.move', { dx, dy });
      }
    }, { passive: false });
    pad.addEventListener('touchend', () => {
      if (!moved) send('mouse.click', { button: 'left', count: 1 });
      lastX = null; lastY = null;
    });

    init();
  </script>
</body>
</html>
"""


async def _telemetry_broadcaster(app: FastAPI) -> None:
    """Periodically broadcast system CPU/RAM/GPU telemetry to connected clients."""
    ws_manager: WebSocketManager = app.state.ws_manager
    sys_mon: SystemMonitor = app.state.system_monitor
    while True:
        try:
            await asyncio.sleep(settings.telemetry_interval_sec)
            if ws_manager.client_count > 0:
                snapshot = await sys_mon.collect_snapshot()
                await ws_manager.broadcast_json({"type": "system.telemetry", "payload": snapshot})
        except asyncio.CancelledError:
            break
        except Exception as exc:
            logger.debug("Telemetry loop error: %s", exc)


def _print_startup_banner(lan_ip: str, port: int, pair_url: str, pin: str, ttl: int) -> None:
    qr_ascii = render_terminal_qr(pair_url)
    border = "=" * 60
    print(f"\n{border}", flush=True)
    print("  NYXVION DECKS — DESKTOP SERVER ONLINE", flush=True)
    print(border, flush=True)
    print(qr_ascii, flush=True)
    print(f"  LAN Address : http://{lan_ip}:{port}", flush=True)
    print(f"  Pairing URL : {pair_url}", flush=True)
    print(f"  One-Time PIN: {pin}  (valid for {ttl}s)", flush=True)
    print(f"{border}\n", flush=True)


@asynccontextmanager
async def lifespan(app: FastAPI):
    lan_ip, port = settings.resolve_network()
    security = SecurityManager(
        pair_ttl_seconds=settings.pair_ttl_seconds,
        session_ttl_hours=settings.session_ttl_hours,
    )
    challenge = security.issue_pairing_challenge()
    pair_url = build_pairing_url(lan_ip, port, challenge.token)

    input_ctrl = InputController()
    app.state.lan_ip = lan_ip
    app.state.port = port
    app.state.security = security
    app.state.ws_manager = WebSocketManager()
    app.state.input_controller = input_ctrl
    app.state.media_controller = MediaController()
    app.state.power_manager = PowerManager(dry_run=settings.power_dry_run)
    app.state.system_monitor = SystemMonitor()
    app.state.stream_deck = StreamDeckManager(input_controller=input_ctrl)
    app.state.screen_streamer = ScreenStreamer()

    _print_startup_banner(lan_ip, port, pair_url, challenge.pin, challenge.seconds_remaining)

    telemetry_task = asyncio.create_task(_telemetry_broadcaster(app))
    try:
        yield
    finally:
        telemetry_task.cancel()
        try:
            await telemetry_task
        except asyncio.CancelledError:
            pass


def create_app() -> FastAPI:
    app = FastAPI(
        title="Nyxvion Decks Server",
        version="0.1.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(auth_router)
    app.include_router(deck_router)
    app.include_router(screen_router)
    app.include_router(ws_router)

    if CLIENT_DIST_DIR.exists():
        app.mount("/", StaticFiles(directory=str(CLIENT_DIST_DIR), html=True), name="pwa")
    else:
        @app.get("/", response_class=HTMLResponse, include_in_schema=False)
        async def diagnostic_index() -> HTMLResponse:
            return HTMLResponse(content=_PHASE1_DIAGNOSTIC_HTML)

    return app


app = create_app()


def main() -> None:
    _, port = settings.resolve_network()
    uvicorn.run(
        app,
        host=settings.host,
        port=port,
        log_level="info",
        ws_ping_interval=20,
        ws_ping_timeout=20,
    )


if __name__ == "__main__":
    main()
