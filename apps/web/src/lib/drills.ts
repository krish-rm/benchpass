import type { DrillAttemptState, HintLevel } from '@benchpass/tutor-guardrails';
import { recordDrillHintUsage } from '@benchpass/tutor-guardrails';

export type ModuleId = 'M1' | 'M2' | 'M3' | 'M4' | 'M5' | 'M6';

export interface ModuleDrillProgress {
  moduleId: ModuleId;
  passed: boolean;
  assisted: boolean;
  attempts: number;
  lastSummary: string;
  hintState: DrillAttemptState;
}

export interface M2ShortScenario {
  seed: number;
  readings: {
    vbatGnd: string;
    sda3v3: string;
    scl3v3: string;
    v3p3Gnd: string;
  };
  correctNet: 'vbat_gnd' | 'i2c_short' | 'v3p3_gnd';
  explanation: string;
}

export function generateM2Scenario(seed = 1): M2ShortScenario {
  const variant = Math.abs(seed) % 3;
  if (variant === 0) {
    return {
      seed,
      readings: { vbatGnd: '0.3 Ω', sda3v3: '4.72 kΩ', scl3v3: '4.69 kΩ', v3p3Gnd: '18.4 kΩ' },
      correctNet: 'vbat_gnd',
      explanation: 'VBAT–GND = 0.3 Ω indicates a direct power-input short (solder bridge or reversed decoupling cap).',
    };
  }
  if (variant === 1) {
    return {
      seed,
      readings: { vbatGnd: '24.5 kΩ', sda3v3: '0.6 Ω', scl3v3: '4.70 kΩ', v3p3Gnd: '14.2 kΩ' },
      correctNet: 'i2c_short',
      explanation: 'SDA–3V3 = 0.6 Ω (expected ~4.7 kΩ) indicates SDA is shorted directly to the 3.3 V rail.',
    };
  }
  return {
    seed,
    readings: { vbatGnd: '22.0 kΩ', sda3v3: '4.68 kΩ', scl3v3: '4.71 kΩ', v3p3Gnd: '1.1 Ω' },
    correctNet: 'v3p3_gnd',
    explanation: 'V3P3–GND = 1.1 Ω indicates a dead short on the regulated 3.3 V output rail.',
  };
}

export interface M5ToleranceScenario {
  seed: number;
  pcbThicknessMm: number;
  tallestComponentMm: number;
  standoffHeightMm: number;
  lidInnerPocketDepthMm: number;
  totalStackMm: number;
  availableInnerHeightMm: number;
  interferenceMm: number; // positive means collision/interference
}

export function generateM5ToleranceScenario(seed = 1): M5ToleranceScenario {
  const variant = Math.abs(seed) % 3;
  const pcbThicknessMm = 1.6;
  const standoffHeightMm = variant === 0 ? 3.0 : variant === 1 ? 3.5 : 4.0;
  const tallestComponentMm = variant === 0 ? 4.2 : variant === 1 ? 3.8 : 4.5;
  const interferenceTarget = variant === 0 ? 0.3 : variant === 1 ? 0.4 : 0.5;
  const totalStackMm = Number((standoffHeightMm + pcbThicknessMm + tallestComponentMm).toFixed(2));
  const availableInnerHeightMm = Number((totalStackMm - interferenceTarget).toFixed(2));
  const lidInnerPocketDepthMm = Number((availableInnerHeightMm / 2).toFixed(2));
  const interferenceMm = Number((totalStackMm - availableInnerHeightMm).toFixed(2));

  return {
    seed,
    pcbThicknessMm,
    tallestComponentMm,
    standoffHeightMm,
    lidInnerPocketDepthMm,
    totalStackMm,
    availableInnerHeightMm,
    interferenceMm,
  };
}

export function applyDrillHint(
  progress: ModuleDrillProgress,
  level: HintLevel,
): ModuleDrillProgress {
  return {
    ...progress,
    hintState: recordDrillHintUsage(progress.hintState, level),
    assisted: progress.assisted || level === 3,
  };
}
