import type { GateEvaluationResult, ProjectSpecGraph } from '@benchpass/schemas';

export interface SimRailResult {
  railId: string;
  simulatedMinV: number;
  simulatedMaxV: number;
  peakCurrentA: number;
}

/**
 * Deterministic Stage 1 Gate (G1 — Power-Rail Budget & Simulation Gate, AC-1.3).
 * Requires >= 20% headroom on every power rail and a simulation result per rail.
 */
export function evaluateG1(
  spec: ProjectSpecGraph,
  simResults: SimRailResult[],
  nowIso = new Date().toISOString(),
): GateEvaluationResult {
  const blockers: GateEvaluationResult['blockers'] = [];
  const warnings: GateEvaluationResult['warnings'] = [];
  const simByRail = new Map(simResults.map((s) => [s.railId, s]));

  if (spec.rails.length === 0) {
    blockers.push({
      code: 'G1_NO_RAILS',
      message: 'Project must define at least one power rail.',
    });
  }

  for (const rail of spec.rails) {
    const totalPeakA = rail.loads.reduce((acc, l) => acc + l.peakA, 0);
    const totalTypicalA = rail.loads.reduce((acc, l) => acc + l.typicalA, 0);
    const allowedWith20PctMarginA = rail.maxCurrentA * 0.8;

    if (totalPeakA > allowedWith20PctMarginA) {
      blockers.push({
        code: 'G1_RAIL_MARGIN_INSUFFICIENT',
        message: `Rail ${rail.id} worst-case peak load (${totalPeakA.toFixed(3)} A) exceeds 80% of ${rail.sourceComponentId} limit (${allowedWith20PctMarginA.toFixed(3)} A).`,
        targetId: rail.id,
      });
    } else if (totalTypicalA > rail.maxCurrentA * 0.6) {
      warnings.push({
        code: 'G1_RAIL_HIGH_TYPICAL_UTILIZATION',
        message: `Rail ${rail.id} typical load (${totalTypicalA.toFixed(3)} A) is > 60% of ${rail.maxCurrentA} A capacity.`,
        targetId: rail.id,
      });
    }

    const sim = simByRail.get(rail.id);
    if (!sim) {
      blockers.push({
        code: 'G1_MISSING_RAIL_SIM',
        message: `Rail ${rail.id} has no attached simulation test result (AC-1.2).`,
        targetId: rail.id,
      });
    } else {
      const minTolV = rail.nominalV * (1 - rail.tolerancePct / 100);
      const maxTolV = rail.nominalV * (1 + rail.tolerancePct / 100);
      if (sim.simulatedMinV < minTolV || sim.simulatedMaxV > maxTolV) {
        blockers.push({
          code: 'G1_SIM_DROOP_OUT_OF_TOLERANCE',
          message: `Simulated ${rail.id} voltage (${sim.simulatedMinV.toFixed(2)}–${sim.simulatedMaxV.toFixed(2)} V) breaches tolerance (${minTolV.toFixed(2)}–${maxTolV.toFixed(2)} V).`,
          targetId: rail.id,
        });
      }
    }
  }

  return {
    gateId: 'G1',
    gateType: 'integrity',
    overridable: false,
    passed: blockers.length === 0,
    blockers,
    warnings,
    evaluatedAt: nowIso,
  };
}
