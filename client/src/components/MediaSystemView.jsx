import { useRef, useState } from 'react';
import {
  BatteryCharging,
  Cpu,
  Disc3,
  HardDrive,
  Lock,
  Moon,
  Pause,
  Play,
  Power,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';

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
    stopHold();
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

  return (
    <button
      type="button"
      onPointerDown={startHold}
      onPointerUp={stopHold}
      onPointerLeave={stopHold}
      onPointerCancel={stopHold}
      className={`relative overflow-hidden rounded-[16px] border p-3.5 text-left transition select-none touch-none cursor-pointer ${
        danger
          ? 'bg-[#140d0e] border-[#f87171]/20 hover:border-[#f87171]/40 text-[#ececee]'
          : 'key'
      }`}
    >
      <div
        className={`absolute inset-y-0 left-0 pointer-events-none ${
          danger ? 'bg-[#f87171]/20' : 'bg-white/15'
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
          <div className="text-xs font-semibold text-[#ececee] truncate">{label}</div>
          <div className="text-[11px] text-[#5f5f69]">{sublabel}</div>
        </div>
      </div>
    </button>
  );
}

function RadialGauge({ label, value, detail, icon: Icon }) {
  const pct = Math.max(0, Math.min(100, Number(value || 0)));
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (pct / 100) * circumference;

  return (
    <div className="inset p-3 flex items-center gap-3">
      <div className="relative w-14 h-14 shrink-0 flex items-center justify-center">
        <svg className="w-14 h-14 -rotate-90" viewBox="0 0 56 56">
          <circle
            cx="28"
            cy="28"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.06)"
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
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-[#ececee] truncate">
          <Icon className="w-3.5 h-3.5 text-[#a1a1aa] shrink-0" />
          <span className="truncate">{label}</span>
        </div>
        <div className="text-[11px] text-[#5f5f69] num leading-snug line-clamp-2">
          {detail}
        </div>
      </div>
    </div>
  );
}

export function MediaSystemView({ audio, nowPlaying, telemetry, sendCommand }) {
  const [localVol, setLocalVol] = useState(null);
  const displayVol = localVol !== null ? localVol : audio.volume ?? 50;

  const handleVolumeChange = (e) => {
    const val = Number(e.target.value);
    setLocalVol(val);
    sendCommand('media.volume', { level: val });
  };

  const handleVolumeCommit = () => {
    setLocalVol(null);
  };

  return (
    <div className="space-y-3 pb-4 fade-up">
      <div className="panel p-4 space-y-4">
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
              <div className="text-xs text-[#5f5f69] truncate">
                {nowPlaying?.available && nowPlaying?.artist
                  ? nowPlaying.artist
                  : 'Ses seviyesi ve medya akışı'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => sendCommand('media.mute', {})}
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
            <span>Ana Ses</span>
            <span className="num text-[#ececee]">
              {audio.muted ? 'MUTE' : `${displayVol}%`}
            </span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            value={displayVol}
            onChange={handleVolumeChange}
            onPointerUp={handleVolumeCommit}
            onTouchEnd={handleVolumeCommit}
            style={{ '--pct': `${audio.muted ? 0 : displayVol}%` }}
            className="slider"
          />
        </div>

        <div className="flex items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => sendCommand('media.action', { action: 'prev' })}
            className="key flex-1 py-3 flex items-center justify-center"
            title="Önceki"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => sendCommand('media.action', { action: 'play_pause' })}
            className="btn-primary flex-[1.35] py-3 flex items-center justify-center gap-1.5"
            title="Oynat / Duraklat"
          >
            <Play className="w-4 h-4 fill-current" />
            <Pause className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => sendCommand('media.action', { action: 'next' })}
            className="key flex-1 py-3 flex items-center justify-center"
            title="Sonraki"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="panel p-4 space-y-3">
        <div className="eyebrow">Canlı Sistem Monitörü</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <RadialGauge
            label="CPU"
            icon={Cpu}
            value={telemetry?.cpu?.percent}
            detail={
              telemetry?.cpu
                ? `${telemetry.cpu.cores_logical} Çekirdek${telemetry.cpu.freq_mhz ? ` · ${telemetry.cpu.freq_mhz} MHz` : ''}`
                : 'Veri bekleniyor...'
            }
          />
          <RadialGauge
            label="RAM"
            icon={HardDrive}
            value={telemetry?.memory?.percent}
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
      </div>

      <div className="panel p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="eyebrow">Güç Yönetimi (Basılı Tutun)</span>
          <button
            type="button"
            onClick={() => sendCommand('power.execute', { action: 'abort', confirmed: true })}
            className="chip hover:text-[#ececee] cursor-pointer"
          >
            İptal Et
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <HoldPowerButton
            icon={Lock}
            label="Kilitle"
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
            sublabel="5sn gecikmeli"
            danger
            onConfirm={() => sendCommand('power.execute', { action: 'restart', confirmed: true, delay_seconds: 5 })}
          />
          <HoldPowerButton
            icon={Power}
            label="Bilgisayarı Kapat"
            sublabel="5sn gecikmeli"
            danger
            onConfirm={() => sendCommand('power.execute', { action: 'shutdown', confirmed: true, delay_seconds: 5 })}
          />
        </div>
      </div>
    </div>
  );
}
