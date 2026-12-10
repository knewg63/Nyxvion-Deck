import { useCallback, useEffect, useRef, useState } from 'react';

const JWT_STORAGE_KEY = 'nyxvion_session_jwt';

export function useNyxvionSocket() {
  const [token, setToken] = useState(() => localStorage.getItem(JWT_STORAGE_KEY) || '');
  const [status, setStatus] = useState('checking'); // checking | unpaired | connecting | connected | reconnecting
  const [authError, setAuthError] = useState('');
  const [deviceInfo, setDeviceInfo] = useState(null);
  const [latencyMs, setLatencyMs] = useState(null);

  const [audio, setAudio] = useState({ volume: 64, muted: false, supported: true });
  const [nowPlaying, setNowPlaying] = useState({
    available: false,
    title: null,
    artist: null,
    playing: false,
  });
  const [telemetry, setTelemetry] = useState(null);
  const [deckStore, setDeckStore] = useState({ active_profile: 'default', profiles: {} });
  const [desktopState, setDesktopState] = useState({
    cursorX: 0.5,
    cursorY: 0.48,
    lastClickAt: 0,
    lastClickButton: 'left',
    lastEvent: 'Hazır · Sanal Masaüstü Çevrimiçi',
    mouseDown: false,
    typedBuffer: '',
    recentEvents: [],
  });
  const [agentStatus, setAgentStatus] = useState({
    connected: false,
    hostname: null,
    platform: null,
    agent_version: null,
    connected_at: null,
    monitors: [],
  });
  const [toast, setToast] = useState(null);

  const wsRef = useRef(null);
  const reconnectTimerRef = useRef(null);
  const pingIntervalRef = useRef(null);
  const pingSentAtRef = useRef(0);
  const toastTimerRef = useRef(null);

  const showToast = useCallback((message, tone = 'neutral') => {
    setToast({ message, tone, id: Date.now() });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const clearSession = useCallback(() => {
    localStorage.removeItem(JWT_STORAGE_KEY);
    setToken('');
    setDeviceInfo(null);
    setLatencyMs(null);
    setStatus('unpaired');
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
  }, []);

  const pairWithPayload = useCallback(async (payload) => {
    setAuthError('');
    setStatus('connecting');
    try {
      const res = await fetch('/api/auth/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setAuthError(data.detail || 'Eşleştirme başarısız.');
        setStatus('unpaired');
        return false;
      }
      localStorage.setItem(JWT_STORAGE_KEY, data.access_token);
      setToken(data.access_token);
      setDeviceInfo({ id: data.device_id, name: data.device_name });
      return true;
    } catch {
      setAuthError('Sunucuya bağlanılamadı.');
      setStatus('unpaired');
      return false;
    }
  }, []);

  const quickBrowserConnect = useCallback(
    async (deviceName = 'Tarayıcı Kontrolü') => {
      setAuthError('');
      setStatus('connecting');
      try {
        const infoRes = await fetch('/api/auth/pairing-info');
        if (!infoRes.ok) {
          setAuthError('Sunucu eşleştirme bilgisi alınamadı.');
          setStatus('unpaired');
          return false;
        }
        const info = await infoRes.json();
        if (!info?.pair_token) {
          setAuthError('Aktif eşleştirme anahtarı bulunamadı.');
          setStatus('unpaired');
          return false;
        }
        return await pairWithPayload({
          pair_token: info.pair_token,
          device_name: deviceName,
        });
      } catch {
        setAuthError('Sunucuya bağlanılamadı.');
        setStatus('unpaired');
        return false;
      }
    },
    [pairWithPayload]
  );

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      const params = new URLSearchParams(window.location.search);
      const pairToken = params.get('pair');
      const autoStart = params.get('autostart') === '1';

      if (pairToken) {
        window.history.replaceState({}, '', '/');
        await pairWithPayload({
          pair_token: pairToken,
          device_name: navigator.userAgent.includes('Android')
            ? 'Android Telefon'
            : navigator.userAgent.includes('iPhone')
              ? 'iPhone'
              : 'Web Konsol',
        });
        return;
      }

      if (autoStart) {
        window.history.replaceState({}, '', '/');
        try {
          const infoRes = await fetch('/api/auth/pairing-info');
          if (infoRes.ok) {
            const info = await infoRes.json();
            if (info?.pair_token) {
              await pairWithPayload({
                pair_token: info.pair_token,
                device_name: 'Web Konsol',
              });
              return;
            }
          }
        } catch {
          // Fall through to standard pairing
        }
      }

      const existing = localStorage.getItem(JWT_STORAGE_KEY);
      if (!existing) {
        if (!cancelled) setStatus('unpaired');
        return;
      }

      try {
        const res = await fetch('/api/auth/verify', {
          headers: { Authorization: `Bearer ${existing}` },
        });
        if (!res.ok) {
          localStorage.removeItem(JWT_STORAGE_KEY);
          if (!cancelled) {
            setToken('');
            setStatus('unpaired');
          }
          return;
        }
        const info = await res.json();
        if (!cancelled) {
          setDeviceInfo({ id: info.device_id, name: info.device_name });
        }
      } catch {
        // Avoid getting stuck in 'checking' state when network drops
        if (!cancelled) {
          setStatus('reconnecting');
        }
      }
    }
    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [pairWithPayload]);

  useEffect(() => {
    if (!token) return undefined;

    let stopped = false;

    function connect() {
      if (stopped) return;
      setStatus((prev) => (prev === 'connected' ? 'connected' : 'connecting'));
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const ws = new WebSocket(`${proto}://${window.location.host}/ws?token=${encodeURIComponent(token)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (stopped) return;
        setStatus('connected');
        setAuthError('');
        // Immediate ping for instant latency readout
        pingSentAtRef.current = performance.now();
        ws.send(JSON.stringify({ type: 'ping' }));

        pingIntervalRef.current = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            pingSentAtRef.current = performance.now();
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 4000);
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          switch (msg.type) {
            case 'welcome':
              setDeviceInfo({ id: msg.payload.device_id, name: msg.payload.device_name });
              if (msg.payload.audio) setAudio(msg.payload.audio);
              if (msg.payload.now_playing) setNowPlaying(msg.payload.now_playing);
              if (msg.payload.telemetry) setTelemetry(msg.payload.telemetry);
              if (msg.payload.deck) setDeckStore(msg.payload.deck);
              if (msg.payload.desktop) setDesktopState(msg.payload.desktop);
              if (msg.payload.agent) setAgentStatus(msg.payload.agent);
              break;
            case 'agent.status':
              if (msg.payload) setAgentStatus(msg.payload);
              break;
            case 'pong':
              if (pingSentAtRef.current > 0) {
                setLatencyMs(Math.max(1, Math.round(performance.now() - pingSentAtRef.current)));
              }
              break;
            case 'system.telemetry':
              setTelemetry(msg.payload);
              break;
            case 'desktop.state':
              setDesktopState(msg.payload);
              break;
            case 'media.state':
              setAudio((prev) => ({ ...prev, ...msg.payload }));
              if (msg.payload.now_playing) setNowPlaying(msg.payload.now_playing);
              break;
            case 'deck.profiles':
              setDeckStore(msg.payload);
              break;
            case 'deck.ack':
              if (msg.payload?.label) {
                showToast(`${msg.payload.label} çalıştırıldı`, 'neutral');
              }
              break;
            case 'power.result':
              showToast(msg.payload?.message || 'Güç komutu uygulandı', 'neutral');
              break;
            case 'error':
              showToast(msg.payload?.message || 'İşlem hatası', 'danger');
              break;
            default:
              break;
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = (ev) => {
        if (pingIntervalRef.current) {
          clearInterval(pingIntervalRef.current);
          pingIntervalRef.current = null;
        }
        if (stopped) return;

        if (ev.code === 4001) {
          localStorage.removeItem(JWT_STORAGE_KEY);
          setToken('');
          setAuthError('Oturum süresi doldu veya iptal edildi. Tekrar eşleştirin.');
          setStatus('unpaired');
          return;
        }
        setStatus('reconnecting');
        reconnectTimerRef.current = setTimeout(connect, 1800);
      };
    }

    connect();

    return () => {
      stopped = true;
      if (pingIntervalRef.current) clearInterval(pingIntervalRef.current);
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [token, showToast]);

  const sendCommand = useCallback((type, payload = {}) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type, payload }));
      return true;
    }
    return false;
  }, []);

  const apiFetch = useCallback(
    async (url, options = {}) => {
      const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
        Authorization: `Bearer ${token}`,
      };
      const res = await fetch(url, { ...options, headers });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401) clearSession();
        throw new Error(data.detail || `HTTP ${res.status}`);
      }
      return data;
    },
    [token, clearSession]
  );

  const pingNow = useCallback(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      pingSentAtRef.current = performance.now();
      ws.send(JSON.stringify({ type: 'ping' }));
      return true;
    }
    return false;
  }, []);

  const downloadProtectedFile = useCallback(
    async (url, filename) => {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        if (res.status === 401) clearSession();
        throw new Error(`İndirme başarısız (HTTP ${res.status})`);
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    },
    [token, clearSession]
  );

  return {
    token,
    status,
    authError,
    deviceInfo,
    latencyMs,
    audio,
    nowPlaying,
    telemetry,
    deckStore,
    desktopState,
    agentStatus,
    toast,
    showToast,
    pairWithPayload,
    quickBrowserConnect,
    clearSession,
    sendCommand,
    pingNow,
    apiFetch,
    downloadProtectedFile,
  };
}
