import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  Clipboard,
  Copy,
  Download,
  Globe,
  Grid,
  Laptop,
  Lock,
  Menu,
  Mic,
  Monitor,
  MousePointerClick,
  Play,
  QrCode,
  Sliders,
  Smartphone,
  Terminal,
  Video,
  X,
} from 'lucide-react';

const HERO_MACRO_TILES = [
  { id: 'browser', label: 'Tarayıcı', keycap: 'F1', cmd: 'deck.url · deck.nyxvion.com', Icon: Globe },
  { id: 'copy', label: 'Kopyala', keycap: '⌘C', cmd: 'keyboard.hotkey · CTRL+C', Icon: Copy },
  { id: 'paste', label: 'Yapıştır', keycap: '⌘V', cmd: 'keyboard.hotkey · CTRL+V', Icon: Clipboard },
  { id: 'shot', label: 'Ekran G.', keycap: 'F12', cmd: 'keyboard.hotkey · WIN+SHIFT+S', Icon: Camera },
  { id: 'obs', label: 'OBS Sahne', keycap: 'F2', cmd: 'obs.scene · Ana Kamera', Icon: Video },
  { id: 'mic', label: 'Mikrofon', keycap: 'M', cmd: 'media.mute · Mikrofon değiştirildi', Icon: Mic },
  { id: 'play', label: 'Oynat', keycap: 'F8', cmd: 'media.action · Oynat / Duraklat', Icon: Play },
  { id: 'lock', label: 'Kilit', keycap: '⌘L', cmd: 'power.lock · Basılı tutma korumalı', Icon: Lock },
];

const MODULES = [
  {
    id: 'touchpad',
    title: 'Dokunmatik Yüzey ve Klavye',
    description:
      'Tek parmakla ivmeli imleç, çift parmakla sağ tık ve kaydırma, tam F1–F12 kısayolları ve anlık metin gönderimi.',
    meta: 'İvmeli imleç · Sürükle-bırak',
    Icon: MousePointerClick,
  },
  {
    id: 'deck',
    title: 'Özelleştirilebilir Makro Deck',
    description:
      'Çoklu profil desteği, 3×4 / 4×4 / 4×5 ızgara seçimi ve sürükle-bırak tuş düzeniyle uygulama, OBS ve kısayol otomasyonu.',
    meta: 'Çoklu profil · Sürükle-bırak',
    Icon: Grid,
  },
  {
    id: 'monitor',
    title: 'Canlı İkinci Ekran Yayını',
    description:
      'İkili JPEG akışıyla bağlantıyı kesmeden monitör ve kalite profili değiştir, ekrana doğrudan dokunarak kontrol et.',
    meta: 'Çoklu monitör · Tam ekran',
    Icon: Monitor,
  },
  {
    id: 'system',
    title: 'Medya, Güç ve Canlı Telemetri',
    description:
      'Ana ses kaydırıcısı, medya tuşları, yanlış basmaya karşı basılı tutmalı güç komutları ve anlık CPU/RAM izleme.',
    meta: 'İzole QR + PIN · Oturum yönetimi',
    Icon: Sliders,
  },
];

function InteractiveConsoleStage({ onOpenFullTest }) {
  const [mode, setMode] = useState('macro'); // macro | pad | system
  const [activeTile, setActiveTile] = useState('obs');
  const [statusLine, setStatusLine] = useState('obs.scene · Ana Kamera');
  const [padPos, setPadPos] = useState({ x: 58, y: 46 });
  const [demoVolume, setDemoVolume] = useState(68);
  const [selectedScreen, setSelectedScreen] = useState(1);

  const handlePadMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(8, Math.min(92, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(12, Math.min(88, ((e.clientY - rect.top) / rect.height) * 100));
    setPadPos({ x, y });
    setStatusLine(`mouse.move · X ${Math.round(x * 19.2)} · Y ${Math.round(y * 10.8)}`);
  };

  return (
    <div className="nyx-stage-frame mx-auto mt-12 max-w-[1000px] overflow-hidden rounded-2xl sm:mt-14">
      {/* Monochrome Stage Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#101014] px-4 py-2.5 sm:px-5">
        <div className="flex items-center gap-2.5 text-[12.5px] text-[#a1a1aa]">
          <img
            src="/nyxvion-mark.jpeg"
            alt=""
            aria-hidden="true"
            className="h-4 w-4 rounded-sm object-cover mix-blend-lighten"
          />
          <span className="num text-[#ececee]">deck.nyxvion.com</span>
          <span aria-hidden="true" className="text-[#52525b]">
            /
          </span>
          <span className="text-[#8b8b96]">
            {mode === 'macro' ? 'makro' : mode === 'pad' ? 'dokunmatik' : 'ekran & sistem'}
          </span>
        </div>

        <div className="seg" role="tablist" aria-label="Konsol önizleme modları">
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
            Dokunmatik
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'system'}
            data-active={mode === 'system'}
            onClick={() => setMode('system')}
          >
            Ekran & Sistem
          </button>
        </div>
      </div>

      {/* Stage Body */}
      <div className="p-5 sm:p-6 bg-[#0a0a0d]">
        {mode === 'macro' && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {HERO_MACRO_TILES.map((tile) => {
              const Icon = tile.Icon;
              const isSelected = activeTile === tile.id;
              return (
                <button
                  key={tile.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setActiveTile(tile.id);
                    setStatusLine(tile.cmd);
                  }}
                  className={`key flex min-h-[82px] flex-col justify-between p-3 text-left ${
                    isSelected ? 'key-on' : 'text-[#ececee]'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    <span
                      className={`num text-[10.5px] ${
                        isSelected ? 'text-[#09090b]/65' : 'text-[#787885]'
                      }`}
                    >
                      {tile.keycap}
                    </span>
                  </div>
                  <span className="text-[12.5px] font-semibold leading-none">{tile.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {mode === 'pad' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            <div className="md:col-span-8">
              <div
                onPointerMove={handlePadMove}
                onClick={() => setStatusLine('mouse.click · Sol tıklama çalıştırıldı')}
                className="pad-surface relative h-52 cursor-crosshair overflow-hidden rounded-xl border border-white/[0.09] select-none"
              >
                <div
                  className="pointer-events-none absolute inset-y-0 w-px bg-white/[0.06]"
                  style={{ left: `${padPos.x}%` }}
                />
                <div
                  className="pointer-events-none absolute inset-x-0 h-px bg-white/[0.06]"
                  style={{ top: `${padPos.y}%` }}
                />
                <div
                  className="pointer-events-none absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/90 bg-white/25"
                  style={{ left: `${padPos.x}%`, top: `${padPos.y}%` }}
                />
                <span className="pointer-events-none absolute right-3 bottom-2.5 num text-[11px] text-[#787885]">
                  X {Math.round(padPos.x * 19.2)} · Y {Math.round(padPos.y * 10.8)}
                </span>
              </div>
            </div>

            <div className="flex flex-col justify-between gap-2.5 md:col-span-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setStatusLine('mouse.click · Sol Tık')}
                  className="key h-11 text-xs font-medium text-[#ececee]"
                >
                  Sol Tık
                </button>
                <button
                  type="button"
                  onClick={() => setStatusLine('mouse.click · Sağ Tık')}
                  className="key h-11 text-xs font-medium text-[#ececee]"
                >
                  Sağ Tık
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {['CTRL+C', 'CTRL+V', 'ALT+TAB', 'WIN+D'].map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setStatusLine(`keyboard.hotkey · ${sc}`)}
                    className="key num h-10 text-[11px] font-medium"
                  >
                    {sc}
                  </button>
                ))}
              </div>
              <div className="rounded-lg border border-white/[0.07] bg-[#0e0e11] px-3 py-2 text-[11.5px] text-[#8b8b96]">
                1 parmak imleç · 2 parmak sağ tık ve kaydırma
              </div>
            </div>
          </div>
        )}

        {mode === 'system' && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
            {/* Volume & Audio Control */}
            <div className="flex flex-col justify-between gap-4 rounded-xl border border-white/[0.08] bg-[#0e0e11] p-4 md:col-span-6">
              <div className="space-y-3">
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
                    setStatusLine(`media.volume · Ana ses %${v}`);
                  }}
                  className="slider"
                  style={{ '--pct': `${demoVolume}%` }}
                />
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/[0.07]">
                {[
                  { label: 'Sessiz', cmd: 'media.mute · Sessiz değiştirildi' },
                  { label: 'Oynat', cmd: 'media.action · Oynat / Duraklat' },
                  { label: 'Sonraki', cmd: 'media.action · Sonraki parça' },
                ].map((act) => (
                  <button
                    key={act.label}
                    type="button"
                    onClick={() => setStatusLine(act.cmd)}
                    className="key h-9 text-xs font-medium text-[#ececee]"
                  >
                    {act.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Dual Display Switcher Preview */}
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0e0e11] p-4 md:col-span-6">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-[#a1a1aa]">İkinci Ekran Yayını</span>
                <div className="seg">
                  <button
                    type="button"
                    data-active={selectedScreen === 1}
                    onClick={() => {
                      setSelectedScreen(1);
                      setStatusLine('screen.config · Monitör 1 seçildi');
                    }}
                  >
                    Ekran 1
                  </button>
                  <button
                    type="button"
                    data-active={selectedScreen === 2}
                    onClick={() => {
                      setSelectedScreen(2);
                      setStatusLine('screen.config · Monitör 2 seçildi');
                    }}
                  >
                    Ekran 2
                  </button>
                </div>
              </div>

              <div className="rounded-lg border border-white/[0.07] bg-[#09090b] p-3">
                <div className="flex items-center justify-between pb-2 border-b border-white/[0.06] text-[11px] text-[#787885]">
                  <span className="num text-[#a1a1aa]">
                    {selectedScreen === 1 ? 'Ana Masaüstü · 1920×1080' : 'İkinci Monitör · Stüdyo'}
                  </span>
                  <span className="num">Dokunmatik Aktif</span>
                </div>
                <div className="mt-2.5 grid grid-cols-12 gap-2 h-16">
                  {selectedScreen === 1 ? (
                    <>
                      <div className="col-span-8 rounded border border-white/[0.07] bg-[#121216] p-2 space-y-1.5">
                        <div className="h-1.5 w-14 rounded-full bg-white/30" />
                        <div className="h-1.5 w-24 rounded-full bg-white/15" />
                        <div className="h-1.5 w-20 rounded-full bg-white/45" />
                      </div>
                      <div className="col-span-4 rounded border border-white/[0.07] bg-[#121216] p-2 flex items-end gap-1">
                        {[42, 72, 56, 86, 62].map((h, i) => (
                          <div
                            key={i}
                            className="flex-1 rounded-sm bg-white/50"
                            style={{ height: `${h}%` }}
                          />
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="col-span-6 rounded border border-white/[0.07] bg-[#121216] p-2 flex flex-col justify-between">
                        <span className="num text-[10px] text-[#787885]">YAYIN AKIŞI</span>
                        <div className="h-1.5 w-4/5 rounded-full bg-[#ececee]" />
                      </div>
                      <div className="col-span-6 rounded border border-white/[0.07] bg-[#121216] p-2 flex flex-col justify-between">
                        <span className="num text-[10px] text-[#787885]">SES MİKSERİ</span>
                        <div className="h-1.5 w-3/5 rounded-full bg-white/45" />
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Stage Footer Output Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.08] bg-[#0e0e11] px-4 py-3 sm:px-5">
        <span className="num text-[12px] text-[#a1a1aa] truncate" aria-live="polite">
          {statusLine}
        </span>
        <button
          type="button"
          onClick={onOpenFullTest}
          className="inline-flex shrink-0 items-center gap-1.5 text-[12.5px] font-medium text-[#ececee] hover:text-white hover:underline hover:underline-offset-4 cursor-pointer"
        >
          <span>Tam Konsolu Başlat</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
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
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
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

  return (
    <div id="top" className="min-h-dvh bg-[#09090b] text-[#ececee] flex flex-col">
      {/* Shared Graphite v2 Top Bar — Aligned to 1160px Architectural Rails */}
      <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#09090b]/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1160px] items-center justify-between gap-4 border-x border-white/[0.08] px-4 sm:h-16 sm:gap-8 sm:px-6">
          {/* Zone 1: Brand Wordmark */}
          <div className="flex items-center gap-2.5 shrink-0">
            <a
              href="#top"
              className="inline-flex items-center gap-2.5 text-[15.5px] font-semibold tracking-[-0.02em] text-[#ececee] whitespace-nowrap hover:text-white transition-colors"
            >
              <img
                src="/nyxvion-mark.jpeg"
                alt="Nyxvion logosu"
                className="h-7 w-7 shrink-0 rounded-md object-cover mix-blend-lighten"
              />
              <span>Nyxvion Decks</span>
            </a>
          </div>

          {/* Zone 2: Desktop Navigation */}
          <nav aria-label="Site gezinme" className="hidden md:flex items-center gap-8 text-[13.5px] font-medium text-[#a1a1aa]">
            <a href="#moduller" className="hover:text-[#ececee] transition-colors whitespace-nowrap">
              Modüller
            </a>
            <a href="#indir" className="hover:text-[#ececee] transition-colors whitespace-nowrap">
              İndir & Kurulum
            </a>
            <button
              type="button"
              onClick={onOpenPairing}
              className="hover:text-[#ececee] transition-colors whitespace-nowrap cursor-pointer"
            >
              Cihaz Bağla
            </button>
            <a
              href="https://nyxvion.com"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-[#ececee] transition-colors whitespace-nowrap"
            >
              <span>nyxvion.com</span>
              <ArrowUpRight className="h-3.5 w-3.5 text-[#787885]" aria-hidden="true" />
            </a>
          </nav>

          {/* Zone 3: Action + Mobile Menu Button */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onQuickBrowserTest}
              disabled={connecting}
              className="inline-flex h-9 items-center justify-center rounded-lg border border-white/[0.14] bg-[#141418] px-3.5 text-[13px] font-medium text-[#ececee] transition-colors hover:border-white/[0.28] hover:bg-[#1a1a20] whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              {connecting ? 'Bağlanıyor...' : 'Konsolu Aç'}
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-controls="decks-mobile-nav"
              aria-label={mobileMenuOpen ? 'Menüyü kapat' : 'Menüyü aç'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.08] bg-[#111113] text-[#a1a1aa] hover:border-white/[0.18] hover:text-[#ececee] md:hidden cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <nav
            id="decks-mobile-nav"
            aria-label="Mobil gezinme"
            className="border-t border-white/[0.08] bg-[#0c0c0e] px-4 py-3 md:hidden"
          >
            <div className="mx-auto flex max-w-[1160px] flex-col gap-1">
              <a
                href="#moduller"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 text-[15px] font-medium text-[#a1a1aa] hover:bg-[#161619] hover:text-[#ececee]"
              >
                Modüller
              </a>
              <a
                href="#indir"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center rounded-lg px-3 text-[15px] font-medium text-[#a1a1aa] hover:bg-[#161619] hover:text-[#ececee]"
              >
                İndir & Kurulum
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenPairing();
                }}
                className="flex min-h-[44px] items-center rounded-lg px-3 text-left text-[15px] font-medium text-[#a1a1aa] hover:bg-[#161619] hover:text-[#ececee] cursor-pointer"
              >
                Cihaz Bağla (QR / PIN)
              </button>
              <a
                href="https://nyxvion.com"
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-[44px] items-center justify-between rounded-lg px-3 text-[15px] font-medium text-[#a1a1aa] hover:bg-[#161619] hover:text-[#ececee]"
              >
                <span>nyxvion.com Ana Portal</span>
                <ArrowUpRight className="h-4 w-4" />
              </a>
            </div>
          </nav>
        )}
      </header>

      <main className="flex-1">
        {/* Section 1: Centered Studio-Lit Hero + Rising Interactive Console Stage */}
        <section className="relative overflow-hidden border-b border-white/[0.08]">
          <div aria-hidden="true" className="nyx-studio-beam pointer-events-none absolute inset-0" />

          <svg
            aria-hidden="true"
            viewBox="0 0 1440 740"
            preserveAspectRatio="xMidYMin slice"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.34]"
          >
            <defs>
              <radialGradient id="decks-grid-fade" cx="50%" cy="14%" r="62%">
                <stop offset="0%" stopColor="white" stopOpacity="1" />
                <stop offset="60%" stopColor="white" stopOpacity="0.26" />
                <stop offset="100%" stopColor="white" stopOpacity="0" />
              </radialGradient>
              <mask id="decks-grid-mask">
                <rect width="1440" height="740" fill="url(#decks-grid-fade)" />
              </mask>
            </defs>
            <g mask="url(#decks-grid-mask)" stroke="rgba(255,255,255,0.11)" strokeWidth="1" fill="none">
              <line x1="720" y1="-140" x2="140" y2="740" />
              <line x1="720" y1="-140" x2="430" y2="740" />
              <line x1="720" y1="-140" x2="720" y2="740" />
              <line x1="720" y1="-140" x2="1010" y2="740" />
              <line x1="720" y1="-140" x2="1300" y2="740" />
              <ellipse cx="720" cy="30" rx="360" ry="110" strokeOpacity="0.38" />
              <ellipse cx="720" cy="30" rx="620" ry="195" strokeOpacity="0.2" />
            </g>
          </svg>

          <div className="relative z-10 mx-auto max-w-[1160px] border-x border-white/[0.08] px-4 pt-14 pb-14 sm:px-8 sm:pt-20 sm:pb-20">
            <div className="mx-auto flex max-w-[780px] flex-col items-center text-center">
              <div className="relative flex items-center justify-center">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute h-24 w-24 rounded-full bg-white/[0.09] blur-2xl"
                />
                <img
                  src="/nyxvion-mark.jpeg"
                  alt="Nyxvion Decks logosu"
                  className="relative h-12 w-12 rounded-xl object-cover mix-blend-lighten sm:h-14 sm:w-14"
                />
              </div>

              <h1
                className="nyx-display-ink mt-6 text-[clamp(2.3rem,5.1vw,4.15rem)] font-semibold leading-[1.05] tracking-[-0.04em]"
                style={{ textWrap: 'balance' }}
              >
                Telefonunu ve tarayıcını masaüstü kontrol konsoluna dönüştür.
              </h1>

              <p className="mt-4 max-w-[56ch] text-[15.5px] leading-relaxed text-[#a1a1aa] sm:text-[17px]">
                Hassas dokunmatik yüzey, özelleştirilebilir makro deck, canlı ikinci ekran yayını ve
                sistem telemetrisi tek bir kurulumsuz arayüzde.
              </p>

              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <a
                  href={downloadUrls.exe}
                  download="NyxvionDecks.exe"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary inline-flex h-11 items-center gap-2 rounded-xl px-5 text-[14px] whitespace-nowrap"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>NyxvionDecks.exe İndir</span>
                </a>

                <button
                  type="button"
                  onClick={onOpenPairing}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/[0.12] bg-[#0e0e11]/90 px-4 text-[13.5px] font-medium text-[#d4d4d8] transition-colors hover:border-white/[0.26] hover:bg-[#141418] hover:text-white whitespace-nowrap cursor-pointer"
                >
                  <QrCode className="h-4 w-4 text-[#8b8b96]" aria-hidden="true" />
                  <span>QR / PIN ile Eşleştir</span>
                </button>

                <button
                  type="button"
                  onClick={onQuickBrowserTest}
                  disabled={connecting}
                  className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/[0.12] bg-[#0e0e11]/90 px-4 text-[13.5px] font-medium text-[#d4d4d8] transition-colors hover:border-white/[0.26] hover:bg-[#141418] hover:text-white whitespace-nowrap cursor-pointer disabled:opacity-40"
                >
                  <span>{connecting ? 'Konsol Açılıyor...' : 'Tarayıcıda Dene'}</span>
                  <ArrowRight className="h-4 w-4 text-[#8b8b96]" aria-hidden="true" />
                </button>
              </div>
            </div>

            <InteractiveConsoleStage onOpenFullTest={onQuickBrowserTest} />
          </div>
        </section>

        {/* Section 2: Four Control Modules — Flush 4-Column Architectural Strip */}
        <section id="moduller" className="scroll-mt-16 border-b border-white/[0.08]">
          <div className="mx-auto max-w-[1160px] border-x border-white/[0.08]">
            <div className="flex flex-col gap-2.5 border-b border-white/[0.08] p-6 sm:flex-row sm:items-end sm:justify-between sm:p-8">
              <h2 className="text-[28px] font-semibold tracking-[-0.03em] text-[#ececee] sm:text-[34px]">
                Dört Kontrol Modülü
              </h2>
              <p className="max-w-[46ch] text-[14.5px] text-[#a1a1aa]">
                WebSocket üzerinden düşük gecikmeli komut aktarımı ve tek oturumda kesintisiz geçiş.
              </p>
            </div>

            <div className="grid grid-cols-1 divide-y divide-white/[0.08] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
              {MODULES.map((mod, idx) => {
                const Icon = mod.Icon;
                return (
                  <div
                    key={mod.id}
                    className={`nyx-cell-sheen flex flex-col justify-between p-6 sm:p-7 ${
                      idx === 1 || idx === 3 ? 'sm:border-l sm:border-white/[0.08] lg:border-l-0' : ''
                    } ${idx >= 2 ? 'sm:border-t sm:border-white/[0.08] lg:border-t-0' : ''}`}
                  >
                    <div>
                      <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-white/[0.1] bg-[#121216] text-[#ececee]">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <h3 className="mt-5 text-[16.5px] font-semibold tracking-[-0.015em] text-[#ececee]">
                        {mod.title}
                      </h3>
                      <p className="mt-2 text-[13.5px] leading-relaxed text-[#a1a1aa]">
                        {mod.description}
                      </p>
                    </div>
                    <div className="mt-6 border-t border-white/[0.07] pt-3.5 num text-[11.5px] text-[#787885]">
                      {mod.meta}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 3: Windows .EXE & Android .APK Downloads + Setup */}
        <section id="indir" className="scroll-mt-16 border-b border-white/[0.08]">
          <div className="mx-auto max-w-[1160px] border-x border-white/[0.08]">
            <div className="flex flex-col gap-2.5 border-b border-white/[0.08] p-6 sm:flex-row sm:items-end sm:justify-between sm:p-8">
              <div>
                <h2 className="text-[28px] font-semibold tracking-[-0.03em] text-[#ececee] sm:text-[34px]">
                  İndir ve Eşleştir
                </h2>
                <p className="mt-1.5 text-[14.5px] text-[#a1a1aa]">
                  Her bilgisayar kendine özel izole oda, QR kod ve tek kullanımlık 6 haneli PIN üretir.
                </p>
              </div>
              <span className="num text-[12.5px] text-[#787885]">Windows .EXE · Android .APK · PWA</span>
            </div>

            <div className="grid grid-cols-1 divide-y divide-white/[0.08] lg:grid-cols-2 lg:divide-x lg:divide-y-0">
              {/* Windows Desktop .EXE */}
              <div className="flex flex-col justify-between gap-6 p-6 sm:p-8">
                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-2 text-[12.5px] text-[#8b8b96]">
                    <Laptop className="h-4 w-4 text-[#ececee]" aria-hidden="true" />
                    <span>Windows Masaüstü Uygulaması</span>
                  </div>
                  <h3 className="text-[22px] font-semibold tracking-[-0.025em] text-[#ececee]">
                    NyxvionDecks.exe
                  </h3>
                  <p className="text-[14px] leading-relaxed text-[#a1a1aa]">
                    Açıldığı anda bilgisayarına özel QR kod ve 6 haneli PIN oluşturur. Donanım
                    düzeyinde Win32 fare/klavye kontrolü, sistem tepsisi ve başlangıç desteği içerir.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <a
                    href={downloadUrls.exe}
                    download="NyxvionDecks.exe"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary inline-flex h-10 items-center gap-2 px-4 text-[13.5px] whitespace-nowrap"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>NyxvionDecks.exe İndir</span>
                  </a>
                  <a
                    href="https://github.com/knewg63/Nyxvion-Deck"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111114] px-4 text-[13px] font-medium text-[#ececee] transition-colors hover:border-white/[0.24] whitespace-nowrap"
                  >
                    <span>Açık Kaynak (GitHub)</span>
                    <ArrowUpRight className="h-3.5 w-3.5 text-[#8b8b96]" aria-hidden="true" />
                  </a>
                </div>
              </div>

              {/* Android Mobile .APK */}
              <div className="flex flex-col justify-between gap-6 bg-[#0b0b0e] p-6 sm:p-8">
                <div className="space-y-2.5">
                  <div className="inline-flex items-center gap-2 text-[12.5px] text-[#8b8b96]">
                    <Smartphone className="h-4 w-4 text-[#ececee]" aria-hidden="true" />
                    <span>Android Mobil Uygulaması</span>
                  </div>
                  <h3 className="text-[22px] font-semibold tracking-[-0.025em] text-[#ececee]">
                    NyxvionDecks.apk
                  </h3>
                  <p className="text-[14px] leading-relaxed text-[#a1a1aa]">
                    Yerleşik kameralı QR okuyucuyla bilgisayarındaki NyxvionDecks.exe kodunu okutup
                    anında bağlan. İstersen kurulumsuz olarak doğrudan mobil tarayıcıdan da kullan.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <a
                    href={downloadUrls.apk}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary inline-flex h-10 items-center gap-2 px-4 text-[13.5px] whitespace-nowrap"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>NyxvionDecks.apk İndir</span>
                  </a>
                  <button
                    type="button"
                    onClick={onOpenPairing}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#111114] px-4 text-[13px] font-medium text-[#ececee] transition-colors hover:border-white/[0.24] whitespace-nowrap cursor-pointer"
                  >
                    <QrCode className="h-3.5 w-3.5 text-[#8b8b96]" aria-hidden="true" />
                    <span>QR Okut / Bağlan</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Quiet Bridge Back to Main nyxvion.com Brand Portal */}
            <div className="flex flex-col gap-3 border-t border-white/[0.08] bg-[#0c0c0f] px-6 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13.5px]">
                <span className="num text-[#ececee]">nyxvion.com</span>
                <span aria-hidden="true" className="text-[#52525b]">
                  ·
                </span>
                <span className="text-[#a1a1aa]">
                  Nyxvion Decks, Nyxvion ekosisteminin ilk yayındaki web aracıdır.
                </span>
              </div>
              <a
                href="https://nyxvion.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center gap-1.5 text-[13.5px] font-medium text-[#ececee] hover:text-white hover:underline hover:underline-offset-4 whitespace-nowrap"
              >
                <span>Ana Portala Git</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Shared Graphite v2 Footer */}
      <footer className="bg-[#09090b]">
        <div className="mx-auto max-w-[1160px] border-x border-white/[0.08] px-6 py-9 sm:px-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="inline-flex items-center gap-2.5 text-[14.5px] font-semibold tracking-[-0.02em] text-[#ececee]">
              <img
                src="/nyxvion-mark.jpeg"
                alt="Nyxvion logosu"
                className="h-6 w-6 shrink-0 rounded object-cover mix-blend-lighten"
              />
              <span>
                Nyxvion Decks <span aria-hidden="true" className="text-[#52525b]">·</span>{' '}
                <span className="num font-normal text-[#a1a1aa]">deck.nyxvion.com</span>
              </span>
            </div>

            <nav aria-label="Altbilgi bağlantıları" className="flex flex-wrap items-center gap-5 text-[13px] text-[#8b8b96]">
              <a href="#moduller" className="hover:text-[#ececee] transition-colors">
                Modüller
              </a>
              <a href="#indir" className="hover:text-[#ececee] transition-colors">
                İndir
              </a>
              <button
                type="button"
                onClick={onOpenPairing}
                className="hover:text-[#ececee] transition-colors cursor-pointer"
              >
                Cihaz Bağla
              </button>
              <a
                href="https://nyxvion.com"
                target="_blank"
                rel="noopener noreferrer"
                className="num inline-flex items-center gap-1 hover:text-[#ececee] transition-colors"
              >
                <span>nyxvion.com</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </nav>
          </div>
        </div>
      </footer>
    </div>
  );
}
