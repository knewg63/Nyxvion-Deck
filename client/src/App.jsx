import { useState } from 'react';
import { Grid, LogOut, Monitor, MousePointer, Sliders, Wifi, WifiOff } from 'lucide-react';
import { useNyxvionSocket } from './hooks/useNyxvionSocket.js';
import { PairingView } from './components/PairingView.jsx';
import { TouchpadView } from './components/TouchpadView.jsx';
import { StreamDeckView } from './components/StreamDeckView.jsx';
import { MonitorView } from './components/MonitorView.jsx';
import { MediaSystemView } from './components/MediaSystemView.jsx';

const TABS = [
  { id: 'touchpad', label: 'Touchpad', Icon: MousePointer },
  { id: 'deck', label: 'Deck', Icon: Grid },
  { id: 'monitor', label: 'Ekran', Icon: Monitor },
  { id: 'system', label: 'Sistem', Icon: Sliders },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('touchpad');
  const [monitorFullscreen, setMonitorFullscreen] = useState(false);

  const {
    token,
    status,
    authError,
    deviceInfo,
    latencyMs,
    audio,
    nowPlaying,
    telemetry,
    deckStore,
    toast,
    showToast,
    pairWithPayload,
    clearSession,
    sendCommand,
    apiFetch,
  } = useNyxvionSocket();

  if (status === 'checking') {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center eyebrow">
        Nyxvion Başlatılıyor...
      </div>
    );
  }

  if (status === 'unpaired') {
    return <PairingView onPair={pairWithPayload} error={authError} loading={false} />;
  }

  const isConnected = status === 'connected';
  const hideChrome = activeTab === 'monitor' && monitorFullscreen;

  return (
    <div className="min-h-screen bg-[#09090b] text-[#ececee] flex flex-col max-w-xl mx-auto">
      {/* Top Status Bar */}
      {!hideChrome && (
        <header className="sticky top-0 z-30 bg-[#09090b]/85 backdrop-blur-xl border-b border-white/[0.06] px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                isConnected
                  ? 'bg-[#4ade80] shadow-[0_0_8px_rgba(74,222,128,0.55)]'
                  : 'bg-[#fbbf24] animate-pulse'
              }`}
            />
            <div className="min-w-0">
              <div className="text-[13.5px] font-semibold tracking-tight text-[#ececee] truncate">
                Nyxvion Decks
              </div>
              <div className="text-[11px] text-[#5f5f69] flex items-center gap-1.5 num truncate">
                <span>{deviceInfo?.name || 'Bağlı'}</span>
                {latencyMs !== null && <span className="text-[#a1a1aa]">· {latencyMs}ms</span>}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {telemetry && (
              <div className="hidden sm:flex chip num">
                <span>CPU {telemetry.cpu?.percent?.toFixed(0)}%</span>
                <span className="text-[#5f5f69]">/</span>
                <span>RAM {telemetry.memory?.percent?.toFixed(0)}%</span>
              </div>
            )}
            <div
              className="icon-btn"
              title={isConnected ? 'Bağlı' : 'Yeniden bağlanıyor'}
            >
              {isConnected ? (
                <Wifi className="w-3.5 h-3.5 text-[#ececee]" />
              ) : (
                <WifiOff className="w-3.5 h-3.5 text-[#fbbf24]" />
              )}
            </div>
            <button
              type="button"
              onClick={clearSession}
              className="icon-btn"
              title="Oturumu Kapat"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>
      )}

      {/* Floating Toast */}
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#17171a]/95 backdrop-blur-md border border-white/10 text-xs font-medium text-[#ececee] shadow-2xl fade-up">
          {toast.message}
        </div>
      )}

      {/* Active View */}
      <main className={hideChrome ? 'flex-1' : 'flex-1 px-3.5 pt-3.5 pb-24 overflow-y-auto'}>
        {activeTab === 'touchpad' && <TouchpadView sendCommand={sendCommand} />}
        {activeTab === 'deck' && (
          <StreamDeckView
            deckStore={deckStore}
            sendCommand={sendCommand}
            apiFetch={apiFetch}
            showToast={showToast}
          />
        )}
        {activeTab === 'monitor' && (
          <MonitorView
            token={token}
            apiFetch={apiFetch}
            isFullscreen={monitorFullscreen}
            setIsFullscreen={setMonitorFullscreen}
          />
        )}
        {activeTab === 'system' && (
          <MediaSystemView
            audio={audio}
            nowPlaying={nowPlaying}
            telemetry={telemetry}
            sendCommand={sendCommand}
          />
        )}
      </main>

      {/* Bottom Pill Navigation */}
      {!hideChrome && (
        <nav className="fixed bottom-3 inset-x-3 z-30 pointer-events-none">
          <div className="max-w-md mx-auto pointer-events-auto rounded-[20px] bg-[#111113]/92 backdrop-blur-xl border border-white/[0.08] p-1.5 grid grid-cols-4 gap-1 shadow-[0_14px_36px_rgba(0,0,0,0.85)]">
            {TABS.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (id !== 'monitor') setMonitorFullscreen(false);
                    setActiveTab(id);
                  }}
                  className={`py-2 rounded-[14px] flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                    active
                      ? 'bg-[#1c1c20] text-[#ececee] border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                      : 'border border-transparent text-[#5f5f69] hover:text-[#a1a1aa]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-[11px] font-medium">{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}
