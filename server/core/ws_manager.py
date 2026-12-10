"""WebSocket connection registry, heartbeat tracking, and broadcast helpers."""

from __future__ import annotations

import asyncio
import logging
import time
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket

logger = logging.getLogger("nyxvion.ws")


@dataclass
class ConnectedClient:
    """Tracks an active authenticated WebSocket session."""

    device_id: str
    device_name: str
    websocket: WebSocket
    connected_at: float = field(default_factory=time.time)
    last_pong: float = field(default_factory=time.time)
    send_lock: asyncio.Lock = field(default_factory=asyncio.Lock)


class WebSocketManager:
    """Thread-safe / async-safe registry of connected mobile clients."""

    def __init__(self) -> None:
        self._clients: dict[str, ConnectedClient] = {}
        self._lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket, device_id: str, device_name: str) -> ConnectedClient:
        """Accept a WebSocket and replace any stale socket for the same device_id."""
        await websocket.accept()
        async with self._lock:
            existing = self._clients.get(device_id)
            if existing is not None:
                try:
                    await existing.websocket.close(code=4002, reason="Replaced by newer session")
                except Exception:
                    pass
            client = ConnectedClient(
                device_id=device_id,
                device_name=device_name,
                websocket=websocket,
            )
            self._clients[device_id] = client
        logger.info("Client connected: %s (%s)", device_name, device_id)
        return client

    async def disconnect(self, device_id: str, websocket: WebSocket | None = None) -> None:
        async with self._lock:
            existing = self._clients.get(device_id)
            if existing is None:
                return
            if websocket is not None and existing.websocket is not websocket:
                return
            self._clients.pop(device_id, None)
        logger.info("Client disconnected: %s", device_id)

    @property
    def client_count(self) -> int:
        return len(self._clients)

    def get_connected_summary(self) -> list[dict[str, Any]]:
        return [
            {
                "device_id": c.device_id,
                "device_name": c.device_name,
                "connected_at": c.connected_at,
                "last_pong": c.last_pong,
            }
            for c in self._clients.values()
        ]

    async def send_json(self, device_id: str, payload: dict[str, Any]) -> bool:
        client = self._clients.get(device_id)
        if client is None:
            return False
        try:
            async with client.send_lock:
                await client.websocket.send_json(payload)
            return True
        except Exception as exc:
            logger.debug("Failed sending JSON to %s: %s", device_id, exc)
            await self.disconnect(device_id, client.websocket)
            return False

    async def broadcast_json(self, payload: dict[str, Any]) -> None:
        """Broadcast a JSON message to all connected clients concurrently."""
        if not self._clients:
            return
        snapshot = list(self._clients.keys())
        await asyncio.gather(*(self.send_json(did, payload) for did in snapshot), return_exceptions=True)

    async def broadcast_bytes(self, data: bytes) -> None:
        """Broadcast binary frames (used for Phase 3 low-latency screen stream)."""
        if not self._clients:
            return
        snapshot = list(self._clients.values())

        async def _send(client: ConnectedClient) -> None:
            try:
                async with client.send_lock:
                    await client.websocket.send_bytes(data)
            except Exception:
                await self.disconnect(client.device_id, client.websocket)

        await asyncio.gather(*(_send(c) for c in snapshot), return_exceptions=True)

    def mark_pong(self, device_id: str) -> None:
        client = self._clients.get(device_id)
        if client is not None:
            client.last_pong = time.time()
