import type {
  FabLabHandoffPacket,
  GateEvaluationResult,
  ProjectLifecycleState,
  ProjectSpecGraph,
  SafetyGateLog,
  StageId,
  ValidationMetricGate,
} from '@benchpass/schemas';
import { evaluateG0 } from './gates/g0-spec-audit.js';
import { evaluateG1, type SimRailResult } from './gates/g1-sim-budget.js';
import { canUnlockPowerOn, evaluateG2 } from './gates/g2-safety-gate.js';
import {
  evaluateG3,
  evaluateG4,
  evaluateG5,
  type EnclosureCheckInput,
} from './gates/g3-g5-gates.js';

export interface ProjectEvaluationInput {
  spec: ProjectSpecGraph;
  simResults: SimRailResult[];
  safetyLog: SafetyGateLog;
  metricGates: ValidationMetricGate[];
  enclosure: EnclosureCheckInput;
  handoffPacket: FabLabHandoffPacket | null;
  pivoted?: boolean;
}

export interface ProjectEvaluationSummary {
  lifecycleState: ProjectLifecycleState;
  currentStage: StageId;
  powerOnUnlocked: boolean;
  gates: {
    G0: GateEvaluationResult;
    G1: GateEvaluationResult;
    G2: GateEvaluationResult;
    G3: GateEvaluationResult;
    G4: GateEvaluationResult;
    G5: GateEvaluationResult;
  };
}

/**
 * Deterministic S0-S5 State Machine (PRD §2.1-2.2 & AGENTS.md §2.A).
 */
export function evaluateProjectState(
  input: ProjectEvaluationInput,
  nowIso = new Date().toISOString(),
): ProjectEvaluationSummary {
  const hasLiPo = input.spec.components.some(
    (c) => c.status !== 'removed' && (c.role === 'lipo_battery' || c.role === 'charger'),
  );

  const G0 = evaluateG0(input.spec, nowIso);
  const G1 = evaluateG1(input.spec, input.simResults, nowIso);
  const G2 = evaluateG2(input.safetyLog, hasLiPo, nowIso);
  const G3 = evaluateG3(input.metricGates, nowIso);
  const G4 = evaluateG4(input.spec, nowIso);
  const G5 = evaluateG5(input.enclosure, input.handoffPacket, nowIso);

  const powerOnUnlocked = G0.passed && G1.passed && canUnlockPowerOn(input.safetyLog, hasLiPo);

  if (input.pivoted) {
    return {
      lifecycleState: 'PIVOT',
      currentStage: 'S0',
      powerOnUnlocked: false,
      gates: { G0, G1, G2, G3, G4, G5 },
    };
  }

  let lifecycleState: ProjectLifecycleState = 'DRAFT';
  let currentStage: StageId = 'S0';

  if (G0.passed) {
    lifecycleState = 'SPEC_AUDITED';
    currentStage = 'S1';
    if (G1.passed) {
      lifecycleState = 'SIM_PASSED';
      currentStage = 'S2';
      if (canUnlockPowerOn(input.safetyLog, hasLiPo)) {
        lifecycleState = 'BENCH_READY';
      }
      if (G2.passed) {
        lifecycleState = 'POWERED_SAFE';
        currentStage = 'S3';
        if (G3.passed) {
          lifecycleState = 'RIG_VALIDATED';
          currentStage = 'S4';
          if (G4.passed) {
            lifecycleState = 'PCB_READY';
            currentStage = 'S5';
            if (G5.passed) {
              lifecycleState = 'HANDOFF_READY';
            }
          }
        }
      }
    }
  }

  return {
    lifecycleState,
    currentStage,
    powerOnUnlocked,
    gates: { G0, G1, G2, G3, G4, G5 },
  };
}
