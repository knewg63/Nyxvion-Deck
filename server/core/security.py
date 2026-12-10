"""One-time QR pairing tokens and JWT session authentication for Nyxvion Decks."""

from __future__ import annotations

import hmac
import secrets
import time
from dataclasses import dataclass, field
from typing import Optional

import jwt
from fastapi import HTTPException, status


@dataclass
class PairingChallenge:
    """Ephemeral single-use pairing credential shown via QR code and PIN."""

    token: str
    pin: str
    created_at: float
    expires_at: float
    consumed: bool = False

    @property
    def is_expired(self) -> bool:
        return time.time() > self.expires_at

    @property
    def seconds_remaining(self) -> int:
        return max(0, int(self.expires_at - time.time()))


@dataclass
class TrustedDevice:
    """Represents an authenticated mobile client session."""

    device_id: str
    device_name: str
    ip_address: str
    paired_at: float
    last_seen: float = field(default_factory=time.time)


class SecurityManager:
    """Manages one-time pairing tokens, session JWT issuance, and device revocation."""

    ALGORITHM = "HS256"

    def __init__(self, pair_ttl_seconds: int = 300, session_ttl_hours: int = 12) -> None:
        self._jwt_secret: str = secrets.token_urlsafe(48)
        self._pair_ttl_seconds = pair_ttl_seconds
        self._session_ttl_seconds = session_ttl_hours * 3600
        self._active_challenge: Optional[PairingChallenge] = None
        self._trusted_devices: dict[str, TrustedDevice] = {}

    def issue_pairing_challenge(self) -> PairingChallenge:
        """Generate a fresh single-use pairing token and 6-digit PIN."""
        now = time.time()
        challenge = PairingChallenge(
            token=secrets.token_urlsafe(24),
            pin=f"{secrets.randbelow(1_000_000):06d}",
            created_at=now,
            expires_at=now + self._pair_ttl_seconds,
            consumed=False,
        )
        self._active_challenge = challenge
        return challenge

    @property
    def active_challenge(self) -> Optional[PairingChallenge]:
        return self._active_challenge

    def consume_pairing(
        self,
        *,
        pair_token: Optional[str] = None,
        pin: Optional[str] = None,
        device_name: str = "Mobile Client",
        ip_address: str = "unknown",
    ) -> tuple[str, TrustedDevice]:
        """Validate a pairing token or PIN once, register the device, and return a Session JWT."""
        challenge = self._active_challenge
        if challenge is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="No active pairing challenge. Generate a new QR code on the PC.",
            )
        if challenge.consumed:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Pairing token has already been used. Refresh QR code to pair another device.",
            )
        if challenge.is_expired:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Pairing token expired. Refresh QR code on the PC.",
            )

        token_ok = bool(pair_token) and hmac.compare_digest(pair_token.strip(), challenge.token)
        pin_ok = bool(pin) and hmac.compare_digest(pin.strip(), challenge.pin)
        if not (token_ok or pin_ok):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid pairing token or PIN.",
            )

        challenge.consumed = True

        device_id = secrets.token_hex(8)
        now = time.time()
        clean_name = (device_name or "Mobile Client").strip()[:64]
        device = TrustedDevice(
            device_id=device_id,
            device_name=clean_name,
            ip_address=ip_address,
            paired_at=now,
            last_seen=now,
        )
        self._trusted_devices[device_id] = device

        payload = {
            "sub": device_id,
            "dev": clean_name,
            "iat": int(now),
            "exp": int(now + self._session_ttl_seconds),
            "jti": secrets.token_hex(8),
        }
        session_jwt = jwt.encode(payload, self._jwt_secret, algorithm=self.ALGORITHM)
        return session_jwt, device

    def verify_session_token(self, token: str) -> TrustedDevice:
        """Verify a Session JWT and confirm the device has not been revoked."""
        if not token:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Missing session token.",
            )
        try:
            claims = jwt.decode(token, self._jwt_secret, algorithms=[self.ALGORITHM])
        except jwt.ExpiredSignatureError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session expired. Please re-scan the QR code.",
            ) from exc
        except jwt.InvalidTokenError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid session token.",
            ) from exc

        device_id = claims.get("sub")
        device = self._trusted_devices.get(device_id)
        if device is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Device session revoked or server restarted.",
            )
        device.last_seen = time.time()
        return device

    def list_devices(self) -> list[TrustedDevice]:
        return list(self._trusted_devices.values())

    def revoke_device(self, device_id: str) -> bool:
        return self._trusted_devices.pop(device_id, None) is not None

    def revoke_all(self) -> int:
        count = len(self._trusted_devices)
        self._trusted_devices.clear()
        return count
