"""Authentication, QR pairing, and device session management endpoints."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

from server.core.qr_generator import build_pairing_url, generate_qr_png_bytes, render_terminal_qr
from server.core.security import SecurityManager, TrustedDevice
from server.core.ws_manager import WebSocketManager

router = APIRouter(prefix="/api", tags=["auth"])


class PairRequest(BaseModel):
    pair_token: Optional[str] = Field(default=None, description="One-time token from QR URL")
    pin: Optional[str] = Field(default=None, min_length=6, max_length=6, description="6-digit pairing PIN")
    device_name: str = Field(default="Mobile Device", max_length=64)


class PairResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    device_id: str
    device_name: str


def _is_localhost(request: Request) -> bool:
    client_host = request.client.host if request.client else ""
    return client_host in {"127.0.0.1", "::1", "localhost"}


def require_localhost(request: Request) -> None:
    if not _is_localhost(request):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This endpoint is restricted to localhost.",
        )


def extract_bearer_token(authorization: Optional[str] = Header(default=None)) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Bearer authorization header.",
        )
    return authorization.split(" ", 1)[1].strip()


def get_current_device(
    request: Request,
    token: str = Depends(extract_bearer_token),
) -> TrustedDevice:
    security: SecurityManager = request.app.state.security
    return security.verify_session_token(token)


@router.get("/health")
async def health_check(request: Request) -> dict[str, object]:
    ws_manager: WebSocketManager = request.app.state.ws_manager
    return {
        "status": "ok",
        "service": "Nyxvion Decks",
        "connected_clients": ws_manager.client_count,
    }


@router.post("/auth/pair", response_model=PairResponse)
async def pair_device(body: PairRequest, request: Request) -> PairResponse:
    """Exchange a one-time QR token or 6-digit PIN for a Session JWT."""
    security: SecurityManager = request.app.state.security
    client_ip = request.client.host if request.client else "unknown"
    jwt_token, device = security.consume_pairing(
        pair_token=body.pair_token,
        pin=body.pin,
        device_name=body.device_name,
        ip_address=client_ip,
    )
    return PairResponse(
        access_token=jwt_token,
        device_id=device.device_id,
        device_name=device.device_name,
    )


@router.get("/auth/verify")
async def verify_session(device: TrustedDevice = Depends(get_current_device)) -> dict[str, object]:
    return {
        "authenticated": True,
        "device_id": device.device_id,
        "device_name": device.device_name,
        "paired_at": device.paired_at,
    }


@router.post("/auth/refresh-qr", dependencies=[Depends(require_localhost)])
async def refresh_qr_challenge(request: Request) -> dict[str, object]:
    """Generate a fresh one-time pairing QR code (localhost only)."""
    security: SecurityManager = request.app.state.security
    lan_ip: str = request.app.state.lan_ip
    port: int = request.app.state.port

    challenge = security.issue_pairing_challenge()
    pair_url = build_pairing_url(lan_ip, port, challenge.token)

    print("\n[Nyxvion Decks] Refreshed Pairing QR Code:")
    print(render_terminal_qr(pair_url))
    print(f"URL: {pair_url}")
    print(f"PIN: {challenge.pin} (expires in {challenge.seconds_remaining}s)\n")

    return {
        "pair_url": pair_url,
        "pin": challenge.pin,
        "expires_in": challenge.seconds_remaining,
    }


@router.get("/qr", dependencies=[Depends(require_localhost)])
async def get_qr_png(request: Request) -> Response:
    """Return a PNG QR code for the active pairing challenge (localhost only)."""
    security: SecurityManager = request.app.state.security
    lan_ip: str = request.app.state.lan_ip
    port: int = request.app.state.port

    challenge = security.active_challenge
    if challenge is None or challenge.consumed or challenge.is_expired:
        challenge = security.issue_pairing_challenge()

    pair_url = build_pairing_url(lan_ip, port, challenge.token)
    png_bytes = generate_qr_png_bytes(pair_url)
    return Response(content=png_bytes, media_type="image/png")


@router.get("/auth/devices", dependencies=[Depends(require_localhost)])
async def list_paired_devices(request: Request) -> dict[str, object]:
    security: SecurityManager = request.app.state.security
    ws_manager: WebSocketManager = request.app.state.ws_manager
    return {
        "trusted_devices": [
            {
                "device_id": d.device_id,
                "device_name": d.device_name,
                "ip_address": d.ip_address,
                "paired_at": d.paired_at,
                "last_seen": d.last_seen,
            }
            for d in security.list_devices()
        ],
        "active_ws": ws_manager.get_connected_summary(),
    }


@router.delete("/auth/devices/{device_id}", dependencies=[Depends(require_localhost)])
async def revoke_device(device_id: str, request: Request) -> dict[str, object]:
    security: SecurityManager = request.app.state.security
    ws_manager: WebSocketManager = request.app.state.ws_manager
    revoked = security.revoke_device(device_id)
    await ws_manager.disconnect(device_id)
    return {"revoked": revoked, "device_id": device_id}
