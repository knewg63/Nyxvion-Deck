import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BatteryCharging,
  Check,
  Copy,
  Cpu,
  Disc3,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Laptop,
  Lock,
  Moon,
  Pause,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  SkipBack,
  SkipForward,
  Smartphone,
  Terminal,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';

function formatUptime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return hrs > 0 ? `${hrs} sa ${mins} dk` : `${mins} dk`;
}

function HoldPowerButton({ icon: Icon, label, sublabel, danger, onConfirm }) {
  const [progress, setProgress] = useState(0);
  const timerRef = useRef(null);
  const startRef = useRef(0);
  const HOLD_MS = 1100;

  const stopHold = () => {
    if (timerRef.current) {
      cancelAnimationFrame(timerRef.current);
      timerRef.current = null;
    }
    setProgress(0);
  };

  const startHold = () => {
    if (timerRef.current) return;
    startRef.current = performance.now();
    const tick = () => {
      const elapsed = performance.now() - startRef.current;
      const pct = Math.min(100, (elapsed / HOLD_MS) * 100);
      setProgress(pct);
      if (pct >= 100) {
        timerRef.current = null;
        setProgress(0);
        onConfirm();
      } else {
        timerRef.current = requestAnimationFrame(tick);
      }
    };
    timerRef.current = requestAnimationFrame(tick);
  };

  const handleKeyDown = (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
      e.preventDefault();
      startHold();
    }
  };

  const handleKeyUp = (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      stopHold();
    }
  };

  return (
    <button
      type="button"
      onPointerDown={startHold}
      onPointerUp={stopHold}
      onPointerLeave={stopHold}
      onPointerCancel={stopHold}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={stopHold}
      aria-label={`${label} — onaylamak için basılı tutun`}
      className={`relative overflow-hidden rounded-[15px] border p-3.5 text-left transition select-none touch-none cursor-pointer ${
        danger
          ? 'bg-[#140d0e] border-[#f87171]/25 hover:border-[#f87171]/45 text-[#ececee]'
          : 'key'
      }`}
    >
      <div
        className={`absolute inset-y-0 left-0 pointer-events-none ${
          danger ? 'bg-[#f87171]/25' : 'bg-white/15'
        }`}
        style={{ width: `${progress}%` }}
      />
      <div className="relative flex items-center gap-3">
        <div
          className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
            danger
              ? 'bg-[#f87171]/10 border-[#f87171]/25 text-[#f87171]'
              : 'bg-[#1c1c20] border-white/[0.08] text-[#ececee]'
          }`}
        >
          <Icon className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#ececee] leading-snug">{label}</div>
          <div className="text-[11px] text-[#6c6c78] mt-0.5">{sublabel}</div>
        </div>
      </div>
    </button>
  );
}

function Sparkline({ data }) {
  if (!Array.isArray(data) || data.length < 2) return null;
  const w = 88;
  const h = 24;
  const points = data
    .map((v, idx) => {
      const x = (idx / (data.length - 1)) * w;
      const y = h - (Math.max(0, Math.min(100, Number(v) || 0)) / 100) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0 opacity-75" aria-hidden="true">
      <polyline
        fill="none"
        stroke="#ececee"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
}

function RadialGauge({ label, value, detail, icon: Icon, history }) {
  const pct = Math.max(0, Math.min(100, Number(value || 0)));
  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (pct / 100) * circumference;

  return (
    <div className="inset p-3.5 flex items-center gap-3.5">
      <div className="relative w-14 h-14 shrink-0 flex items-center justify-center">
        <svg className="w-14 h-14 -rotate-90" viewBox="0 0 56 56" aria-hidden="true">
          <circle
            cx="28"
            cy="28"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.07)"
            strokeWidth="4.5"
          />
          <circle
            cx="28"
            cy="28"
            r={radius}
            fill="none"
            stroke="#ececee"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            className="transition-all duration-300"
          />
        </svg>
        <span className="absolute text-[11px] num font-semibold text-[#ececee]">
          {pct.toFixed(0)}%
        </span>
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#ececee] truncate">
            <Icon className="w-3.5 h-3.5 text-[#a1a1aa] shrink-0" />
            <span className="truncate">{label}</span>
          </div>
          <Sparkline data={history} />
        </div>
        <div className="text-[11px] text-[#6c6c78] num leading-snug">{detail}</div>
      </div>
    </div>
  );
}

export function MediaSystemView({
  audio,
  nowPlaying,
  telemetry,
  agentStatus,
  sendCommand,
  apiFetch,
  downloadProtectedFile,
  showToast,
}) {
  const [localVol, setLocalVol] = useState(null);
  const [devices, setDevices] = useState([]);
  const [currentDeviceId, setCurrentDeviceId] = useState(null);
  const [loadingDevices, setLoadingDevices] = useState(false);

  const [agentMeta, setAgentMeta] = useState(null);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [downloadingKind, setDownloadingKind] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [pcPin, setPcPin] = useState('');
  const [bindingPc, setBindingPc] = useState(false);

  const lastVolSentAtRef = useRef(0);
  const displayVol = localVol !== null ? localVol : audio.volume ?? 50;
  const isPlaying = Boolean(nowPlaying?.playing);

  const loadDevices = useCallback(async () => {
    if (!apiFetch) return;
    setLoadingDevices(true);
    try {
      const data = await apiFetch('/api/auth/devices');
      setDevices(data.trusted_devices || []);
      setCurrentDeviceId(data.current_device_id || null);
    } catch {
      // Handled silently
    } finally {
      setLoadingDevices(false);
    }
  }, [apiFetch]);

  const loadAgentStatus = useCallback(async () => {
    if (!apiFetch) return;
    try {
      const data = await apiFetch('/api/agent/status');
      setAgentMeta(data);
    } catch {
      // Handled silently
    }
  }, [apiFetch]);

  useEffect(() => {
    loadDevices();
    loadAgentStatus();
  }, [loadDevices, loadAgentStatus]);

  const handleBindPcPin = async (e) => {
    e.preventDefault();
    const cleanPin = pcPin.replace(/\D/g, '').slice(0, 6);
    if (cleanPin.length !== 6 || !apiFetch || bindingPc) return;
    setBindingPc(true);
    try {
      const res = await apiFetch('/api/auth/pair-pc', {
        method: 'POST',
        body: JSON.stringify({ pin: cleanPin }),
      });
      setPcPin('');
      await Promise.all([loadAgentStatus(), loadDevices()]);
      showToast?.(`Bilgisayar bağlandı: ${res?.agent?.hostname || 'Masaüstü PC'}`);
    } catch (err) {
      showToast?.(err.message || 'PC kodu doğrulanamadı', 'danger');
    } finally {
      setBindingPc(false);
    }
  };

  const handleDownloadAgent = async (kind) => {
    if (!downloadProtectedFile) return;
    setDownloadingKind(kind);
    try {
      if (kind === 'bundle') {
        await downloadProtectedFile(
          '/api/agent/download/desktop-bundle',
          'NyxvionDecks-Windows-App.zip'
        );
        showToast?.('Windows Uygulama Paketi indirildi — build_exe.bat ile .exe oluşturun');
      } else if (kind === 'apk') {
        await downloadProtectedFile(
          '/api/agent/download/android-bundle',
          'NyxvionDecks-Android-APK.zip'
        );
        showToast?.('Android APK Paketi indirildi — GitHub Actions veya Android Studio ile derleyin');
      } else if (kind === 'bat') {
        await downloadProtectedFile('/api/agent/download/bat', 'Nyxvion-PC-Baslat.bat');
        showToast?.('Nyxvion-PC-Baslat.bat indirildi — çift tıklayarak çalıştırın');
      } else {
        await downloadProtectedFile('/api/agent/download/py', 'nyxvion_agent.py');
        showToast?.('nyxvion_agent.py indirildi');
      }
    } catch (err) {
      showToast?.(err.message || 'İndirme başarısız', 'danger');
    } finally {
      setDownloadingKind('');
    }
  };

  const handleRotateAgentKey = async () => {
    if (!apiFetch || rotatingKey) return;
    setRotatingKey(true);
    try {
      const data = await apiFetch('/api/agent/rotate-key', { method: 'POST' });
      setAgentMeta(data);
      showToast?.('PC Ajan anahtarı yenilendi');
    } catch (err) {
      showToast?.(err.message || 'Anahtar yenilenemedi', 'danger');
    } finally {
      setRotatingKey(false);
    }
  };

  const handleCopyCommand = async () => {
    if (!agentMeta?.run_command) return;
    try {
      await navigator.clipboard.writeText(agentMeta.run_command);
      setCopiedCmd(true);
      showToast?.('Çalıştırma komutu kopyalandı');
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      showToast?.('Panoya kopyalanamadı', 'danger');
    }
  };

  const handleRevokeDevice = async (deviceId, deviceName) => {
    try {
      await apiFetch(`/api/auth/devices/${deviceId}`, { method: 'DELETE' });
      showToast?.(`${deviceName} oturumu kapatıldı`);
      loadDevices();
    } catch (err) {
      showToast?.(err.message || 'Cihaz kaldırılamadı', 'danger');
    }
  };

  const handleVolumeChange = (e) => {
    const val = Number(e.target.value);
    setLocalVol(val);
    const now = performance.now();
    if (now - lastVolSentAtRef.current >= 60) {
      lastVolSentAtRef.current = now;
      sendCommand('media.volume', { level: val });
    }
  };

  const handleVolumeCommit = () => {
    if (localVol !== null) {
      sendCommand('media.volume', { level: localVol });
    }
    setLocalVol(null);
  };

  const liveAgentConnected = Boolean(agentStatus?.connected ?? agentMeta?.connected);
  const liveAgentHost = agentStatus?.hostname || agentMeta?.hostname;
  const liveAgentPlatform = agentStatus?.platform || agentMeta?.platform;
  const liveAgentMonitors = agentStatus?.monitors?.length || agentMeta?.monitors?.length || 0;
  const maskedKey = agentMeta?.agent_key
    ? showKey
      ? agentMeta.agent_key
      : `${agentMeta.agent_key.slice(0, 6)}••••••••••••${agentMeta.agent_key.slice(-4)}`
    : 'Yükleniyor...';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start fade-up">
      {/* Top Full-Width Panel: Real PC Desktop Agent Bridge */}
      <section className="lg:col-span-12 panel p-4 md:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[14px] inset flex items-center justify-center text-[#ececee] shrink-0">
              <Laptop className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-semibold text-[#ececee]">
                  Masaüstü Uygulaması (PC Ajanı)
                </h2>
                <span className="inline-flex items-center gap-1.5 text-[11px] num text-[#a1a1aa]">
                  <span
                    aria-hidden="true"
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      liveAgentConnected ? 'bg-[#4ade80]' : 'bg-[#fbbf24]'
                    }`}
                  />
                  <span>
                    {liveAgentConnected
                      ? `Gerçek PC Bağlı · ${liveAgentHost || 'Masaüstü'}${liveAgentPlatform ? ` (${liveAgentPlatform})` : ''}${liveAgentMonitors ? ` · ${liveAgentMonitors} Ekran` : ''}`
                      : 'Sanal Test Modu · Bilgisayar bağlantısı bekleniyor'}
                  </span>
                </span>
              </div>
              <p className="text-xs text-[#a1a1aa] mt-1 leading-relaxed">
                Kendi karanlık arayüzüne, sistem tepsisi ve Windows başlangıç desteğine sahip
                bağımsız masaüstü uygulamasını indirerek bilgisayarını doğrudan yönet.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
            {agentMeta?.exe_download_url ? (
              <a
                href={agentMeta.exe_download_url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary px-3.5 py-2.5 sm:py-2 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Windows (.exe)</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => handleDownloadAgent('bundle')}
                disabled={downloadingKind === 'bundle'}
                className="btn-primary px-3.5 py-2.5 sm:py-2 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {downloadingKind === 'bundle' ? 'Hazırlanıyor...' : 'Windows (.exe Paketi)'}
                </span>
              </button>
            )}
            {agentMeta?.apk_download_url ? (
              <a
                href={agentMeta.apk_download_url}
                target="_blank"
                rel="noopener noreferrer"
                className="key px-3.5 py-2.5 sm:py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Android (.apk)</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => handleDownloadAgent('apk')}
                disabled={downloadingKind === 'apk'}
                className="key px-3.5 py-2.5 sm:py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>{downloadingKind === 'apk' ? 'Hazırlanıyor...' : 'Android (.apk Paketi)'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleDownloadAgent('bat')}
              disabled={downloadingKind === 'bat'}
              className="key px-3 py-2.5 sm:py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>{downloadingKind === 'bat' ? 'İndiriliyor...' : '.bat'}</span>
            </button>
            <button
              type="button"
              onClick={() => handleDownloadAgent('py')}
              disabled={downloadingKind === 'py'}
              className="key px-3 py-2.5 sm:py-2 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <span>{downloadingKind === 'py' ? 'İndiriliyor...' : '.py'}</span>
            </button>
          </div>
        </div>

        {/* Direct Per-PC Room PIN Binding Bar */}
        <form
          onSubmit={handleBindPcPin}
          className="inset p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="min-w-0">
            <div className="eyebrow flex items-center gap-1.5">
              <KeyRound className="w-3 h-3" />
              <span>Özel PC Odasına Bağlan (6 Haneli PIN)</span>
            </div>
            <p className="text-[11px] text-[#a1a1aa] mt-0.5">
              Bilgisayarındaki NyxvionDecks.exe penceresindeki 6 haneli PIN kodunu girerek doğrudan o
              bilgisayara bağlan.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={pcPin}
              onChange={(e) => setPcPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              aria-label="PC penceresindeki 6 haneli PIN"
              className="field w-28 text-center num tracking-[0.2em] py-2"
            />
            <button
              type="submit"
              disabled={pcPin.length !== 6 || bindingPc}
              className="btn-primary px-4 py-2 text-xs whitespace-nowrap"
            >
              {bindingPc ? 'Bağlanıyor...' : 'PC’ye Bağlan'}
            </button>
          </div>
        </form>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          <div className="lg:col-span-5 inset px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="eyebrow flex items-center gap-1.5">
                <KeyRound className="w-3 h-3" />
                <span>Klasik Ajan Anahtarı (.bat / .py)</span>
              </div>
              <div
                data-testid="agent-key-display"
                className="num text-xs text-[#ececee] truncate mt-1"
              >
                {maskedKey}
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="icon-btn w-8 h-8"
                aria-label={showKey ? 'Anahtarı gizle' : 'Anahtarı göster'}
                title={showKey ? 'Anahtarı gizle' : 'Anahtarı göster'}
              >
                {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={handleRotateAgentKey}
                disabled={rotatingKey}
                className="px-2.5 py-1.5 rounded-lg bg-[#1c1c20] border border-white/10 text-[11px] font-medium text-[#ececee] hover:bg-[#26262c] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className={`w-3 h-3 ${rotatingKey ? 'animate-spin' : ''}`} />
                <span>Anahtarı Yenile</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 inset px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="eyebrow">Manuel Terminal Komutu (Win / macOS / Linux)</div>
              <div className="num text-[11px] text-[#a1a1aa] truncate mt-1">
                {agentMeta?.ws_url
                  ? `python nyxvion_agent.py --url "${agentMeta.ws_url}" --key "${showKey ? agentMeta.agent_key : '••••••••'}"`
                  : 'Bağlantı bilgisi hazırlanıyor...'}
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopyCommand}
              disabled={!agentMeta?.run_command}
              className="px-3 py-1.5 rounded-lg bg-[#1c1c20] border border-white/10 text-[11px] font-medium text-[#ececee] hover:bg-[#26262c] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              {copiedCmd ? <Check className="w-3.5 h-3.5 text-[#4ade80]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCmd ? 'Kopyalandı' : 'Komutu Kopyala'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Left Column: Media + Power */}
      <div className="lg:col-span-6 space-y-4">
        <section className="panel p-4 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-[14px] inset flex items-center justify-center text-[#ececee] shrink-0">
                <Disc3 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[#ececee] truncate">
                  {nowPlaying?.available && nowPlaying?.title
                    ? nowPlaying.title
                    : 'Medya Kontrol Merkezi'}
                </div>
                <div className="text-xs text-[#6c6c78] truncate">
                  {nowPlaying?.available && nowPlaying?.artist
                    ? nowPlaying.artist
                    : 'Ses seviyesi ve medya akışı'}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => sendCommand('media.mute', {})}
              aria-label={audio.muted ? 'Sesi Aç' : 'Sessize Al'}
              aria-pressed={audio.muted}
              className={`icon-btn ${
                audio.muted ? 'bg-[#f87171]/15 border-[#f87171]/35 text-[#f87171]' : ''
              }`}
              title={audio.muted ? 'Sesi Aç' : 'Sessize Al'}
            >
              {audio.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-xs text-[#a1a1aa]">
              <label htmlFor="master-volume">Ana Ses</label>
              <span className="num text-[#ececee]">
                {audio.muted ? 'SESSİZ' : `${displayVol}%`}
              </span>
            </div>
            <input
              id="master-volume"
              type="range"
              min="0"
              max="100"
              value={displayVol}
              onChange={handleVolumeChange}
              onPointerUp={handleVolumeCommit}
              onTouchEnd={handleVolumeCommit}
              onKeyUp={handleVolumeCommit}
              style={{ '--pct': `${audio.muted ? 0 : displayVol}%` }}
              className="slider"
            />
          </div>

          <div className="flex items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => sendCommand('media.action', { action: 'prev' })}
              className="key flex-1 py-3 flex items-center justify-center"
              aria-label="Önceki parça"
              title="Önceki"
            >
              <SkipBack className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => sendCommand('media.action', { action: 'play_pause' })}
              className="btn-primary flex-[1.35] py-3 flex items-center justify-center gap-2 text-xs"
              aria-label={isPlaying ? 'Duraklat' : 'Oynat'}
              title={isPlaying ? 'Duraklat' : 'Oynat'}
            >
              {isPlaying ? (
                <>
                  <Pause className="w-4 h-4" />
                  <span>Duraklat</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>Oynat</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => sendCommand('media.action', { action: 'next' })}
              className="key flex-1 py-3 flex items-center justify-center"
              aria-label="Sonraki parça"
              title="Sonraki"
            >
              <SkipForward className="w-4 h-4" />
            </button>
          </div>
        </section>

        <section className="panel p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="eyebrow">Güç Yönetimi (Basılı Tutun)</span>
            <button
              type="button"
              onClick={() => sendCommand('power.execute', { action: 'abort', confirmed: true })}
              className="px-2.5 py-1 rounded-lg bg-[#17171a] border border-white/[0.08] text-[11px] font-medium text-[#a1a1aa] hover:text-[#ececee] cursor-pointer"
            >
              İptal Et
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <HoldPowerButton
              icon={Lock}
              label="Oturumu Kilitle"
              sublabel="Basılı tut"
              onConfirm={() => sendCommand('power.execute', { action: 'lock', confirmed: true })}
            />
            <HoldPowerButton
              icon={Moon}
              label="Uyku Modu"
              sublabel="Basılı tut"
              onConfirm={() => sendCommand('power.execute', { action: 'sleep', confirmed: true })}
            />
            <HoldPowerButton
              icon={RotateCcw}
              label="Yeniden Başlat"
              sublabel="5 sn gecikmeli"
              danger
              onConfirm={() =>
                sendCommand('power.execute', {
                  action: 'restart',
                  confirmed: true,
                  delay_seconds: 5,
                })
              }
            />
            <HoldPowerButton
              icon={Power}
              label="Bilgisayarı Kapat"
              sublabel="5 sn gecikmeli"
              danger
              onConfirm={() =>
                sendCommand('power.execute', {
                  action: 'shutdown',
                  confirmed: true,
                  delay_seconds: 5,
                })
              }
            />
          </div>
        </section>
      </div>

      {/* Right Column: Live Telemetry + Paired Devices */}
      <div className="lg:col-span-6 space-y-4">
        <section className="panel p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="eyebrow">Canlı Sistem Monitörü</span>
            {telemetry?.uptime_sec > 0 && (
              <span className="text-[11px] num text-[#6c6c78]">
                Çalışma süresi · {formatUptime(telemetry.uptime_sec)}
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2.5">
            <RadialGauge
              label="İşlemci (CPU)"
              icon={Cpu}
              value={telemetry?.cpu?.percent}
              history={telemetry?.cpu?.history}
              detail={
                telemetry?.cpu
                  ? `${telemetry.cpu.cores_logical} Çekirdek${telemetry.cpu.freq_mhz ? ` · ${telemetry.cpu.freq_mhz} MHz` : ''}`
                  : 'Veri bekleniyor...'
              }
            />
            <RadialGauge
              label="Bellek (RAM)"
              icon={HardDrive}
              value={telemetry?.memory?.percent}
              history={telemetry?.memory?.history}
              detail={
                telemetry?.memory
                  ? `${telemetry.memory.used_gb} / ${telemetry.memory.total_gb} GB`
                  : 'Veri bekleniyor...'
              }
            />
            {telemetry?.gpu && (
              <RadialGauge
                label={telemetry.gpu.name}
                icon={Cpu}
                value={telemetry.gpu.utilization_percent}
                detail={`${telemetry.gpu.vram_used_mb} / ${telemetry.gpu.vram_total_mb} MB · ${telemetry.gpu.temperature_c}°C`}
              />
            )}
            {telemetry?.battery && (
              <RadialGauge
                label="Batarya"
                icon={BatteryCharging}
                value={telemetry.battery.percent}
                detail={telemetry.battery.plugged ? 'Şarja takılı' : 'Pil modunda'}
              />
            )}
          </div>
        </section>

        <section className="panel p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="eyebrow">Eşleştirilmiş Cihazlar</span>
            <button
              type="button"
              onClick={loadDevices}
              disabled={loadingDevices}
              className="text-[11px] text-[#a1a1aa] hover:text-[#ececee] inline-flex items-center gap-1 cursor-pointer"
              aria-label="Cihaz listesini yenile"
            >
              <RefreshCw className={`w-3 h-3 ${loadingDevices ? 'animate-spin' : ''}`} />
              <span>Yenile</span>
            </button>
          </div>

          {devices.length === 0 ? (
            <div className="inset p-3.5 text-xs text-[#6c6c78]">Kayıtlı cihaz bulunamadı.</div>
          ) : (
            <div className="space-y-2">
              {devices.map((dev) => {
                const isCurrent = dev.device_id === currentDeviceId;
                return (
                  <div
                    key={dev.device_id}
                    className="inset px-3.5 py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Laptop className="w-4 h-4 text-[#a1a1aa] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[#ececee] truncate">
                          {dev.device_name}
                          {isCurrent ? ' (Bu cihaz)' : ''}
                        </div>
                        <div className="text-[11px] text-[#6c6c78] num">
                          {dev.online ? 'Çevrimiçi' : 'Çevrimdışı'} · ID {dev.device_id.slice(0, 6)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevokeDevice(dev.device_id, dev.device_name)}
                      className="px-2.5 py-1.5 rounded-lg bg-[#f87171]/10 border border-[#f87171]/25 text-[11px] text-[#fca5a5] hover:bg-[#f87171]/20 flex items-center gap-1 shrink-0 cursor-pointer"
                      aria-label={`${dev.device_name} yetkisini kaldır`}
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Kaldır</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
