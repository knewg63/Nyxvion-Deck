"""OS power management (shutdown, restart, sleep, lock) with safety confirmation."""

from __future__ import annotations

import ctypes
import logging
import subprocess
import sys
from typing import Literal

logger = logging.getLogger("nyxvion.power")

PowerAction = Literal["shutdown", "restart", "sleep", "lock", "abort"]


class PowerManager:
    """Executes guarded OS power actions on Windows and Linux."""

    def __init__(self, dry_run: bool = False) -> None:
        self._dry_run = dry_run
        self._platform = sys.platform

    def execute(self, action: PowerAction, confirmed: bool = False, delay_seconds: int = 5) -> dict[str, str | bool]:
        """Run a power action only when explicitly confirmed by the client."""
        if not confirmed and action != "abort":
            raise PermissionError("Power action rejected: explicit confirmation is required.")

        delay = max(0, min(int(delay_seconds), 60))
        logger.warning("Power action requested: action=%s dry_run=%s delay=%s", action, self._dry_run, delay)

        if self._dry_run:
            return {
                "action": action,
                "executed": True,
                "dry_run": True,
                "message": f"[DRY RUN] Simulated power action: {action}",
            }

        if self._platform == "win32":
            return self._execute_windows(action, delay)
        if self._platform.startswith("linux"):
            return self._execute_linux(action, delay)

        raise NotImplementedError(f"Power management is not implemented for platform {self._platform}")

    def _execute_windows(self, action: PowerAction, delay: int) -> dict[str, str | bool]:
        if action == "lock":
            ok = bool(ctypes.windll.user32.LockWorkStation())
            return {"action": action, "executed": ok, "dry_run": False, "message": "Workstation locked"}

        if action == "sleep":
            # SetSuspendState(Hibernate=0, ForceCritical=1, DisableWakeEvent=0)
            subprocess.Popen(["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0"])
            return {"action": action, "executed": True, "dry_run": False, "message": "Entering sleep mode"}

        if action == "shutdown":
            subprocess.run(["shutdown", "/s", "/t", str(delay)], check=True)
            return {"action": action, "executed": True, "dry_run": False, "message": f"Shutdown scheduled in {delay}s"}

        if action == "restart":
            subprocess.run(["shutdown", "/r", "/t", str(delay)], check=True)
            return {"action": action, "executed": True, "dry_run": False, "message": f"Restart scheduled in {delay}s"}

        if action == "abort":
            subprocess.run(["shutdown", "/a"], check=False)
            return {"action": action, "executed": True, "dry_run": False, "message": "Scheduled shutdown/restart aborted"}

        raise ValueError(f"Unknown power action: {action}")

    def _execute_linux(self, action: PowerAction, delay: int) -> dict[str, str | bool]:
        if action == "lock":
            subprocess.run(["loginctl", "lock-session"], check=True)
            return {"action": action, "executed": True, "dry_run": False, "message": "Session locked"}

        if action == "sleep":
            subprocess.run(["systemctl", "suspend"], check=True)
            return {"action": action, "executed": True, "dry_run": False, "message": "Entering suspend"}

        if action == "shutdown":
            minutes = max(0, delay // 60)
            subprocess.run(["shutdown", "-h", f"+{minutes}"], check=True)
            return {"action": action, "executed": True, "dry_run": False, "message": "Shutdown scheduled"}

        if action == "restart":
            minutes = max(0, delay // 60)
            subprocess.run(["shutdown", "-r", f"+{minutes}"], check=True)
            return {"action": action, "executed": True, "dry_run": False, "message": "Restart scheduled"}

        if action == "abort":
            subprocess.run(["shutdown", "-c"], check=False)
            return {"action": action, "executed": True, "dry_run": False, "message": "Scheduled shutdown/restart aborted"}

        raise ValueError(f"Unknown power action: {action}")
