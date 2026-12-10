"""Automated Phase 1 integration & security smoke tests for Nyxvion Decks."""

from __future__ import annotations

import os
import unittest
from unittest.mock import MagicMock

from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

# Ensure power actions never trigger real shutdowns during automated tests.
os.environ["NYXVION_POWER_DRY_RUN"] = "true"

from server.config import detect_local_ip, find_available_port, settings
from server.core.qr_generator import render_terminal_qr
from server.main import create_app
from server.modules.input_controller import InputController


class Phase1SmokeTests(unittest.TestCase):
    def setUp(self) -> None:
        settings.power_dry_run = True
        self.app = create_app()

    def test_network_discovery_and_qr(self) -> None:
        ip = detect_local_ip()
        self.assertTrue(len(ip.split(".")) == 4)
        port = find_available_port("127.0.0.1", 18765, max_attempts=20)
        self.assertGreaterEqual(port, 18765)

        qr_text = render_terminal_qr(f"http://{ip}:{port}/?pair=testtoken")
        self.assertIn("█", qr_text)

    def test_pairing_jwt_and_websocket_flow(self) -> None:
        with TestClient(self.app) as client:
            health = client.get("/api/health")
            self.assertEqual(health.status_code, 200)
            self.assertEqual(health.json()["status"], "ok")

            # Unauthorized WS must be rejected
            with self.assertRaises(WebSocketDisconnect) as ctx:
                with client.websocket_connect("/ws?token=invalid.jwt.token"):
                    pass
            self.assertEqual(ctx.exception.code, 4001)

            # Fetch active challenge from app state (simulating scanning terminal QR)
            challenge = self.app.state.security.active_challenge
            self.assertIsNotNone(challenge)

            # Wrong token must fail
            bad_pair = client.post("/api/auth/pair", json={"pair_token": "wrong-token"})
            self.assertEqual(bad_pair.status_code, 401)

            # Valid one-time pair token succeeds
            ok_pair = client.post(
                "/api/auth/pair",
                json={"pair_token": challenge.token, "device_name": "Pixel Test"},
            )
            self.assertEqual(ok_pair.status_code, 200)
            jwt_token = ok_pair.json()["access_token"]

            # Reusing the same one-time token must fail
            replay_pair = client.post(
                "/api/auth/pair",
                json={"pair_token": challenge.token, "device_name": "Attacker"},
            )
            self.assertEqual(replay_pair.status_code, 401)

            # Verify REST Bearer endpoint
            verify = client.get("/api/auth/verify", headers={"Authorization": f"Bearer {jwt_token}"})
            self.assertEqual(verify.status_code, 200)
            self.assertEqual(verify.json()["device_name"], "Pixel Test")

            # Connect WebSocket with issued JWT
            with client.websocket_connect(f"/ws?token={jwt_token}") as ws:
                welcome = ws.receive_json()
                self.assertEqual(welcome["type"], "welcome")
                self.assertEqual(welcome["payload"]["device_name"], "Pixel Test")
                self.assertIn("telemetry", welcome["payload"])

                ws.send_json({"type": "ping", "req_id": "p1"})
                pong = ws.receive_json()
                self.assertEqual(pong["type"], "pong")
                self.assertEqual(pong["req_id"], "p1")

                ws.send_json({"type": "system.telemetry", "req_id": "t1"})
                telem = ws.receive_json()
                self.assertEqual(telem["type"], "system.telemetry")
                self.assertIn("cpu", telem["payload"])
                self.assertIn("memory", telem["payload"])

                # Unconfirmed power action must return error
                ws.send_json({"type": "power.execute", "payload": {"action": "lock", "confirmed": False}, "req_id": "pw1"})
                err = ws.receive_json()
                self.assertEqual(err["type"], "error")

                # Confirmed power action in dry_run succeeds safely
                ws.send_json({"type": "power.execute", "payload": {"action": "lock", "confirmed": True}, "req_id": "pw2"})
                pwr = ws.receive_json()
                self.assertEqual(pwr["type"], "power.result")
                self.assertTrue(pwr["payload"]["dry_run"])
                self.assertTrue(pwr["payload"]["executed"])

                # Media sync returns current volume & mute state
                ws.send_json({"type": "media.sync", "req_id": "m1"})
                media = ws.receive_json()
                self.assertEqual(media["type"], "media.state")
                self.assertIn("volume", media["payload"])
                self.assertIn("muted", media["payload"])

            # Non-localhost client must be blocked from localhost-only /api/qr
            blocked_qr = client.get("/api/qr")
            self.assertEqual(blocked_qr.status_code, 403)

            # Localhost client can fetch PNG QR
            with TestClient(self.app, client=("127.0.0.1", 50000)) as local_client:
                qr_png = local_client.get("/api/qr")
                self.assertEqual(qr_png.status_code, 200)
                self.assertEqual(qr_png.headers["content-type"], "image/png")
                self.assertTrue(qr_png.content.startswith(b"\x89PNG"))

    def test_input_controller_subpixel_and_hotkey_release(self) -> None:
        ctrl = InputController()
        mock_mouse = MagicMock()
        mock_kb = MagicMock()
        ctrl._mouse = mock_mouse
        ctrl._keyboard = mock_kb

        # Two fractional moves accumulate into >= 1px movement
        ctrl.move_relative(0.4, 0.0, sensitivity=1.0, acceleration=False)
        mock_mouse.move.assert_not_called()
        ctrl.move_relative(0.7, 0.0, sensitivity=1.0, acceleration=False)
        mock_mouse.move.assert_called_once_with(1, 0)

        # Hotkey releases in reverse order even if an error happens mid-press
        ctrl.hotkey(["ctrl", "c"])
        self.assertEqual(mock_kb.press.call_count, 2)
        self.assertEqual(mock_kb.release.call_count, 2)


if __name__ == "__main__":
    unittest.main()
