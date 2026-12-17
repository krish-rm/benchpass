import type {
  GateEvaluationResult,
  SafetyCheckId,
  SafetyEntry,
  SafetyGateLog,
} from '@benchpass/schemas';

/**
 * Fixed LiPo safety rules owned by the deterministic rule engine (G-5, never LLM-generated).
 */
export const FIXED_LIPO_SAFETY_RULES: readonly string[] = [
  'Use protected, certified single-cell LiPo packs with an integrated PCM only.',
  'Use a current-limited bench power supply (<= 100 mA) for first power-on.',
  'Never charge a LiPo cell unattended.',
  'Store and charge inside a fireproof LiPo charging bag on a non-flammable surface.',
  'Never puncture, short-circuit, crush, or charge a swollen/damaged cell.',
];

export interface DiagnosticTree {
  id: string;
  title: string;
  steps: string[];
}

export const DIAGNOSTIC_TREES: Record<string, DiagnosticTree> = {
  DIAG_POWER_SHORT: {
    id: 'DIAG_POWER_SHORT',
    title: 'Main Supply to GND Short Detected',
    steps: [
      'Keep power OFF and disconnect USB/battery immediately.',
      'Inspect solder joints on regulator, charger, and MCU module pins for solder bridges under magnification.',
      'Check polarized capacitors and diodes for reversed orientation.',
      'Verify continuity again before attempting any power-on.',
    ],
  },
  DIAG_REVERSE_POLARITY: {
    id: 'DIAG_REVERSE_POLARITY',
    title: 'Supply Polarity Mismatch or Dead Rail',
    steps: [
      'Confirm red/black probe polarity on the multimeter.',
      'Verify JST battery connector pinout against PCB silkscreen (+ / -) before plugging into the board.',
      'Measure open-circuit supply voltage across the connector.',
    ],
  },
  DIAG_I2C_SHORT: {
    id: 'DIAG_I2C_SHORT',
    title: 'I2C Line (SDA/SCL) Shorted to 3V3 or GND',
    steps: [
      'Inspect fine-pitch QFN/VSSOP/LGA pads on the IMU and haptic driver for solder bridges.',
      'Confirm pull-up resistors are ~4.7 kOhm (not 0 ohm jumpers).',
      'Re-measure SDA-to-3V3, SCL-to-3V3, and SDA/SCL-to-GND resistance.',
    ],
  },
  DIAG_PSU_LIMIT: {
    id: 'DIAG_PSU_LIMIT',
    title: 'Current Limit Exceeds Safe First Power-On Bound',
    steps: [
      'Dial bench supply current limit down to <= 100 mA (max 150 mA) with probes disconnected.',
      'Confirm constant-current (CC) indicator behavior by briefly tapping output limit mode if supported.',
    ],
  },
  DIAG_RAIL_OUT_OF_TOLERANCE: {
    id: 'DIAG_RAIL_OUT_OF_TOLERANCE',
    title: 'Regulated 3.3V Rail Out of Tolerance After Power-On',
    steps: [
      'Power OFF immediately if voltage > 3.6 V or current limit tripped.',
      'Check LDO EN pin state, VIN level, and feedback/ground solder joint.',
      'Verify no component on the rail is overheating.',
    ],
  },
};

export interface SafetyEvaluationContext {
  expectedNominalV?: number;
  tolerancePct?: number;
  expectedSupplyPolaritySign?: 1 | -1;
}

/**
 * Evaluates a single G2 entry against deterministic plausibility rules (PRD §2.4).
 */
export function evaluateSafetyEntryPlausibility(
  entry: Omit<SafetyEntry, 'plausibility' | 'diagnosticHint'>,
  ctx: SafetyEvaluationContext = {},
): { plausibility: SafetyEntry['plausibility']; diagnosticHint?: string } {
  switch (entry.checkId as SafetyCheckId) {
    case 'G2-01-visual-inspection': {
      if (!entry.photoRef || !entry.attestationText) {
        return {
          plausibility: 'rejected',
          diagnosticHint: 'Visual inspection photo and explicit attestation confirmation are required.',
        };
      }
      return { plausibility: 'ok' };
    }

    case 'G2-02-supply-gnd-continuity': {
      if (!entry.measured || entry.measured.unit !== 'ohm') {
        return { plausibility: 'rejected', diagnosticHint: 'Enter resistance reading in ohm.' };
      }
      if (entry.measured.value < 100) {
        return {
          plausibility: 'rejected',
          diagnosticHint: 'DIAG_POWER_SHORT',
        };
      }
      if (entry.measured.value < 1000) {
        return {
          plausibility: 'suspect',
          diagnosticHint: 'Resistance 100–1000 ohm is unusually low; re-verify probes and decoupling polarity.',
        };
      }
      return { plausibility: 'ok' };
    }

    case 'G2-03-supply-polarity': {
      if (!entry.measured || entry.measured.unit !== 'V') {
        return { plausibility: 'rejected', diagnosticHint: 'Enter supply voltage reading in V.' };
      }
      const sign = ctx.expectedSupplyPolaritySign ?? 1;
      if (entry.measured.value * sign <= 0.5) {
        return {
          plausibility: 'rejected',
          diagnosticHint: 'DIAG_REVERSE_POLARITY',
        };
      }
      return { plausibility: 'ok' };
    }

    case 'G2-04-i2c-3v3-continuity': {
      if (!entry.measured || entry.measured.unit !== 'ohm') {
        return { plausibility: 'rejected', diagnosticHint: 'Enter SDA/SCL continuity resistance in ohm.' };
      }
      if (entry.measured.value < 100) {
        return {
          plausibility: 'rejected',
          diagnosticHint: 'DIAG_I2C_SHORT',
        };
      }
      return { plausibility: 'ok' };
    }

    case 'G2-05-current-limit-psu': {
      if (!entry.measured || entry.measured.unit !== 'A' || !entry.attestationText) {
        return { plausibility: 'rejected', diagnosticHint: 'Current-limit reading (A) and attestation required.' };
      }
      if (entry.measured.value <= 0 || entry.measured.value > 0.15) {
        return {
          plausibility: 'rejected',
          diagnosticHint: 'DIAG_PSU_LIMIT',
        };
      }
      return { plausibility: 'ok' };
    }

    case 'G2-06-lipo-safety-attestation': {
      const txt = (entry.attestationText ?? '').toLowerCase();
      const hasAll =
        txt.includes('protected') && txt.includes('fireproof') && txt.includes('unattended');
      if (!hasAll) {
        return {
          plausibility: 'rejected',
          diagnosticHint: 'Must attest protected cell, fireproof bag, and no unattended charging.',
        };
      }
      return { plausibility: 'ok' };
    }

    case 'G2-07-post-power-rail-voltage': {
      if (!entry.measured || entry.measured.unit !== 'V') {
        return { plausibility: 'rejected', diagnosticHint: 'Enter post-power rail voltage in V.' };
      }
      const nom = ctx.expectedNominalV ?? 3.3;
      const tol = ctx.tolerancePct ?? 5;
      const minV = nom * (1 - tol / 100);
      const maxV = nom * (1 + tol / 100);
      if (entry.measured.value < minV || entry.measured.value > maxV) {
        return {
          plausibility: 'rejected',
          diagnosticHint: 'DIAG_RAIL_OUT_OF_TOLERANCE',
        };
      }
      return { plausibility: 'ok' };
    }

    default:
      return { plausibility: 'rejected', diagnosticHint: `Unknown safety check ${entry.checkId}` };
  }
}

const PRE_POWER_CHECKS: readonly SafetyCheckId[] = [
  'G2-01-visual-inspection',
  'G2-02-supply-gnd-continuity',
  'G2-03-supply-polarity',
  'G2-04-i2c-3v3-continuity',
  'G2-05-current-limit-psu',
];

function latestByCheck(log: SafetyGateLog): Map<string, SafetyEntry> {
  const map = new Map<string, SafetyEntry>();
  for (const e of log.entries) {
    map.set(e.checkId, e);
  }
  return map;
}

/**
 * AC-2.1: No UI path may unlock Power On or Flashing unless G2 pre-power items 1-5 (+ 6 if LiPo) are ok.
 */
export function canUnlockPowerOn(log: SafetyGateLog, hasLiPoInBom: boolean): boolean {
  const latest = latestByCheck(log);
  const required: SafetyCheckId[] = hasLiPoInBom
    ? [...PRE_POWER_CHECKS, 'G2-06-lipo-safety-attestation']
    : [...PRE_POWER_CHECKS];

  return required.every((id) => latest.get(id)?.plausibility === 'ok');
}

/**
 * Hard Safety Gate G2 (NEVER overridable, AGENTS.md §2.A.2).
 */
export function evaluateG2(
  log: SafetyGateLog,
  hasLiPoInBom: boolean,
  nowIso = new Date().toISOString(),
): GateEvaluationResult {
  const blockers: GateEvaluationResult['blockers'] = [];
  const latest = latestByCheck(log);

  const required: SafetyCheckId[] = hasLiPoInBom
    ? [...PRE_POWER_CHECKS, 'G2-06-lipo-safety-attestation', 'G2-07-post-power-rail-voltage']
    : [...PRE_POWER_CHECKS, 'G2-07-post-power-rail-voltage'];

  for (const checkId of required) {
    const entry = latest.get(checkId);
    if (!entry) {
      blockers.push({
        code: `G2_MISSING_${checkId}`,
        message: `Required safety check ${checkId} has not been logged.`,
        targetId: checkId,
      });
    } else if (entry.plausibility !== 'ok') {
      const treeId =
        entry.diagnosticHint && entry.diagnosticHint in DIAGNOSTIC_TREES
          ? entry.diagnosticHint
          : undefined;
      blockers.push({
        code: `G2_FAILED_${checkId}`,
        message: `Safety check ${checkId} status is ${entry.plausibility}${entry.diagnosticHint ? ` (${entry.diagnosticHint})` : ''}.`,
        targetId: checkId,
        diagnosticTreeId: treeId,
      });
    }
  }

  return {
    gateId: 'G2',
    gateType: 'safety',
    overridable: false,
    passed: blockers.length === 0,
    blockers,
    warnings: [],
    evaluatedAt: nowIso,
  };
}
