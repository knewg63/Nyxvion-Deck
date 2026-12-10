import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type ActionType = 'app' | 'url' | 'hotkey' | 'text' | 'sound' | 'obs';

export interface DeckAction {
  type: ActionType;
  target?: string;
  args?: string[];
  keys?: string[];
  text?: string;
  obs_url?: string;
  obs_password?: string;
  scene_name?: string;
}

export interface DeckButton {
  id: string;
  slot: number;
  label: string;
  icon: string;
  color: string;
  action: DeckAction;
}

export interface DeckProfile {
  id: string;
  name: string;
  rows: number;
  cols: number;
  buttons: DeckButton[];
}

export interface DeckStore {
  active_profile: string;
  profiles: Record<string, DeckProfile>;
}

const ALLOWED_ACTION_TYPES = new Set<ActionType>(['app', 'url', 'hotkey', 'text', 'sound', 'obs']);

export function createDefaultStore(): DeckStore {
  return {
    active_profile: 'default',
    profiles: {
      default: {
        id: 'default',
        name: 'Ana Konsol',
        rows: 3,
        cols: 4,
        buttons: [
          {
            id: 'btn_browser',
            slot: 0,
            label: 'Tarayıcı',
            icon: 'globe',
            color: '#E4E4E7',
            action: { type: 'url', target: 'https://google.com' },
          },
          {
            id: 'btn_copy',
            slot: 1,
            label: 'Kopyala',
            icon: 'copy',
            color: '#A1A1AA',
            action: { type: 'hotkey', keys: ['ctrl', 'c'] },
          },
          {
            id: 'btn_paste',
            slot: 2,
            label: 'Yapıştır',
            icon: 'clipboard',
            color: '#A1A1AA',
            action: { type: 'hotkey', keys: ['ctrl', 'v'] },
          },
          {
            id: 'btn_desktop',
            slot: 3,
            label: 'Masaüstü',
            icon: 'monitor',
            color: '#D4D4D8',
            action: { type: 'hotkey', keys: ['win', 'd'] },
          },
          {
            id: 'btn_alttab',
            slot: 4,
            label: 'Pencere',
            icon: 'layers',
            color: '#A1A1AA',
            action: { type: 'hotkey', keys: ['alt', 'tab'] },
          },
          {
            id: 'btn_snip',
            slot: 5,
            label: 'Ekran G.',
            icon: 'camera',
            color: '#A1A1AA',
            action: { type: 'hotkey', keys: ['win', 'shift', 's'] },
          },
          {
            id: 'btn_taskmgr',
            slot: 6,
            label: 'Görev Yön.',
            icon: 'activity',
            color: '#A1A1AA',
            action: { type: 'hotkey', keys: ['ctrl', 'shift', 'esc'] },
          },
          {
            id: 'btn_undo',
            slot: 7,
            label: 'Geri Al',
            icon: 'undo',
            color: '#A1A1AA',
            action: { type: 'hotkey', keys: ['ctrl', 'z'] },
          },
        ],
      },
    },
  };
}

export class DeckNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeckNotFoundError';
  }
}

export class DeckValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeckValidationError';
  }
}

export interface DeckExecutionListener {
  recordAction(summary: string): void;
}

export class StreamDeckManager {
  private profilePath: string | null;
  private store: DeckStore;
  private listener: DeckExecutionListener | null;

  constructor(profilePath?: string | null, listener?: DeckExecutionListener | null) {
    this.profilePath = profilePath ?? null;
    this.listener = listener ?? null;
    this.store = this.loadOrInit();
  }

  private loadOrInit(): DeckStore {
    if (!this.profilePath) {
      return createDefaultStore();
    }
    try {
      const dir = path.dirname(this.profilePath);
      fs.mkdirSync(dir, { recursive: true });
      if (!fs.existsSync(this.profilePath)) {
        const def = createDefaultStore();
        this.save(def);
        return def;
      }
      const raw = JSON.parse(fs.readFileSync(this.profilePath, 'utf8')) as Partial<DeckStore>;
      if (!raw.profiles || Object.keys(raw.profiles).length === 0) {
        const def = createDefaultStore();
        this.save(def);
        return def;
      }
      const active =
        raw.active_profile && raw.profiles[raw.active_profile]
          ? raw.active_profile
          : Object.keys(raw.profiles)[0];
      return {
        active_profile: active,
        profiles: raw.profiles,
      };
    } catch {
      const def = createDefaultStore();
      this.save(def);
      return def;
    }
  }

  private save(store: DeckStore): void {
    if (!this.profilePath) return;
    try {
      const dir = path.dirname(this.profilePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmp = `${this.profilePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
      fs.renameSync(tmp, this.profilePath);
    } catch {
      // Keep running in-memory if filesystem is read-only
    }
  }

  getStore(): DeckStore {
    return structuredClone(this.store);
  }

  setActiveProfile(profileId: string): DeckStore {
    if (!this.store.profiles[profileId]) {
      throw new DeckNotFoundError(`Profil bulunamadı: ${profileId}`);
    }
    this.store.active_profile = profileId;
    this.save(this.store);
    return this.getStore();
  }

  createProfile(name: string, rows = 3, cols = 4): DeckProfile {
    const cleanName = (name || '').trim().slice(0, 40);
    if (!cleanName) {
      throw new DeckValidationError('Profil adı boş olamaz.');
    }
    const clampedRows = Math.max(2, Math.min(6, Math.trunc(rows)));
    const clampedCols = Math.max(2, Math.min(6, Math.trunc(cols)));
    const id = `prof_${crypto.randomBytes(3).toString('hex')}`;
    const profile: DeckProfile = {
      id,
      name: cleanName,
      rows: clampedRows,
      cols: clampedCols,
      buttons: [],
    };
    this.store.profiles[id] = profile;
    this.store.active_profile = id;
    this.save(this.store);
    return structuredClone(profile);
  }

  deleteProfile(profileId: string): DeckStore {
    const keys = Object.keys(this.store.profiles);
    if (!this.store.profiles[profileId]) {
      throw new DeckNotFoundError(`Profil bulunamadı: ${profileId}`);
    }
    if (keys.length <= 1) {
      throw new DeckValidationError('En az bir profil bulunmalıdır; son profil silinemez.');
    }
    delete this.store.profiles[profileId];
    if (this.store.active_profile === profileId) {
      this.store.active_profile = Object.keys(this.store.profiles)[0];
    }
    this.save(this.store);
    return this.getStore();
  }

  updateProfile(
    profileId: string,
    patch: { name?: string; rows?: number; cols?: number }
  ): DeckProfile {
    const profile = this.store.profiles[profileId];
    if (!profile) {
      throw new DeckNotFoundError(`Profil bulunamadı: ${profileId}`);
    }
    if (patch.name !== undefined) {
      const cleanName = patch.name.trim().slice(0, 40);
      if (!cleanName) throw new DeckValidationError('Profil adı boş olamaz.');
      profile.name = cleanName;
    }
    if (patch.rows !== undefined) {
      profile.rows = Math.max(2, Math.min(6, Math.trunc(patch.rows)));
    }
    if (patch.cols !== undefined) {
      profile.cols = Math.max(2, Math.min(6, Math.trunc(patch.cols)));
    }
    const maxSlots = profile.rows * profile.cols;
    profile.buttons = profile.buttons.filter((b) => b.slot < maxSlots);
    this.save(this.store);
    return structuredClone(profile);
  }

  moveButton(profileId: string, fromSlot: number, toSlot: number): DeckProfile {
    const profile = this.store.profiles[profileId];
    if (!profile) {
      throw new DeckNotFoundError(`Profil bulunamadı: ${profileId}`);
    }
    const maxSlots = profile.rows * profile.cols;
    const from = Math.trunc(fromSlot);
    const to = Math.trunc(toSlot);
    if (
      !Number.isFinite(from) ||
      !Number.isFinite(to) ||
      from < 0 ||
      from >= maxSlots ||
      to < 0 ||
      to >= maxSlots
    ) {
      throw new DeckValidationError('Geçersiz slot konumu.');
    }
    if (from === to) return structuredClone(profile);

    const sourceBtn = profile.buttons.find((b) => b.slot === from);
    if (!sourceBtn) {
      throw new DeckNotFoundError(`Slot ${from} içinde taşınacak buton yok.`);
    }
    const targetBtn = profile.buttons.find((b) => b.slot === to);

    sourceBtn.slot = to;
    if (targetBtn) {
      targetBtn.slot = from;
    }
    profile.buttons.sort((a, b) => a.slot - b.slot);
    this.save(this.store);
    return structuredClone(profile);
  }

  upsertButton(
    profileId: string,
    input: Omit<DeckButton, 'id'> & { id?: string }
  ): { button: DeckButton; profile: DeckProfile } {
    const profile = this.store.profiles[profileId];
    if (!profile) {
      throw new DeckNotFoundError(`Profil bulunamadı: ${profileId}`);
    }

    const label = (input.label || '').trim().slice(0, 32);
    if (!label) {
      throw new DeckValidationError('Buton adı boş olamaz.');
    }

    const slot = Math.trunc(Number(input.slot));
    const maxSlots = profile.rows * profile.cols;
    if (!Number.isFinite(slot) || slot < 0 || slot >= maxSlots) {
      throw new DeckValidationError(`Slot ${slot} ızgara kapasitesini aşıyor (${maxSlots}).`);
    }

    if (!input.action || !ALLOWED_ACTION_TYPES.has(input.action.type)) {
      throw new DeckValidationError('Desteklenmeyen görev türü.');
    }

    const button: DeckButton = {
      id:
        input.id && input.id.trim()
          ? input.id.trim()
          : `btn_${crypto.randomBytes(4).toString('hex')}`,
      slot,
      label,
      icon: (input.icon || 'zap').trim().slice(0, 32),
      color: (input.color || '#A1A1AA').trim().slice(0, 24),
      action: { ...input.action },
    };

    const filtered = profile.buttons.filter((b) => b.id !== button.id && b.slot !== button.slot);
    filtered.push(button);
    filtered.sort((a, b) => a.slot - b.slot);
    profile.buttons = filtered;
    this.save(this.store);

    return {
      button: structuredClone(button),
      profile: structuredClone(profile),
    };
  }

  deleteButton(profileId: string, buttonId: string): DeckProfile {
    const profile = this.store.profiles[profileId];
    if (!profile) {
      throw new DeckNotFoundError(`Profil bulunamadı: ${profileId}`);
    }
    const before = profile.buttons.length;
    profile.buttons = profile.buttons.filter((b) => b.id !== buttonId);
    if (profile.buttons.length === before) {
      throw new DeckNotFoundError(`Buton bulunamadı: ${buttonId}`);
    }
    this.save(this.store);
    return structuredClone(profile);
  }

  findButton(buttonId: string, profileId?: string | null): DeckButton {
    const pid = profileId || this.store.active_profile;
    const profile = this.store.profiles[pid];
    if (!profile) {
      throw new DeckNotFoundError(`Profil bulunamadı: ${pid}`);
    }
    const found = profile.buttons.find((b) => b.id === buttonId);
    if (!found) {
      throw new DeckNotFoundError(`Buton bulunamadı: ${buttonId}`);
    }
    return structuredClone(found);
  }

  executeButton(buttonId: string, profileId?: string | null): Record<string, unknown> {
    const btn = this.findButton(buttonId, profileId);
    const action = btn.action;

    if (action.type === 'hotkey') {
      if (!action.keys || action.keys.length === 0) {
        throw new DeckValidationError('Kısayol görevi için en az bir tuş gereklidir.');
      }
      const combo = action.keys.join('+').toUpperCase();
      this.listener?.recordAction(`MAKRO [${btn.label}] → ${combo}`);
      return { button_id: btn.id, label: btn.label, type: 'hotkey', keys: action.keys, ok: true };
    }

    if (action.type === 'text') {
      const text = action.text || '';
      this.listener?.recordAction(`METİN [${btn.label}] → "${text.slice(0, 24)}"`);
      return { button_id: btn.id, label: btn.label, type: 'text', ok: true };
    }

    if (action.type === 'url') {
      const target = (action.target || '').trim();
      let parsed: URL;
      try {
        parsed = new URL(target);
      } catch {
        throw new DeckValidationError(`Geçersiz HTTP/HTTPS adresi: ${target}`);
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new DeckValidationError(`Geçersiz HTTP/HTTPS adresi: ${target}`);
      }
      this.listener?.recordAction(`URL [${btn.label}] → ${parsed.hostname}`);
      return { button_id: btn.id, label: btn.label, type: 'url', target, ok: true };
    }

    if (action.type === 'app') {
      const target = (action.target || '').trim();
      if (!target) throw new DeckValidationError('Uygulama yolu zorunludur.');
      this.listener?.recordAction(`UYGULAMA [${btn.label}] → ${target}`);
      return { button_id: btn.id, label: btn.label, type: 'app', ok: true };
    }

    if (action.type === 'sound') {
      const target = (action.target || '').trim();
      if (!target) throw new DeckValidationError('Ses dosyası yolu zorunludur.');
      this.listener?.recordAction(`SES [${btn.label}] → ${target}`);
      return { button_id: btn.id, label: btn.label, type: 'sound', ok: true };
    }

    if (action.type === 'obs') {
      const scene = (action.scene_name || action.target || '').trim();
      if (!scene) throw new DeckValidationError('OBS sahne adı zorunludur.');
      this.listener?.recordAction(`OBS SAHNE → ${scene}`);
      return { button_id: btn.id, label: btn.label, type: 'obs', scene, ok: true };
    }

    throw new DeckValidationError(`Desteklenmeyen görev türü: ${String(action.type)}`);
  }
}
