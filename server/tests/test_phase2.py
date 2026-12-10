"""Automated Phase 2 integration tests: Stream Deck, OBS WS, REST CRUD, and PWA serving."""

from __future__ import annotations

import asyncio
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import websockets
from fastapi.testclient import TestClient

os.environ["NYXVION_POWER_DRY_RUN"] = "true"

from server.config import CLIENT_DIST_DIR, settings
from server.main import create_app
from server.modules.input_controller import InputController
from server.modules.stream_deck import DeckAction, DeckButton, StreamDeckManager


class Phase2StreamDeckTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.profile_path = Path(self._tmp.name) / "deck_profiles.json"
        self.mock_input = MagicMock(spec=InputController)
        self.deck = StreamDeckManager(input_controller=self.mock_input, profile_path=self.profile_path)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_profile_and_button_crud_persistence(self) -> None:
        store = self.deck.get_store()
        self.assertEqual(store["active_profile"], "default")
        self.assertTrue(self.profile_path.exists())

        prof = self.deck.create_profile("Gaming", rows=4, cols=5)
        self.assertEqual(self.deck.get_store()["active_profile"], prof.id)

        btn = DeckButton(
            id="btn_custom",
            slot=19,
            label="Clip",
            icon="video",
            color="#E4E4E7",
            action=DeckAction(type="hotkey", keys=["alt", "f10"]),
        )
        self.deck.upsert_button(prof.id, btn)

        # Resize grid smaller; slot 19 must be pruned cleanly
        resized = self.deck.update_profile(prof.id, rows=3, cols=4)
        self.assertEqual(len(resized.buttons), 0)

        # Re-add inside 3x4 bounds and verify reload from disk
        btn_small = DeckButton(
            id="btn_hi",
            slot=2,
            label="Hello",
            icon="zap",
            action=DeckAction(type="text", text="gg wp"),
        )
        self.deck.upsert_button(prof.id, btn_small)

        reloaded = StreamDeckManager(input_controller=self.mock_input, profile_path=self.profile_path)
        found = reloaded.find_button("btn_hi", prof.id)
        self.assertEqual(found.action.text, "gg wp")

        reloaded.delete_button(prof.id, "btn_hi")
        with self.assertRaises(KeyError):
            reloaded.find_button("btn_hi", prof.id)

    def test_macro_execution_and_obs_protocol(self) -> None:
        async def _run() -> None:
            # Hotkey execution
            res_hk = await self.deck.execute_button("btn_copy", "default")
            self.assertTrue(res_hk["ok"])
            self.mock_input.hotkey.assert_called_with(["ctrl", "c"])

            # URL execution (mock webbrowser.open)
            with patch("server.modules.stream_deck.webbrowser.open") as mock_open:
                res_url = await self.deck.execute_button("btn_browser", "default")
                self.assertTrue(res_url["ok"])
                mock_open.assert_called_once_with("https://google.com")

            # Invalid URL rejection
            bad_url_btn = DeckButton(
                id="btn_bad_url",
                slot=10,
                label="Bad",
                action=DeckAction(type="url", target="javascript:alert(1)"),
            )
            self.deck.upsert_button("default", bad_url_btn)
            with self.assertRaises(ValueError):
                await self.deck.execute_button("btn_bad_url", "default")

            # OBS WebSocket v5 scene switch against real in-process mock WS server
            received_scene: list[str] = []

            async def mock_obs_handler(ws):
                await ws.send(
                    json.dumps(
                        {
                            "op": 0,
                            "d": {
                                "obsWebSocketVersion": "5.3.0",
                                "authentication": {"challenge": "ch123", "salt": "sl456"},
                            },
                        }
                    )
                )
                identify = json.loads(await ws.recv())
                assert identify["op"] == 1
                assert "authentication" in identify["d"]
                await ws.send(json.dumps({"op": 2, "d": {"negotiatedRpcVersion": 1}}))
                req = json.loads(await ws.recv())
                assert req["op"] == 6
                assert req["d"]["requestType"] == "SetCurrentProgramScene"
                received_scene.append(req["d"]["requestData"]["sceneName"])
                await ws.send(
                    json.dumps(
                        {
                            "op": 7,
                            "d": {
                                "requestId": req["d"]["requestId"],
                                "requestStatus": {"result": True, "code": 100},
                            },
                        }
                    )
                )

            async with websockets.serve(mock_obs_handler, "127.0.0.1", 0) as obs_srv:
                obs_port = obs_srv.sockets[0].getsockname()[1]
                obs_btn = DeckButton(
                    id="btn_obs",
                    slot=9,
                    label="Live Scene",
                    icon="video",
                    action=DeckAction(
                        type="obs",
                        obs_url=f"ws://127.0.0.1:{obs_port}",
                        obs_password="secret",
                        scene_name="Gameplay",
                    ),
                )
                self.deck.upsert_button("default", obs_btn)
                res_obs = await self.deck.execute_button("btn_obs", "default")
                self.assertTrue(res_obs["ok"])
                self.assertEqual(received_scene, ["Gameplay"])

        asyncio.run(_run())


class Phase2ApiAndPwaIntegrationTests(unittest.TestCase):
    def setUp(self) -> None:
        settings.power_dry_run = True
        self._tmp = tempfile.TemporaryDirectory()
        self.app = create_app()

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_deck_rest_ws_and_built_pwa_serving(self) -> None:
        with TestClient(self.app) as client:
            # Swap in isolated temp deck store + mock input so test leaves deck_profiles.json untouched
            mock_input = MagicMock(spec=InputController)
            self.app.state.input_controller = mock_input
            self.app.state.stream_deck = StreamDeckManager(
                input_controller=mock_input,
                profile_path=Path(self._tmp.name) / "deck.json",
            )

            # Deck REST endpoints require auth
            unauth = client.get("/api/deck/profiles")
            self.assertEqual(unauth.status_code, 401)

            # Pair using PIN
            challenge = self.app.state.security.active_challenge
            pair = client.post(
                "/api/auth/pair",
                json={"pin": challenge.pin, "device_name": "Phase2 Phone"},
            )
            self.assertEqual(pair.status_code, 200)
            headers = {"Authorization": f"Bearer {pair.json()['access_token']}"}
            jwt_token = pair.json()["access_token"]

            # Create profile and button via REST
            created = client.post(
                "/api/deck/profiles",
                headers=headers,
                json={"name": "Editing", "rows": 3, "cols": 4},
            )
            self.assertEqual(created.status_code, 200)
            prof_id = created.json()["profile"]["id"]

            upserted = client.put(
                f"/api/deck/profiles/{prof_id}/buttons",
                headers=headers,
                json={
                    "id": "btn_cut",
                    "slot": 0,
                    "label": "Cut",
                    "icon": "zap",
                    "color": "#A1A1AA",
                    "action": {"type": "hotkey", "keys": ["ctrl", "x"]},
                },
            )
            self.assertEqual(upserted.status_code, 200)

            # Execute over WebSocket and verify ack + welcome deck payload
            with client.websocket_connect(f"/ws?token={jwt_token}") as ws:
                welcome = ws.receive_json()
                self.assertEqual(welcome["type"], "welcome")
                self.assertIn("deck", welcome["payload"])
                self.assertEqual(welcome["payload"]["deck"]["active_profile"], prof_id)

                ws.send_json(
                    {
                        "type": "deck.execute",
                        "payload": {"button_id": "btn_cut", "profile_id": prof_id},
                        "req_id": "d1",
                    }
                )
                ack = ws.receive_json()
                self.assertEqual(ack["type"], "deck.ack")
                self.assertTrue(ack["payload"]["ok"])
                mock_input.hotkey.assert_called_with(["ctrl", "x"])

            # Delete button via REST
            deleted = client.delete(f"/api/deck/profiles/{prof_id}/buttons/btn_cut", headers=headers)
            self.assertEqual(deleted.status_code, 200)

            # Verify compiled React PWA is served when client/dist exists
            self.assertTrue(CLIENT_DIST_DIR.exists(), f"Missing built PWA at {CLIENT_DIST_DIR}")
            index_resp = client.get("/")
            self.assertEqual(index_resp.status_code, 200)
            self.assertIn('<div id="root"></div>', index_resp.text)
            self.assertNotIn("Phase 1 Console", index_resp.text)

            manifest_resp = client.get("/manifest.json")
            self.assertEqual(manifest_resp.status_code, 200)
            self.assertEqual(manifest_resp.json()["background_color"], "#09090b")


if __name__ == "__main__":
    unittest.main()
