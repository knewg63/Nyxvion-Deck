"""Low-latency multi-monitor screen capture and JPEG frame encoder for Nyxvion Decks."""

from __future__ import annotations

import io
import logging
import struct
from dataclasses import dataclass
from typing import Any, Callable

import mss
from PIL import Image

logger = logging.getLogger("nyxvion.screen")

# 12-byte compact binary frame header:
# Magic (2s = b"NX"), Frame ID (I), Width (H), Height (H), Reserved/Flags (H)
FRAME_HEADER_STRUCT = struct.Struct("!2sIHHH")
FRAME_MAGIC = b"NX"


@dataclass(frozen=True)
class MonitorInfo:
    index: int
    left: int
    top: int
    width: int
    height: int
    is_primary: bool

    def to_dict(self) -> dict[str, Any]:
        label = "Tüm Ekranlar" if self.index == 0 else f"Ekran {self.index}"
        if self.is_primary:
            label += " (Ana)"
        return {
            "index": self.index,
            "label": label,
            "left": self.left,
            "top": self.top,
            "width": self.width,
            "height": self.height,
            "is_primary": self.is_primary,
        }


class ScreenStreamer:
    """Captures monitor frames via mss and packs binary JPEG frames with low overhead."""

    def __init__(self, mss_factory: Callable[[], Any] | None = None) -> None:
        self._mss_factory = mss_factory or mss.MSS

    def create_capturer(self) -> Any:
        """Create a thread-local MSS capture instance (must be used on the calling thread)."""
        return self._mss_factory()

    def list_monitors(self) -> list[MonitorInfo]:
        """Enumerate physical and virtual displays currently active on the host."""
        try:
            with self.create_capturer() as sct:
                monitors: list[MonitorInfo] = []
                for idx, mon in enumerate(sct.monitors):
                    # Skip index 0 ("all monitors") if there is only 1 physical monitor
                    if idx == 0 and len(sct.monitors) <= 2:
                        continue
                    monitors.append(
                        MonitorInfo(
                            index=idx,
                            left=int(mon["left"]),
                            top=int(mon["top"]),
                            width=int(mon["width"]),
                            height=int(mon["height"]),
                            is_primary=(idx == 1),
                        )
                    )
                return monitors
        except Exception as exc:
            logger.warning("Failed listing monitors: %s", exc)
            return []

    def get_monitor(self, monitor_index: int = 1) -> MonitorInfo:
        """Resolve a specific monitor index, falling back to monitor 1 if out of range."""
        with self.create_capturer() as sct:
            total = len(sct.monitors)
            if total <= 1:
                raise RuntimeError("No display monitors detected.")
            idx = monitor_index if 0 <= monitor_index < total else 1
            mon = sct.monitors[idx]
            return MonitorInfo(
                index=idx,
                left=int(mon["left"]),
                top=int(mon["top"]),
                width=int(mon["width"]),
                height=int(mon["height"]),
                is_primary=(idx == 1),
            )

    @staticmethod
    def encode_frame(
        sct: Any,
        monitor_dict: dict[str, int],
        *,
        frame_id: int,
        quality: int = 65,
        max_width: int = 1280,
    ) -> tuple[bytes, int, int]:
        """Capture one frame and return (packed_binary_frame, stream_width, stream_height)."""
        raw = sct.grab(monitor_dict)
        img = Image.frombytes("RGB", raw.size, raw.bgra, "raw", "BGRX")

        orig_w, orig_h = img.size
        target_w, target_h = orig_w, orig_h
        if max_width > 0 and orig_w > max_width:
            ratio = max_width / float(orig_w)
            target_w = max_width
            target_h = max(1, int(round(orig_h * ratio)))
            img = img.resize((target_w, target_h), Image.Resampling.BILINEAR)

        buf = io.BytesIO()
        clamped_q = max(25, min(92, int(quality)))
        img.save(buf, format="JPEG", quality=clamped_q, optimize=False)
        jpeg_bytes = buf.getvalue()

        header = FRAME_HEADER_STRUCT.pack(FRAME_MAGIC, frame_id & 0xFFFFFFFF, target_w, target_h, 0)
        return header + jpeg_bytes, target_w, target_h

    @staticmethod
    def decode_frame_header(packet: bytes) -> tuple[int, int, int, bytes]:
        """Unpack a binary screen frame header and JPEG payload."""
        if len(packet) < FRAME_HEADER_STRUCT.size:
            raise ValueError("Packet shorter than header size.")
        magic, frame_id, width, height, _ = FRAME_HEADER_STRUCT.unpack_from(packet, 0)
        if magic != FRAME_MAGIC:
            raise ValueError(f"Invalid frame magic: {magic!r}")
        return frame_id, width, height, packet[FRAME_HEADER_STRUCT.size :]
