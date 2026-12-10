import { useCallback, useEffect, useRef, useState } from 'react';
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
  const [lastFeedback, setLastFeedback] = useState('');

  const padRef = useRef(null);
  const sensitivityRef = useRef(sensitivity);
  const accelerationRef = useRef(acceleration);
  const feedbackTimerRef = useRef(null);

  useEffect(() => {
    sensitivityRef.current = sensitivity;
  }, [sensitivity]);

  useEffect(() => {
    accelerationRef.current = acceleration;
  }, [acceleration]);

  const flashFeedback = useCallback((label) => {
    setLastFeedback(label);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setLastFeedback(''), 1600);
  }, []);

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

  const updateTouchDot = useCallback((clientX, clientY) => {
    if (!padRef.current) return;
    const rect = padRef.current.getBoundingClientRect();
    setTouchIndicator({
      x: Math.max(8, Math.min(rect.width - 8, clientX - rect.left)),
      y: Math.max(8, Math.min(rect.height - 8, clientY - rect.top)),
    });
  }, []);

  const scheduleFlush = useCallback(() => {
    const g = gestureRef.current;
    if (g.rafId) return;
    g.rafId = requestAnimationFrame(() => {
      g.rafId = null;
      if (Math.abs(g.accumDx) > 0.01 || Math.abs(g.accumDy) > 0.01) {
        sendCommand('mouse.move', {
          dx: g.accumDx,
          dy: g.accumDy,
          sensitivity: sensitivityRef.current,
          acceleration: accelerationRef.current,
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
  }, [sendCommand]);

  // Attach native non-passive touch listeners so mobile gestures never scroll the page
  useEffect(() => {
    const pad = padRef.current;
    if (!pad) return undefined;

    const onTouchStart = (e) => {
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
          flashFeedback('Sürükleme başladı');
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

    const onTouchMove = (e) => {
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

    const onTouchEnd = (e) => {
      const g = gestureRef.current;
      const elapsed = performance.now() - g.startTime;

      if (e.touches.length === 0) {
        setTouchIndicator(null);
        if (g.mode === 'drag') {
          sendCommand('mouse.up', { button: 'left' });
          setIsDragging(false);
          g.lastTapAt = 0;
          flashFeedback('Sürükleme bitti');
        } else if (g.mode === 'one' && !g.moved && elapsed < 240) {
          sendCommand('mouse.click', { button: 'left', count: 1 });
          g.lastTapAt = performance.now();
          flashFeedback('Sol Tık');
        } else if (g.mode === 'two' && !g.moved && elapsed < 260) {
          sendCommand('mouse.click', { button: 'right', count: 1 });
          flashFeedback('Sağ Tık');
        }
        g.mode = 'idle';
        g.p1 = null;
        g.p2 = null;
      }
    };

    pad.addEventListener('touchstart', onTouchStart, { passive: true });
    pad.addEventListener('touchmove', onTouchMove, { passive: false });
    pad.addEventListener('touchend', onTouchEnd, { passive: true });
    pad.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      pad.removeEventListener('touchstart', onTouchStart);
      pad.removeEventListener('touchmove', onTouchMove);
      pad.removeEventListener('touchend', onTouchEnd);
      pad.removeEventListener('touchcancel', onTouchEnd);
      if (gestureRef.current.rafId) cancelAnimationFrame(gestureRef.current.rafId);
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, [flashFeedback, scheduleFlush, sendCommand, updateTouchDot]);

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
    gestureRef.current.accumDx += dx;
    gestureRef.current.accumDy += dy;
    scheduleFlush();
  };
  const handlePointerUp = (e) => {
    if (e.pointerType === 'touch') return;
    setTouchIndicator(null);
    if (mouseFallbackRef.current.down && !mouseFallbackRef.current.moved) {
      const btn = e.button === 2 ? 'right' : 'left';
      sendCommand('mouse.click', { button: btn, count: 1 });
      flashFeedback(btn === 'right' ? 'Sağ Tık' : 'Sol Tık');
    }
    mouseFallbackRef.current.down = false;
  };
  const handleWheel = (e) => {
    e.preventDefault();
    sendCommand('mouse.scroll', {
      dx: -(e.deltaX || 0) * 0.02,
      dy: -(e.deltaY || 0) * 0.02,
    });
    flashFeedback('Kaydırma');
  };

  const toggleMod = (mod) => {
    setActiveMods((prev) => (prev.includes(mod) ? prev.filter((m) => m !== mod) : [...prev, mod]));
  };

  const triggerKeyWithMods = (key) => {
    if (activeMods.length > 0) {
      const combo = [...activeMods, key];
      sendCommand('keyboard.hotkey', { keys: combo });
      flashFeedback(combo.join('+').toUpperCase());
      setActiveMods([]);
    } else {
      sendCommand('keyboard.tap', { key });
      flashFeedback(key.toUpperCase());
    }
  };

  const handleSendText = (e) => {
    e.preventDefault();
    if (!textInput) return;
    if (activeMods.length > 0 && textInput.length === 1) {
      const combo = [...activeMods, textInput.toLowerCase()];
      sendCommand('keyboard.hotkey', { keys: combo });
      flashFeedback(combo.join('+').toUpperCase());
      setActiveMods([]);
    } else {
      sendCommand('keyboard.type', { text: textInput });
      flashFeedback(`Metin gönderildi`);
    }
    setTextInput('');
  };

  const sensPct = `${(((sensitivity - 0.5) / 3.0) * 100).toFixed(1)}%`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-stretch lg:h-full fade-up">
      {/* Left: Precision Touchpad */}
      <section className="lg:col-span-7 panel p-3.5 sm:p-4 flex flex-col gap-2.5 sm:gap-3 min-h-[250px] sm:min-h-[340px]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-[#a1a1aa] min-w-0">
            <MousePointerClick className="w-3.5 h-3.5 text-[#6c6c78] shrink-0" />
            {isDragging ? (
              <span className="font-semibold text-[#ececee]">Sürükle-Bırak Etkin</span>
            ) : (
              <span className="truncate">1 Parmak İmleç · 2 Parmak Sağ Tık / Kaydır</span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {lastFeedback && (
              <span className="text-[11px] num text-[#ececee] whitespace-nowrap">
                {lastFeedback}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              data-active={showSettings}
              className="icon-btn"
              aria-label="Dokunmatik yüzey ayarları"
              title="Hassasiyet Ayarları"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {showSettings && (
          <div className="inset p-3.5 space-y-3 fade-up">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor="pad-sens" className="text-[#a1a1aa]">
                İmleç Hassasiyeti
              </label>
              <span className="num text-[#ececee]">{sensitivity.toFixed(1)}x</span>
            </div>
            <input
              id="pad-sens"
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
                aria-label="Dinamik ivmeyi aç veya kapat"
                aria-checked={acceleration}
                data-on={acceleration}
                onClick={() => setAcceleration((v) => !v)}
                className="toggle"
              />
            </div>
          </div>
        )}

        <div className="inset overflow-hidden flex-1 flex flex-col">
          <div
            ref={padRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onWheel={handleWheel}
            onContextMenu={(e) => e.preventDefault()}
            className={`pad-surface relative flex-1 min-h-[210px] select-none touch-none flex items-center justify-center transition ${
              isDragging ? 'ring-1 ring-inset ring-white/35' : ''
            }`}
          >
            <span className="absolute top-3 left-3 w-2.5 h-2.5 border-t border-l border-white/15 pointer-events-none" />
            <span className="absolute top-3 right-3 w-2.5 h-2.5 border-t border-r border-white/15 pointer-events-none" />
            <span className="absolute bottom-3 left-3 w-2.5 h-2.5 border-b border-l border-white/15 pointer-events-none" />
            <span className="absolute bottom-3 right-3 w-2.5 h-2.5 border-b border-r border-white/15 pointer-events-none" />

            {touchIndicator && (
              <span
                className="absolute w-7 h-7 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/45 bg-white/10 pointer-events-none"
                style={{ left: touchIndicator.x, top: touchIndicator.y }}
              />
            )}

            <span className="eyebrow pointer-events-none select-none">
              {isDragging ? 'SÜRÜKLENİYOR' : 'HASSAS YÜZEY'}
            </span>
          </div>

          <div className="divider" />

          <div className="grid grid-cols-5 divide-x divide-white/[0.07] bg-[#131316]">
            <button
              type="button"
              onClick={() => {
                sendCommand('mouse.click', { button: 'left', count: 1 });
                flashFeedback('Sol Tık');
              }}
              className="col-span-2 py-3 text-xs font-medium text-[#a1a1aa] hover:text-[#ececee] hover:bg-white/[0.04] active:bg-white/[0.07] transition cursor-pointer"
            >
              Sol Tık
            </button>
            <button
              type="button"
              onClick={() => {
                sendCommand('mouse.click', { button: 'middle', count: 1 });
                flashFeedback('Orta Tık');
              }}
              className="col-span-1 py-3 text-xs font-medium text-[#6c6c78] hover:text-[#ececee] hover:bg-white/[0.04] active:bg-white/[0.07] transition cursor-pointer"
            >
              Orta
            </button>
            <button
              type="button"
              onClick={() => {
                sendCommand('mouse.click', { button: 'right', count: 1 });
                flashFeedback('Sağ Tık');
              }}
              className="col-span-2 py-3 text-xs font-medium text-[#a1a1aa] hover:text-[#ececee] hover:bg-white/[0.04] active:bg-white/[0.07] transition cursor-pointer"
            >
              Sağ Tık
            </button>
          </div>
        </div>
      </section>

      {/* Right: Virtual Keyboard & Shortcuts */}
      <section className="lg:col-span-5 panel p-4 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 eyebrow">
            <Keyboard className="w-3.5 h-3.5" />
            <span>Klavye</span>
          </div>

          <div className="seg" role="tablist" aria-label="Klavye modları">
            {[
              { id: 'shortcuts', label: 'Kısayol' },
              { id: 'fn', label: 'F1–F12' },
              { id: 'arrows', label: 'Yön' },
            ].map((seg) => (
              <button
                key={seg.id}
                type="button"
                role="tab"
                aria-selected={kbPanel === seg.id}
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
            aria-label="PC'ye metin gönder"
            placeholder="PC'ye metin gönder..."
            className="field flex-1"
          />
          <button
            type="button"
            onClick={() => triggerKeyWithMods('backspace')}
            className="key px-3.5 flex items-center justify-center"
            aria-label="Geri sil"
            title="Geri Sil"
          >
            <Delete className="w-4 h-4" />
          </button>
          <button
            type="submit"
            className="btn-primary px-4 flex items-center justify-center"
            aria-label="Metni gönder"
            title="Gönder"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>

        <div className="grid grid-cols-5 gap-2">
          {MODIFIERS.map((mod) => {
            const active = activeMods.includes(mod.id);
            return (
              <button
                key={mod.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleMod(mod.id)}
                className={`key py-2.5 text-[11px] font-semibold tracking-wider ${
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
            className="key py-2.5 flex items-center justify-center"
            aria-label="Enter tuşu"
            title="Enter"
          >
            <CornerDownLeft className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 flex flex-col justify-start">
          {kbPanel === 'shortcuts' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-2">
              {QUICK_SHORTCUTS.map((sc) => (
                <button
                  key={sc.label}
                  type="button"
                  onClick={() => {
                    if (sc.type === 'tap') {
                      triggerKeyWithMods(sc.key);
                    } else {
                      sendCommand('keyboard.hotkey', { keys: sc.keys });
                      flashFeedback(sc.label);
                    }
                  }}
                  className="key py-3 text-xs font-medium"
                >
                  {sc.label}
                </button>
              ))}
            </div>
          )}

          {kbPanel === 'fn' && (
            <div className="grid grid-cols-4 sm:grid-cols-6 lg:grid-cols-4 gap-2">
              {F_KEYS.map((fk) => (
                <button
                  key={fk}
                  type="button"
                  onClick={() => triggerKeyWithMods(fk)}
                  className="key py-3 text-xs num"
                >
                  {fk.toUpperCase()}
                </button>
              ))}
            </div>
          )}

          {kbPanel === 'arrows' && (
            <div className="grid grid-cols-3 gap-2 max-w-[260px] mx-auto w-full pt-2">
              <div />
              <button
                type="button"
                onClick={() => triggerKeyWithMods('up')}
                aria-label="Yukarı ok"
                className="key py-4 flex items-center justify-center"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
              <div />
              <button
                type="button"
                onClick={() => triggerKeyWithMods('left')}
                aria-label="Sol ok"
                className="key py-4 flex items-center justify-center"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => triggerKeyWithMods('down')}
                aria-label="Aşağı ok"
                className="key py-4 flex items-center justify-center"
              >
                <ArrowDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => triggerKeyWithMods('right')}
                aria-label="Sağ ok"
                className="key py-4 flex items-center justify-center"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
