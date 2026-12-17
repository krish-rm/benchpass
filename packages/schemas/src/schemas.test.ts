import { describe, expect, it } from 'vitest';
import {
  ProjectSpecGraphSchema,
  SafetyGateLogSchema,
  ValidationMetricGateSchema,
  FabLabHandoffPacketSchema,
  BenchKitItemSchema,
  createCapstonePreset,
  createSeeedXiaoBenchPreset,
  createM1SeededFaultSpec,
  inferMcuFamily,
} from './index.js';

describe('@benchpass/schemas', () => {
  it('validates the verified wearable capstone preset against ProjectSpecGraphSchema', () => {
    const preset = createCapstonePreset();
    const parsed = ProjectSpecGraphSchema.parse(preset);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.components.length).toBeGreaterThanOrEqual(5);
    expect(parsed.claims.every((c) => c.verification.status === 'verified')).toBe(true);
  });

  it('validates Seeed XIAO nRF52840 preset and BenchKitItemSchema', () => {
    const xiao = createSeeedXiaoBenchPreset();
    const parsed = ProjectSpecGraphSchema.parse(xiao);
    expect(inferMcuFamily(parsed)).toBe('seeed-xiao-nrf52840');
    const kitItem = BenchKitItemSchema.parse({
      id: 'KIT-U1',
      name: 'Seeed Studio XIAO nRF52840',
      category: 'devkit',
      qty: 1,
      whyNeeded: 'Breadboard-ready MCU',
      orderLinks: [{ distributor: 'Robu.in', url: 'https://robu.in/' }],
    });
    expect(kitItem.category).toBe('devkit');
  });

  it('validates M1 seeded fault preset structure', () => {
    const drill = createM1SeededFaultSpec(2);
    const parsed = ProjectSpecGraphSchema.parse(drill);
    expect(parsed.pinMappings.some((p) => p.mcuPin === 'GPIO46')).toBe(true);
  });

  it('validates SafetyGateLog, ValidationMetricGate, and FabLabHandoffPacket schemas', () => {
    const safety = SafetyGateLogSchema.parse({
      schemaVersion: 1,
      projectId: 'capstone-wearable-v1',
      gateId: 'G2',
      boardRevision: 'revA',
      entries: [
        {
          checkId: 'G2-02-supply-gnd-continuity',
          kind: 'measurement',
          expected: 'OL or > 1000 ohm',
          measured: { value: 12000, unit: 'ohm', instrument: 'DMM' },
          plausibility: 'ok',
          timestamp: '2026-12-11T00:00:00.000Z',
          userId: 'founder-1',
        },
      ],
      result: 'blocked',
    });
    expect(safety.gateId).toBe('G2');

    const metric = ValidationMetricGateSchema.parse({
      schemaVersion: 1,
      gateId: 'MG-IMU-100HZ',
      version: 1,
      hypothesis: 'IMU streams at >= 100 Hz for 10 minutes',
      metric: { name: 'imu_sample_rate', unit: 'Hz', method: 'web_serial_sequence_check' },
      threshold: { op: '>=', value: 100 },
      trialsRequired: 1,
      lockedAt: '2026-12-11T00:01:00.000Z',
      evidence: [
        {
          source: 'web_serial',
          captureRef: 'idb://capture-1',
          sha256: 'deadbeef12345678',
          startedAt: '2026-12-11T00:01:00.000Z',
          durationS: 600,
        },
      ],
      computed: { value: 100.2, perTrial: [100.2] },
      verdict: 'pass',
    });
    expect(metric.verdict).toBe('pass');

    const handoff = FabLabHandoffPacketSchema.parse({
      schemaVersion: 1,
      projectId: 'capstone-wearable-v1',
      generatedAt: '2026-12-11T00:10:00.000Z',
      brief: {
        summary: 'Wearable ESP32-S3 + IMU + Haptic enclosure print',
        whatIsValidated: ['100 Hz IMU capture passed', 'Haptic spike verified'],
        explicitAsk: 'FDM print bottom + top shell in PETG 0.2mm layer height',
      },
      jobs: [
        {
          machine: 'fdm',
          material: 'PETG',
          quantity: 1,
          files: [{ kind: 'stl', path: 'wearable_bottom.stl', sha256: 'abcdef1234567890' }],
          units: 'mm',
        },
      ],
      toleranceTable: [
        {
          feature: 'PCB perimeter clearance',
          nominalMm: 0.25,
          toleranceMm: 0.1,
          fit: 'clearance',
          source: 'pcb_outline',
          testedOnPrint: true,
        },
      ],
      fasteners: [{ type: 'M2 screw', size: 'M2x6', qty: 4 }],
      assemblyOrder: [{ step: 1, instruction: 'Seat PCB onto 4 standoffs and align USB-C cutout' }],
      evidence: { safetyGateLogId: 'g2-log-1', metricGateIds: ['MG-IMU-100HZ'], videoRefs: [] },
      openRisks: [],
    });
    expect(handoff.schemaVersion).toBe(1);
  });
});
