"""REST & Binary WebSocket endpoints for Phase 3 low-latency screen mirroring."""

from __future__ import annotations

import asyncio
import json
import logging
import threading
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect

from server.api.routes_auth import get_current_device
from server.core.security import SecurityManager
from server.modules.input_controller import InputController
from server.modules.screen_streamer import ScreenStreamer

logger = logging.getLogger("nyxvion.screen_routes")

router = APIRouter(tags=["screen"])


@router.get("/api/screen/monitors", dependencies=[Depends(get_current_device)])
async def get_monitors(request: Request) -> dict[str, Any]:
    """List available host monitors (physical + virtual displays)."""
    streamer: ScreenStreamer = request.app.state.screen_streamer
    monitors = await asyncio.to_thread(streamer.list_monitors)
    return {
        "monitors": [m.to_dict() for m in monitors],
        "has_secondary": len([m for m in monitors if m.index > 0]) > 1,
    }


@router.websocket("/ws/screen")
async def screen_stream_ws(websocket: WebSocket) -> None:
    """Dedicated binary WebSocket for low-latency screen frame streaming & touch mapping."""
    app = websocket.app
    security: SecurityManager = app.state.security
    streamer: ScreenStreamer = app.state.screen_streamer
    input_ctrl: InputController = app.state.input_controller

    token = websocket.query_params.get("token", "").strip()
    try:
        device = security.verify_session_token(token)
    except HTTPException as exc:
        await websocket.close(code=4001, reason=str(exc.detail))
        return

    await websocket.accept()
    logger.info("Screen stream started for %s (%s)", device.device_name, device.device_id)

    config: dict[str, int] = {
        "monitor": int(websocket.query_params.get("monitor", 1)),
        "fps": max(10, min(60, int(websocket.query_params.get("fps", 45)))),
        "quality": max(25, min(92, int(websocket.query_params.get("quality", 62)))),
        "max_width": max(480, min(1920, int(websocket.query_params.get("max_width", 1280)))),
    }

    stop_async = asyncio.Event()
    stop_thread = threading.Event()
    send_lock = asyncio.Lock()
    # Item format: (kind: "frame" | "status", payload: bytes | dict, meta_update: dict | None)
    out_queue: asyncio.Queue[tuple[str, Any, dict[str, Any] | None]] = asyncio.Queue(maxsize=2)
    loop = asyncio.get_running_loop()

    def _enqueue_latest(item: tuple[str, Any, dict[str, Any] | None]) -> None:
        if out_queue.full():
            try:
                out_queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
        try:
            out_queue.put_nowait(item)
        except asyncio.QueueFull:
            pass

    def _capture_worker() -> None:
        """Dedicated single-thread MSS capture loop (required for Windows GDI thread safety)."""
        frame_id = 0
        last_monitor_idx = -1
        capture_paused = False
        try:
            with streamer.create_capturer() as sct:
                while not stop_thread.is_set():
                    t0 = time.perf_counter()
                    mon_idx = config["monitor"]
                    total = len(sct.monitors)
                    resolved_idx = mon_idx if 0 <= mon_idx < total else 1
                    mon_dict = sct.monitors[resolved_idx]

                    meta_update: dict[str, Any] | None = None
                    if resolved_idx != last_monitor_idx:
                        last_monitor_idx = resolved_idx
                        meta_update = {
                            "index": resolved_idx,
                            "left": int(mon_dict["left"]),
                            "top": int(mon_dict["top"]),
                            "width": int(mon_dict["width"]),
                            "height": int(mon_dict["height"]),
                            "is_primary": (resolved_idx == 1),
                            **config,
                        }

                    try:
                        frame_id += 1
                        packet, _, _ = streamer.encode_frame(
                            sct,
                            mon_dict,
                            frame_id=frame_id,
                            quality=config["quality"],
                            max_width=config["max_width"],
                        )
                        if capture_paused:
                            capture_paused = False
                            loop.call_soon_threadsafe(
                                _enqueue_latest,
                                ("status", {"available": True, "reason": ""}, meta_update),
                            )
                            meta_update = None
                        loop.call_soon_threadsafe(_enqueue_latest, ("frame", packet, meta_update))
                    except Exception as cap_exc:
                        if not capture_paused:
                            capture_paused = True
                            logger.debug("Transient capture pause: %s", cap_exc)
                            loop.call_soon_threadsafe(
                                _enqueue_latest,
                                (
                                    "status",
                                    {
                                        "available": False,
                                        "reason": "Ekran kilitli veya erişilemiyor — yeniden deneniyor...",
                                    },
                                    meta_update,
                                ),
                            )
                        stop_thread.wait(0.5)
                        continue

                    elapsed = time.perf_counter() - t0
                    target_interval = 1.0 / max(1, config["fps"])
                    sleep_for = target_interval - elapsed
                    if sleep_for > 0:
                        stop_thread.wait(sleep_for)
        except Exception as exc:
            logger.warning("Screen capture worker exited: %s", exc)
        finally:
            loop.call_soon_threadsafe(stop_async.set)

    async def _sender_loop() -> None:
        try:
            while not stop_async.is_set():
                get_task = asyncio.create_task(out_queue.get())
                stop_task = asyncio.create_task(stop_async.wait())
                done, pending = await asyncio.wait({get_task, stop_task}, return_when=asyncio.FIRST_COMPLETED)
                for p in pending:
                    p.cancel()
                if stop_async.is_set() and get_task not in done:
                    break
                kind, data, meta_update = get_task.result()
                async with send_lock:
                    if meta_update is not None:
                        await websocket.send_text(json.dumps({"type": "screen.meta", "payload": meta_update}))
                    if kind == "status":
                        await websocket.send_text(json.dumps({"type": "screen.status", "payload": data}))
                    else:
                        await asyncio.wait_for(websocket.send_bytes(data), timeout=0.5)
        except (WebSocketDisconnect, asyncio.TimeoutError):
            stop_async.set()
        except Exception as exc:
            logger.debug("Screen sender stopped: %s", exc)
            stop_async.set()

    async def _control_reader() -> None:
        """Listen for live stream config adjustments and direct touch-coordinate commands."""
        try:
            while not stop_async.is_set():
                raw = await websocket.receive_text()
                msg = json.loads(raw)
                if not isinstance(msg, dict):
                    continue
                msg_type = msg.get("type", "")
                payload = msg.get("payload") or {}

                if msg_type == "screen.config":
                    if "monitor" in payload:
                        config["monitor"] = int(payload["monitor"])
                    if "fps" in payload:
                        config["fps"] = max(10, min(60, int(payload["fps"])))
                    if "quality" in payload:
                        config["quality"] = max(25, min(92, int(payload["quality"])))
                    if "max_width" in payload:
                        config["max_width"] = max(480, min(1920, int(payload["max_width"])))
                    mon = await asyncio.to_thread(streamer.get_monitor, config["monitor"])
                    async with send_lock:
                        await websocket.send_text(
                            json.dumps({"type": "screen.meta", "payload": {**mon.to_dict(), **config}})
                        )
                    continue

                if msg_type.startswith("screen.touch_"):
                    mon = await asyncio.to_thread(streamer.get_monitor, config["monitor"])
                    nx = float(payload.get("x", 0.5))
                    ny = float(payload.get("y", 0.5))
                    button = str(payload.get("button", "left"))
                    if msg_type == "screen.touch_tap":
                        await asyncio.to_thread(
                            input_ctrl.touch_click,
                            nx,
                            ny,
                            mon.width,
                            mon.height,
                            mon.left,
                            mon.top,
                            button,
                            int(payload.get("count", 1)),
                        )
                    elif msg_type == "screen.touch_down":
                        await asyncio.to_thread(
                            input_ctrl.touch_down,
                            nx,
                            ny,
                            mon.width,
                            mon.height,
                            mon.left,
                            mon.top,
                            button,
                        )
                    elif msg_type == "screen.touch_move":
                        await asyncio.to_thread(
                            input_ctrl.move_absolute,
                            nx,
                            ny,
                            mon.width,
                            mon.height,
                            mon.left,
                            mon.top,
                        )
                    elif msg_type == "screen.touch_up":
                        await asyncio.to_thread(input_ctrl.mouse_up, button)
        except WebSocketDisconnect:
            stop_async.set()
        except Exception:
            stop_async.set()

    capture_task = asyncio.create_task(asyncio.to_thread(_capture_worker))
    sender_task = asyncio.create_task(_sender_loop())
    reader_task = asyncio.create_task(_control_reader())
    try:
        await asyncio.wait({capture_task, sender_task, reader_task}, return_when=asyncio.FIRST_COMPLETED)
    finally:
        stop_thread.set()
        stop_async.set()
        for task in (sender_task, reader_task):
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        try:
            await capture_task
        except Exception:
            pass
        try:
            await websocket.close()
        except Exception:
            pass
        logger.info("Screen stream closed for %s", device.device_id)
