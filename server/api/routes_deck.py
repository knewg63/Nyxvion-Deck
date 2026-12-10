"""Authenticated Stream Deck profile CRUD & macro execution REST endpoints."""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from server.api.routes_auth import get_current_device
from server.core.security import TrustedDevice
from server.core.ws_manager import WebSocketManager
from server.modules.stream_deck import DeckAction, DeckButton, StreamDeckManager

router = APIRouter(prefix="/api/deck", tags=["deck"], dependencies=[Depends(get_current_device)])


class ProfileCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    rows: int = Field(default=3, ge=2, le=6)
    cols: int = Field(default=4, ge=2, le=6)


class ProfileUpdateRequest(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=40)
    rows: Optional[int] = Field(default=None, ge=2, le=6)
    cols: Optional[int] = Field(default=None, ge=2, le=6)


class ButtonUpsertRequest(BaseModel):
    id: Optional[str] = None
    slot: int = Field(ge=0, le=39)
    label: str = Field(min_length=1, max_length=32)
    icon: str = Field(default="zap", max_length=32)
    color: str = Field(default="#A1A1AA", max_length=24)
    action: DeckAction


def _get_deck(request: Request) -> StreamDeckManager:
    return request.app.state.stream_deck


async def _broadcast_profiles(request: Request) -> None:
    ws_manager: WebSocketManager = request.app.state.ws_manager
    deck: StreamDeckManager = request.app.state.stream_deck
    await ws_manager.broadcast_json({"type": "deck.profiles", "payload": deck.get_store()})


@router.get("/profiles")
async def get_profiles(request: Request) -> dict[str, object]:
    return _get_deck(request).get_store()


@router.post("/profiles")
async def create_profile(body: ProfileCreateRequest, request: Request) -> dict[str, object]:
    deck = _get_deck(request)
    profile = deck.create_profile(name=body.name, rows=body.rows, cols=body.cols)
    await _broadcast_profiles(request)
    return {"profile": profile.model_dump(mode="json"), "store": deck.get_store()}


@router.post("/profiles/{profile_id}/activate")
async def activate_profile(profile_id: str, request: Request) -> dict[str, object]:
    deck = _get_deck(request)
    try:
        store = deck.set_active_profile(profile_id)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    await _broadcast_profiles(request)
    return store


@router.put("/profiles/{profile_id}")
async def update_profile(profile_id: str, body: ProfileUpdateRequest, request: Request) -> dict[str, object]:
    deck = _get_deck(request)
    try:
        profile = deck.update_profile(profile_id, name=body.name, rows=body.rows, cols=body.cols)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    await _broadcast_profiles(request)
    return {"profile": profile.model_dump(mode="json"), "store": deck.get_store()}


@router.put("/profiles/{profile_id}/buttons")
async def upsert_button(profile_id: str, body: ButtonUpsertRequest, request: Request) -> dict[str, object]:
    deck = _get_deck(request)
    btn_kwargs = body.model_dump(exclude_none=True)
    btn = DeckButton(**btn_kwargs)
    try:
        profile = deck.upsert_button(profile_id, btn)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    await _broadcast_profiles(request)
    return {"button": btn.model_dump(mode="json"), "profile": profile.model_dump(mode="json"), "store": deck.get_store()}


@router.delete("/profiles/{profile_id}/buttons/{button_id}")
async def delete_button(profile_id: str, button_id: str, request: Request) -> dict[str, object]:
    deck = _get_deck(request)
    try:
        profile = deck.delete_button(profile_id, button_id)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    await _broadcast_profiles(request)
    return {"profile": profile.model_dump(mode="json"), "store": deck.get_store()}


@router.post("/execute/{button_id}")
async def execute_button(
    button_id: str,
    request: Request,
    profile_id: Optional[str] = None,
    device: TrustedDevice = Depends(get_current_device),
) -> dict[str, object]:
    deck = _get_deck(request)
    try:
        return await deck.execute_button(button_id, profile_id)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
