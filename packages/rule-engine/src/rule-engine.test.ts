import { describe, expect, it } from 'vitest';
import {
  createCapstonePreset,
  createCo2MonitorPreset,
  createM1SeededFaultSpec,
  createPlantSoilMonitorPreset,
  createSeeedXiaoBenchPreset,
  type SafetyGateLog,
  type ValidationMetricGate,
} from '@benchpass/schemas';
import {
  canUnlockPowerOn,
  evaluateG0,
  evaluateG1,
  evaluateG2,
  evaluateG3,
  evaluateProjectState,
  evaluateSafetyEntryPlausibility,
} from './index.js';

function makePassingSafetyLog(): SafetyGateLog {
  const ts = '2026-12-11T00:05:00.000Z';
  const uid = 'founder-1';
  const entries = [
    {
      checkId: 'G2-01-visual-inspection',
      kind: 'photo' as const,
      expected: 'Clear macro photo, no bridges',
      photoRef: 'idb://photo-top.jpg',
      attestationText: 'Inspected under magnification; no solder bridges',
    },
    {
      checkId: 'G2-02-supply-gnd-continuity',
      kind: 'measurement' as const,
      expected: '> 1000 ohm',
      measured: { value: 15000, unit: 'ohm' as const, instrument: 'DMM' },
    },
    {
      checkId: 'G2-03-supply-polarity',
      kind: 'measurement' as const,
      expected: '+3.7 V to +5.0 V',
      measured: { value: 3.85, unit: 'V' as const, instrument: 'DMM' },
    },
    {
      checkId: 'G2-04-i2c-3v3-continuity',
      kind: 'measurement' as const,
      expected: '> 1000 ohm',
      measured: { value: 4700, unit: 'ohm' as const, instrument: 'DMM' },
    },
    {
      checkId: 'G2-05-current-limit-psu',
      kind: 'measurement' as const,
      expected: '<= 0.10 A',
      measured: { value: 0.1, unit: 'A' as const, instrument: 'Bench PSU' },
      attestationText: 'PSU current limit set to 100 mA before power on',
    },
    {
      checkId: 'G2-06-lipo-safety-attestation',
      kind: 'attestation' as const,
      expected: 'Protected cell, fireproof bag, never unattended',
      attestationText: 'Confirmed protected cell, fireproof bag ready, will not charge unattended',
    },
    {
      checkId: 'G2-07-post-power-rail-voltage',
      kind: 'measurement' as const,
      expected: '3.3 V ±5%',
      measured: { value: 3.31, unit: 'V' as const, instrument: 'DMM' },
    },
  ].map((raw) => ({
    ...raw,
    ...evaluateSafetyEntryPlausibility(
      { ...raw, timestamp: ts, userId: uid },
      { expectedNominalV: 3.3, tolerancePct: 5 },
    ),
    timestamp: ts,
    userId: uid,
  }));

  return {
    schemaVersion: 1,
    projectId: 'capstone-wearable-v1',
    gateId: 'G2',
    boardRevision: 'revA',
    entries,
    result: 'passed',
    passedAt: ts,
  };
}

describe('@benchpass/rule-engine', () => {
  it('passes G0 on the verified Plant Soil Monitor and CO2 Monitor starter presets', () => {
    const soil = evaluateG0(createPlantSoilMonitorPreset());
    expect(soil.passed).toBe(true);
    expect(soil.blockers).toHaveLength(0);

    const co2 = evaluateG0(createCo2MonitorPreset());
    expect(co2.passed).toBe(true);
    expect(co2.blockers).toHaveLength(0);
  });

  it('passes G0 on the verified wearable capstone preset', () => {
    const g0 = evaluateG0(createCapstonePreset());
    expect(g0.passed).toBe(true);
    expect(g0.blockers).toHaveLength(0);
  });

  it('passes G0 on Seeed XIAO nRF52840 preset and enforces XIAO-specific pin rules instead of ESP32-S3 rules', () => {
    const xiao = createSeeedXiaoBenchPreset();
    expect(evaluateG0(xiao).passed).toBe(true);

    // GPIO33 is ESP32-S3 Octal PSRAM reserved, but harmless if a generic board uses it; P0.14 is XIAO VBAT_ENABLE
    xiao.pinMappings.push({
      mcuPin: 'P0.14',
      componentId: 'U2',
      componentPin: 'INT',
      function: 'IRQ',
      constraintFlags: ['none'],
      verification: {
        status: 'verified',
        evidence: { docId: 'DS-XIAO-NRF52840', page: 2, excerptHash: 'xiao-p014-test', parserSource: 'user_confirmed' },
        confirmedByUserAt: '2026-12-11T00:00:00.000Z',
      },
    });
    const g0 = evaluateG0(xiao);
    expect(g0.passed).toBe(false);
    expect(g0.blockers.some((b) => b.code === 'G0_PIN_FLASH_PSRAM_RESERVED')).toBe(true);
  });

  it('catches all 5 seeded AI spec faults in M1 drill', () => {
    const g0 = evaluateG0(createM1SeededFaultSpec(1));
    const codes = new Set(g0.blockers.map((b) => b.code));
    expect(g0.passed).toBe(false);
    expect(codes.has('G0_I2C_ADDRESS_COLLISION')).toBe(true);
    expect(codes.has('G0_RAIL_VOLTAGE_MISMATCH')).toBe(true);
    expect(codes.has('G0_I2C_MISSING_PULLUPS')).toBe(true);
    expect(codes.has('G0_PART_NOT_VERIFIED_ORDERABLE')).toBe(true);
    expect(codes.has('G0_PIN_STRAPPING')).toBe(true);
    expect(codes.has('G0_MISSING_DECOUPLING')).toBe(true);
  });

  it('enforces hard scope blocks (mains, >3A, >2 layers, custom RF)', () => {
    const spec = createCapstonePreset();
    spec.metadata = {
      ...spec.metadata,
      isAcMains: true,
      maxVoltageV: 230,
      maxContinuousCurrentA: 5,
      pcbLayers: 4,
      hasCustomRfAntenna: true,
    };
    const g0 = evaluateG0(spec);
    const codes = g0.blockers.map((b) => b.code);
    expect(codes).toContain('SCOPE_BLOCK_HIGH_VOLTAGE');
    expect(codes).toContain('SCOPE_BLOCK_HIGH_CURRENT');
    expect(codes).toContain('SCOPE_BLOCK_HIGH_SPEED_MULTILAYER');
    expect(codes).toContain('SCOPE_BLOCK_CUSTOM_RF_ANTENNA');
  });

  it('blocks Power On and routes VBAT short to DIAG_POWER_SHORT on G2 (never overridable)', () => {
    const ts = '2026-12-11T00:05:00.000Z';
    const shortCheck = evaluateSafetyEntryPlausibility({
      checkId: 'G2-02-supply-gnd-continuity',
      kind: 'measurement',
      expected: '> 1000 ohm',
      measured: { value: 0.4, unit: 'ohm', instrument: 'DMM' },
      timestamp: ts,
      userId: 'founder-1',
    });
    expect(shortCheck.plausibility).toBe('rejected');
    expect(shortCheck.diagnosticHint).toBe('DIAG_POWER_SHORT');

    const log = makePassingSafetyLog();
    log.entries[1] = {
      ...log.entries[1],
      measured: { value: 0.4, unit: 'ohm', instrument: 'DMM' },
      ...shortCheck,
    };
    expect(canUnlockPowerOn(log, true)).toBe(false);
    const g2 = evaluateG2(log, true);
    expect(g2.overridable).toBe(false);
    expect(g2.passed).toBe(false);
    expect(g2.blockers.some((b) => b.diagnosticTreeId === 'DIAG_POWER_SHORT')).toBe(true);
  });

  it('requires 20% rail headroom and attached sim curves for G1', () => {
    const spec = createCapstonePreset();
    const g1Pass = evaluateG1(spec, [
      { railId: 'V3P3', simulatedMinV: 3.18, simulatedMaxV: 3.31, peakCurrentA: 0.472 },
      { railId: 'VBAT', simulatedMinV: 3.45, simulatedMaxV: 4.15, peakCurrentA: 0.48 },
    ]);
    expect(g1Pass.passed).toBe(true);

    // Overload V3P3 beyond 80% of 0.6A (= 0.48A)
    spec.rails[0].loads[0].peakA = 0.5;
    const g1Fail = evaluateG1(spec, [
      { railId: 'V3P3', simulatedMinV: 3.18, simulatedMaxV: 3.31, peakCurrentA: 0.62 },
      { railId: 'VBAT', simulatedMinV: 3.45, simulatedMaxV: 4.15, peakCurrentA: 0.48 },
    ]);
    expect(g1Fail.passed).toBe(false);
    expect(g1Fail.blockers[0].code).toBe('G1_RAIL_MARGIN_INSUFFICIENT');
  });

  it('supports full S0->S5 progression to HANDOFF_READY and soft G3 override', () => {
    const spec = createCapstonePreset();
    const metricGate: ValidationMetricGate = {
      schemaVersion: 1,
      gateId: 'MG-IMU-100HZ',
      version: 1,
      hypothesis: 'Sustained >= 100 Hz IMU capture',
      metric: { name: 'sample_rate', unit: 'Hz', method: 'web_serial' },
      threshold: { op: '>=', value: 100 },
      trialsRequired: 1,
      lockedAt: '2026-12-11T00:06:00.000Z',
      evidence: [
        {
          source: 'web_serial',
          captureRef: 'idb://cap-1',
          sha256: '1234567890abcdef',
          startedAt: '2026-12-11T00:06:00.000Z',
          durationS: 600,
        },
      ],
      computed: { value: 96 },
      verdict: 'fail',
    };

    expect(evaluateG3([metricGate]).passed).toBe(false);
    metricGate.override = {
      acceptedRisk: true,
      note: '96 Hz acceptable for posture classifier pilot',
      at: '2026-12-11T00:16:00.000Z',
    };
    expect(evaluateG3([metricGate]).passed).toBe(true);

    const summary = evaluateProjectState({
      spec,
      simResults: [
        { railId: 'V3P3', simulatedMinV: 3.18, simulatedMaxV: 3.31, peakCurrentA: 0.472 },
        { railId: 'VBAT', simulatedMinV: 3.45, simulatedMaxV: 4.15, peakCurrentA: 0.48 },
      ],
      safetyLog: makePassingSafetyLog(),
      metricGates: [metricGate],
      enclosure: { watertight: true, minWallMm: 2.0, clearanceMm: 0.25, process: 'fdm' },
      handoffPacket: {
        schemaVersion: 1,
        projectId: spec.projectId,
        generatedAt: '2026-12-11T00:20:00.000Z',
        brief: {
          summary: 'Wearable prototype',
          whatIsValidated: ['100 Hz IMU pipeline logged (96 Hz accepted-risk)'],
          explicitAsk: 'Print 2-part FDM PETG shell',
        },
        jobs: [
          {
            machine: 'fdm',
            material: 'PETG',
            quantity: 1,
            files: [{ kind: 'stl', path: 'wearable_bottom.stl', sha256: 'abcdef123456' }],
            units: 'mm',
          },
        ],
        toleranceTable: [
          {
            feature: 'PCB wall clearance',
            nominalMm: 0.25,
            toleranceMm: 0.1,
            fit: 'clearance',
            source: 'pcb_outline',
            testedOnPrint: true,
          },
        ],
        fasteners: [{ type: 'M2 screw', size: 'M2x6', qty: 4 }],
        assemblyOrder: [{ step: 1, instruction: 'Mount PCB on 4 standoffs' }],
        evidence: { safetyGateLogId: 'g2-1', metricGateIds: ['MG-IMU-100HZ'], videoRefs: [] },
        openRisks: ['IMU sample rate 96 Hz (override recorded)'],
      },
    });

    expect(summary.powerOnUnlocked).toBe(true);
    expect(summary.lifecycleState).toBe('HANDOFF_READY');
  });
});
