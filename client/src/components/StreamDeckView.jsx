import { useMemo, useState } from 'react';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { ICON_OPTIONS, IconGlyph } from './IconGlyph.jsx';

const TONE_PALETTE = [
  { label: 'Gümüş', value: '#E4E4E7' },
  { label: 'Kül', value: '#A1A1AA' },
  { label: 'Çelik', value: '#94A3B8' },
  { label: 'Zümrüt', value: '#6EE7B7' },
  { label: 'Kehribar', value: '#FCD34D' },
  { label: 'Mercan', value: '#FCA5A5' },
];

const ACTION_TYPES = [
  { value: 'hotkey', label: 'Klavye Kısayolu (Makro)' },
  { value: 'app', label: 'Uygulama / Oyun (.exe)' },
  { value: 'url', label: 'Web Sitesi Aç (URL)' },
  { value: 'text', label: 'Hazır Metin Yaz' },
  { value: 'sound', label: 'Ses Efekti Çal (.wav/.mp3)' },
  { value: 'obs', label: 'OBS Sahne Geçişi' },
];

const GRID_PRESETS = [
  { label: '3×4', rows: 3, cols: 4 },
  { label: '4×4', rows: 4, cols: 4 },
  { label: '4×5', rows: 4, cols: 5 },
];

function ButtonEditorModal({ slot, existing, onClose, onSave, onDelete }) {
  const [label, setLabel] = useState(existing?.label || '');
  const [icon, setIcon] = useState(existing?.icon || 'zap');
  const [color, setColor] = useState(existing?.color || '#A1A1AA');
  const [actionType, setActionType] = useState(existing?.action?.type || 'hotkey');
  const [keysText, setKeysText] = useState((existing?.action?.keys || ['ctrl', 'c']).join('+'));
  const [target, setTarget] = useState(existing?.action?.target || '');
  const [textPayload, setTextPayload] = useState(existing?.action?.text || '');
  const [obsUrl, setObsUrl] = useState(existing?.action?.obs_url || 'ws://127.0.0.1:4455');
  const [obsPassword, setObsPassword] = useState(existing?.action?.obs_password || '');
  const [sceneName, setSceneName] = useState(existing?.action?.scene_name || '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!label.trim()) {
      setErr('Buton adı boş olamaz.');
      return;
    }

    const action = { type: actionType };
    if (actionType === 'hotkey') {
      const parsed = keysText
        .split('+')
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean);
      if (parsed.length === 0) {
        setErr('En az bir tuş girin (örn: ctrl+shift+s).');
        return;
      }
      action.keys = parsed;
    } else if (actionType === 'text') {
      action.text = textPayload;
    } else if (actionType === 'obs') {
      if (!sceneName.trim()) {
        setErr('OBS sahne adı zorunludur.');
        return;
      }
      action.obs_url = obsUrl.trim() || 'ws://127.0.0.1:4455';
      action.obs_password = obsPassword;
      action.scene_name = sceneName.trim();
    } else {
      if (!target.trim()) {
        setErr('Hedef yol veya URL boş olamaz.');
        return;
      }
      action.target = target.trim();
    }

    setSaving(true);
    setErr('');
    try {
      await onSave({
        id: existing?.id,
        slot,
        label: label.trim(),
        icon,
        color,
        action,
      });
      onClose();
    } catch (error) {
      setErr(error.message || 'Kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-3">
      <div className="w-full max-w-md panel p-5 space-y-4 max-h-[90vh] overflow-y-auto fade-up">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#ececee]">
            {existing ? 'Tuş Özelleştir' : `Yeni Makro (Slot ${slot + 1})`}
          </h3>
          <button type="button" onClick={onClose} className="icon-btn">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="divider" />

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <label className="eyebrow block">Buton Adı</label>
            <input
              type="text"
              maxLength={32}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Örn: Spotify, OBS Sahne 1"
              className="field"
            />
          </div>

          <div className="space-y-1.5">
            <label className="eyebrow block">Görev Türü</label>
            <select
              value={actionType}
              onChange={(e) => setActionType(e.target.value)}
              className="field"
            >
              {ACTION_TYPES.map((t) => (
                <option key={t.value} value={t.value} className="bg-[#111113]">
                  {t.label}
                </option>
              ))}
            </select>
          </div>

          {actionType === 'hotkey' && (
            <div className="space-y-1.5">
              <label className="eyebrow block">Tuş Kombinasyonu (+ ile ayırın)</label>
              <input
                type="text"
                value={keysText}
                onChange={(e) => setKeysText(e.target.value)}
                placeholder="ctrl+shift+s"
                className="field num"
              />
            </div>
          )}

          {(actionType === 'app' || actionType === 'url' || actionType === 'sound') && (
            <div className="space-y-1.5">
              <label className="eyebrow block">
                {actionType === 'app'
                  ? 'Uygulama / .exe Yolu'
                  : actionType === 'url'
                    ? 'Web Adresi (https://...)'
                    : 'Ses Dosyası Yolu (.wav/.mp3)'}
              </label>
              <input
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder={
                  actionType === 'url'
                    ? 'https://youtube.com'
                    : actionType === 'app'
                      ? 'C:\\Windows\\notepad.exe'
                      : 'C:\\Sounds\\alert.wav'
                }
                className="field"
              />
            </div>
          )}

          {actionType === 'text' && (
            <div className="space-y-1.5">
              <label className="eyebrow block">Yazılacak Metin</label>
              <textarea
                rows={2}
                value={textPayload}
                onChange={(e) => setTextPayload(e.target.value)}
                className="field"
              />
            </div>
          )}

          {actionType === 'obs' && (
            <div className="space-y-2.5">
              <div className="space-y-1.5">
                <label className="eyebrow block">OBS Sahne Adı</label>
                <input
                  type="text"
                  value={sceneName}
                  onChange={(e) => setSceneName(e.target.value)}
                  placeholder="Main Scene"
                  className="field"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={obsUrl}
                  onChange={(e) => setObsUrl(e.target.value)}
                  placeholder="ws://127.0.0.1:4455"
                  className="field text-xs"
                />
                <input
                  type="password"
                  value={obsPassword}
                  onChange={(e) => setObsPassword(e.target.value)}
                  placeholder="Şifre (opsiyonel)"
                  className="field text-xs"
                />
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label className="eyebrow block">İkon</label>
            <div className="grid grid-cols-6 gap-1.5">
              {ICON_OPTIONS.map((item) => {
                const selected = icon === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setIcon(item.key)}
                    className={`key p-2.5 flex items-center justify-center ${
                      selected ? 'key-on' : ''
                    }`}
                    title={item.label}
                  >
                    <item.Icon className="w-4 h-4" />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label className="eyebrow block">LED Vurgu Tonu</label>
            <div className="flex gap-2.5">
              {TONE_PALETTE.map((tone) => (
                <button
                  key={tone.value}
                  type="button"
                  onClick={() => setColor(tone.value)}
                  className={`w-7 h-7 rounded-full border-2 transition cursor-pointer ${
                    color === tone.value ? 'border-white scale-110' : 'border-transparent opacity-65'
                  }`}
                  style={{ backgroundColor: tone.value }}
                  title={tone.label}
                />
              ))}
            </div>
          </div>

          {err && (
            <div className="text-xs text-[#f87171] bg-[#f87171]/10 border border-[#f87171]/25 rounded-xl px-3 py-2">
              {err}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            {existing && (
              <button
                type="button"
                onClick={async () => {
                  setSaving(true);
                  await onDelete(existing.id);
                  setSaving(false);
                  onClose();
                }}
                className="px-3.5 py-2.5 rounded-xl bg-[#f87171]/10 border border-[#f87171]/25 text-[#f87171] text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Sil
              </button>
            )}
            <button
              type="submit"
              disabled={saving}
              className="btn-primary flex-1 py-2.5 text-sm"
            >
              {saving ? 'Kaydediliyor...' : 'Kaydet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function StreamDeckView({ deckStore, sendCommand, apiFetch, showToast }) {
  const [editMode, setEditMode] = useState(false);
  const [editingSlot, setEditingSlot] = useState(null);
  const [flashedId, setFlashedId] = useState(null);
  const [creatingProfile, setCreatingProfile] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');

  const profiles = useMemo(() => Object.values(deckStore?.profiles || {}), [deckStore]);
  const activeProfile =
    deckStore?.profiles?.[deckStore?.active_profile] || profiles[0] || {
      id: 'default',
      name: 'Main Console',
      rows: 3,
      cols: 4,
      buttons: [],
    };

  const slotMap = useMemo(() => {
    const map = new Map();
    for (const btn of activeProfile.buttons || []) {
      map.set(btn.slot, btn);
    }
    return map;
  }, [activeProfile]);

  const totalSlots = activeProfile.rows * activeProfile.cols;

  const handleSlotPress = (slotIdx, btn) => {
    if (editMode) {
      setEditingSlot({ slot: slotIdx, button: btn || null });
      return;
    }
    if (!btn) return;
    setFlashedId(btn.id);
    setTimeout(() => setFlashedId((prev) => (prev === btn.id ? null : prev)), 200);
    sendCommand('deck.execute', { button_id: btn.id, profile_id: activeProfile.id });
  };

  const handleSaveButton = async (buttonPayload) => {
    await apiFetch(`/api/deck/profiles/${activeProfile.id}/buttons`, {
      method: 'PUT',
      body: JSON.stringify(buttonPayload),
    });
    showToast('Makro güncellendi');
  };

  const handleDeleteButton = async (buttonId) => {
    await apiFetch(`/api/deck/profiles/${activeProfile.id}/buttons/${buttonId}`, {
      method: 'DELETE',
    });
    showToast('Buton silindi');
  };

  const handleActivateProfile = async (profileId) => {
    await apiFetch(`/api/deck/profiles/${profileId}/activate`, { method: 'POST' });
  };

  const handleCreateProfile = async (e) => {
    e.preventDefault();
    if (!newProfileName.trim()) return;
    await apiFetch('/api/deck/profiles', {
      method: 'POST',
      body: JSON.stringify({ name: newProfileName.trim(), rows: 3, cols: 4 }),
    });
    setNewProfileName('');
    setCreatingProfile(false);
    showToast('Yeni profil oluşturuldu');
  };

  const handleGridResize = async (rows, cols) => {
    await apiFetch(`/api/deck/profiles/${activeProfile.id}`, {
      method: 'PUT',
      body: JSON.stringify({ rows, cols }),
    });
  };

  return (
    <div className="space-y-3 pb-4 fade-up">
      <div className="panel p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {profiles.map((prof) => {
              const isActive = prof.id === activeProfile.id;
              return (
                <button
                  key={prof.id}
                  type="button"
                  onClick={() => handleActivateProfile(prof.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap border transition cursor-pointer ${
                    isActive
                      ? 'bg-[#ececee] text-[#09090b] border-[#ececee]'
                      : 'bg-[#17171a] text-[#a1a1aa] border-white/[0.06] hover:text-[#ececee]'
                  }`}
                >
                  {prof.name}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setCreatingProfile((v) => !v)}
              className="icon-btn shrink-0"
              title="Yeni Profil"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setEditMode((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
              editMode
                ? 'bg-[#ececee] text-[#09090b] border-[#ececee]'
                : 'bg-[#17171a] text-[#ececee] border-white/[0.08] hover:border-white/15'
            }`}
          >
            {editMode ? <Check className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
            <span>{editMode ? 'Bitti' : 'Düzenle'}</span>
          </button>
        </div>

        {creatingProfile && (
          <form onSubmit={handleCreateProfile} className="flex gap-2 fade-up">
            <input
              type="text"
              maxLength={40}
              value={newProfileName}
              onChange={(e) => setNewProfileName(e.target.value)}
              placeholder="Profil adı (örn: Gaming, OBS)"
              className="field flex-1 py-2 text-xs"
            />
            <button type="submit" className="btn-primary px-3.5 text-xs">
              Ekle
            </button>
          </form>
        )}

        {editMode && (
          <>
            <div className="divider" />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-[#a1a1aa]">Düzenlemek için bir slota dokunun</span>
              <div className="seg">
                {GRID_PRESETS.map((preset) => {
                  const selected =
                    activeProfile.rows === preset.rows && activeProfile.cols === preset.cols;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      data-active={selected}
                      onClick={() => handleGridResize(preset.rows, preset.cols)}
                      className="num"
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>

      <div className="panel p-3.5">
        <div
          className="grid gap-2.5"
          style={{ gridTemplateColumns: `repeat(${activeProfile.cols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: totalSlots }, (_, slotIdx) => {
            const btn = slotMap.get(slotIdx);
            const isFlashed = btn && flashedId === btn.id;

            if (!btn) {
              return (
                <button
                  key={slotIdx}
                  type="button"
                  onClick={() => handleSlotPress(slotIdx, null)}
                  disabled={!editMode}
                  className={`aspect-square rounded-[16px] border flex items-center justify-center transition ${
                    editMode
                      ? 'bg-[#0c0c0e] border-dashed border-white/15 text-[#5f5f69] hover:border-white/30 hover:text-[#a1a1aa] cursor-pointer'
                      : 'inset border-white/[0.04] text-[#27272c] cursor-default'
                  }`}
                >
                  {editMode && <Plus className="w-5 h-5" />}
                </button>
              );
            }

            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => handleSlotPress(slotIdx, btn)}
                className={`key aspect-square rounded-[16px] p-2 flex flex-col items-center justify-center gap-2 ${
                  isFlashed ? 'ring-1 ring-white/50 brightness-125' : ''
                }`}
              >
                <IconGlyph
                  name={btn.icon}
                  className="w-5 h-5"
                  style={{ color: btn.color || '#ececee' }}
                />
                <span className="text-[11px] font-medium text-[#ececee] leading-tight text-center line-clamp-1">
                  {btn.label}
                </span>
                <span
                  className="w-5 h-[2px] rounded-full opacity-80"
                  style={{ backgroundColor: btn.color || '#a1a1aa' }}
                />
              </button>
            );
          })}
        </div>
      </div>

      {editingSlot && (
        <ButtonEditorModal
          slot={editingSlot.slot}
          existing={editingSlot.button}
          onClose={() => setEditingSlot(null)}
          onSave={handleSaveButton}
          onDelete={handleDeleteButton}
        />
      )}
    </div>
  );
}
