import crypto from 'node:crypto';
import type { AgentConnectionInfo, AgentMonitor } from './agentBridge.ts';

export interface RoomPairingInfo {
  agent_id: string;
  pin: string;
  pair_token: string;
  expires_in: number;
}

export interface AgentRoom {
  agentId: string;
  secretHash: string;
  info: AgentConnectionInfo;
  pin: string;
  pairToken: string;
  pairExpiresAt: number;
  pairConsumed: boolean;
}

function hashSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret, 'utf8').digest('hex');
}

function safeEqualHex(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function normalizeMonitors(raw: unknown): AgentMonitor[] {
  if (!Array.isArray(raw)) return [];
  const result: AgentMonitor[] = [];
  for (let i = 0; i < Math.min(raw.length, 8); i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const width = Math.max(320, Math.min(7680, Math.round(Number(obj.width) || 1920)));
    const height = Math.max(240, Math.min(4320, Math.round(Number(obj.height) || 1080)));
    const left = Math.round(Number(obj.left) || 0);
    const top = Math.round(Number(obj.top) || 0);
    const index = Math.max(1, Math.min(8, Math.round(Number(obj.index) || i + 1)));
    const label =
      typeof obj.label === 'string' && obj.label.trim()
        ? obj.label.trim().slice(0, 48)
        : `Ekran ${index} (${width}×${height})`;
    result.push({ index, width, height, left, top, label });
  }
  return result;
}

const SAFE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Multi-user PC room registry:
 * Every PC Desktop App (.exe) gets its own isolated room, private secret hash,
 * unique 6-digit PIN, and unique single-use QR pair token.
 */
export class AgentRoomRegistry {
  private rooms = new Map<string, AgentRoom>();
  private pairTtlSeconds: number;

  constructor(pairTtlSeconds = 600) {
    this.pairTtlSeconds = pairTtlSeconds;
  }

  private generateUniquePin(): string {
    for (let attempt = 0; attempt < 25; attempt++) {
      const pin = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
      let conflict = false;
      for (const room of this.rooms.values()) {
        if (room.info.connected && !room.pairConsumed && room.pin === pin) {
          conflict = true;
          break;
        }
      }
      if (!conflict) return pin;
    }
    return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  }

  registerOrReconnect(opts: {
    machineId?: string;
    machineSecret: string;
    hostname?: unknown;
    platform?: unknown;
    agent_version?: unknown;
    monitors?: unknown;
  }): AgentRoom | null {
    const secret = String(opts.machineSecret || '').trim();
    if (secret.length < 16 || secret.length > 128) {
      return null;
    }
    const secretHash = hashSecret(secret);
    const requestedId = String(opts.machineId || '').trim();
    const agentId = SAFE_ID_RE.test(requestedId)
      ? requestedId
      : `pc_${crypto.randomBytes(8).toString('hex')}`;

    const existing = this.rooms.get(agentId);
    if (existing) {
      // Prevent hijacking another PC's agentId with a different secret
      if (!safeEqualHex(existing.secretHash, secretHash)) {
        return null;
      }
      existing.info = {
        connected: true,
        hostname: String(opts.hostname || existing.info.hostname || 'Masaüstü PC').slice(0, 64),
        platform: String(opts.platform || existing.info.platform || 'Windows').slice(0, 64),
        agent_version: String(opts.agent_version || '1.2.0').slice(0, 24),
        connected_at: Date.now() / 1000,
        monitors: normalizeMonitors(opts.monitors),
        last_frame_at: null,
      };
      this.refreshRoomPairing(agentId);
      return existing;
    }

    const nowSec = Date.now() / 1000;
    const room: AgentRoom = {
      agentId,
      secretHash,
      info: {
        connected: true,
        hostname: String(opts.hostname || 'Masaüstü PC').slice(0, 64),
        platform: String(opts.platform || 'Windows').slice(0, 64),
        agent_version: String(opts.agent_version || '1.2.0').slice(0, 24),
        connected_at: nowSec,
        monitors: normalizeMonitors(opts.monitors),
        last_frame_at: null,
      },
      pin: this.generateUniquePin(),
      pairToken: crypto.randomBytes(24).toString('base64url'),
      pairExpiresAt: nowSec + this.pairTtlSeconds,
      pairConsumed: false,
    };
    this.rooms.set(agentId, room);
    return room;
  }

  updateHello(
    agentId: string,
    meta: { hostname?: unknown; platform?: unknown; agent_version?: unknown; monitors?: unknown }
  ): AgentConnectionInfo | null {
    const room = this.rooms.get(agentId);
    if (!room) return null;
    room.info = {
      ...room.info,
      connected: true,
      hostname: String(meta.hostname || room.info.hostname || 'Masaüstü PC').slice(0, 64),
      platform: String(meta.platform || room.info.platform || 'Windows').slice(0, 64),
      agent_version: String(meta.agent_version || room.info.agent_version || '1.2.0').slice(0, 24),
      monitors: normalizeMonitors(meta.monitors),
    };
    return this.getPublicStatus(agentId);
  }

  refreshRoomPairing(agentId: string): RoomPairingInfo | null {
    const room = this.rooms.get(agentId);
    if (!room) return null;
    const nowSec = Date.now() / 1000;
    room.pin = this.generateUniquePin();
    room.pairToken = crypto.randomBytes(24).toString('base64url');
    room.pairExpiresAt = nowSec + this.pairTtlSeconds;
    room.pairConsumed = false;
    return {
      agent_id: room.agentId,
      pin: room.pin,
      pair_token: room.pairToken,
      expires_in: this.pairTtlSeconds,
    };
  }

  getPairingInfo(agentId: string): RoomPairingInfo | null {
    const room = this.rooms.get(agentId);
    if (!room) return null;
    const nowSec = Date.now() / 1000;
    if (room.pairConsumed || nowSec > room.pairExpiresAt) {
      return this.refreshRoomPairing(agentId);
    }
    return {
      agent_id: room.agentId,
      pin: room.pin,
      pair_token: room.pairToken,
      expires_in: Math.max(0, Math.floor(room.pairExpiresAt - nowSec)),
    };
  }

  consumePairing(opts: { pin?: string | null; pairToken?: string | null }): {
    room: AgentRoom;
    nextPairing: RoomPairingInfo;
  } | null {
    const pin = typeof opts.pin === 'string' ? opts.pin.trim() : '';
    const pairToken = typeof opts.pairToken === 'string' ? opts.pairToken.trim() : '';
    if (!pin && !pairToken) return null;

    const nowSec = Date.now() / 1000;
    for (const room of this.rooms.values()) {
      if (!room.info.connected || room.pairConsumed || nowSec > room.pairExpiresAt) {
        continue;
      }
      const tokenMatch = pairToken.length > 0 && safeEqualHex(pairToken, room.pairToken);
      const pinMatch = pin.length > 0 && safeEqualHex(pin, room.pin);
      if (tokenMatch || pinMatch) {
        room.pairConsumed = true;
        // Immediately rotate single-use pairing code so the PC window gets a fresh one
        const nextPairing = this.refreshRoomPairing(room.agentId)!;
        return { room, nextPairing };
      }
    }
    return null;
  }

  markDisconnected(agentId: string): AgentConnectionInfo | null {
    const room = this.rooms.get(agentId);
    if (!room) return null;
    room.info.connected = false;
    room.info.last_frame_at = null;
    room.pairConsumed = true;
    return this.getPublicStatus(agentId);
  }

  markFrameReceived(agentId: string): void {
    const room = this.rooms.get(agentId);
    if (room && room.info.connected) {
      room.info.last_frame_at = Date.now();
    }
  }

  hasFreshFrames(agentId: string, maxAgeMs = 3500): boolean {
    const room = this.rooms.get(agentId);
    return Boolean(
      room &&
        room.info.connected &&
        room.info.last_frame_at !== null &&
        Date.now() - room.info.last_frame_at < maxAgeMs
    );
  }

  getPublicStatus(agentId: string | null): AgentConnectionInfo {
    const room = agentId ? this.rooms.get(agentId) : undefined;
    if (!room) {
      return {
        connected: false,
        hostname: null,
        platform: null,
        agent_version: null,
        connected_at: null,
        monitors: [],
        last_frame_at: null,
      };
    }
    return {
      ...room.info,
      monitors: room.info.monitors.map((m) => ({ ...m })),
    };
  }

  getMonitors(agentId: string | null): AgentMonitor[] | null {
    const room = agentId ? this.rooms.get(agentId) : undefined;
    if (!room || !room.info.connected || room.info.monitors.length === 0) return null;
    return room.info.monitors.map((m) => ({ ...m }));
  }

  connectedRoomCount(): number {
    let count = 0;
    for (const room of this.rooms.values()) {
      if (room.info.connected) count += 1;
    }
    return count;
  }
}
