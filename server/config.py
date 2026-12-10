"""Configuration, LAN IP discovery, and available port probing for Nyxvion Decks."""

from __future__ import annotations

import ipaddress
import socket
from pathlib import Path
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


SERVER_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SERVER_DIR.parent
DATA_DIR = SERVER_DIR / "data"
CLIENT_DIST_DIR = PROJECT_ROOT / "client" / "dist"


def detect_local_ip() -> str:
    """Discover the primary LAN IPv4 address of this machine.

    Uses a non-connecting UDP socket probe so the OS routing table picks the
    active outbound interface, with a hostname-enumeration fallback.
    """
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.settimeout(0.5)
            # Does not transmit packets; instructs OS to resolve route.
            sock.connect(("8.8.8.8", 80))
            ip = sock.getsockname()[0]
            if ip and not ip.startswith("127."):
                return ip
    except OSError:
        pass

    try:
        _, _, ips = socket.gethostbyname_ex(socket.gethostname())
        private_candidates: list[str] = []
        for candidate in ips:
            if candidate.startswith("127."):
                continue
            try:
                addr = ipaddress.ip_address(candidate)
                if addr.is_private and not addr.is_link_local:
                    private_candidates.append(candidate)
            except ValueError:
                continue
        if private_candidates:
            # Prefer common home/office LAN ranges (192.168.x.x first)
            private_candidates.sort(key=lambda x: (not x.startswith("192.168."), not x.startswith("10."), x))
            return private_candidates[0]
    except OSError:
        pass

    return "127.0.0.1"


def find_available_port(host: str = "0.0.0.0", start_port: int = 8765, max_attempts: int = 50) -> int:
    """Find the first free TCP port starting at `start_port`."""
    for offset in range(max_attempts):
        port = start_port + offset
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            # Omit SO_REUSEADDR so Windows does not report already-bound ports as free.
            try:
                sock.bind((host, port))
                return port
            except OSError:
                continue
    raise RuntimeError(f"No available TCP port found in range {start_port}-{start_port + max_attempts - 1}")


class Settings(BaseSettings):
    """Runtime settings for Nyxvion Decks Desktop Server."""

    model_config = SettingsConfigDict(env_prefix="NYXVION_", env_file=".env", extra="ignore")

    app_name: str = "Nyxvion Decks"
    host: str = "0.0.0.0"
    base_port: int = Field(default=8765, ge=1024, le=65535)
    port: int = Field(default=0, description="0 = auto-discover starting at base_port")
    lan_ip: str = Field(default="", description="Empty = auto-detect LAN IP")

    pair_ttl_seconds: int = Field(default=300, ge=30, le=3600)
    session_ttl_hours: int = Field(default=12, ge=1, le=168)
    telemetry_interval_sec: float = Field(default=1.5, ge=0.5, le=30.0)

    power_dry_run: bool = Field(
        default=False,
        description="If True, power actions are logged without executing OS shutdown/sleep/lock.",
    )
    allow_localhost_qr_refresh: bool = True

    def resolve_network(self) -> tuple[str, int]:
        """Resolve and cache the active LAN IP and bound port."""
        if not self.lan_ip:
            self.lan_ip = detect_local_ip()
        if self.port == 0:
            self.port = find_available_port(self.host, self.base_port)
        return self.lan_ip, self.port


settings = Settings()
