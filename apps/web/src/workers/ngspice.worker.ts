import { Simulation } from 'eecircuit-engine';
import { buildRailNetlist, type RailSimRequest } from '../lib/spice-netlist.js';

export type { RailSimRequest };

export interface RailSimResponse {
  ok: boolean;
  railId: string;
  timeMs: number[];
  voltageV: number[];
  minV: number;
  maxV: number;
  droopMv: number;
  elapsedMs: number;
  error?: string;
}

let simInstance: Simulation | null = null;

async function getSim(): Promise<Simulation> {
  if (!simInstance) {
    simInstance = new Simulation();
    await simInstance.start();
  }
  return simInstance;
}

self.onmessage = async (ev: MessageEvent<RailSimRequest>) => {
  const t0 = performance.now();
  const req = ev.data;
  try {
    const sim = await getSim();
    const netlist = buildRailNetlist(req);
    sim.setNetList(netlist);
    const res = await sim.runSim();
    const errors = sim.getError();
    if (errors.length > 0) {
      throw new Error(errors.join('; '));
    }

    const timeData = res.data.find((d) => d.name === 'time')?.values ?? [];
    const voltData = res.data.find((d) => d.name.toLowerCase() === 'v(vrail)')?.values ?? [];
    const steadyStart = Math.floor(voltData.length * 0.15);
    const steady = voltData.slice(steadyStart) as number[];
    const minV = steady.length ? Math.min(...steady) : 0;
    const maxV = steady.length ? Math.max(...steady) : 0;

    // Downsample to <= 120 points for crisp SVG charting
    const step = Math.max(1, Math.floor(timeData.length / 120));
    const timeMs: number[] = [];
    const voltageV: number[] = [];
    for (let i = 0; i < timeData.length; i += step) {
      timeMs.push(Number(((timeData[i] as number) * 1000).toFixed(3)));
      voltageV.push(Number((voltData[i] as number).toFixed(4)));
    }

    const payload: RailSimResponse = {
      ok: true,
      railId: req.railId,
      timeMs,
      voltageV,
      minV: Number(minV.toFixed(4)),
      maxV: Number(maxV.toFixed(4)),
      droopMv: Number(((maxV - minV) * 1000).toFixed(2)),
      elapsedMs: Math.round(performance.now() - t0),
    };
    self.postMessage(payload);
  } catch (err) {
    const payload: RailSimResponse = {
      ok: false,
      railId: req.railId,
      timeMs: [],
      voltageV: [],
      minV: 0,
      maxV: 0,
      droopMv: 0,
      elapsedMs: Math.round(performance.now() - t0),
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(payload);
  }
};
