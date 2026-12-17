import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import React from 'react';
import esbuild from 'esbuild';
import JSZip from 'jszip';
import { Circuit } from '@tscircuit/core';
import {
  fetchEasyEDAComponent,
  EasyEdaJsonSchema,
  convertEasyEdaJsonToCircuitJson,
  convertRawEasyEdaToTs,
} from 'easyeda';
import { convertCircuitJsonToGerberFiles } from 'circuit-json-to-gerber';
import {
  populatePartOrientationMetadata,
  convertCircuitJsonToPickAndPlaceCsv,
  type PickAndPlaceRotationWarning,
} from 'circuit-json-to-pnp-csv';
import { runAllChecks } from '@tscircuit/checks';
import type { AnyCircuitElement } from 'circuit-json';
import type { ProjectSpecGraph } from '@benchpass/schemas';

const CACHE_DIR = process.env.BENCHPASS_CACHE_DIR
  ? path.resolve(process.env.BENCHPASS_CACHE_DIR)
  : process.env.VERCEL
    ? path.join(os.tmpdir(), 'benchpass-pcb-cache')
    : path.resolve(process.cwd(), '.pcb-cache');

const CAPSTONE_LCSC = [
  { key: 'ESP32', lcsc: 'C2913202', mpn: 'ESP32-S3-WROOM-1-N16R8' },
  { key: 'IMU', lcsc: 'C2655100', mpn: 'LSM6DSOTR' },
  { key: 'HAPTIC', lcsc: 'C527464', mpn: 'DRV2605LDGSR' },
  { key: 'CHARGER', lcsc: 'C424093', mpn: 'MCP73831T-2ACI/OT' },
  { key: 'LDO', lcsc: 'C23380830', mpn: 'AP2112K-3.3TRG1' },
];

async function getRawEasyEda(lcsc: string): Promise<Record<string, unknown>> {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const cacheFile = path.join(CACHE_DIR, `${lcsc}.json`);
  try {
    return JSON.parse(await fs.readFile(cacheFile, 'utf8')) as Record<string, unknown>;
  } catch {
    const raw = (await fetchEasyEDAComponent(lcsc)) as Record<string, unknown>;
    await fs.writeFile(cacheFile, JSON.stringify(raw), 'utf8');
    return raw;
  }
}

async function compileTsxModule(tsxSource: string, filename: string): Promise<Record<string, unknown>> {
  await fs.mkdir(CACHE_DIR, { recursive: true });
  const result = await esbuild.transform(tsxSource, {
    loader: 'tsx',
    jsx: 'transform',
    jsxFactory: 'React.createElement',
    jsxFragment: 'React.Fragment',
    format: 'esm',
    sourcefile: filename,
  });
  const modPath = path.join(CACHE_DIR, filename.replace(/\.tsx$/, '.mjs'));
  (globalThis as Record<string, unknown>).__BENCHPASS_REACT__ = React;
  const reactBridge = 'const React = globalThis.__BENCHPASS_REACT__;';
  let codeWithReact = result.code.replace(
    /^\s*import\s+(?:\*\s+as\s+)?React\s+from\s+["']react["'];?\s*$/gm,
    reactBridge,
  );
  if (codeWithReact.includes('React') && !codeWithReact.includes('__BENCHPASS_REACT__')) {
    codeWithReact = `${reactBridge}\n${codeWithReact}`;
  }
  await fs.writeFile(modPath, codeWithReact, 'utf8');
  return (await import(`file://${modPath.replace(/\\/g, '/')}?t=${Date.now()}`)) as Record<string, unknown>;
}

function buildJlcpcbBomCsv(circuitJson: AnyCircuitElement[]): string {
  const rows: string[] = ['"Designator","Comment","Value","Footprint","JLCPCB Part #"'];
  const pcbBySource = new Map<string, { footprint?: string }>();
  for (const el of circuitJson) {
    if (el.type === 'pcb_component' && el.source_component_id) {
      pcbBySource.set(el.source_component_id, {
        footprint: (el as { pcb_component_id?: string }).pcb_component_id,
      });
    }
  }
  for (const el of circuitJson) {
    if (el.type !== 'source_component') continue;
    const sc = el as unknown as {
      source_component_id: string;
      name: string;
      manufacturer_part_number?: string;
      supplier_part_numbers?: { jlcpcb?: string[] };
      capacitance?: number;
      resistance?: number;
      ftype?: string;
    };
    const lcsc = sc.supplier_part_numbers?.jlcpcb?.[0] ?? '';
    const comment = sc.manufacturer_part_number ?? (sc.capacitance ? `${sc.capacitance}` : sc.resistance ? `${sc.resistance}` : sc.name);
    const value = lcsc || comment;
    const fp = lcsc || pcbBySource.get(sc.source_component_id)?.footprint || sc.ftype || 'SMD';
    rows.push(`"${sc.name}","${comment}","${value}","${fp}","${lcsc}"`);
  }
  return rows.join('\r\n');
}

const EXPLORER_ELEMENT_TYPES = new Set([
  'pcb_board',
  'source_component',
  'pcb_component',
  'pcb_smtpad',
  'pcb_plated_hole',
  'pcb_trace',
  'source_net',
  'source_port',
  'pcb_port',
  'source_trace',
]);

function filterExplorerCircuitJson(circuitJson: AnyCircuitElement[]): unknown[] {
  return circuitJson.filter((el) => EXPLORER_ELEMENT_TYPES.has(el.type));
}

function buildLocalFabPresets(circuitJson: AnyCircuitElement[]) {
  const lionRows: string[] = ['"Designator","Quantity","Manufacturer Part Number","Footprint/Package","LCSC / Ref"'];
  const powerRows: string[] = ['"RefDes","Qty","Value / Part Number","Package","Mounted"'];
  const pcbBySource = new Map<string, { footprint?: string }>();
  for (const el of circuitJson) {
    if (el.type === 'pcb_component' && el.source_component_id) {
      pcbBySource.set(el.source_component_id, {
        footprint: (el as { pcb_component_id?: string }).pcb_component_id,
      });
    }
  }
  for (const el of circuitJson) {
    if (el.type !== 'source_component') continue;
    const sc = el as unknown as {
      source_component_id: string;
      name: string;
      manufacturer_part_number?: string;
      supplier_part_numbers?: { jlcpcb?: string[] };
      capacitance?: number;
      resistance?: number;
      ftype?: string;
    };
    const lcsc = sc.supplier_part_numbers?.jlcpcb?.[0] ?? '';
    const comment = sc.manufacturer_part_number ?? (sc.capacitance ? `${sc.capacitance}` : sc.resistance ? `${sc.resistance}` : sc.name);
    const fp = lcsc || pcbBySource.get(sc.source_component_id)?.footprint || sc.ftype || 'SMD';
    lionRows.push(`"${sc.name}","1","${comment}","${fp}","${lcsc || 'LOCAL'}"`);
    powerRows.push(`"${sc.name}","1","${comment}","${fp}","YES"`);
  }
  return {
    lioncircuits: {
      bomCsv: lionRows.join('\r\n'),
      capabilityNote: 'LionCircuits (India): 2-layer FR4 1.6 mm, min trace/space 6 mil (0.15 mm), min drill 0.3 mm.',
    },
    pcbpower: {
      bomCsv: powerRows.join('\r\n'),
      capabilityNote: 'PCB Power Market (India): 2-layer FR4 1.6 mm, min trace/space 6 mil (0.15 mm), min drill 0.3 mm.',
    },
  };
}

export function extractPinLabelsFromTsx(tsxSource: string): Record<string, string[]> {
  const m = tsxSource.match(/const\s+pinLabels\s*=\s*(\{[\s\S]*?\})\s*;/);
  if (!m) return {};
  try {
    return JSON.parse(m[1]) as Record<string, string[]>;
  } catch {
    return {};
  }
}

export function buildGenericAutoTraces(params: {
  spec: ProjectSpecGraph;
  compiledParts: Array<{
    id: string;
    role: string;
    headerCarrier?: boolean;
    pinLabels?: Record<string, string[]>;
  }>;
}): string[] {
  const traces: string[] = [];
  const hasI2c = params.spec.buses.some((b) => b.type === 'I2C');
  const mcuMappedPins = new Set(params.spec.pinMappings.map((pm) => pm.mcuPin.toUpperCase()));

  const findPinKey = (pinLabels: Record<string, string[]>, pattern: RegExp): string | null => {
    for (const [pinKey, labels] of Object.entries(pinLabels)) {
      if (labels.some((lbl) => pattern.test(lbl.trim()))) return pinKey;
    }
    return null;
  };

  for (const part of params.compiledParts) {
    if (part.headerCarrier) {
      // Standard 14-pin 2.54mm carrier header mapping (e.g. Seeed XIAO: pin5=D4/SDA, pin6=D5/SCL, pin12=3V3, pin13=GND)
      traces.push(`<trace from=".${part.id} > .pin12" to="net.V3P3" />`);
      traces.push(`<trace from=".${part.id} > .pin13" to="net.GND" />`);
      if (hasI2c) {
        traces.push(`<trace from=".${part.id} > .pin5" to="net.I2C_SDA" />`);
        traces.push(`<trace from=".${part.id} > .pin6" to="net.I2C_SCL" />`);
      }
      continue;
    }

    const labels = part.pinLabels ?? {};
    const gndPin = findPinKey(labels, /^(GND\d*|VSS\d*|AGND)$/i);
    if (gndPin) traces.push(`<trace from=".${part.id} > .${gndPin}" to="net.GND" />`);

    const pwrPin =
      part.role === 'regulator'
        ? findPinKey(labels, /^(VOUT|VO)$/i)
        : findPinKey(labels, /^(3V3|VDD\d*|VCC|VDDIO)$/i);
    if (pwrPin) traces.push(`<trace from=".${part.id} > .${pwrPin}" to="net.V3P3" />`);

    if (hasI2c) {
      if (part.role === 'mcu') {
        const sdaHint = mcuMappedPins.has('GPIO8') ? /^(IO8|GPIO8|SDA)$/i : /^SDA$/i;
        const sclHint = mcuMappedPins.has('GPIO9') ? /^(IO9|GPIO9|SCL)$/i : /^SCL$/i;
        const mcuSda = findPinKey(labels, sdaHint);
        const mcuScl = findPinKey(labels, sclHint);
        if (mcuSda) traces.push(`<trace from=".${part.id} > .${mcuSda}" to="net.I2C_SDA" />`);
        if (mcuScl) traces.push(`<trace from=".${part.id} > .${mcuScl}" to="net.I2C_SCL" />`);
      } else {
        const sdaPin = findPinKey(labels, /^(SDA|SDI)$/i);
        const sclPin = findPinKey(labels, /^(SCL|SCK)$/i);
        if (sdaPin) traces.push(`<trace from=".${part.id} > .${sdaPin}" to="net.I2C_SDA" />`);
        if (sclPin) traces.push(`<trace from=".${part.id} > .${sclPin}" to="net.I2C_SCL" />`);
      }
    }
  }
  return traces;
}

export interface PcbExportResult {
  elapsedMs: number;
  projectId: string;
  boardDimensionsMm: { width: number; height: number; layers: number };
  gerberFiles: string[];
  gerbersZipBase64: string;
  bomCsv: string;
  cplCsv: string;
  fabPresets?: ReturnType<typeof buildLocalFabPresets>;
  pcbSvg: string;
  schematicSvg: string;
  pcbErrorsCount: number;
  rotationWarnings: PickAndPlaceRotationWarning[];
  checksSummary: Array<{ type: string; message: string }>;
  circuitJsonPreview: unknown[];
}

/**
 * Builds a 2-layer tscircuit Gerber/BOM/CPL package from a ProjectSpecGraph.
 * Uses the verified capstone layout when spec.projectId === 'capstone-wearable-v1',
 * and dynamically compiles arbitrary LCSC-backed specs otherwise.
 */
export async function buildPcbPackageFromSpec(
  spec: ProjectSpecGraph,
  params: { widthMm?: number; heightMm?: number } = {},
): Promise<PcbExportResult> {
  if (spec.projectId === 'capstone-wearable-v1') {
    return buildCapstonePcbPackage(params);
  }

  const t0 = performance.now();
  const widthMm = Math.max(params.widthMm ?? 68, 68);
  const heightMm = Math.max(params.heightMm ?? 64, 64);

  const active = spec.components.filter((c) => c.status !== 'removed' && c.role !== 'lipo_battery');
  if (active.length === 0) {
    throw new Error('Cannot build PCB package: specification contains no active electronic components.');
  }

  const missingLcsc = active.filter(
    (c) => c.role !== 'mcu' && (!c.distributor?.partNo || !/^C\d+$/i.test(c.distributor.partNo)),
  );
  if (missingLcsc.length > 0) {
    throw new Error(
      `Stage 4 PCB export requires verified JLCPCB/LCSC part numbers (C-codes) for SMD parts. Missing: ${missingLcsc
        .map((c) => `${c.id} (${c.mpn})`)
        .join(', ')}. Refresh Live Stock in S0 or use the Breadboard path.`,
    );
  }

  const rawCacheByLcsc = new Map<string, Record<string, unknown>>();
  const compiledParts: Array<{
    id: string;
    lcsc?: string;
    tsxFile?: string;
    exportName?: string;
    role: string;
    headerCarrier?: boolean;
    pinLabels?: Record<string, string[]>;
  }> = [];

  for (const comp of active) {
    const rawPartNo = comp.distributor?.partNo ?? '';
    if (comp.role === 'mcu' && !/^C\d+$/i.test(rawPartNo)) {
      // Retail DevKit MCUs (e.g. Seeed XIAO nRF52840 / Pico) mount as 2.54mm carrier sockets
      compiledParts.push({ id: comp.id, role: comp.role, headerCarrier: true });
      continue;
    }
    const lcsc = rawPartNo.toUpperCase();
    const raw = await getRawEasyEda(lcsc);
    rawCacheByLcsc.set(lcsc, raw);
    const tsx = await convertRawEasyEdaToTs({ rawEasy: raw });
    const pinLabels = extractPinLabelsFromTsx(tsx);
    const tsxFile = `GEN_${comp.id}_${lcsc}.tsx`;
    const mod = await compileTsxModule(tsx, tsxFile);
    const exportName = Object.keys(mod).find((k) => typeof mod[k] === 'function');
    if (!exportName) throw new Error(`No exported component in ${tsxFile} for ${lcsc}`);
    compiledParts.push({ id: comp.id, lcsc, tsxFile, exportName, role: comp.role, pinLabels });
  }

  const autoTraces = buildGenericAutoTraces({ spec, compiledParts });

  const cols = Math.max(2, Math.ceil(Math.sqrt(compiledParts.length)));
  const xStep = Math.max(12, Math.floor((widthMm - 18) / cols));
  const placements = compiledParts.map((p, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = Math.round(-((cols - 1) * xStep) / 2 + col * xStep);
    const y = Math.round(8 - row * 18);
    if (p.headerCarrier) {
      return `<pinheader name="${p.id}" pinCount={14} pitch="2.54mm" pcbX="${x}mm" pcbY="${y}mm" />`;
    }
    return `<${p.exportName} name="${p.id}" pcbX="${x}mm" pcbY="${y}mm" pcbRotation={0} />`;
  });

  const hasI2c = spec.buses.some((b) => b.type === 'I2C');
  const boardTsx = `
import React from "react";
${compiledParts
  .filter((c) => !c.headerCarrier && c.exportName && c.tsxFile)
  .map((c) => `import { ${c.exportName} } from "./${c.tsxFile!.replace(/\.tsx$/, '.mjs')}";`)
  .join('\n')}

export const GenericCarrierBoard = () => (
  <board width="${widthMm}mm" height="${heightMm}mm" layers={2}>
    ${placements.join('\n    ')}
    <capacitor name="C_BULK" capacitance="10uF" footprint="0603" pcbX="-14mm" pcbY="-22mm" supplierPartNumbers={{ jlcpcb: ["C19702"] }} />
    <capacitor name="C_DEC" capacitance="100nF" footprint="0603" pcbX="-4mm" pcbY="-22mm" supplierPartNumbers={{ jlcpcb: ["C1591"] }} />
    ${
      hasI2c
        ? `<resistor name="R_SDA" resistance="4.7k" footprint="0603" pcbX="6mm" pcbY="-22mm" supplierPartNumbers={{ jlcpcb: ["C23162"] }} />
    <resistor name="R_SCL" resistance="4.7k" footprint="0603" pcbX="15mm" pcbY="-22mm" supplierPartNumbers={{ jlcpcb: ["C23162"] }} />
    <pinheader name="J_I2C" pinCount={2} pitch="2.54mm" pcbX="24mm" pcbY="-22mm" />`
        : ''
    }
    <pinheader name="J_PWR" pinCount={2} pitch="2.54mm" pcbX="-24mm" pcbY="-22mm" />
    <trace from=".J_PWR > .pin1" to="net.V3P3" />
    <trace from=".J_PWR > .pin2" to="net.GND" />
    <trace from=".C_BULK > .pin1" to="net.V3P3" />
    <trace from=".C_BULK > .pin2" to="net.GND" />
    <trace from=".C_DEC > .pin1" to="net.V3P3" />
    <trace from=".C_DEC > .pin2" to="net.GND" />
    ${
      hasI2c
        ? `<trace from=".R_SDA > .pin1" to="net.V3P3" />
    <trace from=".R_SDA > .pin2" to="net.I2C_SDA" />
    <trace from=".J_I2C > .pin1" to="net.I2C_SDA" />
    <trace from=".R_SCL > .pin1" to="net.V3P3" />
    <trace from=".R_SCL > .pin2" to="net.I2C_SCL" />
    <trace from=".J_I2C > .pin2" to="net.I2C_SCL" />`
        : ''
    }
    ${autoTraces.join('\n    ')}
  </board>
);
`;

  const boardMod = await compileTsxModule(boardTsx, `board_${spec.projectId.replace(/[^a-zA-Z0-9_-]/g, '_')}.tsx`);
  const BoardComp = boardMod.GenericCarrierBoard as React.ComponentType;

  const partsEngine = {
    findPart: async () => ({}),
    fetchPartCircuitJson: async ({ supplierPartNumber }: { supplierPartNumber?: string }) => {
      if (!supplierPartNumber) return undefined;
      const raw =
        rawCacheByLcsc.get(supplierPartNumber) ??
        (await getRawEasyEda(supplierPartNumber).catch(() => null));
      if (!raw) return undefined;
      return convertEasyEdaJsonToCircuitJson(EasyEdaJsonSchema.parse(raw as never));
    },
  };

  const circuit = new Circuit({ platform: { partsEngine } });
  circuit.add(React.createElement(BoardComp));
  await circuit.renderUntilSettled();
  const circuitJson = circuit.getCircuitJson();

  const orientedJson = await populatePartOrientationMetadata(circuitJson, {
    supplier: 'jlcpcb',
    partsEngine,
  });

  const gerberFiles = convertCircuitJsonToGerberFiles(circuitJson);
  const zip = new JSZip();
  for (const [name, content] of Object.entries(gerberFiles)) {
    zip.file(name, content);
  }
  const zipBuf = await zip.generateAsync({ type: 'nodebuffer' });

  const rotationWarnings: PickAndPlaceRotationWarning[] = [];
  const cplCsv = convertCircuitJsonToPickAndPlaceCsv(orientedJson, {
    supplier: 'jlcpcb',
    onRotationWarning: (w) => rotationWarnings.push(w),
  });
  const bomCsv = buildJlcpcbBomCsv(circuitJson);
  const fabPresets = buildLocalFabPresets(circuitJson);
  const pcbSvg = await circuit.getSvg({ view: 'pcb' });
  const schematicSvg = await circuit.getSvg({ view: 'schematic' });

  const checks = await runAllChecks(circuitJson);
  const pcbErrors = circuitJson.filter((e) => e.type?.includes('error'));

  return {
    elapsedMs: Math.round(performance.now() - t0),
    projectId: spec.projectId,
    boardDimensionsMm: { width: widthMm, height: heightMm, layers: 2 },
    gerberFiles: Object.keys(gerberFiles),
    gerbersZipBase64: zipBuf.toString('base64'),
    bomCsv,
    cplCsv,
    fabPresets,
    pcbSvg,
    schematicSvg,
    pcbErrorsCount: pcbErrors.length,
    rotationWarnings,
    checksSummary: checks.slice(0, 15).map((c) => ({ type: c.type, message: c.message })),
    circuitJsonPreview: filterExplorerCircuitJson(circuitJson),
  };
}

export async function buildCapstonePcbPackage(params: {
  widthMm?: number;
  heightMm?: number;
} = {}): Promise<PcbExportResult> {
  const t0 = performance.now();
  const widthMm = Math.max(params.widthMm ?? 68, 68);
  const heightMm = Math.max(params.heightMm ?? 64, 64);

  const rawCacheByLcsc = new Map<string, Record<string, unknown>>();
  const componentFiles: Array<{ key: string; lcsc: string; tsxFile: string; exportName: string }> = [];

  for (const part of CAPSTONE_LCSC) {
    const raw = await getRawEasyEda(part.lcsc);
    rawCacheByLcsc.set(part.lcsc, raw);
    const tsx = await convertRawEasyEdaToTs({ rawEasy: raw });
    const tsxFile = `${part.key}_${part.lcsc}.tsx`;
    const mod = await compileTsxModule(tsx, tsxFile);
    const exportName = Object.keys(mod).find((k) => typeof mod[k] === 'function');
    if (!exportName) throw new Error(`No exported component in ${tsxFile}`);
    componentFiles.push({ key: part.key, lcsc: part.lcsc, tsxFile, exportName });
  }

  const boardTsx = `
import React from "react";
${componentFiles.map((c) => `import { ${c.exportName} } from "./${c.tsxFile.replace(/\.tsx$/, '.mjs')}";`).join('\n')}

export const WearableCarrierBoard = () => (
  <board width="${widthMm}mm" height="${heightMm}mm" layers={2}>
    <${componentFiles[0].exportName} name="U1" pcbX="0mm" pcbY="10mm" pcbRotation={0} />
    <${componentFiles[3].exportName} name="U2" pcbX="-18mm" pcbY="-10mm" pcbRotation={0} />
    <${componentFiles[4].exportName} name="U3" pcbX="-8mm" pcbY="-10mm" pcbRotation={0} />
    <${componentFiles[1].exportName} name="U4" pcbX="10mm" pcbY="-10mm" pcbRotation={0} />
    <${componentFiles[2].exportName} name="U5" pcbX="20mm" pcbY="-10mm" pcbRotation={0} />

    <capacitor name="C1" capacitance="10uF" footprint="0603" pcbX="-13mm" pcbY="-18mm" supplierPartNumbers={{ jlcpcb: ["C19702"] }} />
    <capacitor name="C2" capacitance="100nF" footprint="0603" pcbX="-3mm" pcbY="-18mm" supplierPartNumbers={{ jlcpcb: ["C1591"] }} />
    <capacitor name="C3" capacitance="100nF" footprint="0603" pcbX="10mm" pcbY="-18mm" supplierPartNumbers={{ jlcpcb: ["C1591"] }} />
    <resistor name="R1" resistance="4.7k" footprint="0603" pcbX="16mm" pcbY="-18mm" supplierPartNumbers={{ jlcpcb: ["C23162"] }} />
    <resistor name="R2" resistance="4.7k" footprint="0603" pcbX="22mm" pcbY="-18mm" supplierPartNumbers={{ jlcpcb: ["C23162"] }} />

    <pinheader name="J1" pinCount={2} pitch="2.54mm" pcbX="-22mm" pcbY="-18mm" />
    <pinheader name="J2" pinCount={2} pitch="2.54mm" pcbX="-22mm" pcbY="-2mm" />

    <trace from=".J1 > .pin1" to="net.VBAT" />
    <trace from=".J1 > .pin2" to="net.GND" />
    <trace from=".J2 > .pin1" to="net.VBUS" />
    <trace from=".J2 > .pin2" to="net.GND" />

    <trace from=".U3 > .pin1" to="net.VBUS" />
    <trace from=".U3 > .pin3" to="net.VBUS" />
    <trace from=".U3 > .pin5" to="net.V3P3" />
    <trace from=".U3 > .pin2" to="net.GND" />

    <trace from=".U2 > .pin4" to="net.VBUS" />
    <trace from=".U2 > .pin3" to="net.VBAT" />
    <trace from=".U2 > .pin2" to="net.GND" />

    <trace from=".U1 > .pin2" to="net.V3P3" />
    <trace from=".U1 > .pin1" to="net.GND" />
    <trace from=".U1 > .pin40" to="net.GND" />
    <trace from=".U1 > .pin41" to="net.GND" />

    <trace from=".C1 > .pin1" to="net.V3P3" />
    <trace from=".C1 > .pin2" to="net.GND" />
    <trace from=".C2 > .pin1" to="net.V3P3" />
    <trace from=".C2 > .pin2" to="net.GND" />
    <trace from=".C3 > .pin1" to="net.V3P3" />
    <trace from=".C3 > .pin2" to="net.GND" />

    <trace from=".U1 > .pin12" to="net.I2C_SDA" />
    <trace from=".U1 > .pin17" to="net.I2C_SCL" />
    <trace from=".R1 > .pin1" to="net.V3P3" />
    <trace from=".R1 > .pin2" to="net.I2C_SDA" />
    <trace from=".R2 > .pin1" to="net.V3P3" />
    <trace from=".R2 > .pin2" to="net.I2C_SCL" />

    <trace from=".U4 > .pin8" to="net.V3P3" />
    <trace from=".U4 > .pin5" to="net.V3P3" />
    <trace from=".U4 > .pin12" to="net.V3P3" />
    <trace from=".U4 > .pin6" to="net.GND" />
    <trace from=".U4 > .pin7" to="net.GND" />
    <trace from=".U4 > .pin13" to="net.I2C_SCL" />
    <trace from=".U4 > .pin14" to="net.I2C_SDA" />

    <trace from=".U5 > .pin10" to="net.V3P3" />
    <trace from=".U5 > .pin5" to="net.V3P3" />
    <trace from=".U5 > .pin8" to="net.GND" />
    <trace from=".U5 > .pin2" to="net.I2C_SCL" />
    <trace from=".U5 > .pin3" to="net.I2C_SDA" />
  </board>
);
`;

  const boardMod = await compileTsxModule(boardTsx, 'board.tsx');
  const BoardComp = boardMod.WearableCarrierBoard as React.ComponentType;

  const partsEngine = {
    findPart: async () => ({}),
    fetchPartCircuitJson: async ({ supplierPartNumber }: { supplierPartNumber?: string }) => {
      if (!supplierPartNumber) return undefined;
      const raw =
        rawCacheByLcsc.get(supplierPartNumber) ??
        (await getRawEasyEda(supplierPartNumber).catch(() => null));
      if (!raw) return undefined;
      return convertEasyEdaJsonToCircuitJson(EasyEdaJsonSchema.parse(raw as never));
    },
  };

  const circuit = new Circuit({ platform: { partsEngine } });
  circuit.add(React.createElement(BoardComp));
  await circuit.renderUntilSettled();
  const circuitJson = circuit.getCircuitJson();

  const orientedJson = await populatePartOrientationMetadata(circuitJson, {
    supplier: 'jlcpcb',
    partsEngine,
  });

  const gerberFiles = convertCircuitJsonToGerberFiles(circuitJson);
  const zip = new JSZip();
  for (const [name, content] of Object.entries(gerberFiles)) {
    zip.file(name, content);
  }
  const zipBuf = await zip.generateAsync({ type: 'nodebuffer' });

  const rotationWarnings: PickAndPlaceRotationWarning[] = [];
  const cplCsv = convertCircuitJsonToPickAndPlaceCsv(orientedJson, {
    supplier: 'jlcpcb',
    onRotationWarning: (w) => rotationWarnings.push(w),
  });
  const bomCsv = buildJlcpcbBomCsv(circuitJson);
  const fabPresets = buildLocalFabPresets(circuitJson);
  const pcbSvg = await circuit.getSvg({ view: 'pcb' });
  const schematicSvg = await circuit.getSvg({ view: 'schematic' });

  const checks = await runAllChecks(circuitJson);
  const pcbErrors = circuitJson.filter((e) => e.type?.includes('error'));

  return {
    elapsedMs: Math.round(performance.now() - t0),
    projectId: 'capstone-wearable-v1',
    boardDimensionsMm: { width: widthMm, height: heightMm, layers: 2 },
    gerberFiles: Object.keys(gerberFiles),
    gerbersZipBase64: zipBuf.toString('base64'),
    bomCsv,
    cplCsv,
    fabPresets,
    pcbSvg,
    schematicSvg,
    pcbErrorsCount: pcbErrors.length,
    rotationWarnings,
    checksSummary: checks.slice(0, 15).map((c) => ({ type: c.type, message: c.message })),
    circuitJsonPreview: filterExplorerCircuitJson(circuitJson),
  };
}
