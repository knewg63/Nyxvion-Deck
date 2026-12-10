"""Stream Deck profile persistence and macro execution engine for Nyxvion Decks."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import logging
import os
import subprocess
import sys
import threading
import uuid
import webbrowser
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlparse

import websockets
from pydantic import BaseModel, Field

from server.config import DATA_DIR
from server.modules.input_controller import InputController

logger = logging.getLogger("nyxvion.deck")

ActionType = Literal["app", "url", "hotkey", "text", "sound", "obs"]


class DeckAction(BaseModel):
    type: ActionType
    target: str = ""
    args: list[str] = Field(default_factory=list)
    keys: list[str] = Field(default_factory=list)
    text: str = ""
    # OBS specific fields
    obs_url: str = "ws://127.0.0.1:4455"
    obs_password: str = ""
    scene_name: str = ""


class DeckButton(BaseModel):
    id: str = Field(default_factory=lambda: f"btn_{uuid.uuid4().hex[:8]}")
    slot: int = Field(ge=0, le=39)
    label: str = Field(min_length=1, max_length=32)
    icon: str = "zap"
    color: str = "#A1A1AA"
    action: DeckAction


class DeckProfile(BaseModel):
    id: str = Field(default_factory=lambda: f"prof_{uuid.uuid4().hex[:6]}")
    name: str = Field(min_length=1, max_length=40)
    rows: int = Field(default=3, ge=2, le=6)
    cols: int = Field(default=4, ge=2, le=6)
    buttons: list[DeckButton] = Field(default_factory=list)


class DeckStore(BaseModel):
    active_profile: str = "default"
    profiles: dict[str, DeckProfile] = Field(default_factory=dict)


def _default_store() -> DeckStore:
    return DeckStore(
        active_profile="default",
        profiles={
            "default": DeckProfile(
                id="default",
                name="Main Console",
                rows=3,
                cols=4,
                buttons=[
                    DeckButton(
                        id="btn_browser",
                        slot=0,
                        label="Browser",
                        icon="globe",
                        color="#E4E4E7",
                        action=DeckAction(type="url", target="https://google.com"),
                    ),
                    DeckButton(
                        id="btn_copy",
                        slot=1,
                        label="Copy",
                        icon="copy",
                        color="#A1A1AA",
                        action=DeckAction(type="hotkey", keys=["ctrl", "c"]),
                    ),
                    DeckButton(
                        id="btn_paste",
                        slot=2,
                        label="Paste",
                        icon="clipboard",
                        color="#A1A1AA",
                        action=DeckAction(type="hotkey", keys=["ctrl", "v"]),
                    ),
                    DeckButton(
                        id="btn_desktop",
                        slot=3,
                        label="Desktop",
                        icon="monitor",
                        color="#D4D4D8",
                        action=DeckAction(type="hotkey", keys=["win", "d"]),
                    ),
                    DeckButton(
                        id="btn_alttab",
                        slot=4,
                        label="Switch App",
                        icon="layers",
                        color="#A1A1AA",
                        action=DeckAction(type="hotkey", keys=["alt", "tab"]),
                    ),
                    DeckButton(
                        id="btn_snip",
                        slot=5,
                        label="Screenshot",
                        icon="camera",
                        color="#A1A1AA",
                        action=DeckAction(type="hotkey", keys=["win", "shift", "s"]),
                    ),
                    DeckButton(
                        id="btn_taskmgr",
                        slot=6,
                        label="Task Mgr",
                        icon="activity",
                        color="#A1A1AA",
                        action=DeckAction(type="hotkey", keys=["ctrl", "shift", "esc"]),
                    ),
                    DeckButton(
                        id="btn_undo",
                        slot=7,
                        label="Undo",
                        icon="undo",
                        color="#A1A1AA",
                        action=DeckAction(type="hotkey", keys=["ctrl", "z"]),
                    ),
                ],
            )
        },
    )


class StreamDeckManager:
    """Thread-safe Stream Deck JSON profile manager and macro executor."""

    def __init__(self, input_controller: InputController, profile_path: Path | None = None) -> None:
        self._lock = threading.Lock()
        self._input = input_controller
        self._path = profile_path or (DATA_DIR / "deck_profiles.json")
        self._store = self._load_or_init()

    def _load_or_init(self) -> DeckStore:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        if not self._path.exists():
            store = _default_store()
            self._save_unlocked(store)
            return store

        try:
            raw = json.loads(self._path.read_text(encoding="utf-8"))
            profiles_raw = raw.get("profiles", {})
            normalized_profiles: dict[str, Any] = {}
            for pid, pdata in profiles_raw.items():
                item = dict(pdata)
                item.setdefault("id", pid)
                normalized_profiles[pid] = item
            store = DeckStore.model_validate(
                {
                    "active_profile": raw.get("active_profile", "default"),
                    "profiles": normalized_profiles,
                }
            )
            if not store.profiles:
                store = _default_store()
                self._save_unlocked(store)
            elif store.active_profile not in store.profiles:
                store.active_profile = next(iter(store.profiles))
            return store
        except Exception as exc:
            logger.warning("Failed loading deck profiles (%s), restoring defaults.", exc)
            store = _default_store()
            self._save_unlocked(store)
            return store

    def _save_unlocked(self, store: DeckStore) -> None:
        tmp_path = self._path.with_suffix(".json.tmp")
        payload = store.model_dump(mode="json")
        tmp_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
        tmp_path.replace(self._path)

    # ------------------------------------------------------------------
    # Profile & Button CRUD
    # ------------------------------------------------------------------
    def get_store(self) -> dict[str, Any]:
        with self._lock:
            return self._store.model_dump(mode="json")

    def set_active_profile(self, profile_id: str) -> dict[str, Any]:
        with self._lock:
            if profile_id not in self._store.profiles:
                raise KeyError(f"Profile not found: {profile_id}")
            self._store.active_profile = profile_id
            self._save_unlocked(self._store)
            return self._store.model_dump(mode="json")

    def create_profile(self, name: str, rows: int = 3, cols: int = 4) -> DeckProfile:
        with self._lock:
            profile = DeckProfile(name=name.strip(), rows=rows, cols=cols, buttons=[])
            self._store.profiles[profile.id] = profile
            self._store.active_profile = profile.id
            self._save_unlocked(self._store)
            return profile

    def update_profile(self, profile_id: str, *, name: str | None = None, rows: int | None = None, cols: int | None = None) -> DeckProfile:
        with self._lock:
            profile = self._store.profiles.get(profile_id)
            if profile is None:
                raise KeyError(f"Profile not found: {profile_id}")
            if name is not None:
                profile.name = name.strip()[:40]
            if rows is not None:
                profile.rows = max(2, min(6, int(rows)))
            if cols is not None:
                profile.cols = max(2, min(6, int(cols)))
            max_slots = profile.rows * profile.cols
            profile.buttons = [b for b in profile.buttons if b.slot < max_slots]
            self._save_unlocked(self._store)
            return profile

    def upsert_button(self, profile_id: str, button: DeckButton) -> DeckProfile:
        with self._lock:
            profile = self._store.profiles.get(profile_id)
            if profile is None:
                raise KeyError(f"Profile not found: {profile_id}")
            max_slots = profile.rows * profile.cols
            if button.slot >= max_slots:
                raise ValueError(f"Slot {button.slot} exceeds grid capacity ({max_slots}).")

            # Replace matching button id or matching slot
            filtered = [b for b in profile.buttons if b.id != button.id and b.slot != button.slot]
            filtered.append(button)
            filtered.sort(key=lambda b: b.slot)
            profile.buttons = filtered
            self._save_unlocked(self._store)
            return profile

    def delete_button(self, profile_id: str, button_id: str) -> DeckProfile:
        with self._lock:
            profile = self._store.profiles.get(profile_id)
            if profile is None:
                raise KeyError(f"Profile not found: {profile_id}")
            before = len(profile.buttons)
            profile.buttons = [b for b in profile.buttons if b.id != button_id]
            if len(profile.buttons) == before:
                raise KeyError(f"Button not found: {button_id}")
            self._save_unlocked(self._store)
            return profile

    def find_button(self, button_id: str, profile_id: str | None = None) -> DeckButton:
        with self._lock:
            pid = profile_id or self._store.active_profile
            profile = self._store.profiles.get(pid)
            if profile is None:
                raise KeyError(f"Profile not found: {pid}")
            for btn in profile.buttons:
                if btn.id == button_id:
                    return btn
            raise KeyError(f"Button {button_id} not found in profile {pid}")

    # ------------------------------------------------------------------
    # Action Execution
    # ------------------------------------------------------------------
    async def execute_button(self, button_id: str, profile_id: str | None = None) -> dict[str, Any]:
        btn = self.find_button(button_id, profile_id)
        action = btn.action
        logger.info("Executing deck button '%s' (%s)", btn.label, action.type)

        if action.type == "hotkey":
            if not action.keys:
                raise ValueError("Hotkey action requires at least one key.")
            await asyncio.to_thread(self._input.hotkey, action.keys)
            return {"button_id": btn.id, "label": btn.label, "type": "hotkey", "ok": True}

        if action.type == "text":
            await asyncio.to_thread(self._input.type_text, action.text)
            return {"button_id": btn.id, "label": btn.label, "type": "text", "ok": True}

        if action.type == "url":
            url = action.target.strip()
            parsed = urlparse(url)
            if parsed.scheme not in {"http", "https"} or not parsed.netloc:
                raise ValueError(f"Invalid HTTP/HTTPS URL: {url!r}")
            await asyncio.to_thread(webbrowser.open, url)
            return {"button_id": btn.id, "label": btn.label, "type": "url", "ok": True}

        if action.type == "app":
            target = action.target.strip()
            if not target:
                raise ValueError("Application path or command is required.")
            await asyncio.to_thread(self._launch_app, target, action.args)
            return {"button_id": btn.id, "label": btn.label, "type": "app", "ok": True}

        if action.type == "sound":
            sound_path = action.target.strip()
            if not sound_path:
                raise ValueError("Sound file path is required.")
            await asyncio.to_thread(self._play_sound, sound_path)
            return {"button_id": btn.id, "label": btn.label, "type": "sound", "ok": True}

        if action.type == "obs":
            scene = (action.scene_name or action.target).strip()
            if not scene:
                raise ValueError("OBS scene name is required.")
            await self._switch_obs_scene(
                obs_url=action.obs_url or "ws://127.0.0.1:4455",
                password=action.obs_password,
                scene_name=scene,
            )
            return {"button_id": btn.id, "label": btn.label, "type": "obs", "scene": scene, "ok": True}

        raise ValueError(f"Unsupported action type: {action.type}")

    @staticmethod
    def _launch_app(target: str, args: list[str]) -> None:
        if sys.platform == "win32" and not args and Path(target).exists():
            os.startfile(target)  # type: ignore[attr-defined]
            return
        subprocess.Popen([target, *args], shell=False)

    @staticmethod
    def _play_sound(path_str: str) -> None:
        sound_file = Path(path_str)
        if not sound_file.exists():
            raise FileNotFoundError(f"Sound file not found: {path_str}")
        if sys.platform == "win32":
            if sound_file.suffix.lower() == ".wav":
                import winsound

                winsound.PlaySound(str(sound_file), winsound.SND_FILENAME | winsound.SND_ASYNC)
                return
            os.startfile(str(sound_file))  # type: ignore[attr-defined]
            return
        for player in ("paplay", "aplay", "ffplay"):
            try:
                cmd = [player, str(sound_file)]
                if player == "ffplay":
                    cmd = ["ffplay", "-nodisp", "-autoexit", "-loglevel", "quiet", str(sound_file)]
                subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return
            except FileNotFoundError:
                continue
        raise RuntimeError("No supported CLI audio player found (paplay/aplay/ffplay).")

    @staticmethod
    async def _switch_obs_scene(obs_url: str, password: str, scene_name: str) -> None:
        """Send SetCurrentProgramScene over OBS WebSocket v5."""
        try:
            async with websockets.connect(obs_url, open_timeout=2.5) as ws:
                hello_raw = await asyncio.wait_for(ws.recv(), timeout=2.5)
                hello = json.loads(hello_raw)
                auth_data = hello.get("d", {}).get("authentication")
                identify_d: dict[str, Any] = {"rpcVersion": 1}

                if auth_data and password:
                    secret_hash = hashlib.sha256((password + auth_data["salt"]).encode("utf-8")).digest()
                    secret = base64.b64encode(secret_hash).decode("utf-8")
                    auth_hash = hashlib.sha256((secret + auth_data["challenge"]).encode("utf-8")).digest()
                    identify_d["authentication"] = base64.b64encode(auth_hash).decode("utf-8")

                await ws.send(json.dumps({"op": 1, "d": identify_d}))
                identified_raw = await asyncio.wait_for(ws.recv(), timeout=2.5)
                identified = json.loads(identified_raw)
                if identified.get("op") != 2:
                    raise RuntimeError("OBS WebSocket authentication failed.")

                req_id = uuid.uuid4().hex[:8]
                await ws.send(
                    json.dumps(
                        {
                            "op": 6,
                            "d": {
                                "requestType": "SetCurrentProgramScene",
                                "requestId": req_id,
                                "requestData": {"sceneName": scene_name},
                            },
                        }
                    )
                )
                resp_raw = await asyncio.wait_for(ws.recv(), timeout=2.5)
                resp = json.loads(resp_raw)
                status_info = resp.get("d", {}).get("requestStatus", {})
                if not status_info.get("result", False):
                    comment = status_info.get("comment", "Unknown OBS error")
                    raise RuntimeError(f"OBS scene switch failed: {comment}")
        except OSError as exc:
            raise ConnectionError(f"Could not connect to OBS WebSocket at {obs_url}: {exc}") from exc
