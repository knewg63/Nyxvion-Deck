import {
  Activity,
  Camera,
  Clipboard,
  Code,
  Copy,
  Folder,
  Gamepad2,
  Globe,
  Layers,
  Monitor,
  Music,
  Play,
  Power,
  Terminal,
  Undo2,
  Video,
  Volume2,
  Zap,
} from 'lucide-react';

export const ICON_OPTIONS = [
  { key: 'zap', label: 'Makro', Icon: Zap },
  { key: 'globe', label: 'Web', Icon: Globe },
  { key: 'terminal', label: 'Terminal', Icon: Terminal },
  { key: 'code', label: 'Kod', Icon: Code },
  { key: 'gamepad', label: 'Oyun', Icon: Gamepad2 },
  { key: 'folder', label: 'Klasör', Icon: Folder },
  { key: 'monitor', label: 'Masaüstü', Icon: Monitor },
  { key: 'layers', label: 'Pencere', Icon: Layers },
  { key: 'copy', label: 'Kopyala', Icon: Copy },
  { key: 'clipboard', label: 'Yapıştır', Icon: Clipboard },
  { key: 'undo', label: 'Geri Al', Icon: Undo2 },
  { key: 'camera', label: 'Ekran G.', Icon: Camera },
  { key: 'activity', label: 'Sistem', Icon: Activity },
  { key: 'play', label: 'Oynat', Icon: Play },
  { key: 'music', label: 'Müzik', Icon: Music },
  { key: 'volume', label: 'Ses', Icon: Volume2 },
  { key: 'video', label: 'OBS / Video', Icon: Video },
  { key: 'power', label: 'Güç', Icon: Power },
];

const ICON_MAP = Object.fromEntries(ICON_OPTIONS.map((item) => [item.key, item.Icon]));

export function IconGlyph({ name, className = 'w-5 h-5', style }) {
  const Icon = ICON_MAP[name] || Zap;
  return <Icon className={className} style={style} strokeWidth={1.75} />;
}
