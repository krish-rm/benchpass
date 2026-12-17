import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import JSZip from 'jszip';

const execFileAsync = promisify(execFile);

const REQUIRED_GERBER_LAYERS = ['F_Cu', 'B_Cu', 'F_Mask', 'B_Mask', 'Edge_Cuts'] as const;

export interface GerberValidationSummary {
  filesCount: number;
  files: string[];
  missingLayers: string[];
  headerErrors: string[];
  gerberValid: boolean;
}

export interface KicadCheckResponse {
  ok: boolean;
  mode: 'kicad_worker' | 'gerber_structural_fallback';
  kicad: {
    kicadCliAvailable: boolean;
    ercErrors: number | null;
    drcErrors: number | null;
    note?: string;
  };
  gerbers: GerberValidationSummary | null;
}

export async function validateGerberZipLocally(gerbersZipBase64: string): Promise<GerberValidationSummary> {
  const buf = Buffer.from(gerbersZipBase64, 'base64');
  const zip = await JSZip.loadAsync(buf);
  const files = Object.keys(zip.files).filter((n) => !zip.files[n].dir);

  const missingLayers = REQUIRED_GERBER_LAYERS.filter(
    (layer) => !files.some((f) => f.toLowerCase().includes(layer.toLowerCase())),
  ) as string[];

  const hasDrill = files.some((f) => f.toLowerCase().endsWith('.drl') || f.toLowerCase().includes('drill'));
  if (!hasDrill) missingLayers.push('Excellon .drl');

  const headerErrors: string[] = [];
  for (const fname of files) {
    if (!fname.toLowerCase().endsWith('.gbr')) continue;
    const text = await zip.files[fname].async('string');
    if (!text.includes('%FSLAX') && !text.includes('%MO')) {
      headerErrors.push(`${fname}: missing RS-274X %FSLAX/%MO header`);
    }
  }

  return {
    filesCount: files.length,
    files,
    missingLayers,
    headerErrors,
    gerberValid: missingLayers.length === 0 && headerErrors.length === 0,
  };
}

/**
 * Delegates ERC/DRC + Gerber inspection to isolated workers/kicad-kibot container when KICAD_WORKER_URL is set;
 * otherwise validates RS-274X Gerbers/Excellon locally and reports kicadCliAvailable: false honestly.
 */
export async function runKicadWorkerCheck(params: {
  gerbersZipBase64?: string;
  kicadSch?: string;
  kicadPcb?: string;
  fetchImpl?: typeof fetch;
}): Promise<KicadCheckResponse> {
  const workerUrl = process.env.KICAD_WORKER_URL;
  const fetchFn = params.fetchImpl ?? fetch;
  if (workerUrl) {
    const res = await fetchFn(`${workerUrl.replace(/\/$/, '')}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gerbersZipBase64: params.gerbersZipBase64,
        kicadSch: params.kicadSch,
        kicadPcb: params.kicadPcb,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as Omit<KicadCheckResponse, 'mode'>;
      return { ...data, mode: 'kicad_worker' };
    }
  }

  const gerbers = params.gerbersZipBase64
    ? await validateGerberZipLocally(params.gerbersZipBase64)
    : null;

  return {
    ok: true,
    mode: 'gerber_structural_fallback',
    kicad: {
      kicadCliAvailable: false,
      ercErrors: null,
      drcErrors: null,
      note: 'KICAD_WORKER_URL is not configured; RS-274X Gerber/Excellon structure checked locally. Run workers/kicad-kibot Docker container for kicad-cli ERC/DRC.',
    },
    gerbers,
  };
}

export interface CadStepExportResponse {
  ok: boolean;
  build123dAvailable: boolean;
  elapsedMs?: number;
  outerDimensionsMm?: { width: number; depth: number; height: number };
  bottomStepBase64?: string;
  topStepBase64?: string;
  error?: string;
}

/**
 * Invokes isolated workers/cad-build123d worker via CAD_WORKER_URL or local Python script.
 */
export async function runCadBuild123dStepExport(params: {
  pcbW: number;
  pcbD: number;
  pcbT?: number;
  wallMm?: number;
  clearanceMm?: number;
  innerH?: number;
  lidFitClearanceMm?: number;
  fetchImpl?: typeof fetch;
}): Promise<CadStepExportResponse> {
  const workerUrl = process.env.CAD_WORKER_URL;
  const fetchFn = params.fetchImpl ?? fetch;
  if (workerUrl) {
    const res = await fetchFn(`${workerUrl.replace(/\/$/, '')}/export-step`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = (await res.json()) as CadStepExportResponse;
    return data;
  }

  // Fallback: probe local workers/cad-build123d/enclosure_step.py if present
  const roots = [process.cwd(), path.resolve(process.cwd(), '../..')];
  for (const r of roots) {
    const script = path.join(r, 'workers', 'cad-build123d', 'enclosure_step.py');
    try {
      await fs.access(script);
      const { stdout } = await execFileAsync(
        'python',
        [script, '--pcb-w', String(params.pcbW), '--pcb-d', String(params.pcbD)],
        { timeout: 30_000, maxBuffer: 8 * 1024 * 1024 },
      );
      return JSON.parse(stdout.trim()) as CadStepExportResponse;
    } catch {
      // try next root or report unavailable
    }
  }

  return {
    ok: false,
    build123dAvailable: false,
    error: 'CAD_WORKER_URL not configured and build123d not installed locally; run workers/cad-build123d Docker container for ISO STEP export.',
  };
}
