import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface PairingChallenge {
  token: string;
  pin: string;
  createdAt: number;
  expiresAt: number;
  consumed: boolean;
}

export interface TrustedDevice {
  device_id: string;
  device_name: string;
  ip_address: string;
  paired_at: number;
  last_seen: number;
  target_agent_id: string | null;
}

interface PersistedSecurityState {
  jwtSecret: string;
  devices: TrustedDevice[];
}

export class AuthError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 401) {
    super(message);
    this.name = 'AuthError';
    this.statusCode = statusCode;
  }
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function safeEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export class SecurityManager {
  private jwtSecret: string;
  private pairTtlSeconds: number;
  private sessionTtlSeconds: number;
  private activeChallenge: PairingChallenge | null;
  private trustedDevices: Map<string, TrustedDevice>;
  private storagePath: string | null;
  private pairAttempts: Map<string, number[]>;
  private maxAttemptsPerMinute: number;

  constructor(
    pairTtlSeconds = 300,
    sessionTtlSeconds = 12 * 3600,
    storagePath?: string | null,
    maxAttemptsPerMinute = 10
  ) {
    this.pairTtlSeconds = pairTtlSeconds;
    this.sessionTtlSeconds = sessionTtlSeconds;
    this.activeChallenge = null;
    this.trustedDevices = new Map();
    this.storagePath = storagePath ?? null;
    this.pairAttempts = new Map();
    this.maxAttemptsPerMinute = maxAttemptsPerMinute;
    this.jwtSecret = crypto.randomBytes(48).toString('base64url');

    this.loadPersistedState();
  }

  private loadPersistedState(): void {
    if (!this.storagePath) return;
    try {
      if (!fs.existsSync(this.storagePath)) {
        this.savePersistedState();
        return;
      }
      const raw = JSON.parse(
        fs.readFileSync(this.storagePath, 'utf8')
      ) as Partial<PersistedSecurityState>;
      if (typeof raw.jwtSecret === 'string' && raw.jwtSecret.length >= 32) {
        this.jwtSecret = raw.jwtSecret;
      }
      if (Array.isArray(raw.devices)) {
        for (const d of raw.devices) {
          if (d && typeof d.device_id === 'string') {
            this.trustedDevices.set(d.device_id, {
              ...d,
              target_agent_id: typeof d.target_agent_id === 'string' ? d.target_agent_id : null,
            });
          }
        }
      }
    } catch {
      // Fall back to fresh in-memory state if file is unreadable
    }
  }

  private savePersistedState(): void {
    if (!this.storagePath) return;
    try {
      const dir = path.dirname(this.storagePath);
      fs.mkdirSync(dir, { recursive: true });
      const payload: PersistedSecurityState = {
        jwtSecret: this.jwtSecret,
        devices: Array.from(this.trustedDevices.values()),
      };
      const tmp = `${this.storagePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmp, this.storagePath);
    } catch {
      // Ignore write failures in read-only environments
    }
  }

  checkRateLimit(ipAddress: string): void {
    const key = ipAddress || 'unknown';
    const now = Date.now();
    const windowMs = 60_000;
    const recent = (this.pairAttempts.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= this.maxAttemptsPerMinute) {
      throw new AuthError('Çok fazla eşleştirme denemesi. Lütfen 1 dakika bekleyin.', 429);
    }
    recent.push(now);
    this.pairAttempts.set(key, recent);
  }

  private signJwt(payload: Record<string, unknown>): string {
    const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const body = base64UrlEncode(JSON.stringify(payload));
    const data = `${header}.${body}`;
    const sig = crypto.createHmac('sha256', this.jwtSecret).update(data).digest('base64url');
    return `${data}.${sig}`;
  }

  private verifyJwt(token: string): Record<string, unknown> {
    const parts = token.split('.');
    if (parts.length !== 3) {
      throw new AuthError('Geçersiz oturum anahtarı.', 401);
    }
    const [headerB64, bodyB64, sigB64] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.jwtSecret)
      .update(`${headerB64}.${bodyB64}`)
      .digest('base64url');

    if (!safeEqual(sigB64, expectedSig)) {
      throw new AuthError('Geçersiz oturum anahtarı.', 401);
    }

    let claims: Record<string, unknown>;
    try {
      claims = JSON.parse(base64UrlDecode(bodyB64));
    } catch {
      throw new AuthError('Geçersiz oturum anahtarı.', 401);
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof claims.exp === 'number' && nowSec > claims.exp) {
      throw new AuthError('Oturum süresi doldu. Lütfen yeniden eşleştirin.', 401);
    }
    return claims;
  }

  issuePairingChallenge(): PairingChallenge {
    const now = Date.now() / 1000;
    const pinNum = crypto.randomInt(0, 1_000_000);
    const challenge: PairingChallenge = {
      token: crypto.randomBytes(24).toString('base64url'),
      pin: String(pinNum).padStart(6, '0'),
      createdAt: now,
      expiresAt: now + this.pairTtlSeconds,
      consumed: false,
    };
    this.activeChallenge = challenge;
    return challenge;
  }

  getActiveChallenge(autoRefresh = false): PairingChallenge | null {
    const c = this.activeChallenge;
    const now = Date.now() / 1000;
    if (!c || c.consumed || now > c.expiresAt) {
      if (autoRefresh) {
        return this.issuePairingChallenge();
      }
      return c;
    }
    return c;
  }

  secondsRemaining(challenge: PairingChallenge): number {
    return Math.max(0, Math.floor(challenge.expiresAt - Date.now() / 1000));
  }

  issueDeviceSession(opts: {
    deviceName?: string;
    ipAddress?: string;
    targetAgentId?: string | null;
  }): { accessToken: string; device: TrustedDevice } {
    const nowSec = Date.now() / 1000;
    const deviceId = crypto.randomBytes(8).toString('hex');
    const cleanName = (opts.deviceName || 'Mobil Konsol').trim().slice(0, 64) || 'Mobil Konsol';
    const targetAgentId =
      typeof opts.targetAgentId === 'string' && opts.targetAgentId.trim()
        ? opts.targetAgentId.trim()
        : null;

    const device: TrustedDevice = {
      device_id: deviceId,
      device_name: cleanName,
      ip_address: opts.ipAddress || 'unknown',
      paired_at: nowSec,
      last_seen: nowSec,
      target_agent_id: targetAgentId,
    };
    this.trustedDevices.set(deviceId, device);
    this.savePersistedState();

    const accessToken = this.signJwt({
      sub: deviceId,
      dev: cleanName,
      agt: targetAgentId,
      iat: Math.floor(nowSec),
      exp: Math.floor(nowSec + this.sessionTtlSeconds),
      jti: crypto.randomBytes(8).toString('hex'),
    });

    return { accessToken, device };
  }

  bindDeviceToAgent(deviceId: string, targetAgentId: string | null): TrustedDevice | null {
    const dev = this.trustedDevices.get(deviceId);
    if (!dev) return null;
    dev.target_agent_id = targetAgentId;
    this.savePersistedState();
    return dev;
  }

  consumePairing(opts: {
    pairToken?: string | null;
    pin?: string | null;
    deviceName?: string;
    ipAddress?: string;
    targetAgentId?: string | null;
  }): { accessToken: string; device: TrustedDevice } {
    this.checkRateLimit(opts.ipAddress || 'unknown');

    const challenge = this.activeChallenge;
    if (!challenge) {
      throw new AuthError('Aktif eşleştirme kodu bulunamadı. Yeni kod oluşturun.', 401);
    }
    if (challenge.consumed) {
      throw new AuthError('Eşleştirme kodu zaten kullanıldı. Yeni kod oluşturun.', 401);
    }
    if (Date.now() / 1000 > challenge.expiresAt) {
      throw new AuthError('Eşleştirme kodunun süresi doldu. Yeni kod oluşturun.', 401);
    }

    const pairToken = typeof opts.pairToken === 'string' ? opts.pairToken.trim() : '';
    const pin = typeof opts.pin === 'string' ? opts.pin.trim() : '';

    const tokenOk = pairToken.length > 0 && safeEqual(pairToken, challenge.token);
    const pinOk = pin.length > 0 && safeEqual(pin, challenge.pin);

    if (!tokenOk && !pinOk) {
      throw new AuthError('Geçersiz eşleştirme kodu veya PIN.', 401);
    }

    challenge.consumed = true;
    return this.issueDeviceSession({
      deviceName: opts.deviceName,
      ipAddress: opts.ipAddress,
      targetAgentId: opts.targetAgentId ?? null,
    });
  }

  verifySessionToken(token: string): TrustedDevice {
    if (!token || !token.trim()) {
      throw new AuthError('Oturum anahtarı eksik.', 401);
    }
    const claims = this.verifyJwt(token.trim());
    const deviceId = typeof claims.sub === 'string' ? claims.sub : '';
    const device = this.trustedDevices.get(deviceId);
    if (!device) {
      throw new AuthError('Cihaz oturumu iptal edildi veya bulunamadı.', 401);
    }
    device.last_seen = Date.now() / 1000;
    return device;
  }

  listDevices(filterAgentId?: string | null, selfDeviceId?: string): TrustedDevice[] {
    const all = Array.from(this.trustedDevices.values());
    if (filterAgentId === undefined) return all;
    if (filterAgentId === null) {
      return selfDeviceId ? all.filter((d) => d.device_id === selfDeviceId) : [];
    }
    return all.filter((d) => d.target_agent_id === filterAgentId);
  }

  revokeDevice(deviceId: string): boolean {
    const deleted = this.trustedDevices.delete(deviceId);
    if (deleted) {
      this.savePersistedState();
    }
    return deleted;
  }
}
