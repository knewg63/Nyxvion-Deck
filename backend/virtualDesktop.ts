import jpeg from 'jpeg-js';

export interface MonitorInfo {
  index: number;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
  is_primary: boolean;
}

export interface DesktopEventEntry {
  id: number;
  ts: number;
  source: string;
  type: string;
  summary: string;
}

export interface VirtualInputState {
  cursorX: number; // normalized 0..1
  cursorY: number; // normalized 0..1
  lastClickAt: number;
  lastClickButton: string;
  lastEvent: string;
  mouseDown: boolean;
  typedBuffer: string;
  recentEvents: DesktopEventEntry[];
}

export const FRAME_MAGIC = Buffer.from('NX', 'ascii');
export const FRAME_HEADER_BYTES = 12;

export function packScreenFrame(
  frameId: number,
  width: number,
  height: number,
  jpegData: Buffer
): Buffer {
  const header = Buffer.alloc(FRAME_HEADER_BYTES);
  FRAME_MAGIC.copy(header, 0);
  header.writeUInt32BE(frameId >>> 0, 2);
  header.writeUInt16BE(width & 0xffff, 6);
  header.writeUInt16BE(height & 0xffff, 8);
  header.writeUInt16BE(0, 10);
  return Buffer.concat([header, jpegData]);
}

export function unpackScreenFrameHeader(packet: Buffer): {
  frameId: number;
  width: number;
  height: number;
  jpegData: Buffer;
} {
  if (packet.length < FRAME_HEADER_BYTES) {
    throw new Error('Packet shorter than 12-byte header.');
  }
  if (packet[0] !== FRAME_MAGIC[0] || packet[1] !== FRAME_MAGIC[1]) {
    throw new Error('Invalid frame magic header.');
  }
  return {
    frameId: packet.readUInt32BE(2),
    width: packet.readUInt16BE(6),
    height: packet.readUInt16BE(8),
    jpegData: packet.subarray(FRAME_HEADER_BYTES),
  };
}

export class VirtualDesktopController {
  private monitors: MonitorInfo[];
  private state: VirtualInputState;
  private nextEventId = 1;

  constructor() {
    this.monitors = [
      {
        index: 1,
        label: 'Ekran 1 (Ana)',
        left: 0,
        top: 0,
        width: 1280,
        height: 720,
        is_primary: true,
      },
      {
        index: 2,
        label: 'Ekran 2',
        left: 1280,
        top: 0,
        width: 1280,
        height: 720,
        is_primary: false,
      },
    ];
    this.state = {
      cursorX: 0.5,
      cursorY: 0.48,
      lastClickAt: 0,
      lastClickButton: 'left',
      lastEvent: 'Hazır · Sanal Masaüstü Çevrimiçi',
      mouseDown: false,
      typedBuffer: '',
      recentEvents: [],
    };
  }

  listMonitors(): MonitorInfo[] {
    return this.monitors.map((m) => ({ ...m }));
  }

  getMonitor(index: number): MonitorInfo {
    const match = this.monitors.find((m) => m.index === index);
    return { ...(match || this.monitors[0]) };
  }

  getState(): VirtualInputState {
    return {
      ...this.state,
      recentEvents: this.state.recentEvents.map((e) => ({ ...e })),
    };
  }

  recordEvent(source: string, type: string, summary: string): DesktopEventEntry {
    const cleanSummary = summary.slice(0, 96);
    this.state.lastEvent = cleanSummary;
    const entry: DesktopEventEntry = {
      id: this.nextEventId++,
      ts: Date.now(),
      source: source.slice(0, 32) || 'Konsol',
      type,
      summary: cleanSummary,
    };
    this.state.recentEvents.unshift(entry);
    if (this.state.recentEvents.length > 40) {
      this.state.recentEvents.length = 40;
    }
    return entry;
  }

  clearEvents(): void {
    this.state.recentEvents = [];
    this.state.typedBuffer = '';
    this.state.lastEvent = 'Olay günlüğü temizlendi';
  }

  recordAction(summary: string, source = 'Makro'): void {
    this.recordEvent(source, 'deck.action', summary);
  }

  moveRelative(dx: number, dy: number, sensitivity = 1.4, acceleration = true): void {
    const speed = Math.hypot(dx, dy);
    const accel = acceleration ? 1 + Math.min(1.4, speed / 32) : 1;
    const stepX = (dx * sensitivity * accel) / 900;
    const stepY = (dy * sensitivity * accel) / 520;
    this.state.cursorX = Math.max(0.01, Math.min(0.99, this.state.cursorX + stepX));
    this.state.cursorY = Math.max(0.01, Math.min(0.99, this.state.cursorY + stepY));
  }

  moveAbsolute(nx: number, ny: number): void {
    this.state.cursorX = Math.max(0, Math.min(1, Number(nx) || 0));
    this.state.cursorY = Math.max(0, Math.min(1, Number(ny) || 0));
  }

  click(button = 'left', count = 1, source = 'Konsol'): void {
    this.state.lastClickAt = Date.now();
    this.state.lastClickButton = button;
    const label = button === 'right' ? 'Sağ Tık' : button === 'middle' ? 'Orta Tık' : 'Sol Tık';
    this.recordEvent(source, 'mouse.click', `${label}${count > 1 ? ` ×${count}` : ''}`);
  }

  touchClick(nx: number, ny: number, button = 'left', count = 1, source = 'Ekran'): void {
    this.moveAbsolute(nx, ny);
    this.click(button, count, source);
  }

  mouseDown(button = 'left'): void {
    this.state.mouseDown = true;
    this.state.lastClickButton = button;
    this.state.lastClickAt = Date.now();
  }

  mouseUp(button = 'left'): void {
    this.state.mouseDown = false;
    this.state.lastClickButton = button;
  }

  scroll(dx: number, dy: number, source = 'Konsol'): void {
    this.recordEvent(source, 'mouse.scroll', `Kaydırma (${dx.toFixed(1)}, ${dy.toFixed(1)})`);
  }

  typeText(text: string, source = 'Konsol'): void {
    const clean = text.slice(0, 120);
    if (!clean) return;
    this.state.typedBuffer = (this.state.typedBuffer + clean).slice(-180);
    this.recordEvent(source, 'keyboard.type', `Metin: "${clean.slice(0, 36)}"`);
  }

  tapKey(key: string, source = 'Konsol'): void {
    const norm = key.trim();
    if (!norm) return;
    const lower = norm.toLowerCase();
    if (lower === 'backspace') {
      this.state.typedBuffer = this.state.typedBuffer.slice(0, -1);
    } else if (lower === 'enter') {
      this.state.typedBuffer = (this.state.typedBuffer + '\n').slice(-180);
    } else if (lower === 'space' || norm === ' ') {
      this.state.typedBuffer = (this.state.typedBuffer + ' ').slice(-180);
    } else if (lower === 'tab') {
      this.state.typedBuffer = (this.state.typedBuffer + '  ').slice(-180);
    } else if (norm.length === 1) {
      this.state.typedBuffer = (this.state.typedBuffer + norm).slice(-180);
    }
    this.recordEvent(source, 'keyboard.tap', `Tuş: ${norm.toUpperCase()}`);
  }

  hotkey(keys: string[], source = 'Konsol'): void {
    const combo = keys.map((k) => k.toUpperCase()).join('+');
    this.recordEvent(source, 'keyboard.hotkey', `Kısayol: ${combo}`);
  }

  /**
   * Render a crisp virtual desktop frame (640x360) and pack into the 12-byte NX binary protocol.
   */
  encodeFrame(opts: {
    monitorIndex: number;
    frameId: number;
    quality: number;
    maxWidth?: number;
  }): { packet: Buffer; width: number; height: number } {
    const width = Math.max(320, Math.min(640, Math.round((opts.maxWidth || 1280) / 2)));
    const height = Math.max(180, Math.round((width * 9) / 16));
    const rgba = Buffer.alloc(width * height * 4);

    const isSecondary = opts.monitorIndex === 2;
    const now = Date.now();
    const pulse = (Math.sin(now / 700) + 1) * 0.5;

    // 1. Background canvas gradient + subtle blueprint grid
    for (let y = 0; y < height; y++) {
      const yRatio = y / height;
      const baseR = isSecondary ? 14 : 11;
      const baseG = isSecondary ? 16 : 12;
      const baseB = isSecondary ? 22 : 15;
      const grad = Math.round(yRatio * 10);
      const isGridY = y % 32 === 0;

      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        const isGrid = isGridY || x % 32 === 0;
        const boost = isGrid ? 7 : 0;
        rgba[idx] = baseR + grad + boost;
        rgba[idx + 1] = baseG + grad + boost;
        rgba[idx + 2] = baseB + grad + boost;
        rgba[idx + 3] = 255;
      }
    }

    const fillRect = (
      rx: number,
      ry: number,
      rw: number,
      rh: number,
      r: number,
      g: number,
      b: number
    ) => {
      const x0 = Math.max(0, Math.floor(rx));
      const y0 = Math.max(0, Math.floor(ry));
      const x1 = Math.min(width, Math.floor(rx + rw));
      const y1 = Math.min(height, Math.floor(ry + rh));
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const idx = (y * width + x) * 4;
          rgba[idx] = r;
          rgba[idx + 1] = g;
          rgba[idx + 2] = b;
        }
      }
    };

    const strokeRect = (
      rx: number,
      ry: number,
      rw: number,
      rh: number,
      r: number,
      g: number,
      b: number
    ) => {
      fillRect(rx, ry, rw, 1, r, g, b);
      fillRect(rx, ry + rh - 1, rw, 1, r, g, b);
      fillRect(rx, ry, 1, rh, r, g, b);
      fillRect(rx + rw - 1, ry, 1, rh, r, g, b);
    };

    // 2. Top status bar on virtual desktop
    fillRect(0, 0, width, 22, 18, 18, 22);
    fillRect(0, 22, width, 1, 42, 42, 50);
    // Live indicator dot
    const dotG = Math.round(170 + pulse * 65);
    fillRect(12, 8, 6, 6, 74, dotG, 128);

    // 3. Simulated workstation panels (different layout for Monitor 1 vs Monitor 2)
    if (!isSecondary) {
      // Main editor / workspace window
      const wx = Math.round(width * 0.06);
      const wy = Math.round(height * 0.13);
      const ww = Math.round(width * 0.58);
      const wh = Math.round(height * 0.68);
      fillRect(wx, wy, ww, wh, 20, 20, 24);
      fillRect(wx, wy, ww, 20, 28, 28, 34);
      strokeRect(wx, wy, ww, wh, 52, 52, 62);
      // Window traffic lights
      fillRect(wx + 8, wy + 7, 6, 6, 95, 95, 108);
      fillRect(wx + 18, wy + 7, 6, 6, 95, 95, 108);
      fillRect(wx + 28, wy + 7, 6, 6, 95, 95, 108);
      // Simulated code/content lines
      for (let i = 0; i < 9; i++) {
        const ly = wy + 34 + i * 18;
        if (ly + 6 > wy + wh - 10) break;
        const barW = Math.round(((i * 53 + 90) % Math.max(40, ww - 64)) + 36);
        const accent = i === 2 || i === 5 ? 185 : 78;
        fillRect(wx + 16, ly, Math.min(barW, ww - 32), 6, accent, accent, accent + 8);
      }

      // Secondary inspector card on right
      const sx = Math.round(width * 0.68);
      const sw = Math.round(width * 0.26);
      fillRect(sx, wy, sw, wh, 20, 20, 24);
      strokeRect(sx, wy, sw, wh, 52, 52, 62);
      // Animated activity bars inside inspector
      for (let b = 0; b < 6; b++) {
        const bx = sx + 14 + b * Math.floor((sw - 28) / 6);
        const wave = (Math.sin(now / 500 + b * 0.9) + 1) * 0.5;
        const bh = Math.round(24 + wave * (wh * 0.45));
        fillRect(bx, wy + wh - 24 - bh, Math.max(6, Math.floor((sw - 48) / 6)), bh, 195, 198, 208);
      }
    } else {
      // Monitor 2: Secondary monitoring / OBS preview grid
      const pad = Math.round(width * 0.06);
      const cardW = Math.round((width - pad * 3) / 2);
      const cardH = Math.round(height * 0.34);
      const topY = Math.round(height * 0.14);
      const botY = topY + cardH + Math.round(height * 0.06);

      for (const [cx, cy, accent] of [
        [pad, topY, 110],
        [pad * 2 + cardW, topY, 175],
        [pad, botY, 145],
        [pad * 2 + cardW, botY, 95],
      ]) {
        fillRect(cx, cy, cardW, cardH, 22, 24, 30);
        strokeRect(cx, cy, cardW, cardH, 60, 64, 78);
        const meterW = Math.round((cardW - 28) * (0.35 + 0.5 * ((Math.sin(now / 600 + accent) + 1) / 2)));
        fillRect(cx + 14, cy + cardH - 22, meterW, 7, 220, 224, 232);
      }
    }

    // 4. Bottom dock
    const dockW = Math.round(width * 0.34);
    const dockH = 22;
    const dockX = Math.round((width - dockW) / 2);
    const dockY = height - dockH - 10;
    fillRect(dockX, dockY, dockW, dockH, 24, 24, 28);
    strokeRect(dockX, dockY, dockW, dockH, 64, 64, 74);
    for (let i = 0; i < 5; i++) {
      const ix = dockX + 14 + i * Math.floor((dockW - 28) / 5);
      fillRect(ix, dockY + 5, 12, 12, i === (opts.monitorIndex - 1) ? 236 : 92, i === (opts.monitorIndex - 1) ? 236 : 92, i === (opts.monitorIndex - 1) ? 238 : 104);
    }

    // 5. Click ripple ring if clicked within last 450ms
    const cx = Math.round(this.state.cursorX * (width - 1));
    const cy = Math.round(this.state.cursorY * (height - 1));
    const clickAge = now - this.state.lastClickAt;
    if (clickAge >= 0 && clickAge < 450) {
      const radius = Math.round(6 + (clickAge / 450) * 26);
      const rSqMin = (radius - 2) * (radius - 2);
      const rSqMax = (radius + 1) * (radius + 1);
      for (let dy = -radius - 1; dy <= radius + 1; dy++) {
        for (let dx = -radius - 1; dx <= radius + 1; dx++) {
          const dSq = dx * dx + dy * dy;
          if (dSq >= rSqMin && dSq <= rSqMax) {
            const px = cx + dx;
            const py = cy + dy;
            if (px >= 0 && px < width && py >= 0 && py < height) {
              const idx = (py * width + px) * 4;
              rgba[idx] = 236;
              rgba[idx + 1] = 236;
              rgba[idx + 2] = 238;
            }
          }
        }
      }
    }

    // 6. Crisp high-contrast virtual mouse cursor (arrow shape)
    for (let row = 0; row < 15; row++) {
      const maxCol = row < 11 ? row : Math.max(0, 14 - row);
      for (let col = 0; col <= maxCol; col++) {
        const px = cx + col;
        const py = cy + row;
        if (px >= 0 && px < width && py >= 0 && py < height) {
          const isEdge = col === 0 || col === maxCol || row === 0 || row === 14;
          const idx = (py * width + px) * 4;
          const v = isEdge ? 14 : 246;
          rgba[idx] = v;
          rgba[idx + 1] = v;
          rgba[idx + 2] = v;
        }
      }
    }

    const clampedQuality = Math.max(25, Math.min(92, Math.round(opts.quality || 65)));
    const encoded = jpeg.encode({ data: rgba, width, height }, clampedQuality);
    const jpegBuf = Buffer.from(encoded.data);
    const packet = packScreenFrame(opts.frameId, width, height, jpegBuf);
    return { packet, width, height };
  }
}
