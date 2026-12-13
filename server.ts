import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import QRCode from 'qrcode';

import { AuthError, SecurityManager } from './backend/security.ts';
import type { TrustedDevice } from './backend/security.ts';
import {
  DeckNotFoundError,
  DeckValidationError,
  StreamDeckManager,
} from './backend/deckManager.ts';
import { SystemMonitor } from './backend/systemMonitor.ts';
import { MediaController } from './backend/mediaController.ts';
import { PowerManager, PowerPermissionError } from './backend/powerManager.ts';
import { VirtualDesktopController } from './backend/virtualDesktop.ts';
import {
  AgentBridge,
  buildAndroidApkZip,
  buildDesktopAppZip,
  generateAgentPythonScript,
  generateWindowsBatScript,
  sanitizeAgentTarget,
  validateExeDownloadUrl,
} from './backend/agentBridge.ts';
import { AgentRoomRegistry } from './backend/agentRooms.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PAIR_TTL_SECONDS = Number(process.env.NYXVION_PAIR_TTL_SECONDS || 300);
const SESSION_TTL_HOURS = Number(process.env.NYXVION_SESSION_TTL_HOURS || 12);
const TELEMETRY_INTERVAL_MS = Number(process.env.NYXVION_TELEMETRY_INTERVAL_MS || 1500);
const DIST_DIR = path.resolve(__dirname, 'dist');
const DESKTOP_APP_DIR = path.resolve(__dirname, 'desktop-app');
const MOBILE_APK_DIR = path.resolve(__dirname, 'mobile-apk');
const DECK_DATA_PATH = path.resolve(__dirname, 'data', 'deck_profiles.json');
const SESSION_DATA_PATH = path.resolve(__dirname, 'data', 'sessions.json');
const LEGACY_AGENT_ID = 'legacy_default';
const DEFAULT_DESKTOP_EXE_URL =
  'https://github.com/knewg63/Nyxvion-Deck/releases/download/pc/NyxvionDecks.exe';
const DEFAULT_ANDROID_APK_URL =
  'https://github.com/knewg63/Nyxvion-Deck/releases/download/android/NyxvionDecks.apk';

function resolveExeDownloadUrl(): string {
  return validateExeDownloadUrl(process.env.NYXVION_DESKTOP_EXE_URL) || DEFAULT_DESKTOP_EXE_URL;
}

function resolveApkDownloadUrl(): string {
  return validateExeDownloadUrl(process.env.NYXVION_ANDROID_APK_URL) || DEFAULT_ANDROID_APK_URL;
}

interface AuthedRequest extends Request {
  device?: TrustedDevice;
}

interface ConnectedClient {
  ws: WebSocket;
  deviceId: string;
  deviceName: string;
  targetAgentId: string | null;
  connectedAt: number;
  lastPongAt: number;
}

interface ScreenViewerEntry {
  deviceId: string;
  targetAgentId: string | null;
}

function getHttpBaseUrlFromHeaders(protoRaw: string, hostRaw: string): string {
  const configuredBase = String(process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (configuredBase) return configuredBase;
  const proto = protoRaw.toLowerCase() === 'https' ? 'https' : 'http';
  const host = hostRaw.trim() || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function buildPairingUrl(req: Request, token: string): string {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const base = getHttpBaseUrlFromHeaders(forwardedProto || req.protocol || 'http', req.get('host') || '');
  return `${base}/?pair=${encodeURIComponent(token)}`;
}

async function renderQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 220,
    margin: 2,
    color: {
      dark: '#ececee',
      light: '#0c0c0e',
    },
  });
}

async function startServer(): Promise<void> {
  const security = new SecurityManager(
    PAIR_TTL_SECONDS,
    SESSION_TTL_HOURS * 3600,
    SESSION_DATA_PATH
  );
  const virtualDesktop = new VirtualDesktopController();
  const deckManager = new StreamDeckManager(DECK_DATA_PATH, virtualDesktop);
  const systemMonitor = new SystemMonitor();
  const mediaController = new MediaController();
  const powerManager = new PowerManager(true);
  const agentBridge = new AgentBridge(process.env.NYXVION_AGENT_KEY);
  const agentRooms = new AgentRoomRegistry(Math.max(300, PAIR_TTL_SECONDS * 2));

  const initialChallenge = security.issuePairingChallenge();
  console.log(
    `[Nyxvion Decks] Server starting on http://${HOST}:${PORT} | Demo PIN: ${initialChallenge.pin}`
  );

  const clients = new Map<string, ConnectedClient>();
  const screenViewers = new Map<WebSocket, ScreenViewerEntry>();
  const roomSockets = new Map<string, WebSocket>();
  const roomBaseUrls = new Map<string, string>();

  function getAgentStatusFor(agentId: string | null) {
    if (agentId === LEGACY_AGENT_ID) {
      return agentBridge.getPublicStatus();
    }
    return agentRooms.getPublicStatus(agentId);
  }

  function getMonitorsFor(agentId: string | null) {
    if (agentId === LEGACY_AGENT_ID) {
      return agentBridge.getMonitors();
    }
    return agentRooms.getMonitors(agentId);
  }

  function hasFreshFramesFor(agentId: string | null) {
    if (agentId === LEGACY_AGENT_ID) {
      return agentBridge.hasFreshFrames();
    }
    return agentId ? agentRooms.hasFreshFrames(agentId) : false;
  }

  function sendToAgent(
    agentId: string | null,
    type: string,
    payload: Record<string, unknown> = {}
  ): boolean {
    if (!agentId) return false;
    const ws = roomSockets.get(agentId);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
      return true;
    }
    return false;
  }

  function countRoomClients(agentId: string): number {
    let count = 0;
    for (const c of clients.values()) {
      if (c.targetAgentId === agentId && c.ws.readyState === WebSocket.OPEN) {
        count += 1;
      }
    }
    return count;
  }

  function notifyAgentClientCount(agentId: string | null): void {
    if (!agentId || agentId === LEGACY_AGENT_ID) return;
    sendToAgent(agentId, 'agent.clients', { count: countRoomClients(agentId) });
  }

  function notifyAgentStreamDemand(agentId: string | null): void {
    if (!agentId) return;
    let active = false;
    for (const viewer of screenViewers.values()) {
      if (viewer.targetAgentId === agentId) {
        active = true;
        break;
      }
    }
    sendToAgent(agentId, 'agent.stream_demand', { active });
  }

  function pushRoomPairingToAgent(agentId: string, pairing: { agent_id: string; pin: string; pair_token: string; expires_in: number }): void {
    const base = roomBaseUrls.get(agentId) || getHttpBaseUrlFromHeaders('https', 'deck.nyxvion.com');
    const pairUrl = `${base}/?pair=${encodeURIComponent(pairing.pair_token)}`;
    sendToAgent(agentId, 'agent.pairing', {
      ...pairing,
      pair_url: pairUrl,
    });
  }

  function broadcastToAgentRoom(agentId: string | null, message: Record<string, unknown>): void {
    const serialized = JSON.stringify(message);
    for (const [deviceId, client] of clients.entries()) {
      if (client.targetAgentId !== agentId) continue;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      } else {
        clients.delete(deviceId);
      }
    }
  }

  function broadcastAgentStatusFor(agentId: string): void {
    broadcastToAgentRoom(agentId, {
      type: 'agent.status',
      payload: getAgentStatusFor(agentId),
    });
  }

  function getAgentTarget(req: Request) {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const proto = forwardedProto || req.protocol || 'http';
    const host = req.get('host') || `localhost:${PORT}`;
    return sanitizeAgentTarget(proto, host, process.env.APP_URL);
  }

  function broadcastJson(message: Record<string, unknown>): void {
    const serialized = JSON.stringify(message);
    for (const [deviceId, client] of clients.entries()) {
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(serialized);
      } else {
        clients.delete(deviceId);
      }
    }
  }

  function sendJson(ws: WebSocket, message: Record<string, unknown>): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }

  let lastDesktopMoveBroadcast = 0;
  function broadcastDesktopState(throttled = false): void {
    if (clients.size === 0) return;
    if (throttled) {
      const now = Date.now();
      if (now - lastDesktopMoveBroadcast < 45) return;
      lastDesktopMoveBroadcast = now;
    }
    broadcastToAgentRoom(null, { type: 'desktop.state', payload: virtualDesktop.getState() });
  }

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  function requireDevice(req: AuthedRequest, res: Response, next: NextFunction): void {
    const header = req.headers.authorization || '';
    if (!header.toLowerCase().startsWith('bearer ')) {
      res.status(401).json({ detail: 'Yetkilendirme başlığı eksik.' });
      return;
    }
    const token = header.slice(7).trim();
    try {
      req.device = security.verifySessionToken(token);
      next();
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({ detail: err.message });
        return;
      }
      res.status(401).json({ detail: 'Geçersiz oturum anahtarı.' });
    }
  }

  // ── Health & Auth Routes ───────────────────────────────────────────────

  app.get('/api/health', (_req, res) => {
    const legacyUp = agentBridge.getPublicStatus().connected ? 1 : 0;
    const connectedRooms = agentRooms.connectedRoomCount() + legacyUp;
    res.json({
      status: 'ok',
      service: 'Nyxvion Decks',
      connected_clients: clients.size,
      agent_connected: connectedRooms > 0,
      connected_rooms: connectedRooms,
      exe_download_url: resolveExeDownloadUrl(),
      apk_download_url: resolveApkDownloadUrl(),
    });
  });

  app.get('/api/auth/pairing-info', async (req, res) => {
    const challenge = security.getActiveChallenge(true)!;
    const pairUrl = buildPairingUrl(req, challenge.token);
    const qrDataUrl = await renderQrDataUrl(pairUrl);
    res.json({
      pin: challenge.pin,
      pair_token: challenge.token,
      pair_url: pairUrl,
      qr_data_url: qrDataUrl,
      expires_in: security.secondsRemaining(challenge),
      mode: 'demo',
    });
  });

  app.get('/api/qr', async (req, res) => {
    const challenge = security.getActiveChallenge(true)!;
    const pairUrl = buildPairingUrl(req, challenge.token);
    const png = await QRCode.toBuffer(pairUrl, {
      type: 'png',
      width: 260,
      margin: 2,
      color: { dark: '#09090b', light: '#ffffff' },
    });
    res.setHeader('Content-Type', 'image/png');
    res.send(png);
  });

  app.post('/api/auth/pair', (req, res) => {
    const body = req.body || {};
    const pairToken = typeof body.pair_token === 'string' ? body.pair_token : null;
    const pin = typeof body.pin === 'string' ? body.pin : null;
    const deviceName = typeof body.device_name === 'string' ? body.device_name : 'Mobil Konsol';
    const ipAddress = req.ip || 'unknown';

    try {
      // 1) Try private per-PC room pairing first (QR or 6-digit PIN from NyxvionDecks.exe)
      const roomMatch = agentRooms.consumePairing({ pin, pairToken });
      if (roomMatch) {
        security.checkRateLimit(ipAddress);
        const { accessToken, device } = security.issueDeviceSession({
          deviceName,
          ipAddress,
          targetAgentId: roomMatch.room.agentId,
        });
        pushRoomPairingToAgent(roomMatch.room.agentId, roomMatch.nextPairing);
        res.json({
          access_token: accessToken,
          token_type: 'bearer',
          device_id: device.device_id,
          device_name: device.device_name,
          target_agent_id: roomMatch.room.agentId,
          agent_hostname: roomMatch.room.info.hostname,
        });
        return;
      }

      // 2) Fallback: virtual sandbox demo pairing (never exposes other users' PC rooms)
      const { accessToken, device } = security.consumePairing({
        pairToken,
        pin,
        deviceName,
        ipAddress,
        targetAgentId: agentBridge.getPublicStatus().connected ? LEGACY_AGENT_ID : null,
      });
      res.json({
        access_token: accessToken,
        token_type: 'bearer',
        device_id: device.device_id,
        device_name: device.device_name,
        target_agent_id: device.target_agent_id,
      });
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({ detail: err.message });
        return;
      }
      res.status(400).json({ detail: 'Eşleştirme başarısız.' });
    }
  });

  app.post('/api/auth/pair-pc', requireDevice, (req: AuthedRequest, res) => {
    const body = req.body || {};
    const pairToken = typeof body.pair_token === 'string' ? body.pair_token : null;
    const pin = typeof body.pin === 'string' ? body.pin : null;
    const device = req.device!;

    try {
      security.checkRateLimit(req.ip || 'unknown');
      const roomMatch = agentRooms.consumePairing({ pin, pairToken });
      if (!roomMatch) {
        res.status(401).json({
          detail: 'Geçersiz veya süresi dolmuş PC kodu. Bilgisayarındaki NyxvionDecks.exe penceresindeki kodu kontrol et.',
        });
        return;
      }

      const prevAgentId = device.target_agent_id;
      const newAgentId = roomMatch.room.agentId;
      security.bindDeviceToAgent(device.device_id, newAgentId);

      // Live-rebind active control and screen WebSockets for this device
      const activeClient = clients.get(device.device_id);
      if (activeClient) {
        activeClient.targetAgentId = newAgentId;
        sendJson(activeClient.ws, {
          type: 'agent.status',
          payload: getAgentStatusFor(newAgentId),
        });
      }
      for (const viewer of screenViewers.values()) {
        if (viewer.deviceId === device.device_id) {
          viewer.targetAgentId = newAgentId;
        }
      }

      pushRoomPairingToAgent(newAgentId, roomMatch.nextPairing);
      notifyAgentClientCount(prevAgentId);
      notifyAgentClientCount(newAgentId);
      notifyAgentStreamDemand(prevAgentId);
      notifyAgentStreamDemand(newAgentId);

      res.json({
        bound: true,
        target_agent_id: newAgentId,
        agent: getAgentStatusFor(newAgentId),
      });
    } catch (err) {
      if (err instanceof AuthError) {
        res.status(err.statusCode).json({ detail: err.message });
        return;
      }
      res.status(400).json({ detail: 'Bilgisayar bağlantısı kurulamadı.' });
    }
  });

  app.get('/api/auth/verify', requireDevice, (req: AuthedRequest, res) => {
    const device = req.device!;
    res.json({
      authenticated: true,
      device_id: device.device_id,
      device_name: device.device_name,
      paired_at: device.paired_at,
      target_agent_id: device.target_agent_id,
    });
  });

  app.post('/api/auth/refresh-qr', async (req, res) => {
    const challenge = security.issuePairingChallenge();
    const pairUrl = buildPairingUrl(req, challenge.token);
    const qrDataUrl = await renderQrDataUrl(pairUrl);
    res.json({
      pair_url: pairUrl,
      pair_token: challenge.token,
      pin: challenge.pin,
      qr_data_url: qrDataUrl,
      expires_in: security.secondsRemaining(challenge),
    });
  });

  app.get('/api/auth/devices', requireDevice, (req: AuthedRequest, res) => {
    const device = req.device!;
    const activeSet = new Set(clients.keys());
    const scopedDevices = security.listDevices(device.target_agent_id, device.device_id);
    const allowedIds = new Set(scopedDevices.map((d) => d.device_id));
    res.json({
      current_device_id: device.device_id,
      trusted_devices: scopedDevices.map((d) => ({
        ...d,
        online: activeSet.has(d.device_id),
      })),
      active_ws: Array.from(clients.values())
        .filter((c) => allowedIds.has(c.deviceId))
        .map((c) => ({
          device_id: c.deviceId,
          device_name: c.deviceName,
          connected_at: c.connectedAt,
        })),
    });
  });

  app.delete('/api/auth/devices/:deviceId', requireDevice, (req: AuthedRequest, res) => {
    const requester = req.device!;
    const targetId = String(req.params.deviceId);
    const visible = security.listDevices(requester.target_agent_id, requester.device_id);
    if (!visible.some((d) => d.device_id === targetId)) {
      res.status(403).json({ detail: 'Bu cihaz üzerinde yetkiniz yok.' });
      return;
    }
    const revoked = security.revokeDevice(targetId);
    const active = clients.get(targetId);
    if (active) {
      const prevAgentId = active.targetAgentId;
      active.ws.close(4001, 'Device revoked');
      clients.delete(targetId);
      notifyAgentClientCount(prevAgentId);
    }
    res.json({ revoked, device_id: targetId });
  });

  // ── Stream Deck REST Routes ────────────────────────────────────────────

  app.get('/api/deck/profiles', requireDevice, (_req, res) => {
    res.json(deckManager.getStore());
  });

  app.post('/api/deck/profiles', requireDevice, (req, res) => {
    try {
      const { name, rows = 3, cols = 4 } = req.body || {};
      const profile = deckManager.createProfile(String(name || ''), Number(rows), Number(cols));
      const store = deckManager.getStore();
      broadcastJson({ type: 'deck.profiles', payload: store });
      res.json({ profile, store });
    } catch (err) {
      res.status(400).json({ detail: err instanceof Error ? err.message : 'Geçersiz profil' });
    }
  });

  app.post('/api/deck/profiles/:profileId/activate', requireDevice, (req, res) => {
    try {
      const store = deckManager.setActiveProfile(String(req.params.profileId));
      broadcastJson({ type: 'deck.profiles', payload: store });
      res.json(store);
    } catch (err) {
      const code = err instanceof DeckNotFoundError ? 404 : 400;
      res.status(code).json({ detail: err instanceof Error ? err.message : 'Bulunamadı' });
    }
  });

  app.put('/api/deck/profiles/:profileId', requireDevice, (req, res) => {
    try {
      const { name, rows, cols } = req.body || {};
      const profile = deckManager.updateProfile(String(req.params.profileId), {
        name: name !== undefined ? String(name) : undefined,
        rows: rows !== undefined ? Number(rows) : undefined,
        cols: cols !== undefined ? Number(cols) : undefined,
      });
      const store = deckManager.getStore();
      broadcastJson({ type: 'deck.profiles', payload: store });
      res.json({ profile, store });
    } catch (err) {
      const code = err instanceof DeckNotFoundError ? 404 : 400;
      res.status(code).json({ detail: err instanceof Error ? err.message : 'Güncellenemedi' });
    }
  });

  app.delete('/api/deck/profiles/:profileId', requireDevice, (req, res) => {
    try {
      const store = deckManager.deleteProfile(String(req.params.profileId));
      broadcastJson({ type: 'deck.profiles', payload: store });
      res.json(store);
    } catch (err) {
      const code =
        err instanceof DeckNotFoundError ? 404 : err instanceof DeckValidationError ? 400 : 400;
      res.status(code).json({ detail: err instanceof Error ? err.message : 'Silinemedi' });
    }
  });

  app.post('/api/deck/profiles/:profileId/move', requireDevice, (req, res) => {
    try {
      const { from_slot, to_slot } = req.body || {};
      const profile = deckManager.moveButton(
        String(req.params.profileId),
        Number(from_slot),
        Number(to_slot)
      );
      const store = deckManager.getStore();
      broadcastJson({ type: 'deck.profiles', payload: store });
      res.json({ profile, store });
    } catch (err) {
      const code = err instanceof DeckNotFoundError ? 404 : 400;
      res.status(code).json({ detail: err instanceof Error ? err.message : 'Taşınamadı' });
    }
  });

  app.put('/api/deck/profiles/:profileId/buttons', requireDevice, (req, res) => {
    try {
      const body = req.body || {};
      const { button, profile } = deckManager.upsertButton(String(req.params.profileId), {
        id: typeof body.id === 'string' ? body.id : undefined,
        slot: Number(body.slot),
        label: String(body.label || ''),
        icon: typeof body.icon === 'string' ? body.icon : 'zap',
        color: typeof body.color === 'string' ? body.color : '#A1A1AA',
        action: body.action,
      });
      const store = deckManager.getStore();
      broadcastJson({ type: 'deck.profiles', payload: store });
      res.json({ button, profile, store });
    } catch (err) {
      const code =
        err instanceof DeckNotFoundError ? 404 : err instanceof DeckValidationError ? 400 : 400;
      res.status(code).json({ detail: err instanceof Error ? err.message : 'Kaydedilemedi' });
    }
  });

  app.delete('/api/deck/profiles/:profileId/buttons/:buttonId', requireDevice, (req, res) => {
    try {
      const profile = deckManager.deleteButton(
        String(req.params.profileId),
        String(req.params.buttonId)
      );
      const store = deckManager.getStore();
      broadcastJson({ type: 'deck.profiles', payload: store });
      res.json({ profile, store });
    } catch (err) {
      const code = err instanceof DeckNotFoundError ? 404 : 400;
      res.status(code).json({ detail: err instanceof Error ? err.message : 'Silinemedi' });
    }
  });

  app.post('/api/deck/execute/:buttonId', requireDevice, (req, res) => {
    try {
      const profileId =
        typeof req.query.profile_id === 'string' ? req.query.profile_id : undefined;
      const result = deckManager.executeButton(String(req.params.buttonId), profileId);
      res.json(result);
    } catch (err) {
      const code = err instanceof DeckNotFoundError ? 404 : 400;
      res.status(code).json({ detail: err instanceof Error ? err.message : 'Çalıştırılamadı' });
    }
  });

  // ── Secondary Screen & PC Desktop Agent Routes ─────────────────────────

  app.get('/api/screen/monitors', requireDevice, (req: AuthedRequest, res) => {
    const agentMonitors = getMonitorsFor(req.device?.target_agent_id ?? null);
    const monitors = agentMonitors || virtualDesktop.listMonitors();
    res.json({
      monitors,
      has_secondary: monitors.length > 1,
      source: agentMonitors ? 'agent' : 'virtual',
    });
  });

  // Public generic agent download (contains NO secret key; requires --key CLI arg)
  app.get('/api/agent/public/nyxvion_agent.py', (req, res) => {
    const target = getAgentTarget(req);
    const script = generateAgentPythonScript({ wsUrl: target.wsUrl });
    res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nyxvion_agent.py"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(script);
  });

  // Public zero-config Windows Desktop App (.exe source + builder, contains NO secrets)
  app.get('/api/agent/download/desktop-bundle', (req, res) => {
    const target = getAgentTarget(req);
    const zipBuf = buildDesktopAppZip({
      desktopDir: DESKTOP_APP_DIR,
      wsUrl: target.wsUrl,
    });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="NyxvionDecks-Windows-App.zip"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(zipBuf);
  });

  // Public Android APK source + GitHub Actions builder bundle (contains NO secrets)
  app.get('/api/agent/download/android-bundle', (req, res) => {
    const target = getAgentTarget(req);
    const zipBuf = buildAndroidApkZip({
      mobileDir: MOBILE_APK_DIR,
      httpBaseUrl: target.httpBaseUrl,
    });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="NyxvionDecks-Android-APK.zip"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(zipBuf);
  });

  app.get('/api/agent/status', requireDevice, (req: AuthedRequest, res) => {
    const target = getAgentTarget(req);
    const key = agentBridge.getKey();
    const targetAgentId = req.device?.target_agent_id ?? null;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ...getAgentStatusFor(targetAgentId),
      target_agent_id: targetAgentId,
      agent_key: key,
      ws_url: target.wsUrl,
      http_base_url: target.httpBaseUrl,
      exe_download_url: resolveExeDownloadUrl(),
      apk_download_url: resolveApkDownloadUrl(),
      run_command: `python nyxvion_agent.py --url "${target.wsUrl}" --key "${key}"`,
    });
  });

  app.post('/api/agent/rotate-key', requireDevice, (req: AuthedRequest, res) => {
    const newKey = agentBridge.rotateKey();
    const legacyWs = roomSockets.get(LEGACY_AGENT_ID);
    if (legacyWs) {
      try {
        legacyWs.close(4001, 'Agent key rotated');
      } catch {
        // ignore
      }
      roomSockets.delete(LEGACY_AGENT_ID);
    }
    broadcastAgentStatusFor(LEGACY_AGENT_ID);
    const target = getAgentTarget(req);
    const targetAgentId = req.device?.target_agent_id ?? null;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ...getAgentStatusFor(targetAgentId),
      target_agent_id: targetAgentId,
      agent_key: newKey,
      ws_url: target.wsUrl,
      http_base_url: target.httpBaseUrl,
      exe_download_url: resolveExeDownloadUrl(),
      apk_download_url: resolveApkDownloadUrl(),
      run_command: `python nyxvion_agent.py --url "${target.wsUrl}" --key "${newKey}"`,
    });
  });

  app.get('/api/agent/download/py', requireDevice, (req, res) => {
    const target = getAgentTarget(req);
    const script = generateAgentPythonScript({
      wsUrl: target.wsUrl,
      agentKey: agentBridge.getKey(),
    });
    res.setHeader('Content-Type', 'text/x-python; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="nyxvion_agent.py"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(script);
  });

  app.get('/api/agent/download/bat', requireDevice, (req, res) => {
    const target = getAgentTarget(req);
    const bat = generateWindowsBatScript({
      wsUrl: target.wsUrl,
      httpBaseUrl: target.httpBaseUrl,
      agentKey: agentBridge.getKey(),
    });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="Nyxvion-PC-Baslat.bat"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(bat);
  });

  // ── Frontend Serving (Vite middleware in dev, dist/ in production) ─────

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd && fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      configFile: path.resolve(__dirname, 'vite.config.js'),
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  // ── HTTP Server & WebSocket Upgrade Router ─────────────────────────────

  const server = http.createServer(app);
  const controlWss = new WebSocketServer({ noServer: true });
  const screenWss = new WebSocketServer({ noServer: true });
  const agentWss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname === '/ws') {
      controlWss.handleUpgrade(request, socket, head, (ws) => {
        controlWss.emit('connection', ws, request, url);
      });
      return;
    }
    if (url.pathname === '/ws/screen') {
      screenWss.handleUpgrade(request, socket, head, (ws) => {
        screenWss.emit('connection', ws, request, url);
      });
      return;
    }
    if (url.pathname === '/ws/agent') {
      agentWss.handleUpgrade(request, socket, head, (ws) => {
        agentWss.emit('connection', ws, request, url);
      });
      return;
    }
    socket.destroy();
  });

  // ── Authenticated PC Desktop Agent WebSocket (/ws/agent) ───────────────

  agentWss.on('connection', (ws: WebSocket, req: http.IncomingMessage, url: URL) => {
    const mode = (url.searchParams.get('mode') || '').trim();
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const inferredProto = forwardedProto || (req.headers.host?.includes('localhost') ? 'http' : 'https');
    const inferredBase = getHttpBaseUrlFromHeaders(inferredProto, String(req.headers.host || ''));

    // Mode A: Multi-user isolated PC rooms (NyxvionDecks.exe v1.2+)
    if (mode === 'room') {
      let registeredAgentId: string | null = null;
      const registerTimeout = setTimeout(() => {
        if (!registeredAgentId && ws.readyState === WebSocket.OPEN) {
          ws.close(4001, 'Registration timeout');
        }
      }, 15_000);

      ws.on('message', (data, isBinary) => {
        if (isBinary) {
          if (!registeredAgentId) return;
          const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
          if (buf.length > 12 && buf[0] === 0x4e && buf[1] === 0x58) {
            agentRooms.markFrameReceived(registeredAgentId);
            for (const [viewerWs, viewer] of screenViewers.entries()) {
              if (
                viewer.targetAgentId === registeredAgentId &&
                viewerWs.readyState === WebSocket.OPEN &&
                viewerWs.bufferedAmount < 512 * 1024
              ) {
                viewerWs.send(buf, { binary: true });
              }
            }
          }
          return;
        }

        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(data));
          if (!msg || typeof msg !== 'object') return;
        } catch {
          return;
        }

        const msgType = String(msg.type || '');
        const payload = (
          msg.payload && typeof msg.payload === 'object' ? msg.payload : {}
        ) as Record<string, unknown>;

        if (msgType === 'agent.register') {
          const room = agentRooms.registerOrReconnect({
            machineId: typeof payload.machine_id === 'string' ? payload.machine_id : undefined,
            machineSecret: typeof payload.machine_secret === 'string' ? payload.machine_secret : '',
            hostname: payload.hostname,
            platform: payload.platform,
            agent_version: payload.agent_version,
            monitors: payload.monitors,
          });
          if (!room) {
            ws.close(4001, 'Invalid machine credentials');
            return;
          }
          clearTimeout(registerTimeout);
          registeredAgentId = room.agentId;

          const prevWs = roomSockets.get(room.agentId);
          if (prevWs && prevWs !== ws) {
            try {
              prevWs.close(1000, 'Replaced by new PC session');
            } catch {
              // ignore
            }
          }
          roomSockets.set(room.agentId, ws);
          roomBaseUrls.set(room.agentId, inferredBase);

          const pairing = agentRooms.getPairingInfo(room.agentId);
          if (pairing) {
            pushRoomPairingToAgent(room.agentId, pairing);
          }
          notifyAgentClientCount(room.agentId);
          broadcastAgentStatusFor(room.agentId);
          notifyAgentStreamDemand(room.agentId);
          return;
        }

        if (!registeredAgentId) return;

        if (msgType === 'agent.refresh_pin') {
          const fresh = agentRooms.refreshRoomPairing(registeredAgentId);
          if (fresh) {
            pushRoomPairingToAgent(registeredAgentId, fresh);
          }
          return;
        }

        if (msgType === 'agent.hello') {
          agentRooms.updateHello(registeredAgentId, payload);
          broadcastAgentStatusFor(registeredAgentId);
          notifyAgentStreamDemand(registeredAgentId);
          return;
        }

        if (msgType === 'agent.telemetry') {
          broadcastToAgentRoom(registeredAgentId, { type: 'system.telemetry', payload });
          return;
        }

        if (
          msgType === 'file.offer' ||
          msgType === 'file.chunk' ||
          msgType === 'file.complete' ||
          msgType === 'file.ack' ||
          msgType === 'file.cancel'
        ) {
          broadcastToAgentRoom(registeredAgentId, { type: msgType, payload });
          return;
        }
      });

      ws.on('close', () => {
        clearTimeout(registerTimeout);
        if (registeredAgentId && roomSockets.get(registeredAgentId) === ws) {
          roomSockets.delete(registeredAgentId);
          agentRooms.markDisconnected(registeredAgentId);
          broadcastAgentStatusFor(registeredAgentId);
        }
      });
      return;
    }

    // Mode B: Legacy Bearer-key single-PC bridge (.bat / .py script)
    const authHeader = String(req.headers.authorization || '');
    const bearerKey = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const queryKey = (url.searchParams.get('key') || '').trim();
    const candidateKey = bearerKey || queryKey;

    if (!agentBridge.verifyKey(candidateKey)) {
      ws.close(4001, 'Invalid agent key');
      return;
    }

    const prevLegacyWs = roomSockets.get(LEGACY_AGENT_ID);
    if (prevLegacyWs && prevLegacyWs !== ws) {
      try {
        prevLegacyWs.close(1000, 'Replaced by new PC agent');
      } catch {
        // ignore
      }
    }
    roomSockets.set(LEGACY_AGENT_ID, ws);
    agentBridge.markConnected({ hostname: 'Bağlanan PC', platform: 'Masaüstü' });
    broadcastAgentStatusFor(LEGACY_AGENT_ID);
    notifyAgentStreamDemand(LEGACY_AGENT_ID);

    ws.on('message', (data, isBinary) => {
      if (isBinary) {
        const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
        if (buf.length > 12 && buf[0] === 0x4e && buf[1] === 0x58) {
          agentBridge.markFrameReceived();
          for (const [viewerWs, viewer] of screenViewers.entries()) {
            if (
              viewer.targetAgentId === LEGACY_AGENT_ID &&
              viewerWs.readyState === WebSocket.OPEN &&
              viewerWs.bufferedAmount < 512 * 1024
            ) {
              viewerWs.send(buf, { binary: true });
            }
          }
        }
        return;
      }

      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(data));
        if (!msg || typeof msg !== 'object') return;
      } catch {
        return;
      }

      const msgType = String(msg.type || '');
      const payload = (
        msg.payload && typeof msg.payload === 'object' ? msg.payload : {}
      ) as Record<string, unknown>;

      if (msgType === 'agent.hello') {
        agentBridge.markConnected(payload);
        broadcastAgentStatusFor(LEGACY_AGENT_ID);
        notifyAgentStreamDemand(LEGACY_AGENT_ID);
        return;
      }

      if (msgType === 'agent.telemetry') {
        broadcastToAgentRoom(LEGACY_AGENT_ID, { type: 'system.telemetry', payload });
        return;
      }

      if (
        msgType === 'file.offer' ||
        msgType === 'file.chunk' ||
        msgType === 'file.complete' ||
        msgType === 'file.ack' ||
        msgType === 'file.cancel'
      ) {
        broadcastToAgentRoom(LEGACY_AGENT_ID, { type: msgType, payload });
        return;
      }
    });

    ws.on('close', () => {
      if (roomSockets.get(LEGACY_AGENT_ID) === ws) {
        roomSockets.delete(LEGACY_AGENT_ID);
        agentBridge.markDisconnected();
        broadcastAgentStatusFor(LEGACY_AGENT_ID);
      }
    });
  });

  // ── Control & Telemetry WebSocket (/ws) ────────────────────────────────

  controlWss.on('connection', (ws: WebSocket, req: http.IncomingMessage, url: URL) => {
    const queryToken = (url.searchParams.get('token') || '').trim();
    const authHeader = String(req.headers.authorization || '');
    const token =
      queryToken ||
      (authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '');

    let device: TrustedDevice;
    try {
      device = security.verifySessionToken(token);
    } catch (err) {
      ws.close(4001, err instanceof Error ? err.message : 'Unauthorized');
      return;
    }

    const existing = clients.get(device.device_id);
    if (existing && existing.ws !== ws) {
      existing.ws.close(1000, 'Replaced by new connection');
    }

    const nowSec = Date.now() / 1000;
    const clientEntry: ConnectedClient = {
      ws,
      deviceId: device.device_id,
      deviceName: device.device_name,
      targetAgentId: device.target_agent_id,
      connectedAt: nowSec,
      lastPongAt: nowSec,
    };
    clients.set(device.device_id, clientEntry);
    notifyAgentClientCount(clientEntry.targetAgentId);

    sendJson(ws, {
      type: 'welcome',
      payload: {
        device_id: device.device_id,
        device_name: device.device_name,
        target_agent_id: clientEntry.targetAgentId,
        audio: mediaController.getAudioState(),
        now_playing: mediaController.getNowPlaying(),
        telemetry: systemMonitor.collectSnapshot(),
        deck: deckManager.getStore(),
        desktop: virtualDesktop.getState(),
        agent: getAgentStatusFor(clientEntry.targetAgentId),
      },
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
        if (!msg || typeof msg !== 'object') return;
      } catch {
        return;
      }

      const msgType = String(msg.type || '').trim();
      const payload = (
        msg.payload && typeof msg.payload === 'object' ? msg.payload : {}
      ) as Record<string, unknown>;
      const reqId = msg.req_id;
      const roomAgentId = clientEntry.targetAgentId;

      try {
        if (msgType === 'ping') {
          clientEntry.lastPongAt = Date.now() / 1000;
          sendJson(ws, { type: 'pong', ts: clientEntry.lastPongAt, req_id: reqId });
          return;
        }

        const sourceName = device.device_name || 'Konsol';

        if (msgType === 'mouse.move') {
          sendToAgent(roomAgentId, 'mouse.move', payload);
          if (!roomAgentId) {
            virtualDesktop.moveRelative(
              Number(payload.dx || 0),
              Number(payload.dy || 0),
              Number(payload.sensitivity ?? 1.4),
              payload.acceleration !== false
            );
            broadcastDesktopState(true);
          }
          return;
        }
        if (msgType === 'mouse.move_abs') {
          sendToAgent(roomAgentId, 'mouse.move_abs', payload);
          if (!roomAgentId) {
            virtualDesktop.moveAbsolute(Number(payload.x ?? 0.5), Number(payload.y ?? 0.5));
            broadcastDesktopState(true);
          }
          return;
        }
        if (msgType === 'mouse.click') {
          sendToAgent(roomAgentId, 'mouse.click', payload);
          if (!roomAgentId) {
            virtualDesktop.click(String(payload.button || 'left'), Number(payload.count || 1), sourceName);
            broadcastDesktopState(false);
          }
          return;
        }
        if (msgType === 'mouse.down') {
          sendToAgent(roomAgentId, 'mouse.down', payload);
          if (!roomAgentId) {
            virtualDesktop.mouseDown(String(payload.button || 'left'));
            broadcastDesktopState(false);
          }
          return;
        }
        if (msgType === 'mouse.up') {
          sendToAgent(roomAgentId, 'mouse.up', payload);
          if (!roomAgentId) {
            virtualDesktop.mouseUp(String(payload.button || 'left'));
            broadcastDesktopState(false);
          }
          return;
        }
        if (msgType === 'mouse.scroll') {
          sendToAgent(roomAgentId, 'mouse.scroll', payload);
          if (!roomAgentId) {
            virtualDesktop.scroll(Number(payload.dx || 0), Number(payload.dy || 0), sourceName);
            broadcastDesktopState(false);
          }
          return;
        }

        if (msgType === 'keyboard.type') {
          sendToAgent(roomAgentId, 'keyboard.type', payload);
          if (!roomAgentId) {
            virtualDesktop.typeText(String(payload.text || ''), sourceName);
            broadcastDesktopState(false);
          }
          return;
        }
        if (msgType === 'keyboard.tap') {
          sendToAgent(roomAgentId, 'keyboard.tap', payload);
          if (!roomAgentId) {
            virtualDesktop.tapKey(String(payload.key || ''), sourceName);
            broadcastDesktopState(false);
          }
          return;
        }
        if (msgType === 'keyboard.hotkey') {
          const keys = Array.isArray(payload.keys) ? payload.keys.map(String) : [];
          sendToAgent(roomAgentId, 'keyboard.hotkey', { keys });
          if (!roomAgentId) {
            virtualDesktop.hotkey(keys, sourceName);
            broadcastDesktopState(false);
          }
          return;
        }

        if (msgType === 'desktop.sync') {
          sendJson(ws, { type: 'desktop.state', payload: virtualDesktop.getState(), req_id: reqId });
          return;
        }
        if (msgType === 'desktop.clear_log') {
          virtualDesktop.clearEvents();
          broadcastDesktopState(false);
          return;
        }

        if (msgType === 'media.action') {
          sendToAgent(roomAgentId, 'media.action', payload);
          const result = mediaController.mediaAction(String(payload.action || ''));
          if (!roomAgentId) {
            virtualDesktop.recordEvent(sourceName, 'media.action', `Medya: ${String(payload.action || '')}`);
          }
          sendJson(ws, { type: 'media.ack', payload: result, req_id: reqId });
          broadcastToAgentRoom(roomAgentId, {
            type: 'media.state',
            payload: {
              ...mediaController.getAudioState(),
              now_playing: result.now_playing,
            },
          });
          if (!roomAgentId) broadcastDesktopState(false);
          return;
        }

        if (msgType === 'media.volume') {
          sendToAgent(roomAgentId, 'media.volume', payload);
          const state =
            payload.level !== undefined
              ? mediaController.setVolume(Number(payload.level))
              : payload.delta !== undefined
                ? mediaController.stepVolume(Number(payload.delta))
                : mediaController.getAudioState();
          if (!roomAgentId) {
            virtualDesktop.recordEvent(sourceName, 'media.volume', `Ses Düzeyi: %${state.volume}`);
          }
          broadcastToAgentRoom(roomAgentId, {
            type: 'media.state',
            payload: { ...state, now_playing: mediaController.getNowPlaying() },
          });
          if (!roomAgentId) broadcastDesktopState(false);
          return;
        }

        if (msgType === 'media.mute') {
          sendToAgent(roomAgentId, 'media.mute', payload);
          const mutedArg =
            payload.muted === undefined || payload.muted === null ? null : Boolean(payload.muted);
          const state = mediaController.setMute(mutedArg);
          if (!roomAgentId) {
            virtualDesktop.recordEvent(sourceName, 'media.mute', state.muted ? 'Ses Kapatıldı' : 'Ses Açıldı');
          }
          broadcastToAgentRoom(roomAgentId, {
            type: 'media.state',
            payload: { ...state, now_playing: mediaController.getNowPlaying() },
          });
          if (!roomAgentId) broadcastDesktopState(false);
          return;
        }

        if (msgType === 'media.sync') {
          sendJson(ws, {
            type: 'media.state',
            payload: {
              ...mediaController.getAudioState(),
              now_playing: mediaController.getNowPlaying(),
            },
            req_id: reqId,
          });
          return;
        }

        if (msgType === 'power.execute') {
          const result = powerManager.execute(
            String(payload.action || ''),
            Boolean(payload.confirmed),
            Number(payload.delay_seconds ?? 5)
          );
          if (Boolean(payload.confirmed) || String(payload.action || '') === 'abort') {
            sendToAgent(roomAgentId, 'power.execute', payload);
          }
          if (!roomAgentId) {
            virtualDesktop.recordEvent(sourceName, 'power.execute', result.message || `Güç: ${String(payload.action)}`);
          }
          sendJson(ws, { type: 'power.result', payload: result, req_id: reqId });
          if (!roomAgentId) broadcastDesktopState(false);
          return;
        }

        if (msgType === 'deck.sync') {
          sendJson(ws, { type: 'deck.profiles', payload: deckManager.getStore(), req_id: reqId });
          return;
        }

        if (msgType === 'deck.execute') {
          const buttonId = String(payload.button_id || '');
          const profileId =
            typeof payload.profile_id === 'string' ? payload.profile_id : undefined;
          const result = deckManager.executeButton(buttonId, profileId);
          const store = deckManager.getStore();
          const prof = store.profiles[profileId || store.active_profile];
          const btn = prof?.buttons.find((b) => b.id === buttonId);
          if (btn) {
            sendToAgent(roomAgentId, 'deck.execute', { button_id: btn.id, label: btn.label, action: btn.action });
          }
          sendJson(ws, { type: 'deck.ack', payload: result, req_id: reqId });
          if (!roomAgentId) broadcastDesktopState(false);
          return;
        }

        if (msgType === 'system.telemetry') {
          sendJson(ws, {
            type: 'system.telemetry',
            payload: systemMonitor.collectSnapshot(),
            req_id: reqId,
          });
          return;
        }

        if (
          msgType === 'file.offer' ||
          msgType === 'file.chunk' ||
          msgType === 'file.complete' ||
          msgType === 'file.ack' ||
          msgType === 'file.cancel'
        ) {
          const forwarded = sendToAgent(roomAgentId, msgType, {
            ...payload,
            from_device_id: device.device_id,
            from_device_name: sourceName,
          });
          if (!forwarded && (msgType === 'file.offer' || msgType === 'file.complete')) {
            sendJson(ws, {
              type: 'file.ack',
              payload: {
                transfer_id: payload.transfer_id,
                status: 'error',
                message: 'PC bağlı değil',
              },
              req_id: reqId,
            });
          }
          return;
        }

        sendJson(ws, {
          type: 'error',
          payload: { message: `Bilinmeyen komut: ${msgType}` },
          req_id: reqId,
        });
      } catch (err) {
        const message =
          err instanceof PowerPermissionError || err instanceof Error
            ? err.message
            : 'İşlem hatası';
        sendJson(ws, { type: 'error', payload: { message }, req_id: reqId });
      }
    });

    ws.on('close', () => {
      const prevAgentId = clientEntry.targetAgentId;
      if (clients.get(device.device_id)?.ws === ws) {
        clients.delete(device.device_id);
        notifyAgentClientCount(prevAgentId);
      }
    });
  });

  // ── Secondary Display Binary WebSocket (/ws/screen) ────────────────────

  screenWss.on('connection', (ws: WebSocket, _req: http.IncomingMessage, url: URL) => {
    const token = (url.searchParams.get('token') || '').trim();
    let device: TrustedDevice;
    try {
      device = security.verifySessionToken(token);
    } catch (err) {
      ws.close(4001, err instanceof Error ? err.message : 'Unauthorized');
      return;
    }

    const viewerEntry: ScreenViewerEntry = {
      deviceId: device.device_id,
      targetAgentId: device.target_agent_id,
    };
    screenViewers.set(ws, viewerEntry);
    notifyAgentStreamDemand(viewerEntry.targetAgentId);

    const config = {
      monitor: Number(url.searchParams.get('monitor') || 1),
      fps: Math.max(10, Math.min(60, Number(url.searchParams.get('fps') || 40))),
      quality: Math.max(25, Math.min(92, Number(url.searchParams.get('quality') || 65))),
      max_width: Math.max(480, Math.min(1920, Number(url.searchParams.get('max_width') || 1280))),
    };

    sendToAgent(viewerEntry.targetAgentId, 'screen.config', config);

    const sendMeta = () => {
      const agentMonitors = getMonitorsFor(viewerEntry.targetAgentId);
      const mon =
        agentMonitors?.find((m) => m.index === config.monitor) ||
        agentMonitors?.[0] ||
        virtualDesktop.getMonitor(config.monitor);
      sendJson(ws, {
        type: 'screen.meta',
        payload: { ...mon, ...config, source: agentMonitors ? 'agent' : 'virtual' },
      });
    };

    sendMeta();

    let frameId = 0;
    let timer: NodeJS.Timeout | null = null;
    let closed = false;

    const scheduleNextFrame = () => {
      if (closed || ws.readyState !== WebSocket.OPEN) return;
      const effectiveFps = Math.max(8, Math.min(18, Math.round(config.fps / 2.5)));
      const intervalMs = Math.max(55, Math.round(1000 / effectiveFps));

      timer = setTimeout(() => {
        if (closed || ws.readyState !== WebSocket.OPEN) return;
        try {
          if (!hasFreshFramesFor(viewerEntry.targetAgentId) && ws.bufferedAmount < 256 * 1024) {
            frameId += 1;
            const { packet } = virtualDesktop.encodeFrame({
              monitorIndex: config.monitor,
              frameId,
              quality: config.quality,
              maxWidth: config.max_width,
            });
            ws.send(packet, { binary: true });
          }
        } catch {
          // Skip transient frame errors
        }
        scheduleNextFrame();
      }, intervalMs);
    };

    scheduleNextFrame();

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
        if (!msg || typeof msg !== 'object') return;
      } catch {
        return;
      }
      const msgType = String(msg.type || '');
      const payload = (
        msg.payload && typeof msg.payload === 'object' ? msg.payload : {}
      ) as Record<string, unknown>;
      const roomAgentId = viewerEntry.targetAgentId;

      if (msgType === 'screen.config') {
        if (payload.monitor !== undefined) config.monitor = Number(payload.monitor);
        if (payload.fps !== undefined) config.fps = Math.max(10, Math.min(60, Number(payload.fps)));
        if (payload.quality !== undefined) {
          config.quality = Math.max(25, Math.min(92, Number(payload.quality)));
        }
        if (payload.max_width !== undefined) {
          config.max_width = Math.max(480, Math.min(1920, Number(payload.max_width)));
        }
        sendToAgent(roomAgentId, 'screen.config', config);
        sendMeta();
        return;
      }

      if (msgType === 'screen.touch_tap') {
        sendToAgent(roomAgentId, 'screen.touch_tap', payload);
        if (!roomAgentId) {
          virtualDesktop.touchClick(
            Number(payload.x ?? 0.5),
            Number(payload.y ?? 0.5),
            String(payload.button || 'left'),
            Number(payload.count || 1),
            'Ekran Dokunuşu'
          );
          broadcastDesktopState(false);
        }
      } else if (msgType === 'screen.touch_down') {
        sendToAgent(roomAgentId, 'screen.touch_down', payload);
        if (!roomAgentId) {
          virtualDesktop.moveAbsolute(Number(payload.x ?? 0.5), Number(payload.y ?? 0.5));
          virtualDesktop.mouseDown(String(payload.button || 'left'));
          broadcastDesktopState(false);
        }
      } else if (msgType === 'screen.touch_move') {
        sendToAgent(roomAgentId, 'screen.touch_move', payload);
        if (!roomAgentId) {
          virtualDesktop.moveAbsolute(Number(payload.x ?? 0.5), Number(payload.y ?? 0.5));
          broadcastDesktopState(true);
        }
      } else if (msgType === 'screen.touch_up') {
        sendToAgent(roomAgentId, 'screen.touch_up', payload);
        if (!roomAgentId) {
          virtualDesktop.mouseUp(String(payload.button || 'left'));
          broadcastDesktopState(false);
        }
      }
    });

    ws.on('close', () => {
      closed = true;
      const prevAgentId = viewerEntry.targetAgentId;
      screenViewers.delete(ws);
      notifyAgentStreamDemand(prevAgentId);
      if (timer) clearTimeout(timer);
    });
  });

  // Periodic system telemetry broadcast (for demo / disconnected-PC clients) + stale socket cleanup
  const telemetryInterval = setInterval(() => {
    const nowSec = Date.now() / 1000;
    for (const [deviceId, client] of clients.entries()) {
      if (client.ws.readyState !== WebSocket.OPEN || nowSec - client.lastPongAt > 60) {
        const prevAgentId = client.targetAgentId;
        try {
          client.ws.terminate();
        } catch {
          // ignore
        }
        clients.delete(deviceId);
        notifyAgentClientCount(prevAgentId);
      }
    }
    if (clients.size > 0) {
      let cachedSnap: ReturnType<typeof systemMonitor.collectSnapshot> | null = null;
      for (const client of clients.values()) {
        if (client.ws.readyState !== WebSocket.OPEN) continue;
        const status = getAgentStatusFor(client.targetAgentId);
        if (!status.connected) {
          if (!cachedSnap) cachedSnap = systemMonitor.collectSnapshot();
          sendJson(client.ws, {
            type: 'system.telemetry',
            payload: cachedSnap,
          });
        }
      }
    }
  }, TELEMETRY_INTERVAL_MS);

  server.on('close', () => {
    clearInterval(telemetryInterval);
  });

  server.listen(PORT, HOST, () => {
    console.log(`[Nyxvion Decks] Listening on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[Nyxvion Decks] Failed to start server:', err);
  process.exit(1);
});
