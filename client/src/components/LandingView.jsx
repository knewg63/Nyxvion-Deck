import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Clipboard,
  Command,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Grid,
  Laptop,
  Lock,
  Mic,
  Monitor,
  MousePointerClick,
  Play,
  QrCode,
  Sliders,
  Smartphone,
  Terminal,
  Video,
  Volume2,
} from 'lucide-react';

const HERO_MACRO_TILES = [
  { id: 'browser', label: 'Tarayıcı', cmd: 'deck.execute → URL [deck.nyxvion.com]', Icon: Globe },
  { id: 'copy', label: 'Kopyala', cmd: 'keyboard.hotkey → CTRL+C', Icon: Copy },
  { id: 'paste', label: 'Yapıştır', cmd: 'keyboard.hotkey → CTRL+V', Icon: Clipboard },
  { id: 'shot', label: 'Ekran G.', cmd: 'keyboard.hotkey → WIN+SHIFT+S', Icon: Camera },
  { id: 'obs', label: 'OBS Sahne', cmd: 'obs.scene → Ana Kamera', Icon: Video },
  { id: 'mic', label: 'Mikrofon', cmd: 'media.mute → Mikrofon durumu değişti', Icon: Mic },
  { id: 'play', label: 'Oynat', cmd: 'media.action → Oynat / Duraklat', Icon: Play },
  { id: 'lock', label: 'Kilit', cmd: 'power.lock → Onay korumalı kilit', Icon: Lock },
];

const PREVIEW_ACTIONS = [
  { id: 'click', label: 'Sol Tık', summary: 'mouse.click → (640, 360) Sol Tık', Icon: MousePointerClick },
  { id: 'copy', label: 'Kopyala', summary: 'keyboard.hotkey → CTRL+C', Icon: Command },
  { id: 'vol', label: 'Ses %50', summary: 'media.volume → Ana ses %50', Icon: Volume2 },
  { id: 'play', label: 'Oynat', summary: 'media.action → Oynatma durumu değişti', Icon: Play },
];

function HeroConsoleShowcase({ onOpenFullTest }) {
  const [mode, setMode] = useState('macro'); // macro | pad | system
  const [activeTile, setActiveTile] = useState('copy');
  const [statusLine, setStatusLine] = useState('keyboard.hotkey → CTRL+C');
  const [padPos, setPadPos] = useState({ x: 58, y: 46 });
  const [demoVolume, setDemoVolume] = useState(68);

  const handlePadMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(8, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(12, Math.min(88, ((e.clientY - rect.top) / rect.height) * 100));
    setPadPos({ x, y });
    setStatusLine(`mouse.move → X ${Math.round(x * 12.8)} / Y ${Math.round(y * 7.2)}`);
  };

  return (
    <div className="h-full rounded-[22px] border border-white/[0.1] bg-gradient-to-b from-[#151519] to-[#0e0e11] shadow-[0_32px_80px_-24px_rgba(0,0,0,0.9)] p-4 sm:p-5 flex flex-col justify-between gap-4">
      {/* Mockup Top Chrome */}
      <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/[0.07]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 rounded-full bg-[#4ade80] shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold text-[#ececee] truncate">Nyxvion Konsol</span>
          <span className="hidden sm:inline num text-[11px] text-[#6c6c78]">· 12 ms</span>
        </div>

        <div className="seg" role="tablist" aria-label="Önizleme modları">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'macro'}
            data-active={mode === 'macro'}
            onClick={() => setMode('macro')}
          >
            Makro
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'pad'}
            data-active={mode === 'pad'}
            onClick={() => setMode('pad')}
          >
            Yüzey
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'system'}
            data-active={mode === 'system'}
            onClick={() => setMode('system')}
          >
            Sistem
          </button>
        </div>
      </div>

      {/* Interactive Center Stage */}
      <div className="flex-1 flex flex-col justify-center">
        {mode === 'macro' && (
          <div className="grid grid-cols-4 gap-2.5">
            {HERO_MACRO_TILES.map((tile) => {
              const Icon = tile.Icon;
              const isSelected = activeTile === tile.id;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => {
                    setActiveTile(tile.id);
                    setStatusLine(tile.cmd);
                  }}
                  className={`aspect-square rounded-[14px] border flex flex-col items-center justify-center gap-2 transition cursor-pointer ${
                    isSelected
                      ? 'bg-[#ececee] text-[#09090b] border-[#ececee] shadow-[0_8px_24px_rgba(255,255,255,0.12)]'
                      : 'bg-gradient-to-b from-[#1c1c21] to-[#141418] text-[#a1a1aa] border-white/[0.08] hover:text-[#ececee] hover:border-white/[0.16]'
                  }`}
                >
                  <Icon className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                  <span className="text-[10.5px] sm:text-[11px] font-medium leading-none">
                    {tile.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {mode === 'pad' && (
          <div className="space-y-2.5">
            <div
              onPointerMove={handlePadMove}
              onClick={() => setStatusLine('mouse.click → Sol Tık çalıştırıldı')}
              className="relative h-44 sm:h-48 inset pad-grid overflow-hidden cursor-crosshair select-none"
            >
              <div
                className="pointer-events-none absolute top-0 bottom-0 w-px bg-white/[0.07]"
                style={{ left: `${padPos.x}%` }}
              />
              <div
                className="pointer-events-none absolute left-0 right-0 h-px bg-white/[0.07]"
                style={{ top: `${padPos.y}%` }}
              />
              <div
                className="pointer-events-none absolute -translate-x-1.5 -translate-y-1.5 w-3 h-3 rounded-full bg-[#ececee] border-2 border-[#09090b] shadow-[0_0_12px_rgba(255,255,255,0.4)]"
                style={{ left: `${padPos.x}%`, top: `${padPos.y}%` }}
              />
              <span className="pointer-events-none absolute bottom-2.5 right-3 num text-[10.5px] text-[#6c6c78]">
                X {Math.round(padPos.x * 12.8)} · Y {Math.round(padPos.y * 7.2)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setStatusLine('mouse.click → Sol Tık')}
                className="key h-9 text-xs font-medium"
              >
                Sol Tık
              </button>
              <button
                type="button"
                onClick={() => setStatusLine('mouse.click → Sağ Tık')}
                className="key h-9 text-xs font-medium"
              >
                Sağ Tık
              </button>
            </div>
          </div>
        )}

        {mode === 'system' && (
          <div className="space-y-3">
            <div className="inset p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#a1a1aa]">Ana Ses Düzeyi</span>
                <span className="num font-semibold text-[#ececee]">%{demoVolume}</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={demoVolume}
                aria-label="Önizleme ses düzeyi"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setDemoVolume(v);
                  setStatusLine(`media.volume → Ana ses %${v}`);
                }}
                className="slider"
                style={{ '--p': `${demoVolume}%` }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="inset p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#a1a1aa]">İşlemci (CPU)</span>
                  <span className="num text-[#ececee]">34%</span>
                </div>
                <svg viewBox="0 0 120 28" className="w-full h-7 overflow-visible" aria-hidden="true">
                  <polyline
                    fill="none"
                    stroke="#ececee"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points="0,20 15,17 30,19 45,12 60,15 75,9 90,14 105,11 120,13"
                  />
                </svg>
              </div>
              <div className="inset p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#a1a1aa]">Bellek (RAM)</span>
                  <span className="num text-[#ececee]">42%</span>
                </div>
                <svg viewBox="0 0 120 28" className="w-full h-7 overflow-visible" aria-hidden="true">
                  <polyline
                    fill="none"
                    stroke="#a1a1aa"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points="0,16 15,16 30,15 45,15 60,14 75,14 90,15 105,14 120,14"
                  />
                </svg>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Live Output Strip */}
      <div className="pt-3 border-t border-white/[0.07] flex items-center justify-between gap-3">
        <span className="num text-[11px] text-[#a1a1aa] truncate">{statusLine}</span>
        <button
          type="button"
          onClick={onOpenFullTest}
          className="text-[11px] font-medium text-[#ececee] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          Canlıya Geç →
        </button>
      </div>
    </div>
  );
}

function TrackpadMiniDemo() {
  const [pos, setPos] = useState({ x: 64, y: 44 });
  const [activeKey, setActiveKey] = useState('CTRL');

  const handleMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    setPos({
      x: Math.max(10, Math.min(90, ((e.clientX - r.left) / r.width) * 100)),
      y: Math.max(15, Math.min(85, ((e.clientY - r.top) / r.height) * 100)),
    });
  };

  return (
    <div className="h-full min-h-[220px] bg-[#0c0c0f] p-5 flex flex-col justify-between gap-3 select-none">
      <div
        onPointerMove={handleMove}
        className="relative flex-1 min-h-[130px] rounded-[14px] border border-white/[0.08] bg-[#09090b] pad-grid overflow-hidden cursor-crosshair"
      >
        <div
          className="pointer-events-none absolute top-0 bottom-0 w-px bg-white/[0.07]"
          style={{ left: `${pos.x}%` }}
        />
        <div
          className="pointer-events-none absolute left-0 right-0 h-px bg-white/[0.07]"
          style={{ top: `${pos.y}%` }}
        />
        <div
          className="pointer-events-none absolute -translate-x-1.5 -translate-y-1.5 w-3 h-3 rounded-full bg-[#ececee] border-2 border-[#09090b]"
          style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
        />
        <span className="pointer-events-none absolute top-2.5 left-3 eyebrow">Hassas Yüzey</span>
        <span className="pointer-events-none absolute bottom-2.5 right-3 num text-[10px] text-[#6c6c78]">
          dx {(pos.x - 50).toFixed(0)} · dy {(pos.y - 50).toFixed(0)}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1.5">
        {['CTRL', 'ALT', 'SHIFT', 'WIN'].map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setActiveKey(k)}
            className={`key h-8 text-[10.5px] font-semibold tracking-wide ${
              activeKey === k ? 'key-on' : ''
            }`}
          >
            {k}
          </button>
        ))}
      </div>
    </div>
  );
}

function DualDisplayMiniDemo() {
  const [screen, setScreen] = useState(1);

  return (
    <div className="h-full min-h-[220px] bg-[#0c0c0f] p-5 flex flex-col justify-between gap-3 select-none">
      <div className="flex items-center justify-between gap-2">
        <div className="seg">
          <button
            type="button"
            data-active={screen === 1}
            onClick={() => setScreen(1)}
          >
            Ekran 1
          </button>
          <button
            type="button"
            data-active={screen === 2}
            onClick={() => setScreen(2)}
          >
            Ekran 2
          </button>
        </div>
        <span className="num text-[10.5px] text-[#6c6c78]">60 FPS · JPEG</span>
      </div>

      {/* Crisp Vector Screen Stage matching actual MonitorView */}
      <div className="flex-1 min-h-[136px] rounded-[14px] border border-white/[0.08] bg-[#09090b] p-3 flex flex-col justify-between">
        <div className="flex items-center justify-between pb-2 border-b border-white/[0.06]">
          <div className="flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#4ade80]" aria-hidden="true" />
            <span className="num text-[10px] text-[#a1a1aa]">
              {screen === 1 ? 'Ana Masaüstü · 1280×720' : 'İkinci Monitör · Stüdyo'}
            </span>
          </div>
          <span className="num text-[10px] text-[#6c6c78]">Dokunmatik</span>
        </div>

        {screen === 1 ? (
          <div className="grid grid-cols-12 gap-2 flex-1 pt-2.5">
            <div className="col-span-8 rounded-lg border border-white/[0.07] bg-[#121216] p-2.5 space-y-1.5">
              <div className="h-1.5 w-16 rounded-full bg-white/30" />
              <div className="h-1.5 w-24 rounded-full bg-white/15" />
              <div className="h-1.5 w-20 rounded-full bg-white/50" />
              <div className="h-1.5 w-28 rounded-full bg-white/12" />
            </div>
            <div className="col-span-4 rounded-lg border border-white/[0.07] bg-[#121216] p-2 flex items-end justify-between gap-1">
              {[42, 75, 58, 90, 64].map((h, i) => (
                <div
                  key={i}
                  className="flex-1 rounded-sm bg-white/55"
                  style={{ height: `${h}%` }}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 flex-1 pt-2.5">
            {[68, 45, 82, 54].map((pct, i) => (
              <div
                key={i}
                className="rounded-lg border border-white/[0.07] bg-[#121216] p-2 flex flex-col justify-between"
              >
                <span className="num text-[9.5px] text-[#6c6c78]">KANAL 0{i + 1}</span>
                <div className="h-1.5 w-full rounded-full bg-white/[0.07] overflow-hidden">
                  <div className="h-full rounded-full bg-[#ececee]" style={{ width: `${pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function LandingView({
  onQuickBrowserTest,
  onOpenAgentSetup,
  onOpenPairing,
  connecting,
}) {
  const [previewLog, setPreviewLog] = useState([
    'Tarayıcı test önizlemesi hazır — bir komut seçin veya tam konsolu açın.',
  ]);
  const [lastPreviewId, setLastPreviewId] = useState(null);
  const [downloadUrls, setDownloadUrls] = useState({
    exe: 'https://github.com/knewg63/Nyxvion-Deck/releases/download/pc/NyxvionDecks.exe',
    apk: 'https://github.com/knewg63/Nyxvion-Deck/releases/download/android/NyxvionDecks.apk',
  });

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setDownloadUrls((prev) => ({
          exe: data.exe_download_url || prev.exe,
          apk: data.apk_download_url || prev.apk,
        }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const runPreviewAction = (item) => {
    setLastPreviewId(item.id);
    const time = new Date().toLocaleTimeString('tr-TR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    setPreviewLog((prev) => [`${time} · ${item.summary}`, ...prev].slice(0, 4));
  };

  return (
    <div id="top" className="min-h-dvh bg-[#09090b] text-[#ececee] flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-[#09090b]/90 backdrop-blur-xl border-b border-white/[0.07]">
        <div className="max-w-6xl mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand mark + wordmark */}
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 text-[16px] font-semibold tracking-tight text-[#ececee] whitespace-nowrap shrink-0"
          >
            <img
              src="/logo.png"
              alt=""
              aria-hidden="true"
              className="w-6 h-6 object-contain shrink-0"
            />
            <span>Nyxvion Decks</span>
          </a>

          {/* Zone 2: 4 clean single-line text nav links */}
          <nav
            aria-label="Site gezinme"
            className="hidden md:flex items-center gap-7 text-sm text-[#a1a1aa]"
          >
            <a
              href="#ozellikler"
              className="hover:text-[#ececee] transition-colors whitespace-nowrap shrink-0"
            >
              Özellikler
            </a>
            <a
              href="#canli-test"
              className="hover:text-[#ececee] transition-colors whitespace-nowrap shrink-0"
            >
              Canlı Test
            </a>
            <a
              href="#kurulum"
              className="hover:text-[#ececee] transition-colors whitespace-nowrap shrink-0"
            >
              Kurulum
            </a>
            <button
              type="button"
              onClick={onOpenPairing}
              className="hover:text-[#ececee] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Cihaz Bağla
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={onQuickBrowserTest}
              disabled={connecting}
              className="btn-primary px-4 py-2 text-xs whitespace-nowrap shrink-0"
            >
              {connecting ? 'Bağlanıyor...' : 'Tarayıcıda Dene'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Section 1: Hero — Asymmetric Split + Interactive Live Console Showcase */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_at_top,rgba(255,255,255,0.045),transparent_70%)]"
          />

          <div className="relative max-w-6xl mx-auto px-5 md:px-8 pt-12 pb-12 md:pt-16 md:pb-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                <div className="text-xs text-[#a1a1aa] flex items-center gap-2">
                  <span>Nyxvion Kontrol Platformu</span>
                  <span aria-hidden="true">·</span>
                  <span className="num text-[#ececee]">deck.nyxvion.com</span>
                </div>

                <h1
                  className="font-semibold tracking-tight text-[#ececee] leading-[1.08]"
                  style={{
                    fontSize: 'clamp(2.25rem, 3.8vw, 3.5rem)',
                    textWrap: 'balance',
                  }}
                >
                  Telefonunu ve tarayıcını masaüstü kontrol konsoluna dönüştür.
                </h1>

                <p className="text-[15px] sm:text-base text-[#a1a1aa] leading-relaxed max-w-xl">
                  Hassas dokunmatik yüzey, sürükle-bırak makro deck, düşük gecikmeli ikinci ekran
                  yayını ve canlı sistem telemetrisi tek bir kurulumsuz web arayüzünde. İster QR ile
                  telefonunu eşleştir, ister doğrudan tarayıcıdan kontrol edip test et.
                </p>

                <div className="flex flex-wrap items-center gap-5 pt-1">
                  <button
                    type="button"
                    onClick={onQuickBrowserTest}
                    disabled={connecting}
                    className="btn-primary px-5 py-3 text-sm inline-flex items-center gap-2 whitespace-nowrap"
                  >
                    <span>{connecting ? 'Konsol Açılıyor...' : 'Tarayıcıdan Hemen Test Et'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <button
                    type="button"
                    onClick={onOpenPairing}
                    className="text-sm font-medium text-[#a1a1aa] hover:text-[#ececee] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <QrCode className="w-4 h-4" />
                    <span>QR / PIN ile Cihaz Eşleştir</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6">
                <HeroConsoleShowcase onOpenFullTest={onQuickBrowserTest} />
              </div>
            </div>

            {/* Full-width 4-column architecture strip directly below hero split */}
            <div className="mt-12 pt-8 border-t border-white/[0.07] grid grid-cols-2 lg:grid-cols-4 gap-6">
              <div>
                <div className="num text-xl font-semibold text-[#ececee]">WebSocket</div>
                <div className="text-xs text-[#a1a1aa] mt-1">
                  Çift yönlü anlık komut ve canlı telemetri aktarımı
                </div>
              </div>
              <div>
                <div className="num text-xl font-semibold text-[#ececee]">60 FPS</div>
                <div className="text-xs text-[#a1a1aa] mt-1">
                  İvmeli dokunmatik yüzey ve gerçek zamanlı ekran akışı
                </div>
              </div>
              <div>
                <div className="num text-xl font-semibold text-[#ececee]">HS256 + PIN</div>
                <div className="text-xs text-[#a1a1aa] mt-1">
                  Tek kullanımlık QR eşleştirme ve cihaz oturum yönetimi
                </div>
              </div>
              <div>
                <div className="num text-xl font-semibold text-[#ececee]">Kurulumsuz PWA</div>
                <div className="text-xs text-[#a1a1aa] mt-1">
                  Masaüstü ve mobil tarayıcıdan anında tam ekran kullanım
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Section 2: Core Capabilities — Asymmetric Bento Grid with Live Interactive Previews */}
        <section
          id="ozellikler"
          className="max-w-6xl mx-auto px-5 md:px-8 py-14 md:py-20 border-t border-white/[0.07]"
        >
          <div className="max-w-2xl mb-10 space-y-2.5">
            <div className="text-xs text-[#a1a1aa]">Temel Yetenekler</div>
            <h2
              className="text-2xl md:text-3xl font-semibold tracking-tight text-[#ececee]"
              style={{ textWrap: 'balance' }}
            >
              Tek arayüzde dört eksiksiz kontrol modülü
            </h2>
            <p className="text-sm text-[#a1a1aa] leading-relaxed">
              Her modül masaüstü geniş ekranlarda çift sütun, telefonlarda tek el kullanımına uygun
              olacak şekilde tasarlandı.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* 01 — Span 2 with live interactive trackpad */}
            <article className="lg:col-span-2 panel overflow-hidden grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-6 p-6 md:p-7 flex flex-col justify-between gap-5">
                <div className="space-y-3">
                  <div className="text-xs text-[#6c6c78] num">01. Giriş ve Kontrol</div>
                  <h3 className="text-lg font-semibold text-[#ececee]">
                    Hassas Dokunmatik Yüzey ve Klavye
                  </h3>
                  <p className="text-sm text-[#a1a1aa] leading-relaxed">
                    Tek parmakla ivmeli imleç hareketi, çift parmakla sağ tık ve kaydırma, tam
                    F1–F12, yön tuşları ve anlık metin gönderimi.
                  </p>
                </div>
                <div className="text-xs text-[#a1a1aa] flex items-center gap-2">
                  <span>Sürükle-bırak kilidi</span>
                  <span aria-hidden="true">·</span>
                  <span>Ayarlanabilir hassasiyet</span>
                </div>
              </div>
              <div className="md:col-span-6 border-t md:border-t-0 md:border-l border-white/[0.06]">
                <TrackpadMiniDemo />
              </div>
            </article>

            {/* 02 — Span 1 */}
            <article className="panel p-6 md:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <div className="text-xs text-[#6c6c78] num">02. Otomasyon</div>
                <h3 className="text-lg font-semibold text-[#ececee]">
                  Özelleştirilebilir Makro Deck
                </h3>
                <p className="text-sm text-[#a1a1aa] leading-relaxed">
                  Çoklu profil desteği, ızgara boyutlandırma ve sürükle-bırak tuş sıralama ile tüm
                  kısayol, OBS sahnesi ve URL komutlarını tek dokunuşa indir.
                </p>
              </div>
              <div className="pt-4 border-t border-white/[0.06] flex items-center justify-between text-xs text-[#a1a1aa]">
                <span className="inline-flex items-center gap-1.5">
                  <Grid className="w-3.5 h-3.5 text-[#ececee]" />
                  <span>Sürükle-Bırak Düzenleyici</span>
                </span>
                <span className="num text-[#6c6c78]">2×2 – 5×6</span>
              </div>
            </article>

            {/* 03 — Span 1 */}
            <article className="panel p-6 md:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <div className="text-xs text-[#6c6c78] num">03. Sistem Yönetimi</div>
                <h3 className="text-lg font-semibold text-[#ececee]">
                  Medya, Güç ve Canlı Telemetri
                </h3>
                <p className="text-sm text-[#a1a1aa] leading-relaxed">
                  Ana ses kaydırıcısı, medya oynatma tuşları, yanlış dokunmaya karşı basılı tutmalı
                  güç komutları ve canlı CPU/RAM geçmiş grafikleri.
                </p>
              </div>
              <div className="pt-4 border-t border-white/[0.06] flex items-center justify-between text-xs text-[#a1a1aa]">
                <span className="inline-flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-[#ececee]" />
                  <span>Oturum ve Cihaz İptali</span>
                </span>
                <span className="num text-[#6c6c78]">Canlı</span>
              </div>
            </article>

            {/* 04 — Span 2 with live interactive dual-display preview */}
            <article className="lg:col-span-2 panel overflow-hidden grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-6 p-6 md:p-7 flex flex-col justify-between gap-5">
                <div className="space-y-3">
                  <div className="text-xs text-[#6c6c78] num">04. Görüntü Akışı</div>
                  <h3 className="text-lg font-semibold text-[#ececee]">
                    Canlı İkinci Ekran Yayını
                  </h3>
                  <p className="text-sm text-[#a1a1aa] leading-relaxed">
                    İkili JPEG protokolüyle bağlantıyı kesmeden monitör ve kalite profili değiştir,
                    ekran üzerine doğrudan dokunarak veya fareyle kontrol et.
                  </p>
                </div>
                <div className="text-xs text-[#a1a1aa] flex items-center gap-2">
                  <span>Canlı monitör geçişi</span>
                  <span aria-hidden="true">·</span>
                  <span>Tam ekran dokunmatik mod</span>
                </div>
              </div>
              <div className="md:col-span-6 border-t md:border-t-0 md:border-l border-white/[0.06]">
                <DualDisplayMiniDemo />
              </div>
            </article>
          </div>
        </section>

        {/* Section 3: Interactive Browser Control & Test Mode Spotlight */}
        <section
          id="canli-test"
          className="max-w-6xl mx-auto px-5 md:px-8 py-14 md:py-20 border-t border-white/[0.07]"
        >
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-6 space-y-5">
              <div className="text-xs text-[#a1a1aa]">Tarayıcı Kontrolü ve Test Tezgahı</div>
              <h2
                className="text-2xl md:text-3xl font-semibold tracking-tight text-[#ececee]"
                style={{ textWrap: 'balance' }}
              >
                Telefon bağlamadan tarayıcıdan kontrol et ve tüm komutları canlı test et
              </h2>
              <p className="text-sm text-[#a1a1aa] leading-relaxed">
                Geliştirme ve kurulum doğrulaması için yerleşik{' '}
                <strong className="text-[#ececee] font-semibold">Tarayıcı</strong> sekmesi, fiziksel
                klavyen ve faren üzerinden doğrudan WebSocket komutu gönderir. Aynı anda telefonundan
                gönderdiğin tıklama, metin ve makro komutlarını canlı sanal sahne ve olay günlüğünde
                anlık olarak izleyebilirsin.
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onQuickBrowserTest}
                  disabled={connecting}
                  className="btn-primary px-5 py-3 text-sm inline-flex items-center gap-2 whitespace-nowrap"
                >
                  <Terminal className="w-4 h-4" />
                  <span>{connecting ? 'Açılıyor...' : 'Tam Tarayıcı Kontrolünü Aç'}</span>
                </button>
              </div>
            </div>

            {/* Interactive Preview Console Card */}
            <div className="lg:col-span-6 panel p-5 md:p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-white/[0.06]">
                <span className="text-xs font-medium text-[#ececee]">
                  Hızlı Komut Önizlemesi
                </span>
                <span className="text-xs text-[#6c6c78] num">Önizleme Modu</span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PREVIEW_ACTIONS.map((item) => {
                  const Icon = item.Icon;
                  const active = lastPreviewId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => runPreviewAction(item)}
                      className={`key py-3 px-2.5 flex flex-col items-center justify-center gap-1.5 text-xs font-medium ${
                        active ? 'key-on' : ''
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="inset p-3.5 space-y-1.5 min-h-[112px]">
                {previewLog.map((line, i) => (
                  <div
                    key={`${line}-${i}`}
                    className={`num text-xs truncate ${
                      i === 0 ? 'text-[#ececee]' : 'text-[#6c6c78]'
                    }`}
                  >
                    {line}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Section 4: 3-Step Setup Flow */}
        <section
          id="kurulum"
          className="max-w-6xl mx-auto px-5 md:px-8 py-14 md:py-20 border-t border-white/[0.07]"
        >
          <div className="max-w-2xl mb-10 space-y-2">
            <div className="text-xs text-[#a1a1aa]">Hızlı Başlangıç</div>
            <h2 className="text-2xl md:text-3xl font-semibold tracking-tight text-[#ececee]">
              Üç adımda kullanıma hazır
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="pt-5 border-t border-white/[0.1] space-y-2">
              <div className="num text-xs text-[#6c6c78]">01</div>
              <h3 className="text-base font-semibold text-[#ececee]">Tarayıcıdan Eriş</h3>
              <p className="text-sm text-[#a1a1aa] leading-relaxed">
                Masaüstünde veya mobilde <span className="num text-[#ececee]">deck.nyxvion.com</span>{' '}
                adresini aç. İstersen ana ekrana ekleyerek tam ekran PWA olarak kullan.
              </p>
            </div>
            <div className="pt-5 border-t border-white/[0.1] space-y-2">
              <div className="num text-xs text-[#6c6c78]">02</div>
              <h3 className="text-base font-semibold text-[#ececee]">QR Okut veya Test Başlat</h3>
              <p className="text-sm text-[#a1a1aa] leading-relaxed">
                Telefonunu tek kullanımlık QR kod ya da 6 haneli PIN ile bağla. Hızlı test için tek
                tıkla tarayıcı kontrol oturumu aç.
              </p>
            </div>
            <div className="pt-5 border-t border-white/[0.1] space-y-2">
              <div className="num text-xs text-[#6c6c78]">03</div>
              <h3 className="text-base font-semibold text-[#ececee]">Gerçek Zamanlı Yönet</h3>
              <p className="text-sm text-[#a1a1aa] leading-relaxed">
                Dokunmatik yüzey, makro deck, ikinci ekran yayını ve sistem kontrollerini tek
                oturumda düşük gecikmeyle yönet.
              </p>
            </div>
          </div>

          {/* Standalone Windows (.exe) & Android (.apk) App Downloads */}
          <div
            id="masaustu-ajani"
            className="mt-12 grid grid-cols-1 lg:grid-cols-2 gap-5"
          >
            {/* Windows Desktop .EXE Card */}
            <div className="panel p-6 md:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-2.5">
                <div className="inline-flex items-center gap-2 text-xs text-[#a1a1aa]">
                  <Laptop className="w-3.5 h-3.5 text-[#ececee]" />
                  <span>Windows Masaüstü Uygulaması (.EXE)</span>
                </div>
                <h3 className="text-xl font-semibold tracking-tight text-[#ececee]">
                  Bilgisayarına özel QR kodlu bağımsız .EXE uygulaması
                </h3>
                <p className="text-sm text-[#a1a1aa] leading-relaxed">
                  Açıldığı anda yalnızca kendi bilgisayarına özel QR kod ve 6 haneli PIN üretir.
                  Donanım düzeyinde akıcı Win32 fare kontrolü, sistem tepsisi ve Windows başlangıç
                  desteği içerir.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                {downloadUrls.exe ? (
                  <a
                    href={downloadUrls.exe}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary flex-1 py-3 px-4 text-xs inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>NyxvionDecks.exe İndir</span>
                  </a>
                ) : (
                  <a
                    href="/api/agent/download/desktop-bundle"
                    download="NyxvionDecks-Windows-App.zip"
                    className="btn-primary flex-1 py-3 px-4 text-xs inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>Windows .EXE Paketini İndir (.zip)</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={onOpenAgentSetup || onQuickBrowserTest}
                  disabled={connecting}
                  className="key py-3 px-4 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span>Kurulum Paneli</span>
                </button>
              </div>
            </div>

            {/* Android Mobile .APK Card */}
            <div className="panel p-6 md:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-2.5">
                <div className="inline-flex items-center gap-2 text-xs text-[#a1a1aa]">
                  <Smartphone className="w-3.5 h-3.5 text-[#ececee]" />
                  <span>Android Mobil Uygulaması (.APK)</span>
                </div>
                <h3 className="text-xl font-semibold tracking-tight text-[#ececee]">
                  Kameralı QR okuyuculu tam ekran Android .APK
                </h3>
                <p className="text-sm text-[#a1a1aa] leading-relaxed">
                  Bilgisayarındaki <strong className="text-[#ececee] font-medium">NyxvionDecks.exe</strong>{' '}
                  penceresindeki QR kodu kameranla okutup tek saniyede kendi bilgisayarına bağlan —
                  akıcı dokunmatik yüzey, makro deck ve ikinci ekran avucunda.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                {downloadUrls.apk ? (
                  <a
                    href={downloadUrls.apk}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary flex-1 py-3 px-4 text-xs inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>NyxvionDecks.apk İndir</span>
                  </a>
                ) : (
                  <a
                    href="/api/agent/download/android-bundle"
                    download="NyxvionDecks-Android-APK.zip"
                    className="btn-primary flex-1 py-3 px-4 text-xs inline-flex items-center justify-center gap-2 whitespace-nowrap"
                  >
                    <Download className="w-4 h-4" />
                    <span>Android .APK Paketini İndir (.zip)</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={onOpenPairing}
                  className="key py-3 px-4 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>QR Okut / Bağlan</span>
                </button>
              </div>
            </div>
          </div>

          {/* Nyxvion Ecosystem — keeps nyxvion.com open as the central hub for all apps */}
          <div className="mt-14 pt-12 border-t border-white/[0.07]">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
              <div className="space-y-1.5">
                <div className="text-xs text-[#a1a1aa]">Nyxvion Ekosistemi</div>
                <h3 className="text-xl font-semibold tracking-tight text-[#ececee]">
                  Tüm uygulamalar tek çatı altında
                </h3>
              </div>
              <a
                href="https://nyxvion.com"
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-medium text-[#ececee] hover:underline inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <span>nyxvion.com Ana Portalına Git</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <a
                href="https://nyxvion.com"
                target="_blank"
                rel="noopener noreferrer"
                className="panel p-5 hover:border-white/[0.16] transition flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[#6c6c78] num">
                    <span>nyxvion.com</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </div>
                  <div className="text-base font-semibold text-[#ececee]">Nyxvion Ana Portal</div>
                  <p className="text-xs text-[#a1a1aa] leading-relaxed">
                    Ana alan adımız her zaman yayında; geliştirdiğimiz tüm yeni Nyxvion uygulamaları
                    ve araçları burada buluşuyor.
                  </p>
                </div>
                <span className="text-[11px] text-[#ececee] font-medium">Portalı Aç →</span>
              </a>

              <div className="panel p-5 border-white/[0.16] flex flex-col justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[#ececee] num">
                    <span>deck.nyxvion.com</span>
                    <span>Aktif</span>
                  </div>
                  <div className="text-base font-semibold text-[#ececee]">Nyxvion Decks</div>
                  <p className="text-xs text-[#a1a1aa] leading-relaxed">
                    Dokunmatik yüzey, makro deck, canlı ikinci ekran ve tarayıcı kontrol konsolu.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onQuickBrowserTest}
                  className="text-left text-[11px] text-[#ececee] font-medium hover:underline cursor-pointer"
                >
                  Konsolu Başlat →
                </button>
              </div>

              <a
                href="https://search.nyxvion.com"
                target="_blank"
                rel="noopener noreferrer"
                className="panel p-5 hover:border-white/[0.16] transition flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[#6c6c78] num">
                    <span>search.nyxvion.com</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </div>
                  <div className="text-base font-semibold text-[#ececee]">Nyxvion Search</div>
                  <p className="text-xs text-[#a1a1aa] leading-relaxed">
                    Nyxvion ekosistemine bağlı hızlı ve sade arama servisi.
                  </p>
                </div>
                <span className="text-[11px] text-[#ececee] font-medium">Servise Git →</span>
              </a>
            </div>
          </div>

          <div className="mt-12 panel p-6 md:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-1.5">
              <h3 className="text-lg font-semibold text-[#ececee]">
                Kontrol konsolunu hemen test etmeye hazır mısın?
              </h3>
              <p className="text-sm text-[#a1a1aa]">
                Tarayıcı kontrol modunu tek tıkla açabilir veya telefonunu QR ile eşleştirebilirsin.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={onOpenPairing}
                className="key px-4 py-2.5 text-xs font-medium whitespace-nowrap"
              >
                QR / PIN Eşleştir
              </button>
              <button
                type="button"
                onClick={onQuickBrowserTest}
                disabled={connecting}
                className="btn-primary px-5 py-2.5 text-xs whitespace-nowrap"
              >
                {connecting ? 'Bağlanıyor...' : 'Tarayıcıda Dene'}
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-white/[0.07] py-8">
        <div className="max-w-6xl mx-auto px-5 md:px-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#6c6c78]">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt=""
              aria-hidden="true"
              className="w-4 h-4 object-contain shrink-0"
            />
            <span className="font-semibold text-[#ececee]">Nyxvion Decks</span>
            <span aria-hidden="true">·</span>
            <a
              href="https://nyxvion.com"
              target="_blank"
              rel="noopener noreferrer"
              className="num hover:text-[#ececee] transition-colors"
            >
              nyxvion.com
            </a>
          </div>
          <div className="flex items-center gap-5">
            <a href="#ozellikler" className="hover:text-[#ececee] transition-colors">
              Özellikler
            </a>
            <a href="#canli-test" className="hover:text-[#ececee] transition-colors">
              Canlı Test
            </a>
            <button
              type="button"
              onClick={onOpenPairing}
              className="hover:text-[#ececee] transition-colors cursor-pointer"
            >
              Cihaz Bağla
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
