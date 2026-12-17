import type { ProjectSpecGraph, Rail } from '@benchpass/schemas';

export interface CircuitJsLoadMessage {
  type: 'BENCHPASS_CIRCUITJS_LOAD';
  railId: string;
  nominalV: number;
  idleCurrentA: number;
  peakCurrentA: number;
  circuitText: string;
}

/**
 * Generates a Falstad / circuitjs1 circuit netlist string for a power rail
 * so the isolated GPL iframe can visualize live current flow and RC droop.
 */
export function buildFalstadRailCircuitText(rail: Rail): string {
  const idleA = Math.max(0.005, rail.loads.reduce((a, b) => a + b.typicalA, 0));
  const peakA = Math.max(idleA, rail.loads.reduce((a, b) => a + b.peakA, 0));
  const rLoadOhm = Math.max(5, Math.round(rail.nominalV / idleA));
  const rPulseOhm = Math.max(3, Math.round(rail.nominalV / Math.max(0.01, peakA)));

  // Standard Falstad / circuitjs1 text format ($ header + components)
  return [
    '$ 1 0.000005 10.20027730826997 50 5 50 5e-11',
    `v 112 240 112 112 0 0 40 ${rail.nominalV.toFixed(2)} 0 0 0.5`,
    'r 112 112 240 112 0 0.1',
    'c 240 112 240 240 0 0.00001 0 0.001',
    'c 304 112 304 240 0 1e-7 0 0.001',
    `r 368 112 368 240 0 ${rLoadOhm}`,
    `r 432 160 432 240 0 ${rPulseOhm}`,
    's 368 112 432 112 0 1 false',
    'w 240 112 304 112 0',
    'w 304 112 368 112 0',
    'w 432 112 432 160 0',
    'w 112 240 240 240 0',
    'w 240 240 304 240 0',
    'w 304 240 368 240 0',
    'w 368 240 432 240 0',
    'g 112 240 112 272 0 0',
    'o 2 64 0 4099 5 0.1 0 2 2 3',
  ].join('\n');
}

export function buildCircuitJsPayloadForSpec(spec: ProjectSpecGraph): CircuitJsLoadMessage | null {
  const rail = spec.rails[0];
  if (!rail) return null;
  const idleCurrentA = rail.loads.reduce((a, b) => a + b.typicalA, 0);
  const peakCurrentA = rail.loads.reduce((a, b) => a + b.peakA, 0);
  return {
    type: 'BENCHPASS_CIRCUITJS_LOAD',
    railId: rail.id,
    nominalV: rail.nominalV,
    idleCurrentA,
    peakCurrentA,
    circuitText: buildFalstadRailCircuitText(rail),
  };
}
