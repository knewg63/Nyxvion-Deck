# Nyxvion Decks

Low-latency wireless PC controller, Stream Deck, and secondary display ecosystem over Wi-Fi/LAN.

## Features
- **Phase 1 (Core & Pairing):** LAN IP & free port auto-discovery, single-use QR/PIN pairing + JWT session auth, WebSocket command router, Precision Touchpad/Keyboard input, Media & Master Volume control, Hold-to-Confirm Power Management, and Live CPU/RAM/GPU telemetry.
- **Phase 2 (Matte Obsidian PWA & Stream Deck):** Industrial-minimalist dark React PWA (`client/`), multi-touch gesture engine, virtual keyboard, and customizable Stream Deck macro grid (`server/data/deck_profiles.json`) supporting apps (`.exe`), URLs, hotkeys, text macros, sound effects, and OBS WebSocket v5 scenes.
- **Phase 3 (Secondary Display):** Multi-monitor binary JPEG streaming over `/ws/screen` with live FPS/quality presets, landscape auto-fullscreen, and touch-to-screen coordinate mapping.

## Quick Start (Server)
### Windows (PowerShell)
```powershell
.\scripts\start_server.ps1
```

### Linux
```bash
./scripts/start_server.sh
```
