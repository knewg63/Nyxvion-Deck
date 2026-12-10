"""Automated Phase 3 tests: screen frame packing, multi-monitor mapping, and /ws/screen."""

from __future__ import annotations

import json
import os
import unittest
from unittest.mock import MagicMock

from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

os.environ["NYXVION_POWER_DRY_RUN"] = "true"

from server.config import settings
from server.main import create_app
from server.modules.input_controller import InputController
from server.modules.screen_streamer import ScreenStreamer


class _FakeRawImage:
    def __init__(self, width: int = 1600, height: int = 900) -> None:
        self.size = (width, height)
        self.bgra = bytes([30, 30, 36, 255]) * (width * height)


class _FakeMSS:
    def __init__(self) -> None:
        self.monitors = [
            {"left": 0, "top": 0, "width": 3840, "height": 1080},
            {"left": 0, "top": 0, "width": 1920, "height": 1080},
            {"left": 1920, "top": 0, "width": 1920, "height": 1080},
        ]

    def __enter__(self) -> "_FakeMSS":
        return self

    def __exit__(self, *args: object) -> None:
        return None

    def grab(self, monitor_dict: dict[str, int]) -> _FakeRawImage:
        return _FakeRawImage(monitor_dict["width"], monitor_dict["height"])


class Phase3ScreenStreamingTests(unittest.TestCase):
    def setUp(self) -> None:
        settings.power_dry_run = True

    def test_binary_frame_encoding_and_multimonitor_coordinate_mapping(self) -> None:
        streamer = ScreenStreamer(mss_factory=_FakeMSS)
        monitors = streamer.list_monitors()
        self.assertEqual(len(monitors), 3)

        packet, w, h = streamer.encode_frame(
            _FakeMSS(),
            {"left": 0, "top": 0, "width": 1920, "height": 1080},
            frame_id=42,
            quality=60,
            max_width=960,
        )
        self.assertEqual((w, h), (960, 540))
        frame_id, dec_w, dec_h, jpeg_bytes = streamer.decode_frame_header(packet)
        self.assertEqual(frame_id, 42)
        self.assertEqual((dec_w, dec_h), (960, 540))
        self.assertTrue(jpeg_bytes.startswith(b"\xff\xd8"))
        self.assertTrue(jpeg_bytes.endswith(b"\xff\xd9"))

        # Multi-monitor offset coordinate mapping
        ctrl = InputController()
        mock_mouse = MagicMock()
        ctrl._mouse = mock_mouse
        ctrl._keyboard = MagicMock()

        x, y = ctrl.move_absolute(0.5, 0.5, screen_width=1920, screen_height=1080, left=1920, top=100)
        self.assertEqual((x, y), (2880, 640))
        self.assertEqual(mock_mouse.position, (2880, 640))

    def test_screen_rest_and_binary_ws_stream(self) -> None:
        app = create_app()
        with TestClient(app) as client:
            # Unauthorized /api/screen/monitors -> 401
            self.assertEqual(client.get("/api/screen/monitors").status_code, 401)

            # Unauthorized /ws/screen -> 4001
            with self.assertRaises(WebSocketDisconnect) as ctx:
                with client.websocket_connect("/ws/screen?token=bad"):
                    pass
            self.assertEqual(ctx.exception.code, 4001)

            # First verify real monitor enumeration works on host
            challenge = app.state.security.active_challenge
            pair = client.post("/api/auth/pair", json={"pin": challenge.pin, "device_name": "Display Tab"})
            self.assertEqual(pair.status_code, 200)
            token = pair.json()["access_token"]
            headers = {"Authorization": f"Bearer {token}"}

            real_monitors = client.get("/api/screen/monitors", headers=headers)
            self.assertEqual(real_monitors.status_code, 200)
            self.assertIn("monitors", real_monitors.json())

            # Inject deterministic MSS factory + mock input controller to test streaming & touch mapping
            mock_input = MagicMock(spec=InputController)
            app.state.input_controller = mock_input
            app.state.screen_streamer = ScreenStreamer(mss_factory=_FakeMSS)

            with client.websocket_connect(f"/ws/screen?token={token}&monitor=2&fps=30&quality=50&max_width=640") as ws:
                meta_msg = json.loads(ws.receive_text())
                self.assertEqual(meta_msg["type"], "screen.meta")
                self.assertEqual(meta_msg["payload"]["left"], 1920)

                binary_frame = ws.receive_bytes()
                frame_id, width, height, jpeg_payload = ScreenStreamer.decode_frame_header(binary_frame)
                self.assertGreaterEqual(frame_id, 1)
                self.assertEqual((width, height), (640, 360))
                self.assertTrue(jpeg_payload.startswith(b"\xff\xd8"))

                # Touch tap maps normalized coords onto Monitor 2 (left=1920, width=1920, height=1080)
                ws.send_text(
                    json.dumps(
                        {
                            "type": "screen.touch_tap",
                            "payload": {"x": 0.25, "y": 0.75, "button": "left", "count": 1},
                        }
                    )
                )
                ws.send_text(json.dumps({"type": "screen.config", "payload": {"fps": 45}}))

                for _ in range(10):
                    ws.receive()
                    if mock_input.touch_click.called:
                        break
                self.assertTrue(mock_input.touch_click.called)
                args = mock_input.touch_click.call_args[0]
                self.assertAlmostEqual(args[0], 0.25)
                self.assertAlmostEqual(args[1], 0.75)
                self.assertEqual(args[2], 1920)
                self.assertEqual(args[3], 1080)
                self.assertEqual(args[4], 1920)


if __name__ == "__main__":
    unittest.main()
