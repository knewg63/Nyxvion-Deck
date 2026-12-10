import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Grid,
  LogOut,
  Monitor,
  MousePointer,
  Sliders,
  Terminal,
} from 'lucide-react';
import { useNyxvionSocket } from './hooks/useNyxvionSocket.js';
import { LandingView } from './components/LandingView.jsx';
import { PairingView } from './components/PairingView.jsx';
import { TouchpadView } from './components/TouchpadView.jsx';
import { StreamDeckView } from './components/StreamDeckView.jsx';
import { MonitorView } from './components/MonitorView.jsx';
import { MediaSystemView } from './components/MediaSystemView.jsx';
import { BrowserControlView } from './components/BrowserControlView.jsx';

const TABS = [
  { id: 'touchpad', label: 'Dokunmatik', mobileLabel: 'Yüzey', Icon: MousePointer },
  { id: 'deck', label: 'Makro', mobileLabel: 'Makro', Icon: Grid },
  { id: 'monitor', label: 'Ekran', mobileLabel: 'Ekran', Icon: Monitor },
  { id: 'system', label: 'Sistem', mobileLabel: 'Sistem', Icon: Sliders },
  { id: 'browser', label: 'Tarayıcı', mobileLabel: 'Tarayıcı', Icon: Terminal },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('touchpad');
  const [unpairedView, setUnpairedView] = useState('landing'); // landing | pairing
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
  } = useNyxvionSocket();

  const handleQuickBrowserTest = async () => {
    setActiveTab('browser');
    const ok = await quickBrowserConnect('Tarayıcı Kontrolü');
    if (ok) {
      showToast('Tarayıcı kontrol oturumu başlatıldı', 'neutral');
    }
  };

  const handleOpenAgentSetupFromSite = async () => {
    setActiveTab('system');
    const ok = await quickBrowserConnect('Masaüstü Kurulum');
    if (ok) {
      showToast('PC Ajanı kurulum ekranı açıldı', 'neutral');
    }
  };

  if (status === 'checking') {
    return (
      <div className="h-dvh bg-[#09090b] flex items-center justify-center eyebrow">
        Nyxvion Başlatılıyor...
      </div>
    );
  }

  if (status === 'unpaired' || !token) {
    const isConnecting = status === 'connecting';
    if (unpairedView === 'landing') {
      return (
        <LandingView
          onQuickBrowserTest={handleQuickBrowserTest}
          onOpenAgentSetup={handleOpenAgentSetupFromSite}
          onOpenPairing={() => setUnpairedView('pairing')}
          connecting={isConnecting}
        />
      );
    }
    return (
      <PairingView
        onPair={pairWithPayload}
        onQuickBrowserTest={handleQuickBrowserTest}
        onBackToSite={() => setUnpairedView('landing')}
        error={authError}
        loading={isConnecting}
      />
    );
  }

  const isConnected = status === 'connected';
  const hideChrome = activeTab === 'monitor' && monitorFullscreen;

  const selectTab = (id) => {
    if (id !== 'monitor') setMonitorFullscreen(false);
    setActiveTab(id);
  };

  const handleLogout = () => {
    clearSession();
    setUnpairedView('landing');
  };

  return (
    <div className="h-dvh overflow-hidden bg-[#09090b] text-[#ececee] flex flex-col">
      {/* Top Bar: 3-zone desktop navigation + compact mobile bar */}
      {!hideChrome && (
        <header className="flex-none z-30 bg-[#09090b]/95 backdrop-blur-xl border-b border-white/[0.07] pt-[env(safe-area-inset-top)]">
          <div className="max-w-6xl mx-auto px-4 md:px-6 h-14 flex items-center justify-between gap-4 md:gap-8">
            {/* Zone 1: Brand + live connection status */}
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/logo.png"
                alt=""
                aria-hidden="true"
                className="w-5 h-5 object-contain shrink-0"
              />
              <span className="text-[15px] font-semibold tracking-tight text-[#ececee] whitespace-nowrap">
                Nyxvion Decks
              </span>
              <span
                aria-hidden="true"
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isConnected
                    ? 'bg-[#4ade80] shadow-[0_0_8px_rgba(74,222,128,0.5)]'
                    : 'bg-[#fbbf24] animate-pulse'
                }`}
              />
              <span className="hidden lg:inline text-xs text-[#6c6c78] num whitespace-nowrap">
                {agentStatus?.connected
                  ? `PC: ${agentStatus.hostname}`
                  : deviceInfo?.name || 'Bağlı'}
                {latencyMs !== null ? ` · ${latencyMs} ms` : ''}
              </span>
            </div>

            {/* Zone 2: Desktop Tab Navigation */}
            <nav
              aria-label="Ana sekmeler"
              className="hidden md:flex items-center gap-1 p-1 rounded-xl bg-[#111113] border border-white/[0.07]"
            >
              {TABS.map(({ id, label, Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => selectTab(id)}
                    className={`px-3 py-1.5 rounded-[9px] text-xs font-medium flex items-center gap-1.5 transition whitespace-nowrap shrink-0 cursor-pointer ${
                      active
                        ? 'bg-[#ececee] text-[#09090b]'
                        : 'text-[#a1a1aa] hover:text-[#ececee] hover:bg-white/[0.04]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: Telemetry summary (desktop only) + Logout */}
            <div className="flex items-center gap-3 shrink-0">
              {telemetry && (
                <div className="hidden sm:flex items-center gap-2 text-xs text-[#a1a1aa] num whitespace-nowrap">
                  <span>CPU {telemetry.cpu?.percent?.toFixed(0)}%</span>
                  <span className="text-[#6c6c78]" aria-hidden="true">
                    /
                  </span>
                  <span>RAM {telemetry.memory?.percent?.toFixed(0)}%</span>
                </div>
              )}
              <button
                type="button"
                onClick={handleLogout}
                className="icon-btn"
                aria-label="Oturumu Kapat"
                title="Oturumu Kapat ve Siteye Dön"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Main Scrollable Workspace — never overlapped by navigation */}
      <main
        className={
          hideChrome
            ? 'flex-1 min-h-0 overflow-hidden'
            : 'flex-1 min-h-0 overflow-y-auto px-3.5 md:px-6 py-4 md:py-5'
        }
      >
        <div className={hideChrome ? 'h-full' : 'max-w-6xl mx-auto h-full'}>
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
              agentStatus={agentStatus}
              onOpenAgentSetup={() => selectTab('system')}
              isFullscreen={monitorFullscreen}
              setIsFullscreen={setMonitorFullscreen}
            />
          )}
          {activeTab === 'system' && (
            <MediaSystemView
              audio={audio}
              nowPlaying={nowPlaying}
              telemetry={telemetry}
              agentStatus={agentStatus}
              sendCommand={sendCommand}
              apiFetch={apiFetch}
              downloadProtectedFile={downloadProtectedFile}
              showToast={showToast}
            />
          )}
          {activeTab === 'browser' && (
            <BrowserControlView
              desktopState={desktopState}
              audio={audio}
              nowPlaying={nowPlaying}
              latencyMs={latencyMs}
              deckStore={deckStore}
              agentStatus={agentStatus}
              onOpenAgentSetup={() => selectTab('system')}
              sendCommand={sendCommand}
              pingNow={pingNow}
              showToast={showToast}
            />
          )}
        </div>
      </main>

      {/* Docked Mobile Bottom Navigation (flex-none: zero content overlap!) */}
      {!hideChrome && (
        <nav
          aria-label="Mobil sekmeler"
          className="md:hidden flex-none z-30 bg-[#111113]/95 backdrop-blur-xl border-t border-white/[0.08] px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
        >
          <div className="grid grid-cols-5 gap-1">
            {TABS.map(({ id, label, mobileLabel, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-label={label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => selectTab(id)}
                  className={`min-h-[46px] py-1.5 rounded-xl flex flex-col items-center justify-center gap-1 transition cursor-pointer ${
                    active
                      ? 'bg-[#1c1c20] text-[#ececee] border border-white/[0.09]'
                      : 'border border-transparent text-[#6c6c78] hover:text-[#a1a1aa]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span className="text-[10.5px] font-medium leading-none whitespace-nowrap">
                    {mobileLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Non-overlapping Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed z-50 left-1/2 -translate-x-1/2 bottom-20 md:bottom-5 md:right-6 md:left-auto md:translate-x-0 px-3.5 py-2.5 rounded-xl backdrop-blur-md border text-xs font-medium shadow-2xl flex items-center gap-2 fade-up ${
            toast.tone === 'danger'
              ? 'bg-[#2a1215]/95 border-[#f87171]/35 text-[#fca5a5]'
              : 'bg-[#17171a]/95 border-white/12 text-[#ececee]'
          }`}
        >
          {toast.tone === 'danger' ? (
            <AlertCircle className="w-3.5 h-3.5 text-[#f87171] shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}

