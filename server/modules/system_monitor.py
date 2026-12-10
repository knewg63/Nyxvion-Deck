"""Real-time CPU, RAM, and GPU telemetry collector for Nyxvion Decks."""

from __future__ import annotations

import asyncio
import logging
import shutil
import time
from typing import Any

import psutil

logger = logging.getLogger("nyxvion.monitor")


class SystemMonitor:
    """Collects host CPU, memory, and optional NVIDIA GPU metrics without blocking the event loop."""

    def __init__(self) -> None:
        self._has_nvidia_smi = shutil.which("nvidia-smi") is not None
        # Prime psutil cpu_percent baseline so first real read is accurate.
        psutil.cpu_percent(interval=None)

    async def _query_nvidia_gpu(self) -> dict[str, Any] | None:
        if not self._has_nvidia_smi:
            return None
        try:
            proc = await asyncio.create_subprocess_exec(
                "nvidia-smi",
                "--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu",
                "--format=csv,noheader,nounits",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
            )
            stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=1.5)
            if proc.returncode != 0 or not stdout:
                return None
            first_line = stdout.decode("utf-8", errors="ignore").strip().splitlines()[0]
            parts = [p.strip() for p in first_line.split(",")]
            if len(parts) < 5:
                return None
            return {
                "name": parts[0],
                "utilization_percent": float(parts[1]),
                "vram_used_mb": float(parts[2]),
                "vram_total_mb": float(parts[3]),
                "temperature_c": float(parts[4]),
            }
        except Exception:
            return None

    async def collect_snapshot(self) -> dict[str, Any]:
        """Collect current system telemetry snapshot."""
        cpu_percent = psutil.cpu_percent(interval=None)
        cpu_freq = psutil.cpu_freq()
        mem = psutil.virtual_memory()
        battery = psutil.sensors_battery() if hasattr(psutil, "sensors_battery") else None
        gpu = await self._query_nvidia_gpu()

        return {
            "timestamp": time.time(),
            "cpu": {
                "percent": round(cpu_percent, 1),
                "cores_logical": psutil.cpu_count(logical=True) or 1,
                "freq_mhz": round(cpu_freq.current, 0) if cpu_freq else None,
            },
            "memory": {
                "percent": round(mem.percent, 1),
                "used_gb": round(mem.used / (1024**3), 2),
                "total_gb": round(mem.total / (1024**3), 2),
            },
            "gpu": gpu,
            "battery": (
                {
                    "percent": round(battery.percent, 1),
                    "plugged": bool(battery.power_plugged),
                }
                if battery is not None
                else None
            ),
        }
