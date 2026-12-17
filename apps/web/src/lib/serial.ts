import type { ProjectSpecGraph } from '@benchpass/schemas';

export interface ImuStats {
  receivedCount: number;
  expectedTotal: number;
  droppedCount: number;
  malformedCount: number;
  dropPct: number;
  effectiveHz: number;
  bootBannerSeen: boolean;
  i2cFoundAddresses: string[];
  pass100HzUnder1PctDrop: boolean;
  latestMetrics: Record<string, number>;
}

export class ImuStreamMonitor {
  private decoder = new TextDecoder();
  private lineBuffer = '';
  private firstSeq: number | null = null;
  private lastSeq: number | null = null;
  private receivedCount = 0;
  private droppedCount = 0;
  private malformedCount = 0;
  private firstDeviceUs: number | null = null;
  private lastDeviceUs: number | null = null;
  private i2cFoundAddresses = new Set<string>();
  private bootBannerSeen = false;
  private accelSamples: Array<[number, number, number]> = [];
  private latestMetrics: Record<string, number> = {};
  public rawLines: string[] = [];

  pushText(text: string): void {
    const encoder = new TextEncoder();
    this.pushChunk(encoder.encode(text));
  }

  pushChunk(bytes: Uint8Array): void {
    this.lineBuffer += this.decoder.decode(bytes, { stream: true });
    const lines = this.lineBuffer.split(/\r?\n/);
    this.lineBuffer = lines.pop() ?? '';

    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      this.rawLines.push(line);
      if (this.rawLines.length > 500) this.rawLines.shift();

      if (line.startsWith('BENCHPASS_BOOT') || line.includes('EVT-0 DIAGNOSTIC SNAPSHOT')) {
        this.bootBannerSeen = true;
        continue;
      }

      if (line.startsWith('I2C_FOUND:')) {
        const addrs = line
          .slice('I2C_FOUND:'.length)
          .split(',')
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);
        for (const a of addrs) this.i2cFoundAddresses.add(a);
        continue;
      }

      // Support interactive diagnostic lines like "[LSM6DSO] OK @ 0x6B" or "Haptic (DRV) : OK @ 0x5A"
      const diagOkAddr = line.match(/\bOK\s*@\s*(0x[0-9a-f]{2})\b/i);
      if (diagOkAddr) {
        this.i2cFoundAddresses.add(diagOkAddr[1].toLowerCase());
        this.bootBannerSeen = true;
      }

      // Support generic KEY=VALUE telemetry (e.g. "CO2=612 TEMP=24.8 HUM=52.1")
      if (!line.startsWith('IMU,')) {
        const kvMatches = line.matchAll(/\b([A-Za-z][A-Za-z0-9_]{1,24})\s*=\s*(-?\d+(?:\.\d+)?)\b/g);
        for (const m of kvMatches) {
          const val = Number(m[2]);
          if (Number.isFinite(val)) {
            this.latestMetrics[m[1].toLowerCase()] = val;
          }
        }
        continue;
      }

      const parts = line.split(',');
      if (parts.length < 9) {
        this.malformedCount++;
        continue;
      }
      const seq = Number(parts[1]);
      const deviceUs = Number(parts[2]);
      const nums = parts.slice(3, 9).map(Number);
      if (!Number.isInteger(seq) || !Number.isFinite(deviceUs) || nums.some((v) => !Number.isFinite(v))) {
        this.malformedCount++;
        continue;
      }

      if (this.firstSeq === null) {
        this.firstSeq = seq;
        this.firstDeviceUs = deviceUs;
      } else if (this.lastSeq !== null && seq > this.lastSeq + 1) {
        this.droppedCount += seq - (this.lastSeq + 1);
      }
      this.lastSeq = seq;
      this.lastDeviceUs = deviceUs;
      this.receivedCount++;
      this.accelSamples.push([nums[0], nums[1], nums[2]]);
      if (this.accelSamples.length > 2000) this.accelSamples.shift();
    }
  }

  /**
   * Stage 3 Metric #2 (PRD §6.1): Noise floor (standard deviation of stationary accel samples in m/s^2).
   */
  getNoiseFloorStats(): { sampleCount: number; azStdDev: number; axStdDev: number; ayStdDev: number } {
    const n = this.accelSamples.length;
    if (n < 2) return { sampleCount: n, axStdDev: 0, ayStdDev: 0, azStdDev: 0 };
    const stdFor = (idx: 0 | 1 | 2) => {
      const mean = this.accelSamples.reduce((a, s) => a + s[idx], 0) / n;
      const variance = this.accelSamples.reduce((a, s) => a + (s[idx] - mean) ** 2, 0) / n;
      return Number(Math.sqrt(variance).toFixed(4));
    };
    return {
      sampleCount: n,
      axStdDev: stdFor(0),
      ayStdDev: stdFor(1),
      azStdDev: stdFor(2),
    };
  }

  getStats(): ImuStats {
    const expectedTotal =
      this.firstSeq !== null && this.lastSeq !== null ? this.lastSeq - this.firstSeq + 1 : 0;
    const dropPct = expectedTotal > 0 ? (this.droppedCount / expectedTotal) * 100 : 0;
    const elapsedS =
      this.firstDeviceUs !== null && this.lastDeviceUs !== null && this.lastDeviceUs > this.firstDeviceUs
        ? (this.lastDeviceUs - this.firstDeviceUs) / 1e6
        : 0;
    const effectiveHz = elapsedS > 0 ? this.receivedCount / elapsedS : 0;

    return {
      receivedCount: this.receivedCount,
      expectedTotal,
      droppedCount: this.droppedCount,
      malformedCount: this.malformedCount,
      dropPct: Number(dropPct.toFixed(3)),
      effectiveHz: Number(effectiveHz.toFixed(2)),
      bootBannerSeen: this.bootBannerSeen,
      i2cFoundAddresses: [...this.i2cFoundAddresses].sort(),
      pass100HzUnder1PctDrop: this.receivedCount > 0 && dropPct < 1.0 && effectiveHz >= 95.0,
      latestMetrics: { ...this.latestMetrics },
    };
  }
}

export interface I2cScanDiff {
  expected: Array<{ address: string; componentId: string }>;
  found: string[];
  missing: Array<{ address: string; componentId: string }>;
  unexpected: string[];
  matched: boolean;
}

/**
 * AC-2.3: Compare found I2C scan addresses against ProjectSpecGraph expected bus addresses.
 */
export function diffI2cScan(spec: ProjectSpecGraph, foundAddresses: string[]): I2cScanDiff {
  const expected: Array<{ address: string; componentId: string }> = [];
  for (const bus of spec.buses) {
    if (bus.type !== 'I2C') continue;
    for (const m of bus.members) {
      if (m.address) {
        expected.push({ address: m.address.trim().toLowerCase(), componentId: m.componentId });
      }
    }
  }
  const foundNorm = [...new Set(foundAddresses.map((a) => a.trim().toLowerCase()))].sort();
  const foundSet = new Set(foundNorm);
  const expectedSet = new Set(expected.map((e) => e.address));

  const missing = expected.filter((e) => !foundSet.has(e.address));
  const unexpected = foundNorm.filter((a) => !expectedSet.has(a));
  return {
    expected,
    found: foundNorm,
    missing,
    unexpected,
    matched: expected.length > 0 && missing.length === 0 && unexpected.length === 0,
  };
}

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  let hash = 0;
  for (const b of bytes) hash = (hash * 31 + b) >>> 0;
  return hash.toString(16).padStart(16, '0');
}

/**
 * Stage 3 Metric #3 (PRD §6.2): Compute LiPo runtime strictly from measured per-mode current.
 */
export function computeMeasuredBatteryHours(params: {
  batteryMah: number;
  activeMa: number;
  sleepMa: number;
  activeDutyPct: number;
  usableCapacityFactor?: number;
}): { avgCurrentMa: number; estimatedHours: number; meets8HourGate: boolean } {
  const duty = Math.min(1, Math.max(0, params.activeDutyPct / 100));
  const avgCurrentMa = params.activeMa * duty + params.sleepMa * (1 - duty);
  const usableMah = params.batteryMah * (params.usableCapacityFactor ?? 0.85);
  const estimatedHours = avgCurrentMa > 0 ? usableMah / avgCurrentMa : 0;
  return {
    avgCurrentMa: Number(avgCurrentMa.toFixed(2)),
    estimatedHours: Number(estimatedHours.toFixed(2)),
    meets8HourGate: estimatedHours >= 8.0,
  };
}
