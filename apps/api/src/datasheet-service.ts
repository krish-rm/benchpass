import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface ExtractedDatasheetResult {
  lcsc: string;
  status: 'extracted' | 'scanned_manual_fallback' | 'extractor_unavailable';
  pages?: number;
  abs_max_supply_v: number | null;
  pins: Record<string, string>;
  pins_by_package?: Record<string, Record<string, string>>;
  citations: Array<{
    kind: string;
    page: number;
    excerptHash: string;
    excerpt: string;
  }>;
  note?: string;
}

/**
 * Extracts pin tables and absolute-maximum supply ratings from an uploaded PDF
 * (or temporary LCSC datasheet fetch) without retaining copyrighted full PDFs (AGENTS.md §2.C).
 */
export async function extractDatasheetPdf(params: {
  lcsc: string;
  pdfBase64?: string;
  pdfUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<ExtractedDatasheetResult> {
  const { lcsc, pdfBase64, pdfUrl } = params;
  const fetchFn = params.fetchImpl ?? fetch;

  // Locate Python extractor from Spike 6
  const roots = [process.cwd(), path.resolve(process.cwd(), '../..')];
  let extractorDir: string | null = null;
  let pythonBin = 'python';
  for (const r of roots) {
    const dir = path.join(r, 'spikes', '06_datasheet_extractor');
    const ext = path.join(dir, 'extractor.py');
    try {
      await fs.access(ext);
      extractorDir = dir;
      const venv = path.join(dir, '.venv', 'Scripts', 'python.exe');
      try {
        await fs.access(venv);
        pythonBin = venv;
      } catch {
        pythonBin = 'python';
      }
      break;
    } catch {
      // keep searching
    }
  }

  if (!extractorDir) {
    return {
      lcsc,
      status: 'extractor_unavailable',
      abs_max_supply_v: null,
      pins: {},
      citations: [],
      note: 'Python datasheet extractor not found; use manual screenshot/excerpt verification (AC-0.3).',
    };
  }

  let pdfBytes: Buffer | null = null;
  if (pdfBase64) {
    pdfBytes = Buffer.from(pdfBase64, 'base64');
  } else if (pdfUrl) {
    const res = await fetchFn(pdfUrl, { headers: { 'User-Agent': 'BenchPass-API/0.1' } });
    if (res.ok) {
      pdfBytes = Buffer.from(await res.arrayBuffer());
    }
  }

  if (!pdfBytes || pdfBytes.length === 0) {
    return {
      lcsc,
      status: 'extractor_unavailable',
      abs_max_supply_v: null,
      pins: {},
      citations: [],
      note: 'No PDF bytes supplied or downloadable.',
    };
  }

  // Write to OS temp file and ALWAYS unlink after extraction (never store full vendor PDFs in repo)
  const tmpFile = path.join(os.tmpdir(), `bp-ds-${crypto.randomUUID()}.pdf`);
  try {
    await fs.writeFile(tmpFile, pdfBytes);
    const pyScript = `
import json, pathlib, sys
sys.path.insert(0, sys.argv[1])
from extractor import extract_datasheet
res = extract_datasheet(pathlib.Path(sys.argv[2]), sys.argv[3])
print(json.dumps(res))
`;
    const { stdout } = await execFileAsync(pythonBin, ['-c', pyScript, extractorDir, tmpFile, lcsc], {
      timeout: 30_000,
      maxBuffer: 4 * 1024 * 1024,
    });
    return JSON.parse(stdout.trim()) as ExtractedDatasheetResult;
  } catch (err) {
    return {
      lcsc,
      status: 'extractor_unavailable',
      abs_max_supply_v: null,
      pins: {},
      citations: [],
      note: `Extraction failed (${err instanceof Error ? err.message : String(err)}); use manual verification.`,
    };
  } finally {
    await fs.unlink(tmpFile).catch(() => {});
  }
}
