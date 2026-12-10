import os from 'node:os';

export interface TelemetrySnapshot {
  timestamp: number;
  uptime_sec: number;
  cpu: {
    percent: number;
    cores_logical: number;
    freq_mhz: number | null;
    history: number[];
  };
  memory: {
    percent: number;
    used_gb: number;
    total_gb: number;
    history: number[];
  };
  gpu: null;
  battery: null;
}

interface CpuTotals {
  idle: number;
  total: number;
}

function readCpuTotals(): CpuTotals {
  const cpus = os.cpus();
  let idle = 0;
  let total = 0;
  for (const cpu of cpus) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.idle + cpu.times.irq;
  }
  return { idle, total };
}

export class SystemMonitor {
  private prevCpu: CpuTotals;
  private lastCpuPercent: number;
  private cpuHistory: number[];
  private memHistory: number[];

  constructor() {
    this.prevCpu = readCpuTotals();
    this.lastCpuPercent = 0;
    this.cpuHistory = [];
    this.memHistory = [];
  }

  collectSnapshot(): TelemetrySnapshot {
    const current = readCpuTotals();
    const idleDiff = current.idle - this.prevCpu.idle;
    const totalDiff = current.total - this.prevCpu.total;

    let cpuPercent = this.lastCpuPercent;
    if (totalDiff > 0) {
      cpuPercent = Math.max(0, Math.min(100, ((totalDiff - idleDiff) / totalDiff) * 100));
      this.prevCpu = current;
      this.lastCpuPercent = cpuPercent;
    }

    const cpus = os.cpus();
    const coresLogical = Math.max(1, cpus.length);
    const freqMhz = cpus[0]?.speed ? Math.round(cpus[0].speed) : null;

    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const memPercent = totalMem > 0 ? (usedMem / totalMem) * 100 : 0;

    const roundedCpu = Math.round(cpuPercent * 10) / 10;
    const roundedMem = Math.round(memPercent * 10) / 10;

    this.cpuHistory.push(roundedCpu);
    if (this.cpuHistory.length > 20) this.cpuHistory.shift();

    this.memHistory.push(roundedMem);
    if (this.memHistory.length > 20) this.memHistory.shift();

    return {
      timestamp: Date.now() / 1000,
      uptime_sec: Math.floor(os.uptime()),
      cpu: {
        percent: roundedCpu,
        cores_logical: coresLogical,
        freq_mhz: freqMhz,
        history: [...this.cpuHistory],
      },
      memory: {
        percent: roundedMem,
        used_gb: Math.round((usedMem / 1024 ** 3) * 100) / 100,
        total_gb: Math.round((totalMem / 1024 ** 3) * 100) / 100,
        history: [...this.memHistory],
      },
      gpu: null,
      battery: null,
    };
  }
}
