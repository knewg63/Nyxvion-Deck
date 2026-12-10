import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CornerDownLeft,
  Delete,
  Keyboard,
  MousePointerClick,
  Send,
  SlidersHorizontal,
} from 'lucide-react';

const QUICK_SHORTCUTS = [
  { label: 'Esc', type: 'tap', key: 'esc' },
  { label: 'Tab', type: 'tap', key: 'tab' },
  { label: 'Win+D', type: 'hotkey', keys: ['win', 'd'] },
  { label: 'Alt+Tab', type: 'hotkey', keys: ['alt', 'tab'] },
  { label: 'Ctrl+C', type: 'hotkey', keys: ['ctrl', 'c'] },
  { label: 'Ctrl+V', type: 'hotkey', keys: ['ctrl', 'v'] },
  { label: 'Ctrl+Z', type: 'hotkey', keys: ['ctrl', 'z'] },
  { label: 'Ctrl+A', type: 'hotkey', keys: ['ctrl', 'a'] },
];

const F_KEYS = Array.from({ length: 12 }, (_, idx) => `f${idx + 1}`);
const MODIFIERS = [
  { id: 'ctrl', label: 'CTRL' },
  { id: 'alt', label: 'ALT' },
  { id: 'shift', label: 'SHIFT' },
  { id: 'win', label: 'WIN' },
];

export function TouchpadView({ sendCommand }) {
  const [sensitivity, setSensitivity] = useState(1.5);
  const [acceleration, setAcceleration] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [kbPanel, setKbPanel] = useState('shortcuts');
  const [isDragging, setIsDragging] = useState(false);
  const [touchIndicator, setTouchIndicator] = useState(null);
  const [textInput, setTextInput] = useState('');
  const [activeMods, setActiveMods] = useState([]);

  const padRef = useRef(null);
  const gestureRef = useRef({
    mode: 'idle',
    startTime: 0,
    lastTapAt: 0,
    moved: false,
    p1: null,
    p2: null,
    accumDx: 0,
    accumDy: 0,
    accumScrollX: 0,
    accumScrollY: 0,
    rafId: null,
  });

  useEffect(() => {
    const state = gestureRef.current;
    return () => {
      if (state.rafId) cancelAnimationFrame(state.rafId);
    };
  }, []);

  const updateTouchDot = (clientX, clientY) => {
    if (!padRef.current) return;
    const rect = padRef.current.getBoundingClientRect();
    setTouchIndicator({
      x: Math.max(8, Math.min(rect.width - 8, clientX - rect.left)),
      y: Math.max(8, Math.min(rect.height - 8, clientY - rect.top)),
    });
  };

  const scheduleFlush = () => {
    const g = gestureRef.current;
    if (g.rafId) return;
    g.rafId = requestAnimationFrame(() => {
      g.rafId = null;
      if (Math.abs(g.accumDx) > 0.01 || Math.abs(g.accumDy) > 0.01) {
        sendCommand('mouse.move', {
          dx: g.accumDx,
          dy: g.accumDy,
          sensitivity,
          acceleration,
        });
        g.accumDx = 0;
        g.accumDy = 0;
      }
      if (Math.abs(g.accumScrollX) >= 0.05 || Math.abs(g.accumScrollY) >= 0.05) {
        sendCommand('mouse.scroll', {
          dx: g.accumScrollX,
          dy: g.accumScrollY,
        });
        g.accumScrollX = 0;
        g.accumScrollY = 0;
      }
    });
  };

  const handleTouchStart = (e) => {
    const g = gestureRef.current;
    const now = performance.now();

    if (e.touches.length === 1) {
      const t = e.touches[0];
      const isDoubleTap = now - g.lastTapAt < 260;
      g.p1 = { x: t.clientX, y: t.clientY };
      g.startTime = now;
      g.moved = false;
      updateTouchDot(t.clientX, t.clientY);

      if (isDoubleTap) {
        g.mode = 'drag';
        setIsDragging(true);
        sendCommand('mouse.down', { button: 'left' });
      } else {
        g.mode = 'one';
      }
    } else if (e.touches.length === 2) {
      if (g.mode === 'drag') {
        sendCommand('mouse.up', { button: 'left' });
        setIsDragging(false);
      }
      g.mode = 'two';
      g.startTime = now;
      g.moved = false;
      g.p1 = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      g.p2 = { x: e.touches[1].clientX, y: e.touches[1].clientY };
      updateTouchDot((g.p1.x + g.p2.x) / 2, (g.p1.y + g.p2.y) / 2);
    }
  };

  const handleTouchMove = (e) => {
    e.preventDefault();
    const g = gestureRef.current;

    if ((g.mode === 'one' || g.mode === 'drag') && e.touches.length === 1 && g.p1) {
      const t = e.touches[0];
      const dx = t.clientX - g.p1.x;
      const dy = t.clientY - g.p1.y;
      if (Math.hypot(dx, dy) > 2.5) g.moved = true;
      g.p1 = { x: t.clientX, y: t.clientY };
      g.accumDx += dx;
      g.accumDy += dy;
      updateTouchDot(t.clientX, t.clientY);
      scheduleFlush();
    } else if (g.mode === 'two' && e.touches.length === 2 && g.p1 && g.p2) {
      const t1 = e.touches[0];
      const t2 = e.touches[1];
      const prevMidX = (g.p1.x + g.p2.x) / 2;
      const prevMidY = (g.p1.y + g.p2.y) / 2;
      const curMidX = (t1.clientX + t2.clientX) / 2;
      const curMidY = (t1.clientY + t2.clientY) / 2;
      const dx = curMidX - prevMidX;
      const dy = curMidY - prevMidY;

      if (Math.hypot(dx, dy) > 2.5) g.moved = true;
      g.p1 = { x: t1.clientX, y: t1.clientY };
      g.p2 = { x: t2.clientX, y: t2.clientY };
      g.accumScrollX += dx * 0.08;
      g.accumScrollY += dy * 0.08;
      updateTouchDot(curMidX, curMidY);
      scheduleFlush();
    }
  };

  const handleTouchEnd = (e) => {
    const g = gestureRef.current;
    const elapsed = performance.now() - g.startTime;

    if (e.touches.length === 0) {
      setTouchIndicator(null);
      if (g.mode === 'drag') {
        sendCommand('mouse.up', { button: 'left' });
        setIsDragging(false);
        g.lastTapAt = 0;
      } else if (g.mode === 'one' && !g.moved && elapsed < 240) {
        sendCommand('mouse.click', { button: 'left', count: 1 });
        g.lastTapAt = performance.now();
      } else if (g.mode === 'two' && !g.moved && elapsed < 260) {
        sendCommand('mouse.click', { button: 'right', count: 1 });
      }
      g.mode = 'idle';
      g.p1 = null;
      g.p2 = null;
    }
  };

  const mouseFallbackRef = useRef({ down: false, x: 0, y: 0, moved: false });
  const handlePointerDown = (e) => {
    if (e.pointerType === 'touch') return;
    mouseFallbackRef.current = { down: true, x: e.clientX, y: e.clientY, moved: false };
    updateTouchDot(e.clientX, e.clientY);
  };
  const handlePointerMove = (e) => {
    if (e.pointerType === 'touch' || !mouseFallbackRef.current.down) return;
    const dx = e.clientX - mouseFallbackRef.current.x;
    const dy = e.clientY - mouseFallbackRef.current.y;
    if (Math.hypot(dx, dy) > 2) mouseFallbackRef.current.moved = true;
    mouseFallbackRef.current.x = e.clientX;
    mouseFallbackRef.current.y = e.clientY;
    updateTouchDot(e.clientX, e.clientY);
    sendCommand('mouse.move', { dx, dy, sensitivity, acceleration });
  };
  const handlePointerUp = (e) => {
    if (e.pointerType === 'touch') return;
    setTouchIndicator(null);
    if (mouseFallbackRef.current.down && !mouseFallbackRef.current.moved) {
      sendCommand('mouse.click', { button: 'left', count: 1 });
    }
    mouseFallbackRef.current.down = false;
  };

  const toggleMod = (mod) => {
    setActiveMods((prev) => (prev.includes(mod) ? prev.filter((m) => m !== mod) : [...prev, mod]));
  };

  const triggerKeyWithMods = (key) => {
    if (activeMods.length > 0) {
      sendCommand('keyboard.hotkey', { keys: [...activeMods, key] });
      setActiveMods([]);
    } else {
      sendCommand('keyboard.tap', { key });
    }
  };

  const handleSendText = (e) => {
    e.preventDefault();
    if (!textInput) return;
    if (activeMods.length > 0 && textInput.length === 1) {
      sendCommand('keyboard.hotkey', { keys: [...activeMods, textInput.toLowerCase()] });
      setActiveMods([]);
    } else {
      sendCommand('keyboard.type', { text: textInput });
    }
    setTextInput('');
  };

  const sensPct = `${(((sensitivity - 0.5) / 3.0) * 100).toFixed(1)}%`;

  return (
    <div className="space-y-3 pb-4 fade-up">
      <div className="panel p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-[#a1a1aa]">
            <MousePointerClick className="w-3.5 h-3.5 text-[#5f5f69]" />
            {isDragging ? (
              <span className="px-2 py-0.5 rounded-full bg-[#ececee] text-[#09090b] font-semibold text-[10px] tracking-wider">
                SÜRÜKLE-BIRAK
              </span>
            ) : (
              <span>1 Parmak İmleç · 2 Parmak Sağ Tık / Kaydır</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            data-active={showSettings}
            className="icon-btn"
            title="Touchpad Ayarları"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>

        {showSettings && (
          <div className="inset p-3.5 space-y-3 fade-up">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[#a1a1aa]">İmleç Hassasiyeti</span>
              <span className="num text-[#ececee]">{sensitivity.toFixed(1)}x</span>
            </div>
            <input
              type="range"
              min="0.5"
              max="3.5"
              step="0.1"
              value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))}
              style={{ '--pct': sensPct }}
              className="slider"
            />
            <div className="flex items-center justify-between text-xs text-[#a1a1aa] pt-1">
              <span>Dinamik İvme</span>
              <button
                type="button"
                role="switch"
                aria-checked={acceleration}
                data-on={acceleration}
                onClick={() => setAcceleration((v) => !v)}
                className="toggle"
              />
            </div>
          </div>
        )}

        <div className="inset overflow-hidden">
          <div
            ref={padRef}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            className={`pad-surface relative h-56 sm:h-64 select-none touch-none flex items-center justify-center transition ${
              isDragging ? 'ring-1 ring-inset ring-white/35' : ''
            }`}
          >
            <span className="absolute top-3 left-3 w-2 h-2 border-t border-l border-white/15 pointer-events-none" />
            <span className="absolute top-3 right-3 w-2 h-2 border-t border-r border-white/15 pointer-events-none" />
            <span className="absolute bottom-3 left-3 w-2 h-2 border-b border-l border-white/15 pointer-events-none" />
            <span className="absolute bottom-3 right-3 w-2 h-2 border-b border-r border-white/15 pointer-events-none" />

            {touchIndicator && (
              <span
                className="absolute w-7 h-7 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/45 bg-white/10 pointer-events-none"
                style={{ left: touchIndicator.x, top: touchIndicator.y }}
              />
            )}

            <span className="eyebrow pointer-events-none select-none">
              {isDragging ? 'DRAGGING' : 'PRECISION PAD'}
            </span>
          </div>

          <div className="divider" />

          <div className="grid grid-cols-5 divide-x divide-white/[0.06] bg-[#131316]">
            <button
              type="button"
              onClick={() => sendCommand('mouse.click', { button: 'left', count: 1 })}
              className="col-span-2 py-3 text-xs font-medium text-[#a1a1aa] hover:text-[#ececee] hover:bg-white/[0.03] active:bg-white/[0.06] transition cursor-pointer"
            >
              Sol Tık
            </button>
            <button
              type="button"
              onClick={() => sendCommand('mouse.click', { button: 'middle', count: 1 })}
              className="col-span-1 py-3 text-[11px] font-medium text-[#5f5f69] hover:text-[#ececee] hover:bg-white/[0.03] active:bg-white/[0.06] transition cursor-pointer"
            >
              Orta
            </button>
            <button
              type="button"
              onClick={() => sendCommand('mouse.click', { button: 'right', count: 1 })}
              className="col-span-2 py-3 text-xs font-medium text-[#a1a1aa] hover:text-[#ececee] hover:bg-white/[0.03] active:bg-white/[0.06] transition cursor-pointer"
            >
              Sağ Tık
            </button>
          </div>
        </div>
      </div>

      <div className="panel p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 eyebrow">
            <Keyboard className="w-3.5 h-3.5" />
            <span>Klavye</span>
          </div>

          <div className="seg">
            {[
              { id: 'shortcuts', label: 'Kısayol' },
              { id: 'fn', label: 'F1–F12' },
              { id: 'arrows', label: 'Yön' },
            ].map((seg) => (
              <button
                key={seg.id}
                type="button"
                data-active={kbPanel === seg.id}
                onClick={() => setKbPanel(seg.id)}
              >
                {seg.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSendText} className="flex gap-2">
          <input
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder="PC'ye metin gönder..."
            className="field flex-1"
          />
          <button
            type="button"
            onClick={() => triggerKeyWithMods('backspace')}
            className="key px-3.5 flex items-center justify-center"
            title="Backspace"
          >
            <Delete className="w-4 h-4" />
          </button>
          <button
            type="submit"
            className="btn-primary px-4 flex items-center justify-center"
            title="Gönder"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        <div className="grid grid-cols-5 gap-1.5">
          {MODIFIERS.map((mod) => {
            const active = activeMods.includes(mod.id);
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => toggleMod(mod.id)}
                className={`key py-2 text-[11px] font-semibold tracking-wider ${
                  active ? 'key-on' : ''
                }`}
              >
                {mod.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => triggerKeyWithMods('enter')}
            className="key py-2 flex items-center justify-center"
            title="Enter"
          >
            <CornerDownLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        {kbPanel === 'shortcuts' && (
          <div className="grid grid-cols-4 gap-1.5">
            {QUICK_SHORTCUTS.map((sc) => (
              <button
                key={sc.label}
                type="button"
                onClick={() =>
                  sc.type === 'tap'
                    ? triggerKeyWithMods(sc.key)
                    : sendCommand('keyboard.hotkey', { keys: sc.keys })
                }
                className="key py-2.5 text-xs font-medium"
              >
                {sc.label}
              </button>
            ))}
          </div>
        )}

        {kbPanel === 'fn' && (
          <div className="grid grid-cols-6 gap-1.5">
            {F_KEYS.map((fk) => (
              <button
                key={fk}
                type="button"
                onClick={() => triggerKeyWithMods(fk)}
                className="key py-2 text-[11px] num"
              >
                {fk.toUpperCase()}
              </button>
            ))}
          </div>
        )}

        {kbPanel === 'arrows' && (
          <div className="grid grid-cols-4 gap-2">
            {[
              { key: 'left', Icon: ArrowLeft },
              { key: 'up', Icon: ArrowUp },
              { key: 'down', Icon: ArrowDown },
              { key: 'right', Icon: ArrowRight },
            ].map(({ key, Icon }) => (
              <button
                key={key}
                type="button"
                onClick={() => triggerKeyWithMods(key)}
                className="key py-3 flex items-center justify-center"
              >
                <Icon className="w-4 h-4" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
