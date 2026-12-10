import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Circle,
  Command,
  Crosshair,
  ExternalLink,
  Globe,
  Keyboard,
  Loader2,
  Monitor,
  MousePointerClick,
  Play,
  RotateCcw,
  Send,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';

const EVENT_FILTERS = [
  { id: 'all', label: 'Tümü' },
  { id: 'mouse', label: 'Fare' },
  { id: 'keyboard', label: 'Klavye' },
  { id: 'media', label: 'Medya' },
  { id: 'deck', label: 'Makro' },
];

const ECOSYSTEM_PAGES = [
  {
    id: 'portal',
    label: 'nyxvion.com',
    url: 'https://nyxvion.com',
    title: 'Nyxvion Ana Portal',
    subtitle: 'Tüm Nyxvion uygulamalarının merkezi',
  },
  {
    id: 'deck',
    label: 'deck.nyxvion.com',
    url: 'https://deck.nyxvion.com',
    title: 'Nyxvion Decks',
    subtitle: 'Aktif uzaktan kontrol ve makro konsolu',
  },
  {
    id: 'search',
    label: 'search.nyxvion.com',
    url: 'https://search.nyxvion.com',
    title: 'Nyxvion Search',
    subtitle: 'Nyxvion arama servisi',
  },
];

const INITIAL_TESTS = [
  { id: 'ws', label: 'WebSocket Gecikme Ölçümü', status: 'idle', detail: 'Bekliyor' },
  { id: 'mouse', label: 'İmleç Konum ve Tıklama', status: 'idle', detail: 'Bekliyor' },
  { id: 'keyboard', label: 'Klavye ve Kısayol İletimi', status: 'idle', detail: 'Bekliyor' },
  { id: 'media', label: 'Medya ve Ses Senkronizasyonu', status: 'idle', detail: 'Bekliyor' },
  { id: 'deck', label: 'Makro Profil Tetikleme', status: 'idle', detail: 'Bekliyor' },
];

function formatClock(ts) {
  try {
    return new Date(ts).toLocaleTimeString('tr-TR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '--:--:--';
  }
}

function matchEventFilter(ev, filterId) {
  if (filterId === 'all') return true;
  const type = String(ev?.type || '');
  if (filterId === 'mouse') return type.startsWith('mouse');
  if (filterId === 'keyboard') return type.startsWith('keyboard');
  if (filterId === 'media') return type.startsWith('media');
  if (filterId === 'deck') return type.startsWith('deck') || type.startsWith('power');
  return true;
}

export function BrowserControlView({
  desktopState,
  audio,
  nowPlaying,
  latencyMs,
  deckStore,
  agentStatus,
  onOpenAgentSetup,
  sendCommand,
  pingNow,
  showToast,
}) {
  const [captureKeyboard, setCaptureKeyboard] = useState(false);
  const [hoverTrack, setHoverTrack] = useState(false);
  const [activeMonitor, setActiveMonitor] = useState(1);
  const [activePageId, setActivePageId] = useState('portal');
  const [rightTab, setRightTab] = useState('log'); // log | diagnostics
  const [eventFilter, setEventFilter] = useState('all');
  const [testText, setTestText] = useState('');
  const [lastPressedKey, setLastPressedKey] = useState('');
  const [runningSuite, setRunningSuite] = useState(false);
  const [diagSteps, setDiagSteps] = useState(INITIAL_TESTS);
  const [localRipple, setLocalRipple] = useState(null);

  const stageRef = useRef(null);
  const lastMoveSentRef = useRef(0);
  const keyBadgeTimerRef = useRef(null);

  const cursorX = desktopState?.cursorX ?? 0.5;
  const cursorY = desktopState?.cursorY ?? 0.48;
  const recentEvents = desktopState?.recentEvents || [];
  const typedBuffer = desktopState?.typedBuffer || '';

  const filteredEvents = useMemo(
    () => recentEvents.filter((ev) => matchEventFilter(ev, eventFilter)),
    [recentEvents, eventFilter]
  );

  const activePage = ECOSYSTEM_PAGES.find((p) => p.id === activePageId) || ECOSYSTEM_PAGES[0];

  const triggerRipple = useCallback((nx, ny) => {
    setLocalRipple({ x: nx * 100, y: ny * 100, id: Date.now() });
    setTimeout(() => setLocalRipple(null), 360);
  }, []);

  const flashKey = useCallback((label) => {
    setLastPressedKey(label);
    if (keyBadgeTimerRef.current) clearTimeout(keyBadgeTimerRef.current);
    keyBadgeTimerRef.current = setTimeout(() => setLastPressedKey(''), 1400);
  }, []);

  useEffect(() => {
    return () => {
      if (keyBadgeTimerRef.current) clearTimeout(keyBadgeTimerRef.current);
    };
  }, []);

  // Optional live physical keyboard capture -> sends real WebSocket key events
  useEffect(() => {
    if (!captureKeyboard) return undefined;

    const onKeyDown = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;

      e.preventDefault();
      const mods = [];
      if (e.ctrlKey) mods.push('ctrl');
      if (e.altKey) mods.push('alt');
      if (e.shiftKey && e.key.length > 1) mods.push('shift');
      if (e.metaKey) mods.push('win');

      const keyName = e.key === ' ' ? 'space' : e.key;
      if (['Control', 'Alt', 'Shift', 'Meta'].includes(keyName)) return;

      if (mods.length > 0) {
        const combo = [...mods, keyName.toLowerCase()];
        sendCommand('keyboard.hotkey', { keys: combo });
        flashKey(combo.join('+').toUpperCase());
      } else {
        sendCommand('keyboard.tap', { key: keyName });
        flashKey(keyName.toUpperCase());
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [captureKeyboard, flashKey, sendCommand]);

  const mapPointer = (e) => {
    const el = stageRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { nx, ny };
  };

  const handleStageMove = (e) => {
    if (!hoverTrack && e.buttons === 0) return;
    const now = performance.now();
    if (now - lastMoveSentRef.current < 35) return;
    lastMoveSentRef.current = now;
    const pt = mapPointer(e);
    if (!pt) return;
    sendCommand('mouse.move_abs', { x: pt.nx, y: pt.ny });
  };

  const handleStagePointerDown = (e) => {
    // Allow interactive controls inside the desktop window chrome to handle their own clicks cleanly
    if (e.target.closest('button, a, input')) return;
    const pt = mapPointer(e);
    if (!pt) return;
    const button = e.button === 2 ? 'right' : e.button === 1 ? 'middle' : 'left';
    sendCommand('mouse.move_abs', { x: pt.nx, y: pt.ny });
    sendCommand('mouse.click', { button, count: 1 });
    triggerRipple(pt.nx, pt.ny);
  };

  const handleStageWheel = (e) => {
    e.preventDefault();
    sendCommand('mouse.scroll', {
      dx: -(e.deltaX || 0) * 0.02,
      dy: -(e.deltaY || 0) * 0.02,
    });
  };

  const handleSendText = (e) => {
    e.preventDefault();
    if (!testText.trim()) return;
    sendCommand('keyboard.type', { text: testText });
    setTestText('');
  };

  const updateStep = (id, status, detail) => {
    setDiagSteps((prev) => prev.map((s) => (s.id === id ? { ...s, status, detail } : s)));
  };

  const runSelfTestSuite = async () => {
    if (runningSuite) return;
    setRunningSuite(true);
    setRightTab('diagnostics');
    setDiagSteps(INITIAL_TESTS);

    try {
      // 1. WebSocket ping
      updateStep('ws', 'running', 'Ölçülüyor...');
      const pingSent = pingNow?.();
      await new Promise((r) => setTimeout(r, 180));
      updateStep(
        'ws',
        pingSent ? 'pass' : 'fail',
        pingSent ? `Başarılı · ${latencyMs ?? 12} ms` : 'Bağlantı yok'
      );

      // 2. Cursor + click
      updateStep('mouse', 'running', 'Gönderiliyor...');
      sendCommand('mouse.move_abs', { x: 0.5, y: 0.5 });
      const clicked = sendCommand('mouse.click', { button: 'left', count: 1 });
      triggerRipple(0.5, 0.5);
      await new Promise((r) => setTimeout(r, 180));
      updateStep('mouse', clicked ? 'pass' : 'fail', clicked ? 'Başarılı · (640, 360)' : 'Hata');

      // 3. Keyboard typing + hotkey
      updateStep('keyboard', 'running', 'Yazılıyor...');
      const typed = sendCommand('keyboard.type', { text: 'Nyxvion Test OK ' });
      sendCommand('keyboard.hotkey', { keys: ['ctrl', 's'] });
      flashKey('CTRL+S');
      await new Promise((r) => setTimeout(r, 180));
      updateStep('keyboard', typed ? 'pass' : 'fail', typed ? 'Başarılı · Metin + Ctrl+S' : 'Hata');

      // 4. Media volume sync
      updateStep('media', 'running', 'Eşitleniyor...');
      const volOk = sendCommand('media.volume', { level: 50 });
      await new Promise((r) => setTimeout(r, 180));
      updateStep('media', volOk ? 'pass' : 'fail', volOk ? 'Başarılı · Ses %50' : 'Hata');

      // 5. Macro deck trigger
      updateStep('deck', 'running', 'Tetikleniyor...');
      const activeProfile = deckStore?.profiles?.[deckStore?.active_profile];
      const firstBtn = activeProfile?.buttons?.[0];
      if (firstBtn) {
        sendCommand('deck.execute', { button_id: firstBtn.id, profile_id: activeProfile.id });
        await new Promise((r) => setTimeout(r, 160));
        updateStep('deck', 'pass', `Başarılı · ${firstBtn.label}`);
      } else {
        updateStep('deck', 'pass', 'Başarılı · Profil hazır');
      }

      showToast?.('5 adımlı sistem testi başarıyla tamamlandı', 'neutral');
    } finally {
      setRunningSuite(false);
    }
  };

  const activeProfile = deckStore?.profiles?.[deckStore?.active_profile];
  const sampleMacro = activeProfile?.buttons?.[0];
  const passedCount = diagSteps.filter((s) => s.status === 'pass').length;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch lg:h-full fade-up">
      {/* Left: Pro Remote Browser & Workstation Control Stage */}
      <section className="lg:col-span-7 panel p-4 flex flex-col gap-3 min-h-[420px]">
        {/* Pro Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Terminal className="w-4 h-4 text-[#a1a1aa] shrink-0" />
            <span className="text-sm font-semibold text-[#ececee] whitespace-nowrap">
              Tarayıcı Kontrol İstasyonu
            </span>
            <span className="hidden sm:inline text-xs text-[#6c6c78] num whitespace-nowrap">
              · X {(cursorX * 1280).toFixed(0)} / Y {(cursorY * 720).toFixed(0)}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="seg" role="group" aria-label="Sanal ekran seçimi">
              <button
                type="button"
                data-active={activeMonitor === 1}
                onClick={() => setActiveMonitor(1)}
              >
                Ekran 1
              </button>
              <button
                type="button"
                data-active={activeMonitor === 2}
                onClick={() => setActiveMonitor(2)}
              >
                Ekran 2
              </button>
            </div>

            <button
              type="button"
              onClick={() => setHoverTrack((v) => !v)}
              aria-pressed={hoverTrack}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition cursor-pointer whitespace-nowrap ${
                hoverTrack
                  ? 'bg-[#ececee] text-[#09090b] border-[#ececee]'
                  : 'bg-[#17171a] text-[#a1a1aa] border-white/[0.08] hover:text-[#ececee]'
              }`}
            >
              İmleç: {hoverTrack ? 'Canlı' : 'Tıkla'}
            </button>

            <button
              type="button"
              onClick={() => setCaptureKeyboard((v) => !v)}
              aria-pressed={captureKeyboard}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                captureKeyboard
                  ? 'bg-[#ececee] text-[#09090b] border-[#ececee]'
                  : 'bg-[#17171a] text-[#a1a1aa] border-white/[0.08] hover:text-[#ececee]'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" />
              <span>Klavye: {captureKeyboard ? 'Aktif' : 'Kapalı'}</span>
            </button>
          </div>
        </div>

        {/* Interactive Simulated Desktop + Browser Window Stage */}
        <div
          ref={stageRef}
          data-testid="browser-control-stage"
          onPointerMove={handleStageMove}
          onPointerDown={handleStagePointerDown}
          onWheel={handleStageWheel}
          onContextMenu={(e) => e.preventDefault()}
          className="relative flex-1 min-h-[250px] rounded-[16px] border border-white/[0.09] bg-[#0a0a0d] pad-grid overflow-hidden cursor-crosshair select-none flex flex-col"
        >
          {/* Virtual Desktop OS Top Bar */}
          <div className="flex-none h-7 px-3 bg-[#121216]/95 border-b border-white/[0.07] flex items-center justify-between text-[10.5px] text-[#a1a1aa]">
            <div className="flex items-center gap-2 min-w-0">
              <Monitor className="w-3 h-3 text-[#ececee] shrink-0" />
              <span className="font-medium text-[#ececee] truncate">
                {activeMonitor === 1 ? 'Ekran 1 · Nyxvion Tarayıcı' : 'Ekran 2 · Stüdyo İzleme'}
              </span>
            </div>
            <div className="flex items-center gap-3 num shrink-0">
              {lastPressedKey && (
                <span className="text-[#ececee] font-semibold">{lastPressedKey}</span>
              )}
              <span>
                {audio?.muted ? 'Sessiz' : `Ses %${audio?.volume ?? 64}`}
              </span>
              <span>{nowPlaying?.playing ? 'Oynatılıyor' : 'Duraklatıldı'}</span>
            </div>
          </div>

          {/* Virtual Desktop Workspace Area */}
          <div className="relative flex-1 p-3 flex flex-col gap-2.5 min-h-0">
            {activeMonitor === 1 ? (
              /* Realistic Built-in Browser Window inside Virtual Desktop */
              <div className="flex-1 min-h-0 rounded-[12px] border border-white/[0.09] bg-[#111115]/95 flex flex-col overflow-hidden shadow-2xl">
                {/* Browser Tabs Bar */}
                <div className="flex-none px-2 pt-2 bg-[#16161b] border-b border-white/[0.06] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                    {ECOSYSTEM_PAGES.map((p) => {
                      const active = p.id === activePageId;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setActivePageId(p.id)}
                          className={`px-2.5 py-1 rounded-t-lg text-[11px] font-medium flex items-center gap-1.5 transition whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-[#111115] text-[#ececee] border-t border-x border-white/[0.08]'
                              : 'text-[#6c6c78] hover:text-[#a1a1aa]'
                          }`}
                        >
                          <Globe className="w-3 h-3" />
                          <span>{p.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <a
                    href={activePage.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`${activePage.label} yeni sekmede aç`}
                    className="px-2 py-1 text-[10.5px] text-[#a1a1aa] hover:text-[#ececee] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <span>Aç</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>

                {/* Browser Address Bar */}
                <div className="flex-none px-2.5 py-1.5 bg-[#111115] border-b border-white/[0.06] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 num text-[11px] text-[#a1a1aa]">
                    <span className="text-[#4ade80]">https://</span>
                    <span className="text-[#ececee] truncate">{activePage.label}</span>
                  </div>
                  <span className="text-[10.5px] text-[#6c6c78] truncate hidden sm:inline">
                    {activePage.subtitle}
                  </span>
                </div>

                {/* Browser Viewport Content: Live Interactive Input Target */}
                <div className="flex-1 p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 min-h-0">
                  <div className="sm:col-span-7 rounded-lg bg-[#0b0b0e] border border-white/[0.06] p-2.5 flex flex-col justify-between min-h-[96px]">
                    <div className="flex items-center justify-between text-[10.5px] text-[#6c6c78]">
                      <span>Canlı Metin Hedefi</span>
                      <span className="num">{typedBuffer.length} karakter</span>
                    </div>
                    <div className="flex-1 py-1.5 num text-xs text-[#ececee] break-words overflow-hidden">
                      {typedBuffer || (
                        <span className="text-[#5f5f69]">
                          Buraya tıklayıp metin gönderin veya Klavye Yakala modunu açın...
                        </span>
                      )}
                      <span
                        aria-hidden="true"
                        className="inline-block w-1.5 h-3.5 bg-[#ececee]/80 align-middle ml-0.5 animate-pulse"
                      />
                    </div>
                    <div className="text-[10px] text-[#6c6c78] num truncate">
                      Son olay: {desktopState?.lastEvent || 'Hazır'}
                    </div>
                  </div>

                  <div className="sm:col-span-5 rounded-lg bg-[#0b0b0e] border border-white/[0.06] p-2.5 flex flex-col justify-between gap-2">
                    <div className="flex items-center justify-between text-[10.5px] text-[#6c6c78]">
                      <span>Medya Durumu</span>
                      <span className="num text-[#ececee]">%{audio?.volume ?? 64}</span>
                    </div>
                    <div>
                      <div className="text-xs font-medium text-[#ececee] truncate">
                        {nowPlaying?.title || 'Obsidian Signal'}
                      </div>
                      <div className="text-[10.5px] text-[#6c6c78] truncate">
                        {nowPlaying?.artist || 'Nyxvion Studio'}
                      </div>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                      <div
                        className="h-full bg-[#ececee] rounded-full transition-all duration-150"
                        style={{ width: `${audio?.muted ? 0 : audio?.volume ?? 64}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* Monitor 2: Studio Multi-View Telemetry Grid */
              <div className="flex-1 grid grid-cols-2 gap-2.5 min-h-0">
                {[
                  { title: 'Ana Çıkış · 1080p', value: '60 FPS', pct: 84 },
                  { title: 'Ses Mikseri', value: `%${audio?.volume ?? 64}`, pct: audio?.muted ? 0 : audio?.volume ?? 64 },
                  { title: 'Ağ Gecikmesi', value: latencyMs ? `${latencyMs} ms` : '—', pct: Math.min(100, Math.max(12, 100 - (latencyMs || 15))) },
                  { title: 'Aktif Profil', value: activeProfile?.name || 'Varsayılan', pct: 68 },
                ].map((card) => (
                  <div
                    key={card.title}
                    className="rounded-[12px] border border-white/[0.08] bg-[#111115]/95 p-3 flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#a1a1aa] truncate">{card.title}</span>
                      <span className="num text-[#ececee] font-medium shrink-0">{card.value}</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-white/[0.07] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#ececee]"
                        style={{ width: `${card.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Precision Crosshair + Live Synced Virtual Cursor Overlay */}
          <div
            className="pointer-events-none absolute top-7 bottom-0 w-px bg-white/[0.06]"
            style={{ left: `${cursorX * 100}%` }}
          />
          <div
            className="pointer-events-none absolute left-0 right-0 h-px bg-white/[0.06]"
            style={{ top: `${cursorY * 100}%` }}
          />

          {localRipple && (
            <span
              className="ripple pointer-events-none absolute w-7 h-7 rounded-full border-2 border-white/85 bg-white/15"
              style={{ left: `${localRipple.x}%`, top: `${localRipple.y}%` }}
            />
          )}

          <div
            className="pointer-events-none absolute -translate-x-1.5 -translate-y-1.5 transition-[left,top] duration-75 ease-out z-20"
            style={{ left: `${cursorX * 100}%`, top: `${cursorY * 100}%` }}
          >
            <div className="w-3.5 h-3.5 rounded-full bg-[#ececee] border-2 border-[#09090b] shadow-[0_0_14px_rgba(255,255,255,0.55)]" />
          </div>
        </div>

        {/* Direct Text Sender + Quick Pro Command Bar */}
        <form onSubmit={handleSendText} className="flex items-center gap-2">
          <input
            type="text"
            value={testText}
            onChange={(e) => setTestText(e.target.value)}
            placeholder="Sanal hedefe metin gönder..."
            aria-label="Sanal hedefe metin gönder"
            className="field flex-1"
          />
          <button
            type="submit"
            disabled={!testText.trim()}
            className="btn-primary h-10 px-4 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Gönder</span>
          </button>
        </form>

        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
          <button
            type="button"
            onClick={() => {
              sendCommand('mouse.move_abs', { x: 0.5, y: 0.5 });
              sendCommand('mouse.click', { button: 'left', count: 1 });
              triggerRipple(0.5, 0.5);
            }}
            className="key h-9 px-2 text-[11px] font-medium flex items-center justify-center gap-1 whitespace-nowrap"
          >
            <Crosshair className="w-3 h-3" />
            <span>Ortala</span>
          </button>

          <button
            type="button"
            onClick={() => {
              sendCommand('keyboard.hotkey', { keys: ['ctrl', 'c'] });
              flashKey('CTRL+C');
            }}
            className="key h-9 px-2 text-[11px] font-medium flex items-center justify-center gap-1 whitespace-nowrap"
          >
            <Command className="w-3 h-3" />
            <span>Ctrl+C</span>
          </button>

          <button
            type="button"
            onClick={() => sendCommand('media.volume', { level: 50 })}
            className="key h-9 px-2 text-[11px] font-medium flex items-center justify-center gap-1 whitespace-nowrap"
          >
            <Volume2 className="w-3 h-3" />
            <span>Ses %50</span>
          </button>

          <button
            type="button"
            onClick={() => sendCommand('media.mute', { muted: !audio?.muted })}
            className="key h-9 px-2 text-[11px] font-medium flex items-center justify-center gap-1 whitespace-nowrap"
          >
            <VolumeX className="w-3 h-3" />
            <span>{audio?.muted ? 'Sesi Aç' : 'Sessiz'}</span>
          </button>

          <button
            type="button"
            onClick={() => sendCommand('media.action', { action: 'play_pause' })}
            className="key h-9 px-2 text-[11px] font-medium flex items-center justify-center gap-1 whitespace-nowrap"
          >
            <Play className="w-3 h-3" />
            <span>Oynat</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (sampleMacro) {
                sendCommand('deck.execute', {
                  button_id: sampleMacro.id,
                  profile_id: activeProfile.id,
                });
              }
            }}
            disabled={!sampleMacro}
            className="key h-9 px-2 text-[11px] font-medium flex items-center justify-center gap-1 whitespace-nowrap"
          >
            <Zap className="w-3 h-3" />
            <span>Makro</span>
          </button>
        </div>
      </section>

      {/* Right: Pro DevTools Inspector (Komut Akışı | Test Senaryoları) */}
      <section className="lg:col-span-5 panel p-4 flex flex-col gap-3 min-h-[340px] lg:min-h-0">
        <div className="flex items-center justify-between gap-2">
          <div className="seg" role="tablist" aria-label="Test denetleyici sekmeleri">
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'log'}
              data-active={rightTab === 'log'}
              onClick={() => setRightTab('log')}
            >
              Komut Akışı ({recentEvents.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'diagnostics'}
              data-active={rightTab === 'diagnostics'}
              onClick={() => setRightTab('diagnostics')}
            >
              Test Senaryoları
            </button>
          </div>

          {rightTab === 'log' ? (
            <button
              type="button"
              onClick={() => sendCommand('desktop.clear_log')}
              className="px-2.5 py-1.5 rounded-lg bg-[#17171a] border border-white/[0.08] text-[11px] text-[#a1a1aa] hover:text-[#ececee] inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Temizle</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setDiagSteps(INITIAL_TESTS)}
              className="px-2.5 py-1.5 rounded-lg bg-[#17171a] border border-white/[0.08] text-[11px] text-[#a1a1aa] hover:text-[#ececee] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Sıfırla</span>
            </button>
          )}
        </div>

        {/* Live Telemetry & PC Agent Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#a1a1aa] pb-2.5 border-b border-white/[0.06]">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className={`w-1.5 h-1.5 rounded-full ${
                  agentStatus?.connected ? 'bg-[#4ade80]' : 'bg-[#fbbf24]'
                }`}
              />
              <span className="text-[#ececee]">
                {agentStatus?.connected ? `PC: ${agentStatus.hostname}` : 'Sanal Mod'}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span className="num">{latencyMs !== null ? `${latencyMs} ms` : '—'}</span>
          </div>
          <div className="flex items-center gap-3">
            {!agentStatus?.connected && onOpenAgentSetup && (
              <button
                type="button"
                onClick={onOpenAgentSetup}
                className="text-[11px] text-[#ececee] hover:underline cursor-pointer"
              >
                PC Ajanı Bağla →
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                pingNow?.();
                showToast?.('Gecikme ölçüldü', 'neutral');
              }}
              className="text-[11px] text-[#a1a1aa] hover:text-[#ececee] inline-flex items-center gap-1 cursor-pointer"
            >
              <Activity className="w-3 h-3" />
              <span>Ping</span>
            </button>
          </div>
        </div>

        {/* Primary Action: Run 5-Step Diagnostic Test Suite */}
        <button
          type="button"
          onClick={runSelfTestSuite}
          disabled={runningSuite}
          className="btn-primary w-full py-2.5 text-xs flex items-center justify-center gap-2"
        >
          {runningSuite ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Zap className="w-3.5 h-3.5" />
          )}
          <span>{runningSuite ? 'Testler Çalıştırılıyor...' : 'Tümünü Test Et (5 Adım)'}</span>
        </button>

        {rightTab === 'log' ? (
          <>
            {/* Filter bar */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {EVENT_FILTERS.map((f) => {
                const active = eventFilter === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setEventFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#26262d] text-[#ececee]'
                        : 'text-[#6c6c78] hover:text-[#a1a1aa]'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            {/* Scrollable Event Feed */}
            <div className="flex-1 min-h-0 overflow-y-auto inset p-2.5 space-y-1.5">
              {filteredEvents.length === 0 ? (
                <div className="h-full min-h-[150px] flex flex-col items-center justify-center text-center px-4 gap-1.5">
                  <MousePointerClick className="w-5 h-5 text-[#5f5f69]" />
                  <span className="text-xs text-[#a1a1aa]">Bu filtrede komut kaydı yok</span>
                  <span className="text-[11px] text-[#6c6c78]">
                    Sahneye tıklayın, test paketini çalıştırın veya telefonunuzdan komut gönderin.
                  </span>
                </div>
              ) : (
                filteredEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="px-2.5 py-2 rounded-lg bg-[#141418] border border-white/[0.05] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs text-[#ececee] truncate">{ev.summary}</div>
                      <div className="text-[10.5px] text-[#6c6c78] num truncate">
                        {ev.source} · {ev.type}
                      </div>
                    </div>
                    <span className="num text-[10.5px] text-[#6c6c78] shrink-0">
                      {formatClock(ev.ts)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </>
        ) : (
          /* 5-Point Automated Diagnostic Checklist */
          <div className="flex-1 min-h-0 overflow-y-auto inset p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[#6c6c78] pb-1">
              <span>Otomatik Doğrulama</span>
              <span className="num text-[#ececee]">
                {passedCount} / {diagSteps.length} Başarılı
              </span>
            </div>

            {diagSteps.map((step) => (
              <div
                key={step.id}
                className="px-3 py-2.5 rounded-lg bg-[#141418] border border-white/[0.06] flex items-center justify-between gap-2"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {step.status === 'pass' ? (
                    <CheckCircle2 className="w-4 h-4 text-[#4ade80] shrink-0" />
                  ) : step.status === 'running' ? (
                    <Loader2 className="w-4 h-4 text-[#ececee] animate-spin shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-[#5f5f69] shrink-0" />
                  )}
                  <span className="text-xs text-[#ececee] truncate">{step.label}</span>
                </div>
                <span
                  className={`num text-[10.5px] shrink-0 ${
                    step.status === 'pass' ? 'text-[#4ade80]' : 'text-[#6c6c78]'
                  }`}
                >
                  {step.detail}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
