import type { ProjectSpecGraph, Rail } from '@benchpass/schemas';

export interface RailSimRequest {
  railId: string;
  nominalV: number;
  idleCurrentA: number;
  peakCurrentA: number;
  regulatorType?: 'ldo' | 'buck' | 'direct_battery';
  bulkCapUf?: number;
  decouplingCount?: number;
}

export function inferRegulatorTypeForRail(
  spec: ProjectSpecGraph,
  rail: Rail,
): 'ldo' | 'buck' | 'direct_battery' {
  const src = spec.components.find((c) => c.id === rail.sourceComponentId);
  if (!src) return 'ldo';
  if (src.role === 'lipo_battery') return 'direct_battery';
  if (/buck|mp1584|lm2596|tps62/i.test(src.mpn)) return 'buck';
  return 'ldo';
}

/**
 * Generates a dynamic ngspice transient netlist for any ProjectSpecGraph rail.
 */
export function buildRailNetlist(req: RailSimRequest): string {
  const {
    railId,
    nominalV,
    idleCurrentA,
    peakCurrentA,
    regulatorType = 'ldo',
    bulkCapUf = 10,
    decouplingCount = 2,
  } = req;

  const rBase = nominalV / Math.max(idleCurrentA, 0.005);
  const pulseDeltaA = Math.max(0.01, peakCurrentA - idleCurrentA);

  const sourceSeriesR =
    regulatorType === 'direct_battery' ? '0.14' : regulatorType === 'buck' ? '0.05' : '0.08';
  const vinV =
    regulatorType === 'direct_battery' ? nominalV.toFixed(2) : (nominalV + 1.7).toFixed(2);
  const softStartTau = regulatorType === 'direct_battery' ? '50u' : '200u';

  const decouplingLines = Array.from(
    { length: Math.max(1, Math.min(6, decouplingCount)) },
    (_, i) => `Cdec${i + 1} vrail 0 100n IC=0`,
  ).join('\n');

  return `BenchPass Rail ${railId} (${regulatorType}) Transient Check
Vsrc vreg_in 0 DC ${vinV}
Breg vraw 0 V = min(${nominalV.toFixed(3)}, V(vreg_in) - ${regulatorType === 'direct_battery' ? '0.00' : '0.25'}) * (1 - exp(-time / ${softStartTau}))
Rsrc vraw vrail ${sourceSeriesR}
Cbulk vrail 0 ${bulkCapUf}u IC=0
${decouplingLines}
Rbase vrail 0 ${rBase.toFixed(2)}
Ipulse vrail 0 PULSE(0 ${pulseDeltaA.toFixed(4)} 1m 10u 10u 2m 10m)
.tran 15u 5m
.end
`;
}
