"""Cross-platform media transport, master volume, and now-playing metadata controller."""

from __future__ import annotations

import logging
import re
import subprocess
import sys
from typing import Any, Callable, TypeVar

from pynput.keyboard import Controller as KeyboardController, Key

logger = logging.getLogger("nyxvion.media")
T = TypeVar("T")


class MediaController:
    """Controls system master audio volume, mute state, and media playback."""

    def __init__(self) -> None:
        self._platform = sys.platform
        try:
            self._keyboard: KeyboardController | None = KeyboardController()
        except Exception as exc:
            logger.warning("Media keyboard fallback disabled: %s", exc)
            self._keyboard = None

    def _tap_media_key(self, key: Key) -> None:
        if self._keyboard is None:
            raise RuntimeError("Keyboard media backend is unavailable.")
        self._keyboard.press(key)
        self._keyboard.release(key)

    # ------------------------------------------------------------------
    # Windows Core Audio (pycaw) helpers
    # ------------------------------------------------------------------
    @staticmethod
    def _with_windows_volume(callback: Callable[[Any], T]) -> T:
        import comtypes
        from ctypes import POINTER, cast
        from comtypes import CLSCTX_ALL
        from pycaw.pycaw import AudioUtilities, IAudioEndpointVolume

        comtypes.CoInitialize()
        try:
            speakers = AudioUtilities.GetSpeakers()
            # pycaw >= 2024 exposes EndpointVolume directly on AudioDevice; older versions use Activate
            if hasattr(speakers, "EndpointVolume"):
                volume = speakers.EndpointVolume
            else:
                interface = speakers.Activate(IAudioEndpointVolume._iid_, CLSCTX_ALL, None)
                volume = cast(interface, POINTER(IAudioEndpointVolume))
            return callback(volume)
        finally:
            comtypes.CoUninitialize()

    # ------------------------------------------------------------------
    # Volume & Mute API
    # ------------------------------------------------------------------
    def get_audio_state(self) -> dict[str, Any]:
        """Return current master volume (0-100) and mute status."""
        if self._platform == "win32":
            try:
                def _read(vol: Any) -> dict[str, Any]:
                    level = int(round(vol.GetMasterVolumeLevelScalar() * 100))
                    muted = bool(vol.GetMute())
                    return {"volume": max(0, min(100, level)), "muted": muted, "supported": True}

                return self._with_windows_volume(_read)
            except Exception as exc:
                logger.debug("pycaw read failed: %s", exc)
                return {"volume": 50, "muted": False, "supported": False}

        if self._platform.startswith("linux"):
            try:
                out = subprocess.check_output(["pactl", "get-sink-volume", "@DEFAULT_SINK@"], text=True, timeout=1.5)
                mute_out = subprocess.check_output(["pactl", "get-sink-mute", "@DEFAULT_SINK@"], text=True, timeout=1.5)
                match = re.search(r"(\d+)%", out)
                vol = int(match.group(1)) if match else 50
                muted = "yes" in mute_out.lower()
                return {"volume": max(0, min(100, vol)), "muted": muted, "supported": True}
            except Exception:
                return {"volume": 50, "muted": False, "supported": False}

        return {"volume": 50, "muted": False, "supported": False}

    def set_volume(self, level: int) -> dict[str, Any]:
        """Set master volume to `level` (0-100)."""
        clamped = max(0, min(100, int(level)))

        if self._platform == "win32":
            try:
                def _write(vol: Any) -> dict[str, Any]:
                    vol.SetMasterVolumeLevelScalar(clamped / 100.0, None)
                    return {"volume": clamped, "muted": bool(vol.GetMute()), "supported": True}

                return self._with_windows_volume(_write)
            except Exception as exc:
                logger.warning("Failed setting Windows volume via pycaw: %s", exc)
                return {"volume": clamped, "muted": False, "supported": False}

        if self._platform.startswith("linux"):
            try:
                subprocess.run(
                    ["pactl", "set-sink-volume", "@DEFAULT_SINK@", f"{clamped}%"],
                    check=True,
                    timeout=1.5,
                )
                return self.get_audio_state()
            except Exception as exc:
                logger.warning("Failed setting Linux volume via pactl: %s", exc)
                return {"volume": clamped, "muted": False, "supported": False}

        return {"volume": clamped, "muted": False, "supported": False}

    def set_mute(self, muted: bool | None = None) -> dict[str, Any]:
        """Set or toggle master audio mute."""
        if self._platform == "win32":
            try:
                def _mute(vol: Any) -> dict[str, Any]:
                    target = (not bool(vol.GetMute())) if muted is None else bool(muted)
                    vol.SetMute(int(target), None)
                    level = int(round(vol.GetMasterVolumeLevelScalar() * 100))
                    return {"volume": level, "muted": target, "supported": True}

                return self._with_windows_volume(_mute)
            except Exception as exc:
                logger.debug("pycaw mute fallback to media key: %s", exc)
                self._tap_media_key(Key.media_volume_mute)
                return self.get_audio_state()

        if self._platform.startswith("linux"):
            try:
                arg = "toggle" if muted is None else ("1" if muted else "0")
                subprocess.run(["pactl", "set-sink-mute", "@DEFAULT_SINK@", arg], check=True, timeout=1.5)
                return self.get_audio_state()
            except Exception:
                self._tap_media_key(Key.media_volume_mute)
                return self.get_audio_state()

        self._tap_media_key(Key.media_volume_mute)
        return self.get_audio_state()

    def step_volume(self, delta: int) -> dict[str, Any]:
        """Adjust volume relatively by `delta` percentage points."""
        state = self.get_audio_state()
        if state["supported"]:
            return self.set_volume(state["volume"] + delta)
        key = Key.media_volume_up if delta >= 0 else Key.media_volume_down
        self._tap_media_key(key)
        return state

    # ------------------------------------------------------------------
    # Media Transport
    # ------------------------------------------------------------------
    def media_action(self, action: str) -> dict[str, Any]:
        """Trigger media playback control: play_pause, next, prev, stop."""
        normalized = action.strip().lower()
        key_map = {
            "play_pause": Key.media_play_pause,
            "play": Key.media_play_pause,
            "pause": Key.media_play_pause,
            "next": Key.media_next,
            "prev": Key.media_previous,
            "previous": Key.media_previous,
        }

        if self._platform.startswith("linux") and normalized in {"play_pause", "play", "pause", "next", "prev", "previous", "stop"}:
            playerctl_cmd = {
                "play_pause": "play-pause",
                "play": "play",
                "pause": "pause",
                "next": "next",
                "prev": "previous",
                "previous": "previous",
                "stop": "stop",
            }[normalized]
            try:
                subprocess.run(["playerctl", playerctl_cmd], check=True, timeout=1.0)
                return {"action": normalized, "ok": True}
            except Exception:
                pass

        if normalized in key_map:
            self._tap_media_key(key_map[normalized])
            return {"action": normalized, "ok": True}

        if normalized == "stop":
            # pynput Key lacks media_stop on some platforms; fallback gracefully
            return {"action": normalized, "ok": False, "detail": "Stop key unsupported on this OS"}

        raise ValueError(f"Unsupported media action: {action!r}")

    # ------------------------------------------------------------------
    # Now Playing Metadata (best-effort)
    # ------------------------------------------------------------------
    def get_now_playing(self) -> dict[str, Any]:
        """Return currently playing track metadata when supported by OS."""
        if self._platform.startswith("linux"):
            try:
                fmt = "{{title}}\t{{artist}}\t{{album}}\t{{status}}"
                raw = subprocess.check_output(["playerctl", "metadata", "--format", fmt], text=True, timeout=1.0).strip()
                parts = raw.split("\t")
                return {
                    "available": True,
                    "title": parts[0] if len(parts) > 0 else "",
                    "artist": parts[1] if len(parts) > 1 else "",
                    "album": parts[2] if len(parts) > 2 else "",
                    "status": parts[3] if len(parts) > 3 else "Unknown",
                }
            except Exception:
                pass

        # Windows SMTC requires winrt bindings (optional enhancement in Phase 2/3)
        return {
            "available": False,
            "title": None,
            "artist": None,
            "album": None,
            "status": None,
        }
