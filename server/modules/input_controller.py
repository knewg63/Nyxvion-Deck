"""Low-latency touchpad, mouse, and keyboard input controller for Nyxvion Decks."""

from __future__ import annotations

import logging
import math
import threading
from typing import Iterable

from pynput.keyboard import Controller as KeyboardController, Key
from pynput.mouse import Button, Controller as MouseController

logger = logging.getLogger("nyxvion.input")

_MOUSE_BUTTONS: dict[str, Button] = {
    "left": Button.left,
    "right": Button.right,
    "middle": Button.middle,
}

_SPECIAL_KEYS: dict[str, Key] = {
    "enter": Key.enter,
    "return": Key.enter,
    "backspace": Key.backspace,
    "tab": Key.tab,
    "esc": Key.esc,
    "escape": Key.esc,
    "space": Key.space,
    "up": Key.up,
    "down": Key.down,
    "left": Key.left,
    "right": Key.right,
    "home": Key.home,
    "end": Key.end,
    "page_up": Key.page_up,
    "pageup": Key.page_up,
    "page_down": Key.page_down,
    "pagedown": Key.page_down,
    "delete": Key.delete,
    "del": Key.delete,
    "insert": Key.insert,
    "caps_lock": Key.caps_lock,
    "print_screen": Key.print_screen,
    "ctrl": Key.ctrl_l,
    "control": Key.ctrl_l,
    "ctrl_l": Key.ctrl_l,
    "ctrl_r": Key.ctrl_r,
    "alt": Key.alt_l,
    "alt_l": Key.alt_l,
    "alt_r": Key.alt_r,
    "alt_gr": Key.alt_gr,
    "shift": Key.shift_l,
    "shift_l": Key.shift_l,
    "shift_r": Key.shift_r,
    "win": Key.cmd,
    "cmd": Key.cmd,
    "super": Key.cmd,
    "meta": Key.cmd,
    "f1": Key.f1,
    "f2": Key.f2,
    "f3": Key.f3,
    "f4": Key.f4,
    "f5": Key.f5,
    "f6": Key.f6,
    "f7": Key.f7,
    "f8": Key.f8,
    "f9": Key.f9,
    "f10": Key.f10,
    "f11": Key.f11,
    "f12": Key.f12,
}


class InputController:
    """Thread-safe mouse/touchpad and keyboard controller with sub-pixel smoothing."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._mouse: MouseController | None = None
        self._keyboard: KeyboardController | None = None
        self._rem_x: float = 0.0
        self._rem_y: float = 0.0
        self._scroll_rem_x: float = 0.0
        self._scroll_rem_y: float = 0.0
        self._init_controllers()

    def _init_controllers(self) -> None:
        try:
            self._mouse = MouseController()
            self._keyboard = KeyboardController()
        except Exception as exc:
            logger.warning("Input controller initialized in degraded mode: %s", exc)

    def _ensure_ready(self) -> tuple[MouseController, KeyboardController]:
        if self._mouse is None or self._keyboard is None:
            self._init_controllers()
        if self._mouse is None or self._keyboard is None:
            raise RuntimeError("OS input backend is unavailable (no display server?).")
        return self._mouse, self._keyboard

    def move_relative(
        self,
        dx: float,
        dy: float,
        sensitivity: float = 1.4,
        acceleration: bool = True,
    ) -> None:
        """Move cursor relative to its current position with optional acceleration."""
        mouse, _ = self._ensure_ready()
        sens = max(0.1, min(sensitivity, 8.0))
        scaled_x = dx * sens
        scaled_y = dy * sens

        if acceleration:
            magnitude = math.hypot(dx, dy)
            accel_factor = 1.0 + min(magnitude * 0.035, 1.85)
            scaled_x *= accel_factor
            scaled_y *= accel_factor

        with self._lock:
            self._rem_x += scaled_x
            self._rem_y += scaled_y
            step_x = int(math.trunc(self._rem_x))
            step_y = int(math.trunc(self._rem_y))
            self._rem_x -= step_x
            self._rem_y -= step_y

        if step_x != 0 or step_y != 0:
            mouse.move(step_x, step_y)

    def move_absolute(
        self,
        norm_x: float,
        norm_y: float,
        screen_width: int,
        screen_height: int,
        left: int = 0,
        top: int = 0,
    ) -> tuple[int, int]:
        """Map normalized [0.0..1.0] touch coordinates to screen pixels (supports multi-monitor offsets)."""
        mouse, _ = self._ensure_ready()
        clamped_x = max(0.0, min(1.0, norm_x))
        clamped_y = max(0.0, min(1.0, norm_y))
        target_x = left + int(round(clamped_x * max(1, screen_width - 1)))
        target_y = top + int(round(clamped_y * max(1, screen_height - 1)))
        mouse.position = (target_x, target_y)
        return target_x, target_y

    def touch_click(
        self,
        norm_x: float,
        norm_y: float,
        screen_width: int,
        screen_height: int,
        left: int = 0,
        top: int = 0,
        button: str = "left",
        count: int = 1,
    ) -> None:
        """Move cursor to mapped monitor coordinate and click."""
        self.move_absolute(norm_x, norm_y, screen_width, screen_height, left=left, top=top)
        self.click(button=button, count=count)

    def touch_down(
        self,
        norm_x: float,
        norm_y: float,
        screen_width: int,
        screen_height: int,
        left: int = 0,
        top: int = 0,
        button: str = "left",
    ) -> None:
        """Move cursor to mapped monitor coordinate and press button."""
        self.move_absolute(norm_x, norm_y, screen_width, screen_height, left=left, top=top)
        self.mouse_down(button=button)

    def click(self, button: str = "left", count: int = 1) -> None:
        """Perform single or multi-click."""
        mouse, _ = self._ensure_ready()
        btn = _MOUSE_BUTTONS.get(button.lower(), Button.left)
        mouse.click(btn, max(1, min(count, 3)))

    def mouse_down(self, button: str = "left") -> None:
        """Press and hold a mouse button (used for drag & drop)."""
        mouse, _ = self._ensure_ready()
        btn = _MOUSE_BUTTONS.get(button.lower(), Button.left)
        mouse.press(btn)

    def mouse_up(self, button: str = "left") -> None:
        """Release a held mouse button."""
        mouse, _ = self._ensure_ready()
        btn = _MOUSE_BUTTONS.get(button.lower(), Button.left)
        mouse.release(btn)

    def scroll(self, dx: float = 0.0, dy: float = 0.0) -> None:
        """Scroll smoothly using fractional remainder accumulation."""
        mouse, _ = self._ensure_ready()
        with self._lock:
            self._scroll_rem_x += dx
            self._scroll_rem_y += dy
            sx = int(math.trunc(self._scroll_rem_x))
            sy = int(math.trunc(self._scroll_rem_y))
            self._scroll_rem_x -= sx
            self._scroll_rem_y -= sy

        if sx != 0 or sy != 0:
            mouse.scroll(sx, sy)

    @staticmethod
    def _resolve_key(key_name: str) -> Key | str:
        normalized = key_name.strip().lower()
        if normalized in _SPECIAL_KEYS:
            return _SPECIAL_KEYS[normalized]
        if len(key_name) == 1:
            return key_name
        raise ValueError(f"Unknown key identifier: {key_name!r}")

    def type_text(self, text: str) -> None:
        """Type Unicode text string directly."""
        if not text:
            return
        _, keyboard = self._ensure_ready()
        keyboard.type(text)

    def tap_key(self, key_name: str) -> None:
        """Press and release a single key or special key."""
        _, keyboard = self._ensure_ready()
        key = self._resolve_key(key_name)
        keyboard.press(key)
        keyboard.release(key)

    def hotkey(self, keys: Iterable[str]) -> None:
        """Execute a key combination (e.g. ['ctrl', 'c']) safely releasing modifiers."""
        _, keyboard = self._ensure_ready()
        resolved = [self._resolve_key(k) for k in keys if k and k.strip()]
        if not resolved:
            return

        pressed: list[Key | str] = []
        try:
            for key in resolved:
                keyboard.press(key)
                pressed.append(key)
        finally:
            for key in reversed(pressed):
                try:
                    keyboard.release(key)
                except Exception:
                    pass
