"""Real-time authenticated WebSocket command & telemetry router."""

from __future__ import annotations

import asyncio
import logging
import time
from typing import Any

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

from server.core.security import SecurityManager
from server.core.ws_manager import WebSocketManager
from server.modules.input_controller import InputController
from server.modules.media_controller import MediaController
from server.modules.power_manager import PowerManager
from server.modules.stream_deck import StreamDeckManager
from server.modules.system_monitor import SystemMonitor

logger = logging.getLogger("nyxvion.ws_router")

router = APIRouter(tags=["websocket"])


def _extract_ws_token(websocket: WebSocket) -> str:
    token = websocket.query_params.get("token", "").strip()
    if token:
        return token
    auth = websocket.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        return auth.split(" ", 1)[1].strip()
    return ""


async def _dispatch_command(
    *,
    msg: dict[str, Any],
    device_id: str,
    ws_manager: WebSocketManager,
    input_ctrl: InputController,
    media_ctrl: MediaController,
    power_mgr: PowerManager,
    sys_mon: SystemMonitor,
    deck_mgr: StreamDeckManager,
) -> dict[str, Any] | None:
    """Route an incoming JSON command to the appropriate hardware/system controller."""
    msg_type = str(msg.get("type", "")).strip()
    payload = msg.get("payload") or {}
    req_id = msg.get("req_id")

    if msg_type == "ping":
        ws_manager.mark_pong(device_id)
        return {"type": "pong", "ts": time.time(), "req_id": req_id}

    # --- Touchpad & Mouse ---
    if msg_type == "mouse.move":
        await asyncio.to_thread(
            input_ctrl.move_relative,
            float(payload.get("dx", 0.0)),
            float(payload.get("dy", 0.0)),
            float(payload.get("sensitivity", 1.4)),
            bool(payload.get("acceleration", True)),
        )
        return None  # High-frequency stream: omit ACK overhead

    if msg_type == "mouse.click":
        await asyncio.to_thread(
            input_ctrl.click,
            str(payload.get("button", "left")),
            int(payload.get("count", 1)),
        )
        return None

    if msg_type == "mouse.down":
        await asyncio.to_thread(input_ctrl.mouse_down, str(payload.get("button", "left")))
        return None

    if msg_type == "mouse.up":
        await asyncio.to_thread(input_ctrl.mouse_up, str(payload.get("button", "left")))
        return None

    if msg_type == "mouse.scroll":
        await asyncio.to_thread(
            input_ctrl.scroll,
            float(payload.get("dx", 0.0)),
            float(payload.get("dy", 0.0)),
        )
        return None

    # --- Keyboard ---
    if msg_type == "keyboard.type":
        await asyncio.to_thread(input_ctrl.type_text, str(payload.get("text", "")))
        return None

    if msg_type == "keyboard.tap":
        await asyncio.to_thread(input_ctrl.tap_key, str(payload.get("key", "")))
        return None

    if msg_type == "keyboard.hotkey":
        keys = payload.get("keys") or []
        await asyncio.to_thread(input_ctrl.hotkey, [str(k) for k in keys])
        return None

    # --- Media & Volume ---
    if msg_type == "media.action":
        result = await asyncio.to_thread(media_ctrl.media_action, str(payload.get("action", "")))
        return {"type": "media.ack", "payload": result, "req_id": req_id}

    if msg_type == "media.volume":
        if "level" in payload:
            state = await asyncio.to_thread(media_ctrl.set_volume, int(payload["level"]))
        elif "delta" in payload:
            state = await asyncio.to_thread(media_ctrl.step_volume, int(payload["delta"]))
        else:
            state = await asyncio.to_thread(media_ctrl.get_audio_state)
        await ws_manager.broadcast_json({"type": "media.state", "payload": state})
        return None

    if msg_type == "media.mute":
        muted = payload.get("muted", None)
        state = await asyncio.to_thread(media_ctrl.set_mute, muted)
        await ws_manager.broadcast_json({"type": "media.state", "payload": state})
        return None

    if msg_type == "media.sync":
        audio = await asyncio.to_thread(media_ctrl.get_audio_state)
        now_playing = await asyncio.to_thread(media_ctrl.get_now_playing)
        return {
            "type": "media.state",
            "payload": {**audio, "now_playing": now_playing},
            "req_id": req_id,
        }

    # --- Power Management ---
    if msg_type == "power.execute":
        action = str(payload.get("action", "")).lower()
        confirmed = bool(payload.get("confirmed", False))
        delay_seconds = int(payload.get("delay_seconds", 5))
        result = await asyncio.to_thread(
            power_mgr.execute,
            action,  # type: ignore[arg-type]
            confirmed,
            delay_seconds,
        )
        return {"type": "power.result", "payload": result, "req_id": req_id}

    # --- Stream Deck ---
    if msg_type == "deck.sync":
        return {"type": "deck.profiles", "payload": deck_mgr.get_store(), "req_id": req_id}

    if msg_type == "deck.execute":
        button_id = str(payload.get("button_id", ""))
        profile_id = payload.get("profile_id")
        result = await deck_mgr.execute_button(button_id, profile_id)
        return {"type": "deck.ack", "payload": result, "req_id": req_id}

    # --- System Telemetry ---
    if msg_type == "system.telemetry":
        snapshot = await sys_mon.collect_snapshot()
        return {"type": "system.telemetry", "payload": snapshot, "req_id": req_id}

    return {"type": "error", "payload": {"message": f"Unknown command type: {msg_type}"}, "req_id": req_id}


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    app = websocket.app
    security: SecurityManager = app.state.security
    ws_manager: WebSocketManager = app.state.ws_manager
    input_ctrl: InputController = app.state.input_controller
    media_ctrl: MediaController = app.state.media_controller
    power_mgr: PowerManager = app.state.power_manager
    sys_mon: SystemMonitor = app.state.system_monitor
    deck_mgr: StreamDeckManager = app.state.stream_deck

    token = _extract_ws_token(websocket)
    try:
        device = security.verify_session_token(token)
    except HTTPException as exc:
        await websocket.close(code=4001, reason=str(exc.detail))
        return

    await ws_manager.connect(websocket, device.device_id, device.device_name)

    try:
        audio_state = await asyncio.to_thread(media_ctrl.get_audio_state)
        now_playing = await asyncio.to_thread(media_ctrl.get_now_playing)
        telemetry = await sys_mon.collect_snapshot()
        deck_store = deck_mgr.get_store()

        await ws_manager.send_json(
            device.device_id,
            {
                "type": "welcome",
                "payload": {
                    "device_id": device.device_id,
                    "device_name": device.device_name,
                    "audio": audio_state,
                    "now_playing": now_playing,
                    "telemetry": telemetry,
                    "deck": deck_store,
                },
            },
        )

        while True:
            msg = await websocket.receive_json()
            if not isinstance(msg, dict):
                continue
            try:
                reply = await _dispatch_command(
                    msg=msg,
                    device_id=device.device_id,
                    ws_manager=ws_manager,
                    input_ctrl=input_ctrl,
                    media_ctrl=media_ctrl,
                    power_mgr=power_mgr,
                    sys_mon=sys_mon,
                    deck_mgr=deck_mgr,
                )
                if reply is not None:
                    await ws_manager.send_json(device.device_id, reply)
            except PermissionError as exc:
                await ws_manager.send_json(
                    device.device_id,
                    {"type": "error", "payload": {"message": str(exc)}, "req_id": msg.get("req_id")},
                )
            except Exception as exc:
                logger.exception("Error processing WS message %s", msg.get("type"))
                await ws_manager.send_json(
                    device.device_id,
                    {"type": "error", "payload": {"message": str(exc)}, "req_id": msg.get("req_id")},
                )
    except WebSocketDisconnect:
        pass
    finally:
        await ws_manager.disconnect(device.device_id, websocket)
