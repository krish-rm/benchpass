import { describe, expect, it } from 'vitest';
import {
  createCapstonePreset,
  createCo2MonitorPreset,
  createPlantSoilMonitorPreset,
  createSeeedXiaoBenchPreset,
} from '@benchpass/schemas';
import { ImuStreamMonitor, computeMeasuredBatteryHours, diffI2cScan } from './lib/serial.js';
import { parseProjectSnapshot, serializeProjectSnapshot } from './lib/project-snapshot.js';
import { generateStarterArduinoSketch } from './lib/sketch-generator.js';
import { buildRailNetlist, inferRegulatorTypeForRail } from './lib/spice-netlist.js';
import { generateM2Scenario, generateM5ToleranceScenario } from './lib/drills.js';
import { buildCircuitJsPayloadForSpec } from './lib/circuitjs-bridge.js';
import { buildExplorerFromSpec, parseCircuitJsonToExplorer } from './lib/circuit-explorer.js';
import { formatHandoffBriefMarkdown } from './lib/handoff-format.js';
import { generateLaserCutEnclosure } from './lib/laser-enclosure.js';
import { buildAutoToleranceTable } from './lib/tolerance-autogen.js';
import { NORDIC_UART_SERVICE_UUID, isWebBluetoothSupported } from './lib/ble.js';

describe('@benchpass/web serial, SPICE netlist & drill logic', () => {
  it('formats FabLabHandoffPacket into 1-page printable Markdown brief', () => {
    const md = formatHandoffBriefMarkdown({
      schemaVersion: 1,
      projectId: 'proj_test',
      generatedAt: '2026-12-13T08:00:00Z',
      brief: {
        summary: 'CO2 desk monitor prototype enclosure',
        whatIsValidated: ['3.3 V rail passed stability gate', 'SCD41 CO2 readings logged 10 min'],
        explicitAsk: 'Need 2-hour FDM print slot for PETG case',
        deadline: '2026-12-20',
      },
      jobs: [
        {
          machine: 'fdm',
          material: 'PETG',
          quantity: 1,
          units: 'mm',
          orientation: 'lid flat down',
          estimatedMachineHours: 1.5,
          files: [{ kind: 'stl', path: 'enclosure.stl', sha256: 'abc123' }],
        },
      ],
      toleranceTable: [
        {
          feature: 'PCB pocket clearance',
          nominalMm: 21.4,
          toleranceMm: 0.2,
          fit: 'slip',
          source: 'pcb_outline',
          testedOnPrint: true,
        },
      ],
      fasteners: [{ type: 'socket-cap', size: 'M2 x 6 mm', qty: 4, insert: 'M2 heat-set' }],
      assemblyOrder: [{ step: 1, instruction: 'Press heat-set inserts into base corners' }],
      evidence: {
        safetyGateLogId: 'G2_LOG_1',
        metricGateIds: ['G3_CO2_1'],
        videoRefs: [],
      },
      openRisks: [],
    });

    expect(md).toContain('# Fab Lab Job Brief');
    expect(md).toContain('## 1. What This Part Is & Exact Ask');
    expect(md).toContain('**What I Need From the Lab:** Need 2-hour FDM print slot for PETG case');
    expect(md).toContain('## 2. Already Validated on Bench');
    expect(md).toContain('## 5. Assembly Order');
    expect(md).toContain('Press heat-set inserts into base corners');
  });

  it('builds circuitjs1 isolated iframe payload and Circuit JSON pad/net explorer models', () => {
    const xiao = createSeeedXiaoBenchPreset();
    const cjs = buildCircuitJsPayloadForSpec(xiao);
    expect(cjs?.type).toBe('BENCHPASS_CIRCUITJS_LOAD');
    expect(cjs?.circuitText).toContain('$ 1 ');
    expect(cjs?.nominalV).toBe(3.3);

    const specModel = buildExplorerFromSpec(xiao);
    expect(specModel.source).toBe('spec_synthesized');
    expect(specModel.components.length).toBeGreaterThanOrEqual(3);
    expect(specModel.nets).toContain('I2C_SDA');

    const parsedModel = parseCircuitJsonToExplorer([
      { type: 'pcb_board', width: 50, height: 40 },
      { type: 'source_component', source_component_id: 'sc1', name: 'U1', manufacturer_part_number: 'XIAO', supplier_part_numbers: { jlcpcb: ['C2913202'] } },
      { type: 'pcb_component', pcb_component_id: 'pc1', source_component_id: 'sc1', center: { x: 0, y: 0 }, width: 10, height: 10, layer: 'top' },
      { type: 'source_net', source_net_id: 'sn1', name: 'V3P3', subcircuit_connectivity_map_key: 'k_3v3' },
      { type: 'source_port', source_port_id: 'sp1', name: '3V3', subcircuit_connectivity_map_key: 'k_3v3' },
      { type: 'pcb_port', pcb_port_id: 'pp1', source_port_id: 'sp1' },
      { type: 'pcb_smtpad', pcb_smtpad_id: 'pad1', pcb_component_id: 'pc1', pcb_port_id: 'pp1', x: 1, y: 2, width: 1.2, height: 0.8 },
    ]);
    expect(parsedModel.source).toBe('circuit_json');
    expect(parsedModel.pads[0].netName).toBe('V3P3');
    expect(parsedModel.nets).toContain('V3P3');
  });
  it('generates dynamic SPICE netlists per rail regulator topology and parameterized M2/M5 drills', () => {
    const xiao = createSeeedXiaoBenchPreset();
    expect(inferRegulatorTypeForRail(xiao, xiao.rails[1])).toBe('direct_battery');
    const netlist = buildRailNetlist({
      railId: 'V3P3',
      nominalV: 3.3,
      idleCurrentA: 0.02,
      peakCurrentA: 0.25,
      regulatorType: 'buck',
      bulkCapUf: 22,
      decouplingCount: 3,
    });
    expect(netlist).toContain('Cbulk vrail 0 22u IC=0');
    expect(netlist).toContain('Cdec3 vrail 0 100n IC=0');
    expect(netlist).toContain('Rsrc vraw vrail 0.05');

    const m2a = generateM2Scenario(0);
    const m2b = generateM2Scenario(1);
    expect(m2a.correctNet).toBe('vbat_gnd');
    expect(m2b.correctNet).toBe('i2c_short');

    const m5 = generateM5ToleranceScenario(0);
    expect(m5.interferenceMm).toBe(0.3);
  });

  it('parses Seeed XIAO diagnostic snapshot lines and generic KEY=VALUE telemetry', () => {
    const xiao = createSeeedXiaoBenchPreset();
    const monitor = new ImuStreamMonitor();
    monitor.pushText(
      [
        '--- EVT-0 DIAGNOSTIC SNAPSHOT ---',
        'IMU (LSM6DSO) : OK @ 0x6B',
        'Haptic (DRV)  : OK @ 0x5A | DIAG=0 | f0=205.0 Hz',
        'CO2=612 TEMP=26.4',
      ].join('\n') + '\n',
    );
    const stats = monitor.getStats();
    expect(stats.bootBannerSeen).toBe(true);
    expect(stats.latestMetrics.co2).toBe(612);
    expect(stats.latestMetrics.temp).toBe(26.4);
    const diff = diffI2cScan(xiao, stats.i2cFoundAddresses);
    expect(diff.matched).toBe(true);
  });

  it('parses boot banner, I2C scan diff, noise floor, and 100 Hz IMU frames accurately', () => {
    const spec = createCapstonePreset();
    const monitor = new ImuStreamMonitor();
    const lines = [
      'BENCHPASS_BOOT fw=0.1.0',
      'I2C_FOUND: 0x5A, 0x6A',
      ...Array.from({ length: 200 }, (_, i) => `IMU,${i},${i * 10000},${i % 2 === 0 ? 0.01 : -0.01},0,9.81,0,0,0`),
    ].join('\n') + '\n';

    monitor.pushText(lines);
    const stats = monitor.getStats();
    expect(stats.bootBannerSeen).toBe(true);
    expect(stats.receivedCount).toBe(200);
    expect(stats.droppedCount).toBe(0);
    expect(stats.pass100HzUnder1PctDrop).toBe(true);

    const nf = monitor.getNoiseFloorStats();
    expect(nf.sampleCount).toBe(200);
    expect(nf.axStdDev).toBeCloseTo(0.01, 4);

    const diff = diffI2cScan(spec, stats.i2cFoundAddresses);
    expect(diff.matched).toBe(true);
    expect(diff.missing).toHaveLength(0);
  });

  it('computes 8-hour battery runtime strictly from measured current', () => {
    const pass = computeMeasuredBatteryHours({
      batteryMah: 500,
      activeMa: 48,
      sleepMa: 1.0,
      activeDutyPct: 50,
    });
    expect(pass.avgCurrentMa).toBe(24.5);
    expect(pass.estimatedHours).toBeGreaterThan(8.0);
    expect(pass.meets8HourGate).toBe(true);

    const fail = computeMeasuredBatteryHours({
      batteryMah: 250,
      activeMa: 80,
      sleepMa: 10,
      activeDutyPct: 80,
    });
    expect(fail.meets8HourGate).toBe(false);
  });

  it('round-trips BenchPassProjectSnapshot and rejects corrupted JSON snapshots', () => {
    const soil = createPlantSoilMonitorPreset();
    const json = serializeProjectSnapshot({
      schemaVersion: 1,
      savedAt: '2026-12-15T05:30:00Z',
      activeTab: 'S3',
      spec: soil,
      simResults: [{ railId: 'V3P3', simulatedMinV: 3.2, simulatedMaxV: 3.3, peakCurrentA: 0.31 }],
      safetyLog: {
        schemaVersion: 1,
        projectId: soil.projectId,
        gateId: 'G2',
        boardRevision: 'revA',
        entries: [],
        result: 'blocked',
      },
      metricGate: {
        schemaVersion: 1,
        gateId: 'MG-SOIL-DELTA',
        version: 1,
        hypothesis: 'ADC >= 400 mV',
        metric: { name: 'soil_mv', unit: 'mV', method: 'serial_kv' },
        threshold: { op: '>=', value: 400 },
        trialsRequired: 1,
        evidence: [],
        computed: { value: 0 },
        verdict: 'inconclusive',
      },
      pcbSkipped: true,
      enclosure: { watertight: false, minWallMm: 2.0, clearanceMm: 0.25, process: 'fdm' },
      handoffPacket: null,
      timeline: [{ at: '2026-12-15T05:30:00Z', kind: 'INIT', message: 'Started' }],
      activeHours: 1.25,
      rawSerialLog: 'SOIL_MV=1420\n',
    });

    const loaded = parseProjectSnapshot(json);
    expect(loaded.spec.projectId).toBe('plant-soil-monitor-v1');
    expect(loaded.activeTab).toBe('S3');
    expect(loaded.pcbSkipped).toBe(true);
    expect(loaded.rawSerialLog).toBe('SOIL_MV=1420\n');
    expect(() => parseProjectSnapshot('{"schemaVersion":99}')).toThrow(/Unsupported/);
  });

  it('generates board-tailored Arduino starter sketches for Soil, CO2, and Seeed XIAO projects', () => {
    const soilSketch = generateStarterArduinoSketch(createPlantSoilMonitorPreset());
    expect(soilSketch.filename).toContain('plant-soil-monitor-v1');
    expect(soilSketch.code).toContain('Wire.begin(8, 9)');
    expect(soilSketch.code).toContain('SOIL_MV=');

    const co2Sketch = generateStarterArduinoSketch(createCo2MonitorPreset());
    expect(co2Sketch.code).toContain('CO2=580');

    const xiaoSketch = generateStarterArduinoSketch(createSeeedXiaoBenchPreset());
    expect(xiaoSketch.boardLabel).toContain('XIAO nRF52840');
    expect(xiaoSketch.code).toContain('BENCHPASS_BOOT fw=0.1.0 target=seeed-xiao-nrf52840');
    expect(xiaoSketch.code).toContain('IMU,%lu,%lu');
  });

  it('generates Laser Cut DXF/SVG panels, auto-tolerance rows, and checks BLE constants safely', () => {
    const laser = generateLaserCutEnclosure({
      pcbW: 60,
      pcbD: 54,
      wallMm: 3.0,
      clearanceMm: 0.15,
    });
    expect(laser.panelCount).toBe(6);
    expect(laser.dxf).toContain('SECTION');
    expect(laser.dxf).toContain('LINE');
    expect(laser.dxf).toContain('CIRCLE');
    expect(laser.svg).toContain('<svg');

    const soil = createPlantSoilMonitorPreset();
    const tolerances = buildAutoToleranceTable({
      spec: soil,
      pcbW: 60,
      pcbD: 54,
      enclosure: { watertight: true, minWallMm: 3.0, clearanceMm: 0.15, process: 'laser' },
      testedOnPrint: true,
    });
    expect(tolerances.length).toBeGreaterThanOrEqual(4);
    expect(tolerances.some((r) => r.source === 'pcb_outline' && r.fit === 'press')).toBe(true);
    expect(tolerances.some((r) => r.source === 'datasheet')).toBe(true);
    expect(NORDIC_UART_SERVICE_UUID).toBe('6e400001-b5a3-f393-e0a9-e50e24dcca9e');
    expect(typeof isWebBluetoothSupported()).toBe('boolean');
  });
});
