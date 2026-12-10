export type PowerAction = 'shutdown' | 'restart' | 'sleep' | 'lock' | 'abort';

const VALID_ACTIONS = new Set<PowerAction>(['shutdown', 'restart', 'sleep', 'lock', 'abort']);

const ACTION_LABELS: Record<PowerAction, string> = {
  lock: 'Oturum kilitlendi (simülasyon)',
  sleep: 'Uyku modu tetiklendi (simülasyon)',
  restart: 'Yeniden başlatma planlandı (simülasyon)',
  shutdown: 'Kapatma planlandı (simülasyon)',
  abort: 'Zamanlanmış güç komutu iptal edildi',
};

export class PowerPermissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PowerPermissionError';
  }
}

export class PowerManager {
  private dryRun: boolean;

  constructor(dryRun = true) {
    this.dryRun = dryRun;
  }

  execute(
    action: string,
    confirmed = false,
    delaySeconds = 5
  ): { action: PowerAction; executed: boolean; dry_run: boolean; message: string } {
    const normalized = (action || '').toLowerCase().trim() as PowerAction;
    if (!VALID_ACTIONS.has(normalized)) {
      throw new Error(`Unknown power action: ${action}`);
    }
    if (!confirmed && normalized !== 'abort') {
      throw new PowerPermissionError('Power action rejected: explicit confirmation is required.');
    }

    const delay = Math.max(0, Math.min(60, Math.trunc(Number(delaySeconds) || 0)));
    const suffix =
      (normalized === 'shutdown' || normalized === 'restart') && delay > 0 ? ` · ${delay}sn` : '';

    return {
      action: normalized,
      executed: true,
      dry_run: this.dryRun,
      message: `${ACTION_LABELS[normalized]}${suffix}`,
    };
  }
}
