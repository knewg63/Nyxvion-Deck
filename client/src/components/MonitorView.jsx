import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Eye,
  Hand,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Square,
} from 'lucide-react';

const QUALITY_PRESETS = [
  { id: 'fast', label: 'Akıcı (720p)', fps: 50, quality: 55, max_width: 1024 },
  { id: 'balanced', label: 'Dengeli (1080p)', fps: 40, quality: 65, max_width: 1280 },
  { id: 'sharp', label: 'Keskin', fps: 30, quality: 82, max_width: 1920 },
];

export function MonitorView({
  token,
  apiFetch,
  agentStatus,
  onOpenAgentSetup,
  isFullscreen,
  setIsFullscreen,
}) {
  const [monitors, setMonitors] = useState([]);
  const [selectedMonitor, setSelectedMonitor] = useState(1);
  const [presetId, setPresetId] = useState('balanced');
  const [streaming, setStreaming] = useState(true);
  const [touchMode, setTouchMode] = useState('touch');
  const [autoLandscape, setAutoLandscape] = useState(true);
  const [showControls, setShowControls] = useState(false);
  const [hasFrame, setHasFrame] = useState(false);

  const [streamStats, setStreamStats] = useState({
    fps: 0,
    width: 1280,
    height: 720,
    connected: false,
  });
  const [statusReason, setStatusReason] = useState('');
  const [touchMarker, setTouchMarker] = useState(null);

  const containerRef = useRef(null);
  const canvasRef = useRef(null);
  const wsRef = useRef(null);
  const decodingRef = useRef(false);
  const fpsCounterRef = useRef({ frames: 0, lastAt: performance.now() });
  const touchStateRef = useRef({ mode: 'idle', startX: 0, startY: 0, moved: false, startAt: 0 });
  const pointerDownRef = useRef(false);

  // Refs for initial WS handshake so live monitor/preset switches do NOT tear down the socket
  const initialConfigRef = useRef({ monitor: 1, presetId: 'balanced' });
  initialConfigRef.current = { monitor: selectedMonitor, presetId };

  const loadMonitors = useCallback(async () => {
    try {
      const data = await apiFetch('/api/screen/monitors');
      const list = data.monitors || [];
      setMonitors(list);
      if (list.length > 0) {
        setSelectedMonitor((prev) => (list.some((m) => m.index === prev) ? prev : list[0].index));
      }
    } catch {
      // Handled gracefully
    }
  }, [apiFetch]);

  useEffect(() => {
    loadMonitors();
  }, [loadMonitors]);

  useEffect(() => {
    if (!autoLandscape) return undefined;
    const mq = window.matchMedia('(orientation: landscape)');
    const syncOrientation = () => {
      const isMobileLike =
        window.matchMedia('(pointer: coarse)').matches &&
        Math.min(window.innerWidth, window.innerHeight) < 768;
      if (isMobileLike) {
        setIsFullscreen(mq.matches);
      }
    };
    syncOrientation();
    mq.addEventListener('change', syncOrientation);
    return () => mq.removeEventListener('change', syncOrientation);
  }, [autoLandscape, setIsFullscreen]);

  const toggleFullscreen = async () => {
    const next = !isFullscreen;
    setIsFullscreen(next);
    try {
      if (next && containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      } else if (!next && document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Fallback uses fixed inset-0
    }
  };

  // Persistent binary WebSocket — live config updates sent via screen.config without reconnecting
  useEffect(() => {
    if (!token || !streaming) {
      setStreamStats((prev) => ({ ...prev, connected: false, fps: 0 }));
      setHasFrame(false);
      return undefined;
    }

    const { monitor, presetId: pId } = initialConfigRef.current;
    const preset = QUALITY_PRESETS.find((p) => p.id === pId) || QUALITY_PRESETS[1];
    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${window.location.host}/ws/screen?token=${encodeURIComponent(token)}&monitor=${monitor}&fps=${preset.fps}&quality=${preset.quality}&max_width=${preset.max_width}`;
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    ws.onopen = () => {
      setStreamStats((prev) => ({ ...prev, connected: true }));
    };

    ws.onmessage = async (event) => {
      if (typeof event.data === 'string') {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'screen.meta' && msg.payload) {
            setStreamStats((prev) => ({
              ...prev,
              width: msg.payload.width || prev.width,
              height: msg.payload.height || prev.height,
            }));
          } else if (msg.type === 'screen.status' && msg.payload) {
            setStatusReason(
              msg.payload.available ? '' : msg.payload.reason || 'Yakalama duraklatıldı'
            );
          }
        } catch {
          // ignore
        }
        return;
      }

      if (decodingRef.current) return;
      decodingRef.current = true;
      try {
        setStatusReason('');
        const buffer = event.data;
        if (buffer.byteLength <= 12) return;
        const view = new DataView(buffer);
        const frameW = view.getUint16(6, false);
        const frameH = view.getUint16(8, false);
        const jpegBlob = new Blob([buffer.slice(12)], { type: 'image/jpeg' });
        const bitmap = await createImageBitmap(jpegBlob);

        const canvas = canvasRef.current;
        if (canvas) {
          if (canvas.width !== frameW || canvas.height !== frameH) {
            canvas.width = frameW;
            canvas.height = frameH;
          }
          const ctx = canvas.getContext('2d', { alpha: false });
          if (ctx) {
            ctx.drawImage(bitmap, 0, 0, frameW, frameH);
          }
        }
        bitmap.close();
        setHasFrame(true);

        fpsCounterRef.current.frames += 1;
        const now = performance.now();
        if (now - fpsCounterRef.current.lastAt >= 1000) {
          const measuredFps = Math.round(
            (fpsCounterRef.current.frames * 1000) / (now - fpsCounterRef.current.lastAt)
          );
          fpsCounterRef.current = { frames: 0, lastAt: now };
          setStreamStats((prev) => ({ ...prev, fps: measuredFps, width: frameW, height: frameH }));
        }
      } catch {
        // Ignore decode hiccup
      } finally {
        decodingRef.current = false;
      }
    };

    ws.onclose = () => {
      setStreamStats((prev) => ({ ...prev, connected: false, fps: 0 }));
    };

    return () => {
      ws.close();
      wsRef.current = null;
    };
  }, [token, streaming]);

  const sendScreenMsg = (type, payload) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
    }
  };

  const applyPresetLive = (nextPresetId) => {
    setPresetId(nextPresetId);
    const preset = QUALITY_PRESETS.find((p) => p.id === nextPresetId);
    if (preset) {
      sendScreenMsg('screen.config', {
        fps: preset.fps,
        quality: preset.quality,
        max_width: preset.max_width,
      });
    }
  };

  const switchMonitorLive = (idx) => {
    setSelectedMonitor(idx);
    sendScreenMsg('screen.config', { monitor: idx });
  };

  const mapPoint = (clientX, clientY) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (clientY - rect.top) / rect.height));
    return { x, y, px: clientX - rect.left, py: clientY - rect.top };
  };

  const showRipple = (px, py) => {
    setTouchMarker({ x: px, y: py, id: Date.now() });
    setTimeout(() => setTouchMarker(null), 340);
  };

  const handleTouchStart = (e) => {
    if (touchMode !== 'touch') return;
    if (e.touches.length === 2) {
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      const mapped = mapPoint(midX, midY);
      if (mapped) {
        showRipple(mapped.px, mapped.py);
        sendScreenMsg('screen.touch_tap', { x: mapped.x, y: mapped.y, button: 'right', count: 1 });
      }
      touchStateRef.current.mode = 'two';
      return;
    }
    if (e.touches.length === 1) {
      const t = e.touches[0];
      const mapped = mapPoint(t.clientX, t.clientY);
      if (!mapped) return;
      touchStateRef.current = {
        mode: 'one',
        startX: t.clientX,
        startY: t.clientY,
        moved: false,
        startAt: performance.now(),
      };
      showRipple(mapped.px, mapped.py);
      sendScreenMsg('screen.touch_down', { x: mapped.x, y: mapped.y, button: 'left' });
    }
  };

  const handleTouchMove = (e) => {
    if (touchMode !== 'touch' || touchStateRef.current.mode !== 'one' || e.touches.length !== 1) return;
    const t = e.touches[0];
    if (Math.hypot(t.clientX - touchStateRef.current.startX, t.clientY - touchStateRef.current.startY) > 4) {
      touchStateRef.current.moved = true;
    }
    const mapped = mapPoint(t.clientX, t.clientY);
    if (mapped) {
      sendScreenMsg('screen.touch_move', { x: mapped.x, y: mapped.y });
    }
  };

  const handleTouchEnd = () => {
    if (touchMode !== 'touch') return;
    if (touchStateRef.current.mode === 'one') {
      sendScreenMsg('screen.touch_up', { button: 'left' });
    }
    touchStateRef.current.mode = 'idle';
  };

  // Full desktop pointer click + drag support
  const handlePointerDown = (e) => {
    if (e.pointerType === 'touch' || touchMode !== 'touch') return;
    const mapped = mapPoint(e.clientX, e.clientY);
    if (!mapped) return;
    pointerDownRef.current = true;
    showRipple(mapped.px, mapped.py);
    sendScreenMsg('screen.touch_down', {
      x: mapped.x,
      y: mapped.y,
      button: e.button === 2 ? 'right' : 'left',
    });
  };

  const handlePointerMove = (e) => {
    if (e.pointerType === 'touch' || !pointerDownRef.current || touchMode !== 'touch') return;
    const mapped = mapPoint(e.clientX, e.clientY);
    if (mapped) {
      sendScreenMsg('screen.touch_move', { x: mapped.x, y: mapped.y });
    }
  };

  const handlePointerUp = (e) => {
    if (e.pointerType === 'touch' || !pointerDownRef.current) return;
    pointerDownRef.current = false;
    sendScreenMsg('screen.touch_up', { button: e.button === 2 ? 'right' : 'left' });
  };

  return (
    <div
      ref={containerRef}
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 bg-black flex flex-col justify-center items-center'
          : 'flex flex-col gap-3 lg:h-full fade-up'
      }
    >
      {!isFullscreen ? (
        <div className="panel p-3.5 space-y-3 flex-none">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="icon-btn shrink-0 cursor-default">
                <Monitor className="w-4 h-4 text-[#ececee]" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-[#ececee]">
                    {agentStatus?.connected
                      ? `Canlı PC Ekranı · ${agentStatus.hostname}`
                      : 'İkinci Monitör (Sanal Önizleme)'}
                  </span>
                  {!agentStatus?.connected && onOpenAgentSetup && (
                    <button
                      type="button"
                      onClick={onOpenAgentSetup}
                      className="text-[11px] text-[#a1a1aa] hover:text-[#ececee] underline cursor-pointer"
                    >
                      Gerçek PC Bağla
                    </button>
                  )}
                </div>
                <div className="text-[11px] num text-[#6c6c78]">
                  {streamStats.connected
                    ? `${streamStats.fps} FPS · ${streamStats.width}×${streamStats.height}`
                    : 'Duraklatıldı'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTouchMode((m) => (m === 'touch' ? 'view' : 'touch'))}
                className={`px-3 py-1.5 rounded-[11px] text-xs font-medium border flex items-center gap-1.5 transition cursor-pointer ${
                  touchMode === 'touch'
                    ? 'bg-[#ececee] text-[#09090b] border-[#ececee]'
                    : 'bg-[#17171a] text-[#a1a1aa] border-white/[0.07]'
                }`}
                title="Dokunmatik Koordinat Eşleme"
              >
                {touchMode === 'touch' ? <Hand className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>{touchMode === 'touch' ? 'Dokunmatik' : 'İzle'}</span>
              </button>

              <button
                type="button"
                onClick={() => setStreaming((s) => !s)}
                className="icon-btn"
                aria-label={streaming ? 'Yayını Durdur' : 'Yayını Başlat'}
                title={streaming ? 'Yayını Durdur' : 'Yayını Başlat'}
              >
                {streaming ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>

              <button
                type="button"
                onClick={() => setShowControls((v) => !v)}
                data-active={showControls}
                className="icon-btn"
                aria-label="Akış Ayarları"
                title="Akış Ayarları"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={toggleFullscreen}
                className="icon-btn"
                aria-label="Tam Ekran Monitör Modu"
                title="Tam Ekran"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {showControls && (
            <div className="inset p-3.5 space-y-3 fade-up">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="eyebrow">Ekran Kaynağı</span>
                    <button
                      type="button"
                      onClick={loadMonitors}
                      className="text-[11px] text-[#a1a1aa] hover:text-[#ececee] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>Yenile</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {monitors.map((m) => (
                      <button
                        key={m.index}
                        type="button"
                        onClick={() => switchMonitorLive(m.index)}
                        className={`px-3 py-1.5 rounded-xl text-xs border transition cursor-pointer ${
                          selectedMonitor === m.index
                            ? 'bg-[#ececee] text-[#09090b] border-[#ececee] font-medium'
                            : 'bg-[#17171a] text-[#a1a1aa] border-white/[0.07] hover:text-[#ececee]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="eyebrow block">Kalite / FPS</span>
                  <div className="seg">
                    {QUALITY_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        data-active={presetId === p.id}
                        onClick={() => applyPresetLive(p.id)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="divider" />

              <div className="flex items-center justify-between text-xs text-[#a1a1aa]">
                <span>Yatay Çevirmede Otomatik Tam Ekran (Mobil)</span>
                <button
                  type="button"
                  role="switch"
                  aria-label="Yatay çevirmede otomatik tam ekran"
                  aria-checked={autoLandscape}
                  data-on={autoLandscape}
                  onClick={() => setAutoLandscape((v) => !v)}
                  className="toggle"
                />
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="fixed top-3 right-3 z-50 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-[#111113]/90 backdrop-blur-xl border border-white/10 shadow-2xl">
          <span className="text-[11px] num text-[#a1a1aa] px-1.5">{streamStats.fps} FPS</span>
          <button
            type="button"
            onClick={() => setTouchMode((m) => (m === 'touch' ? 'view' : 'touch'))}
            className={`px-2.5 py-1 rounded-full text-[11px] font-medium cursor-pointer ${
              touchMode === 'touch' ? 'bg-[#ececee] text-[#09090b]' : 'bg-[#1c1c20] text-[#ececee]'
            }`}
          >
            {touchMode === 'touch' ? 'Dokunmatik' : 'İzle'}
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            aria-label="Tam Ekrandan Çık"
            className="p-1.5 rounded-full bg-[#1c1c20] text-[#ececee] hover:bg-[#27272d] cursor-pointer"
            title="Tam Ekrandan Çık"
          >
            <Minimize2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Viewport-fitted Display Canvas Stage */}
      <div
        className={`relative flex-1 min-h-[240px] flex items-center justify-center overflow-hidden select-none ${
          isFullscreen ? 'w-full h-full bg-black' : 'panel p-3'
        }`}
      >
        <div
          className="relative flex items-center justify-center max-w-full max-h-full h-full"
          style={{ aspectRatio: `${streamStats.width} / ${streamStats.height}` }}
        >
          <canvas
            ref={canvasRef}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchEnd}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            onContextMenu={(e) => e.preventDefault()}
            className={`w-full h-full rounded-[14px] bg-[#09090b] touch-none block ${
              touchMode === 'touch' ? 'cursor-crosshair' : 'cursor-default'
            }`}
          />

          {touchMarker && (
            <span
              className="ripple absolute w-6 h-6 rounded-full border-2 border-white/80 bg-white/15 pointer-events-none"
              style={{ left: touchMarker.x, top: touchMarker.y }}
            />
          )}

          {streaming && !hasFrame && !statusReason && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#09090b]/85 rounded-[14px] gap-2.5">
              <Loader2 className="w-5 h-5 text-[#a1a1aa] animate-spin" />
              <span className="text-xs text-[#a1a1aa]">Ekran akışı bağlanıyor...</span>
            </div>
          )}

          {!streaming && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/75 rounded-[14px] gap-2.5">
              <span className="text-xs text-[#a1a1aa]">Ekran yayını duraklatıldı</span>
              <button
                type="button"
                onClick={() => setStreaming(true)}
                className="btn-primary px-4 py-2 text-xs"
              >
                Yayını Başlat
              </button>
            </div>
          )}

          {streaming && statusReason && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/75 rounded-[14px] p-4 text-center">
              <span className="text-xs text-[#a1a1aa]">{statusReason}</span>
            </div>
          )}
        </div>
      </div>

      {!isFullscreen && (
        <div className="flex-none px-1 text-[11px] text-[#6c6c78] flex flex-wrap items-center justify-between gap-2">
          <span>Dokunma: Sol Tık · Sürükleme: Taşıma · 2 Parmak: Sağ Tık</span>
          <span>Canlı monitör ve kalite geçişi desteklenir</span>
        </div>
      )}
    </div>
  );
}
