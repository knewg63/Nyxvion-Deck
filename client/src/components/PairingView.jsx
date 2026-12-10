import { useState } from 'react';
import { ArrowRight, KeyRound, Laptop, ShieldCheck } from 'lucide-react';

export function PairingView({ onPair, error, loading }) {
  const [pin, setPin] = useState('');
  const [deviceName, setDeviceName] = useState('Mobile Console');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (pin.trim().length !== 6) return;
    await onPair({ pin: pin.trim(), device_name: deviceName.trim() || 'Mobile Console' });
  };

  return (
    <div className="min-h-screen bg-[#09090b] flex items-center justify-center p-5">
      <div className="w-full max-w-sm panel p-6 space-y-6 fade-up">
        <div className="space-y-3">
          <span className="chip">
            <ShieldCheck className="w-3.5 h-3.5 text-[#ececee]" />
            <span>NYXVION DECKS</span>
          </span>
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight text-[#ececee]">
              Cihaz Eşleştirme
            </h1>
            <p className="text-xs text-[#a1a1aa] leading-relaxed">
              PC terminalindeki QR kodu okutun veya ekrandaki 6 haneli tek kullanımlık PIN kodunu girin.
            </p>
          </div>
        </div>

        <div className="divider" />

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <label className="eyebrow flex items-center gap-1.5">
              <KeyRound className="w-3 h-3" />
              <span>6 Haneli PIN</span>
            </label>

            <div className="relative">
              <input
                type="text"
                inputMode="numeric"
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
                      className={`h-12 rounded-[14px] border flex items-center justify-center num text-lg font-semibold transition ${
                        char
                          ? 'bg-[#1a1a1e] border-white/25 text-[#ececee]'
                          : isNext
                            ? 'bg-[#0c0c0e] border-white/15 text-[#5f5f69] peer-focus:border-white/30'
                            : 'bg-[#0c0c0e] border-white/[0.06] text-[#5f5f69]'
                      }`}
                    >
                      {char || '·'}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="eyebrow flex items-center gap-1.5">
              <Laptop className="w-3 h-3" />
              <span>Cihaz Etiketi</span>
            </label>
            <input
              type="text"
              maxLength={40}
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              className="field"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-[#f87171]/10 border border-[#f87171]/25 px-3.5 py-2.5 text-xs text-[#f87171]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={pin.length !== 6 || loading}
            className="btn-primary w-full py-3 text-sm flex items-center justify-center gap-2"
          >
            <span>{loading ? 'Doğrulanıyor...' : 'Bağlantıyı Kur'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
