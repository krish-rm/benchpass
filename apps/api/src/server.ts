import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { z } from 'zod';
import {
  FabLabHandoffPacketSchema,
  ProjectSpecGraphSchema,
  SafetyEntrySchema,
  SafetyGateLogSchema,
  ValidationMetricGateSchema,
  createCapstonePreset,
  createSeeedXiaoBenchPreset,
  type BoardPresetId,
  type McuFamily,
  type SafetyGateLog,
} from '@benchpass/schemas';
import {
  DIAGNOSTIC_TREES,
  canUnlockPowerOn,
  evaluateProjectState,
  evaluateSafetyEntryPlausibility,
} from '@benchpass/rule-engine';
import { lookupComponentStock } from './stock-service.js';
import { ingestUntrustedAiSpec } from './spec-ingest.js';
import { extractDatasheetPdf } from './datasheet-service.js';
import { generateGuardedTutorReply, getGeminiModelName } from './tutor-llm.js';
import { buildBenchOrderKit, formatBenchKitCsv, synthesizeSpecFromIdea } from './kit-service.js';
import { runCadBuild123dStepExport, runKicadWorkerCheck } from './worker-clients.js';
import { VERIFIED_SUBCIRCUITS, applySubcircuitBlockToSpec } from './subcircuits.js';
import { V2CollaborationStore } from './v2-store.js';

const defaultV2Store = new V2CollaborationStore();

const MIME_BY_EXT: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const WEB_DIST_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');

const EvaluateRequestSchema = z.object({
  spec: ProjectSpecGraphSchema,
  simResults: z
    .array(
      z.object({
        railId: z.string(),
        simulatedMinV: z.number(),
        simulatedMaxV: z.number(),
        peakCurrentA: z.number(),
      }),
    )
    .default([]),
  safetyLog: SafetyGateLogSchema,
  metricGates: z.array(ValidationMetricGateSchema).default([]),
  enclosure: z
    .object({
      watertight: z.boolean(),
      minWallMm: z.number(),
      clearanceMm: z.number(),
      process: z.enum(['fdm', 'sla', 'laser']),
    })
    .default({ watertight: false, minWallMm: 2.0, clearanceMm: 0.25, process: 'fdm' }),
  handoffPacket: FabLabHandoffPacketSchema.nullable().default(null),
  pivoted: z.boolean().optional(),
});

const SafetyCheckRequestSchema = z.object({
  safetyLog: SafetyGateLogSchema,
  hasLiPoInBom: z.boolean().default(true),
  entry: SafetyEntrySchema.omit({ plausibility: true, diagnosticHint: true }),
  expectedNominalV: z.number().optional(),
  tolerancePct: z.number().optional(),
});

const TutorRequestSchema = z.object({
  userMessage: z.string().min(1),
  spec: ProjectSpecGraphSchema.optional(),
  untrustedContext: z
    .object({
      sourceKind: z.enum(['ai_spec', 'datasheet_excerpt', 'serial_log']),
      text: z.string(),
    })
    .optional(),
});

export interface ApiResponse {
  status: number;
  body: unknown;
}

export async function handleApiRoute(
  method: string,
  urlStr: string,
  rawBody?: unknown,
  deps: { fetchImpl?: typeof fetch; v2Store?: V2CollaborationStore } = {},
): Promise<ApiResponse> {
  const url = new URL(urlStr, 'http://localhost');
  const v2Store = deps.v2Store ?? defaultV2Store;

  if (method === 'GET' && url.pathname === '/api/health') {
    const llmConfigured = Boolean(process.env.GEMINI_API_KEY);
    return {
      status: 200,
      body: {
        ok: true,
        service: 'benchpass-api',
        llmConfigured,
        llmModel: llmConfigured ? getGeminiModelName() : 'deterministic-socratic-fallback',
      },
    };
  }

  if (method === 'GET' && url.pathname === '/api/preset/capstone') {
    return { status: 200, body: createCapstonePreset() };
  }

  if (method === 'GET' && url.pathname === '/api/preset/xiao') {
    const spec = createSeeedXiaoBenchPreset();
    const benchKit = buildBenchOrderKit(spec);
    return { status: 200, body: { spec, benchKit, benchKitCsv: formatBenchKitCsv(benchKit) } };
  }

  if (method === 'POST' && url.pathname === '/api/spec/from-idea') {
    const body = rawBody as
      | {
          ideaText?: string;
          preferredMcu?: McuFamily;
          boardPreset?: BoardPresetId;
          needsWifi?: boolean;
          batteryPowered?: boolean;
          checkLiveStock?: boolean;
        }
      | undefined;
    if (!body?.ideaText || typeof body.ideaText !== 'string') {
      return { status: 400, body: { error: 'Provide ideaText string' } };
    }
    const result = await synthesizeSpecFromIdea({
      ideaText: body.ideaText,
      preferredMcu: body.preferredMcu,
      boardPreset: body.boardPreset,
      needsWifi: body.needsWifi,
      batteryPowered: body.batteryPowered,
      fetchImpl: body.checkLiveStock ? deps.fetchImpl ?? fetch : undefined,
    });
    return { status: 200, body: result };
  }

  if (method === 'POST' && url.pathname === '/api/kit/generate') {
    const parsed = ProjectSpecGraphSchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 400, body: { error: 'Invalid ProjectSpecGraph payload', issues: parsed.error.issues } };
    }
    const items = buildBenchOrderKit(parsed.data);
    return { status: 200, body: { items, csv: formatBenchKitCsv(items) } };
  }

  if (method === 'POST' && url.pathname === '/api/evaluate') {
    const parsed = EvaluateRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 400, body: { error: 'Invalid evaluation payload', issues: parsed.error.issues } };
    }
    const summary = evaluateProjectState(parsed.data);
    return { status: 200, body: summary };
  }

  if (method === 'POST' && url.pathname === '/api/safety/check') {
    const parsed = SafetyCheckRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 400, body: { error: 'Invalid safety check payload', issues: parsed.error.issues } };
    }
    const { safetyLog, hasLiPoInBom, entry, expectedNominalV, tolerancePct } = parsed.data;
    const result = evaluateSafetyEntryPlausibility(entry, { expectedNominalV, tolerancePct });
    const updatedLog: SafetyGateLog = {
      ...safetyLog,
      entries: [...safetyLog.entries, { ...entry, ...result }],
    };
    const unlocked = canUnlockPowerOn(updatedLog, hasLiPoInBom);
    const tree =
      result.diagnosticHint && result.diagnosticHint in DIAGNOSTIC_TREES
        ? DIAGNOSTIC_TREES[result.diagnosticHint]
        : null;
    return {
      status: 200,
      body: {
        ...result,
        diagnosticTree: tree,
        powerOnUnlocked: unlocked,
        updatedLog,
      },
    };
  }

  if (method === 'POST' && url.pathname === '/api/tutor/respond') {
    const parsed = TutorRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return { status: 400, body: { error: 'Invalid tutor request', issues: parsed.error.issues } };
    }

    const { userMessage, spec, untrustedContext } = parsed.data;
    const reply = await generateGuardedTutorReply({
      userMessage,
      spec: spec ?? createCapstonePreset(),
      untrustedContext,
      fetchImpl: deps.fetchImpl,
    });
    return { status: 200, body: reply };
  }

  if (method === 'GET' && url.pathname === '/api/stock') {
    const lcsc = url.searchParams.get('lcsc') ?? undefined;
    const mpn = url.searchParams.get('mpn') ?? undefined;
    if (!lcsc && !mpn) {
      return { status: 400, body: { error: 'Provide lcsc or mpn query parameter' } };
    }
    const stock = await lookupComponentStock({ lcsc, mpn }, deps.fetchImpl);
    return { status: 200, body: stock };
  }

  if (method === 'POST' && url.pathname === '/api/spec/ingest') {
    const body = rawBody as { rawText?: string; checkLiveStock?: boolean } | undefined;
    if (!body?.rawText || typeof body.rawText !== 'string') {
      return { status: 400, body: { error: 'Provide rawText string' } };
    }
    const result = await ingestUntrustedAiSpec(body.rawText, {
      checkLiveStock: body.checkLiveStock,
      fetchImpl: deps.fetchImpl,
    });
    return { status: 200, body: result };
  }

  if (method === 'POST' && url.pathname === '/api/pcb/export') {
    const { buildCapstonePcbPackage, buildPcbPackageFromSpec } = await import('./pcb-service.js');
    const body = (rawBody as { spec?: unknown; widthMm?: number; heightMm?: number } | undefined) ?? {};
    if (body.spec) {
      const parsedSpec = ProjectSpecGraphSchema.safeParse(body.spec);
      if (!parsedSpec.success) {
        return { status: 400, body: { error: 'Invalid ProjectSpecGraph for PCB export', issues: parsedSpec.error.issues } };
      }
      try {
        const pkg = await buildPcbPackageFromSpec(parsedSpec.data, {
          widthMm: body.widthMm,
          heightMm: body.heightMm,
        });
        return { status: 200, body: pkg };
      } catch (err) {
        return {
          status: 422,
          body: { error: err instanceof Error ? err.message : 'PCB generation failed' },
        };
      }
    }
    const pkg = await buildCapstonePcbPackage({
      widthMm: body.widthMm,
      heightMm: body.heightMm,
    });
    return { status: 200, body: pkg };
  }

  if (method === 'POST' && url.pathname === '/api/pcb/kicad-check') {
    const body = (rawBody as { gerbersZipBase64?: string; kicadSch?: string; kicadPcb?: string } | undefined) ?? {};
    if (!body.gerbersZipBase64 && !body.kicadSch && !body.kicadPcb) {
      return { status: 400, body: { error: 'Provide gerbersZipBase64, kicadSch, or kicadPcb' } };
    }
    const result = await runKicadWorkerCheck({
      gerbersZipBase64: body.gerbersZipBase64,
      kicadSch: body.kicadSch,
      kicadPcb: body.kicadPcb,
      fetchImpl: deps.fetchImpl,
    });
    return { status: 200, body: result };
  }

  if (method === 'POST' && url.pathname === '/api/cad/step') {
    const body = (rawBody as { pcbW?: number; pcbD?: number; wallMm?: number; clearanceMm?: number } | undefined) ?? {};
    const res = await runCadBuild123dStepExport({
      pcbW: body.pcbW ?? 60,
      pcbD: body.pcbD ?? 54,
      wallMm: body.wallMm ?? 2.0,
      clearanceMm: body.clearanceMm ?? 0.25,
      fetchImpl: deps.fetchImpl,
    });
    return { status: res.ok ? 200 : 503, body: res };
  }

  if (method === 'POST' && url.pathname === '/api/datasheets/extract') {
    const body = rawBody as { lcsc?: string; pdfBase64?: string; pdfUrl?: string } | undefined;
    if (!body?.lcsc || (!body.pdfBase64 && !body.pdfUrl)) {
      return { status: 400, body: { error: 'Provide lcsc and either pdfBase64 or pdfUrl' } };
    }
    const extracted = await extractDatasheetPdf({
      lcsc: body.lcsc,
      pdfBase64: body.pdfBase64,
      pdfUrl: body.pdfUrl,
      fetchImpl: deps.fetchImpl,
    });
    return { status: 200, body: extracted };
  }

  // Phase 3 (V2): Verified Community Subcircuit Library
  if (method === 'GET' && url.pathname === '/api/v2/subcircuits') {
    return { status: 200, body: { blocks: VERIFIED_SUBCIRCUITS } };
  }

  if (method === 'POST' && url.pathname === '/api/v2/subcircuits/apply') {
    const body = rawBody as { spec?: unknown; blockId?: string } | undefined;
    const specParsed = ProjectSpecGraphSchema.safeParse(body?.spec);
    if (!specParsed.success || !body?.blockId) {
      return { status: 400, body: { error: 'Provide valid spec and blockId' } };
    }
    try {
      const applied = applySubcircuitBlockToSpec(specParsed.data, body.blockId);
      return { status: 200, body: applied };
    } catch (err) {
      return { status: 404, body: { error: err instanceof Error ? err.message : String(err) } };
    }
  }

  // Phase 3 (V2): Fab Lab Reviewer Portal (P3)
  if (method === 'GET' && url.pathname === '/api/v2/reviews') {
    const reviews = await v2Store.listReviews();
    return { status: 200, body: { reviews } };
  }

  if (method === 'POST' && url.pathname === '/api/v2/reviews') {
    const body = rawBody as { submittedBy?: string; packet?: unknown; initialComment?: string } | undefined;
    const packetParsed = FabLabHandoffPacketSchema.safeParse(body?.packet);
    if (!packetParsed.success) {
      return { status: 400, body: { error: 'Invalid FabLabHandoffPacket', details: packetParsed.error.flatten() } };
    }
    const created = await v2Store.submitReview({
      submittedBy: body?.submittedBy ?? 'Founder (P1)',
      packet: packetParsed.data,
      initialComment: body?.initialComment,
    });
    return { status: 201, body: created };
  }

  if (method === 'POST' && url.pathname === '/api/v2/reviews/decide') {
    const body = rawBody as
      | {
          reviewId?: string;
          reviewerName?: string;
          status?: 'pending' | 'approved' | 'changes_requested';
          comment?: string;
          machineSlotNote?: string;
        }
      | undefined;
    if (!body?.reviewId || !body.status || !['pending', 'approved', 'changes_requested'].includes(body.status)) {
      return { status: 400, body: { error: 'Provide reviewId and valid status' } };
    }
    try {
      const updated = await v2Store.decideReview({
        reviewId: body.reviewId,
        reviewerName: body.reviewerName ?? 'Fab Lab Mentor (P3)',
        status: body.status,
        comment: body.comment,
        machineSlotNote: body.machineSlotNote,
      });
      return { status: 200, body: updated };
    } catch (err) {
      return { status: 404, body: { error: err instanceof Error ? err.message : String(err) } };
    }
  }

  // Phase 3 (V2): Local Assembler Work Orders (P4)
  if (method === 'GET' && url.pathname === '/api/v2/work-orders') {
    const workOrders = await v2Store.listWorkOrders();
    return { status: 200, body: { workOrders } };
  }

  if (method === 'POST' && url.pathname === '/api/v2/work-orders') {
    const body = rawBody as { spec?: unknown; createdBy?: string; assigneeName?: string } | undefined;
    const specParsed = ProjectSpecGraphSchema.safeParse(body?.spec);
    if (!specParsed.success) {
      return { status: 400, body: { error: 'Invalid ProjectSpecGraph' } };
    }
    const order = await v2Store.createWorkOrderFromSpec({
      spec: specParsed.data,
      createdBy: body?.createdBy ?? 'Founder (P1)',
      assigneeName: body?.assigneeName,
    });
    return { status: 201, body: order };
  }

  if (method === 'POST' && url.pathname === '/api/v2/work-orders/complete-step') {
    const body = rawBody as
      | {
          workOrderId?: string;
          stepNumber?: number;
          technicianName?: string;
          photoRef?: string;
          notes?: string;
        }
      | undefined;
    if (!body?.workOrderId || typeof body.stepNumber !== 'number' || !body.photoRef?.trim()) {
      return { status: 400, body: { error: 'Provide workOrderId, stepNumber, and photoRef' } };
    }
    try {
      const updated = await v2Store.completeWorkOrderStep({
        workOrderId: body.workOrderId,
        stepNumber: body.stepNumber,
        technicianName: body.technicianName ?? 'Local Technician (P4)',
        photoRef: body.photoRef,
        notes: body.notes,
      });
      return { status: 200, body: updated };
    } catch (err) {
      return { status: 404, body: { error: err instanceof Error ? err.message : String(err) } };
    }
  }

  return { status: 404, body: { error: `Not found: ${method} ${url.pathname}` } };
}

async function tryServeStaticSpa(urlStr: string, res: ServerResponse): Promise<boolean> {
  const url = new URL(urlStr, 'http://localhost');
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return false;

  const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
  let candidate = path.resolve(WEB_DIST_DIR, rel);
  if (candidate !== WEB_DIST_DIR && !candidate.startsWith(WEB_DIST_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain' });
    res.end('Forbidden');
    return true;
  }

  try {
    let stat = await fs.stat(candidate).catch(() => null);
    if (stat?.isDirectory()) {
      candidate = path.join(candidate, 'index.html');
      stat = await fs.stat(candidate).catch(() => null);
    }
    if (!stat?.isFile() && !path.extname(rel)) {
      candidate = path.join(WEB_DIST_DIR, 'index.html');
      stat = await fs.stat(candidate).catch(() => null);
    }
    if (!stat?.isFile()) return false;

    const ext = path.extname(candidate).toLowerCase();
    const mime = MIME_BY_EXT[ext] ?? 'application/octet-stream';
    const bytes = await fs.readFile(candidate);
    res.writeHead(200, { 'Content-Type': mime });
    res.end(bytes);
    return true;
  } catch {
    return false;
  }
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      if (chunks.length === 0) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

export function createApiServer(): http.Server {
  return http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      if ((req.method ?? 'GET') === 'GET' && (await tryServeStaticSpa(req.url ?? '/', res))) {
        return;
      }
      const body = req.method === 'POST' ? await readJsonBody(req) : undefined;
      const out = await handleApiRoute(req.method ?? 'GET', req.url ?? '/', body);
      res.writeHead(out.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out.body));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Internal server error' }));
    }
  });
}
