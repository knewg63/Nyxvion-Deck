import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Download,
  KeyRound,
  Laptop,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';

const DEFAULT_EXE_URL =
  'https://github.com/knewg63/Nyxvion-Deck/releases/download/pc/NyxvionDecks.exe';

function extractPairPayload(rawValue) {
  const clean = String(rawValue || '').trim();
  if (!clean) return null;
  if (/^\d{6}$/.test(clean)) {
    return { pin: clean };
  }
  try {
    const url = new URL(clean);
    const token = url.searchParams.get('pair');
    if (token && token.length >= 16) {
      return { pair_token: token };
    }
  } catch {
    // Not a URL — treat as raw pair token if valid base64url length
  }
  if (/^[A-Za-z0-9_-]{16,128}$/.test(clean)) {
    return { pair_token: clean };
  }
  return null;
}

export function PairingView({ onPair, onQuickBrowserTest, onBackToSite, error, loading }) {
  const [pin, setPin] = useState('');
  const [deviceName, setDeviceName] = useState('Mobil Konsol');
  const [pairingInfo, setPairingInfo] = useState({ pin: '', qrDataUrl: '' });
  const [refreshing, setRefreshing] = useState(false);
  const [showDemoQr, setShowDemoQr] = useState(false);

  // Camera QR Scanner state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState('');
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const scanTimerRef = useRef(null);

  const loadDemoPin = async (forceRefresh = false) => {
    setRefreshing(true);
    try {
      const res = await fetch(
        forceRefresh ? '/api/auth/refresh-qr' : '/api/auth/pairing-info',
        { method: forceRefresh ? 'POST' : 'GET' }
      );
      if (!res.ok) return;
      const data = await res.json();
      setPairingInfo({
        pin: data?.pin ? String(data.pin) : '',
        qrDataUrl: data?.qr_data_url || '',
      });
    } catch {
      // Optional helper
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    loadDemoPin(false);
  }, []);

  const stopScanner = useCallback(() => {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current = null;
    }
    setScannerOpen(false);
  }, []);

  useEffect(() => () => stopScanner(), [stopScanner]);

  const startScanner = async () => {
    setScannerError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setScannerError('Bu tarayıcıda kamera erişimi desteklenmiyor. PC penceresindeki 6 haneli PIN kodunu girebilirsin.');
      setScannerOpen(true);
      return;
    }

    setScannerOpen(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      if (typeof window.BarcodeDetector !== 'function') {
        setScannerError(
          'Tarayıcı yerleşik QR okuyucu API’sini desteklemiyor. Telefonunun kamerasıyla QR kodu okutabilir veya 6 haneli PIN kodunu girebilirsin.'
        );
        return;
      }

      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      scanTimerRef.current = setInterval(async () => {
        if (!videoRef.current || videoRef.current.readyState < 2) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (!codes || codes.length === 0) return;
          for (const code of codes) {
            const parsed = extractPairPayload(code.rawValue);
            if (parsed) {
              stopScanner();
              await onPair({
                ...parsed,
                device_name: deviceName.trim() || 'Mobil Konsol',
              });
              return;
            }
          }
        } catch {
          // Skip transient frame decode errors
        }
      }, 280);
    } catch {
      setScannerError(
        'Kamera izni alınamadı. Tarayıcı/uygulama ayarlarından kamera iznini aç veya 6 haneli PIN kodunu gir.'
      );
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (pin.trim().length !== 6) return;
    await onPair({ pin: pin.trim(), device_name: deviceName.trim() || 'Mobil Konsol' });
  };

  return (
    <div className="min-h-dvh bg-[#09090b] flex flex-col items-center justify-center p-4 md:p-6">
      {onBackToSite && (
        <div className="w-full max-w-2xl mb-3 flex items-center justify-between">
          <button
            type="button"
            onClick={onBackToSite}
            className="text-xs text-[#a1a1aa] hover:text-[#ececee] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Ana Sayfaya Dön</span>
          </button>
          <span className="num text-xs text-[#6c6c78]">deck.nyxvion.com</span>
        </div>
      )}

      <div className="w-full max-w-2xl nyx-stage-frame rounded-2xl overflow-hidden fade-up">
        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/[0.08] items-stretch">
          {/* Left: Private Per-PC QR Instructions + Camera Scanner Trigger */}
          <div className="p-5 md:p-7 space-y-5 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs text-[#a1a1aa]">
                <img
                  src="/nyxvion-mark.jpeg"
                  alt=""
                  aria-hidden="true"
                  className="w-5 h-5 rounded object-cover mix-blend-lighten shrink-0"
                />
                <span className="font-semibold tracking-tight text-[#ececee]">Nyxvion Decks</span>
              </div>
              <h1 className="text-xl md:text-2xl font-semibold tracking-tight text-[#ececee]">
                Bilgisayar Eşleştirme
              </h1>
              <p className="text-xs text-[#a1a1aa] leading-relaxed">
                Her bilgisayar kendine özel izole odaya, benzersiz QR koda ve tek kullanımlık 6
                haneli PIN koduna sahiptir.
              </p>
            </div>

            <div className="space-y-3 border-t border-white/[0.08] pt-4">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#ececee] shrink-0 mt-0.5" />
                <div className="text-xs text-[#a1a1aa] leading-relaxed">
                  Bilgisayarında <strong className="text-[#ececee] font-medium">NyxvionDecks.exe</strong>{' '}
                  uygulamasını aç; ekrandaki QR kodu okut veya 6 haneli PIN’i sağa gir.
                </div>
              </div>

              <button
                type="button"
                onClick={startScanner}
                disabled={loading}
                className="btn-primary w-full py-2.5 px-4 text-xs flex items-center justify-center gap-2"
              >
                <Camera className="w-4 h-4" />
                <span>Kamera ile QR Okut</span>
              </button>

              <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                <a
                  href={DEFAULT_EXE_URL}
                  download="NyxvionDecks.exe"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-medium text-[#ececee] hover:text-white inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>NyxvionDecks.exe İndir</span>
                </a>
                <button
                  type="button"
                  onClick={() => setShowDemoQr((v) => !v)}
                  className="text-[11px] font-medium text-[#a1a1aa] hover:text-[#ececee] inline-flex items-center gap-1 cursor-pointer"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>{showDemoQr ? 'Demo QR Gizle' : 'Sanal Demo QR'}</span>
                </button>
              </div>

              {showDemoQr && (
                <div className="pt-2 border-t border-white/[0.06] flex flex-col items-center gap-2.5">
                  {pairingInfo.qrDataUrl && (
                    <img
                      src={pairingInfo.qrDataUrl}
                      alt="Sanal demo eşleştirme QR kodu"
                      className="w-36 h-36 rounded-xl border border-white/[0.08] bg-[#0c0c0e]"
                    />
                  )}
                  {pairingInfo.pin && (
                    <div className="w-full flex items-center justify-between gap-2">
                      <div>
                        <div className="eyebrow">Sanal Demo PIN</div>
                        <div className="num text-sm font-semibold text-[#ececee] tracking-[0.2em] mt-0.5">
                          {pairingInfo.pin}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setPin(pairingInfo.pin)}
                          className="px-2.5 py-1.5 rounded-lg bg-[#1c1c20] border border-white/10 text-xs font-medium text-[#ececee] hover:bg-[#26262c] transition cursor-pointer"
                        >
                          Doldur
                        </button>
                        <button
                          type="button"
                          onClick={() => loadDemoPin(true)}
                          disabled={refreshing}
                          className="icon-btn w-8 h-8"
                          aria-label="Demo QR ve PIN kodunu yenile"
                          title="Kodu Yenile"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right: 6-digit PIN Form */}
          <form onSubmit={handleSubmit} className="p-5 md:p-7 bg-[#0b0b0e] space-y-5 flex flex-col justify-between">
            <div className="space-y-2.5">
              <label htmlFor="pairing-pin" className="eyebrow flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                <span>PC Penceresindeki 6 Haneli PIN</span>
              </label>

              <div className="relative">
                <input
                  id="pairing-pin"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  aria-label="6 Haneli PIN"
                  className="peer absolute inset-0 w-full h-full opacity-0 cursor-text z-10"
                />
                <div className="grid grid-cols-6 gap-2">
                  {Array.from({ length: 6 }, (_, idx) => {
                    const char = pin[idx] || '';
                    const isNext = pin.length === idx || (pin.length === 6 && idx === 5);
                    return (
                      <div
                        key={idx}
                        className={`h-12 rounded-[13px] border flex items-center justify-center num text-lg font-semibold transition ${
                          char
                            ? 'bg-[#1a1a1e] border-white/25 text-[#ececee]'
                            : isNext
                              ? 'bg-[#0c0c0e] border-white/20 text-[#6c6c78] peer-focus:border-white/40'
                              : 'bg-[#0c0c0e] border-white/[0.07] text-[#6c6c78]'
                        }`}
                      >
                        {char || '·'}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="device-label" className="eyebrow flex items-center gap-1.5">
                <Laptop className="w-3.5 h-3.5" />
                <span>Cihaz Etiketi</span>
              </label>
              <input
                id="device-label"
                type="text"
                maxLength={40}
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                className="field"
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl bg-[#f87171]/10 border border-[#f87171]/30 px-3.5 py-2.5 text-xs text-[#fca5a5]"
              >
                {error}
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="submit"
                disabled={pin.length !== 6 || loading}
                className="btn-primary w-full py-3 text-sm flex items-center justify-center gap-2"
              >
                <span>{loading ? 'Doğrulanıyor...' : 'Bilgisayara Bağlan'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {onQuickBrowserTest && (
                <button
                  type="button"
                  onClick={onQuickBrowserTest}
                  disabled={loading}
                  className="key w-full py-2.5 text-xs font-medium flex items-center justify-center gap-2"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span>Tarayıcıdan Hızlı Demo Başlat</span>
                </button>
              )}
            </div>
          </form>
        </div>
      </div>

      {/* Live Camera QR Scanner Modal */}
      {scannerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Kamera ile QR Kod Okuyucu"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm panel p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#ececee]">
                <Camera className="w-4 h-4" />
                <span>PC Ekranındaki QR Kodu Okut</span>
              </div>
              <button
                type="button"
                onClick={stopScanner}
                className="icon-btn w-8 h-8"
                aria-label="Kamerayı kapat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative aspect-square rounded-2xl overflow-hidden bg-[#0c0c0e] border border-white/10">
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-white/50 shadow-[0_0_0_9999px_rgba(9,9,11,0.45)]" />
            </div>

            {scannerError ? (
              <div className="rounded-xl bg-[#fbbf24]/10 border border-[#fbbf24]/25 px-3 py-2 text-xs text-[#fde68a] leading-relaxed">
                {scannerError}
              </div>
            ) : (
              <p className="text-xs text-[#a1a1aa] text-center">
                Kamerayı bilgisayarındaki NyxvionDecks.exe QR koduna tut — otomatik bağlanır.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
