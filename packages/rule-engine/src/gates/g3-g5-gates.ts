import type {
  FabLabHandoffPacket,
  GateEvaluationResult,
  ProjectSpecGraph,
  ValidationMetricGate,
} from '@benchpass/schemas';
import { evaluateScopeBlocks } from '../scope-guard.js';

/**
 * Stage 3 Empirical Metric Gate (G3 — Evidence Gate, soft override allowed, AC-3.1..3.2).
 */
export function evaluateG3(
  gates: ValidationMetricGate[],
  nowIso = new Date().toISOString(),
): GateEvaluationResult {
  const blockers: GateEvaluationResult['blockers'] = [];
  const warnings: GateEvaluationResult['warnings'] = [];

  if (gates.length === 0) {
    blockers.push({
      code: 'G3_NO_METRIC_GATES',
      message: 'Define and run at least one ValidationMetricGate before advancing past Stage 3.',
    });
  }

  for (const g of gates) {
    if (g.evidence.length === 0) {
      blockers.push({
        code: 'G3_MISSING_EVIDENCE',
        message: `Metric gate ${g.gateId} has no captured evidence attached (AC-3.1).`,
        targetId: g.gateId,
      });
      continue;
    }
    if (g.verdict === 'inconclusive') {
      blockers.push({
        code: 'G3_INCONCLUSIVE',
        message: `Metric gate ${g.gateId} is inconclusive; complete required ${g.trialsRequired} trial(s).`,
        targetId: g.gateId,
      });
    } else if (g.verdict === 'fail') {
      if (g.override?.acceptedRisk) {
        warnings.push({
          code: 'G3_ACCEPTED_RISK_OVERRIDE',
          message: `Metric gate ${g.gateId} failed (${g.computed.value} ${g.metric.unit}) with recorded accepted-risk override: "${g.override.note}".`,
          targetId: g.gateId,
        });
      } else {
        blockers.push({
          code: 'G3_METRIC_FAILED',
          message: `Metric gate ${g.gateId} failed (${g.computed.value} ${g.metric.unit}); adjust rig, pivot, or record accepted risk (AC-3.2).`,
          targetId: g.gateId,
        });
      }
    }
  }

  return {
    gateId: 'G3',
    gateType: 'evidence',
    overridable: true,
    passed: blockers.length === 0,
    blockers,
    warnings,
    evaluatedAt: nowIso,
  };
}

/**
 * Helper to compute metric verdict from threshold & captured evidence.
 */
export function computeMetricVerdict(
  value: number,
  threshold: ValidationMetricGate['threshold'],
  hasEvidence: boolean,
): ValidationMetricGate['verdict'] {
  if (!hasEvidence) return 'inconclusive';
  switch (threshold.op) {
    case '>=':
      return value >= threshold.value ? 'pass' : 'fail';
    case '<=':
      return value <= threshold.value ? 'pass' : 'fail';
    case 'between':
      return value >= threshold.value && value <= (threshold.upper ?? threshold.value)
        ? 'pass'
        : 'fail';
  }
}

/**
 * Stage 4 PCB/PCBA Readiness Gate (G4, AC-4.2..AC-4.4).
 */
export function evaluateG4(
  spec: ProjectSpecGraph,
  nowIso = new Date().toISOString(),
): GateEvaluationResult {
  const blockers: GateEvaluationResult['blockers'] = [];
  const warnings: GateEvaluationResult['warnings'] = [];
  const meta = spec.metadata ?? {};

  for (const v of evaluateScopeBlocks(spec)) {
    blockers.push({ code: v.code, message: `${v.message} ${v.referral}` });
  }

  if ((meta.drcErrors ?? 0) > 0) {
    blockers.push({ code: 'G4_DRC_ERRORS', message: `${meta.drcErrors} DRC error(s) must be fixed before export.` });
  }
  if ((meta.ercErrors ?? 0) > 0) {
    blockers.push({ code: 'G4_ERC_ERRORS', message: `${meta.ercErrors} ERC error(s) must be fixed before export.` });
  }
  if (meta.hasAntennaKeepoutViolation) {
    blockers.push({
      code: 'G4_ANTENNA_KEEPOUT_VIOLATION',
      message: 'Copper or component detected inside RF module antenna keepout zone.',
    });
  }
  if ((meta.unacknowledgedDfmWarnings ?? 0) > 0) {
    warnings.push({
      code: 'G4_UNACKNOWLEDGED_DFM_WARNINGS',
      message: `${meta.unacknowledgedDfmWarnings} DFM warning(s) require individual acknowledgement.`,
    });
  }

  for (const comp of spec.components.filter((c) => c.status !== 'removed' && c.role !== 'lipo_battery')) {
    if (!comp.distributor || (comp.distributor.stock ?? 0) <= 0) {
      blockers.push({
        code: 'G4_BOM_NO_STOCK',
        message: `${comp.id} (${comp.mpn}) has no confirmed stock for PCBA.`,
        targetId: comp.id,
      });
    }
    if (!comp.distributor?.footprintVerified) {
      blockers.push({
        code: 'G4_UNVERIFIED_FOOTPRINT',
        message: `${comp.id} (${comp.mpn}) footprint is not verified against LCSC/EasyEDA or datasheet (AC-4.3).`,
        targetId: comp.id,
      });
    }
  }

  return {
    gateId: 'G4',
    gateType: 'readiness',
    overridable: false,
    passed: blockers.length === 0,
    blockers,
    warnings,
    evaluatedAt: nowIso,
  };
}

export interface EnclosureCheckInput {
  watertight: boolean;
  minWallMm: number;
  clearanceMm: number;
  process: 'fdm' | 'sla' | 'laser';
}

/**
 * Stage 5 Enclosure Fit & Fab Lab Handoff Gate (G5, AC-5.1..AC-5.3).
 */
export function evaluateG5(
  enclosure: EnclosureCheckInput,
  packet: FabLabHandoffPacket | null,
  nowIso = new Date().toISOString(),
): GateEvaluationResult {
  const blockers: GateEvaluationResult['blockers'] = [];
  const warnings: GateEvaluationResult['warnings'] = [];

  if (!enclosure.watertight) {
    blockers.push({
      code: 'G5_STL_NOT_WATERTIGHT',
      message: 'Enclosure mesh failed manifold/watertight check (AC-5.1).',
    });
  }
  const minWall = enclosure.process === 'fdm' ? 1.2 : 0.8;
  if (enclosure.minWallMm < minWall) {
    blockers.push({
      code: 'G5_WALL_TOO_THIN',
      message: `Wall thickness ${enclosure.minWallMm} mm is below ${minWall} mm minimum for ${enclosure.process.toUpperCase()}.`,
    });
  }
  if (enclosure.process === 'fdm' && enclosure.clearanceMm < 0.2) {
    warnings.push({
      code: 'G5_TIGHT_FDM_CLEARANCE',
      message: `Clearance ${enclosure.clearanceMm} mm per side is below recommended 0.2 mm FDM press-fit.`,
    });
  }

  if (!packet) {
    blockers.push({
      code: 'G5_MISSING_HANDOFF_PACKET',
      message: 'FabLabHandoffPacket has not been generated yet.',
    });
  } else {
    if (packet.toleranceTable.length === 0) {
      blockers.push({
        code: 'G5_MISSING_TOLERANCE_TABLE',
        message: 'Handoff packet requires traceable tolerance rows (AC-5.2).',
      });
    }
    if (packet.brief.whatIsValidated.length === 0) {
      blockers.push({
        code: 'G5_MISSING_VALIDATION_SUMMARY',
        message: 'Handoff brief must state what was physically validated with evidence links (AC-5.3).',
      });
    }
  }

  return {
    gateId: 'G5',
    gateType: 'readiness',
    overridable: false,
    passed: blockers.length === 0,
    blockers,
    warnings,
    evaluatedAt: nowIso,
  };
}
