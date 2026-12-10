export interface AudioState {
  volume: number;
  muted: boolean;
  supported: boolean;
}

export interface NowPlayingState {
  available: boolean;
  title: string | null;
  artist: string | null;
  playing: boolean;
}

const TRACKS = [
  { title: 'Obsidian Signal', artist: 'Nyxvion Studio Monitor' },
  { title: 'Low-Latency Pulse', artist: 'Graphite Acoustics' },
  { title: 'Nocturne Telemetry', artist: 'LAN Deck Sessions' },
];

export class MediaController {
  private volume: number;
  private muted: boolean;
  private trackIndex: number;
  private playing: boolean;

  constructor(initialVolume = 64) {
    this.volume = Math.max(0, Math.min(100, initialVolume));
    this.muted = false;
    this.trackIndex = 0;
    this.playing = true;
  }

  getAudioState(): AudioState {
    return {
      volume: this.volume,
      muted: this.muted,
      supported: true,
    };
  }

  getNowPlaying(): NowPlayingState {
    const track = TRACKS[this.trackIndex];
    return {
      available: true,
      title: track.title,
      artist: this.playing ? track.artist : `${track.artist} · Duraklatıldı`,
      playing: this.playing,
    };
  }

  setVolume(level: number): AudioState {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(level) || 0)));
    this.volume = clamped;
    if (clamped > 0 && this.muted) {
      this.muted = false;
    }
    return this.getAudioState();
  }

  stepVolume(delta: number): AudioState {
    return this.setVolume(this.volume + Math.round(Number(delta) || 0));
  }

  setMute(muted?: boolean | null): AudioState {
    if (muted === null || muted === undefined) {
      this.muted = !this.muted;
    } else {
      this.muted = Boolean(muted);
    }
    return this.getAudioState();
  }

  mediaAction(action: string): { action: string; ok: boolean; now_playing: NowPlayingState } {
    const normalized = (action || '').toLowerCase().trim();
    if (normalized === 'play_pause') {
      this.playing = !this.playing;
    } else if (normalized === 'next') {
      this.trackIndex = (this.trackIndex + 1) % TRACKS.length;
      this.playing = true;
    } else if (normalized === 'prev') {
      this.trackIndex = (this.trackIndex - 1 + TRACKS.length) % TRACKS.length;
      this.playing = true;
    } else if (normalized === 'stop') {
      this.playing = false;
    }
    return {
      action: normalized,
      ok: true,
      now_playing: this.getNowPlaying(),
    };
  }
}
