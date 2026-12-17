import type {
  FabLabHandoffPacket,
  ProjectSpecGraph,
  SafetyGateLog,
  ValidationMetricGate,
} from '@benchpass/schemas';
import type { EnclosureCheckInput, SimRailResult } from '@benchpass/rule-engine';
import type { CanvasTabId } from '../components/StageCanvas.js';

export interface SnapshotTimelineEvent {
  at: string;
  kind: string;
  message: string;
}

export interface BenchPassProjectSnapshot {
  schemaVersion: 1;
  savedAt: string;
  activeTab: CanvasTabId;
  spec: ProjectSpecGraph;
  simResults: SimRailResult[];
  safetyLog: SafetyGateLog;
  metricGate: ValidationMetricGate;
  pcbSkipped: boolean;
  enclosure: EnclosureCheckInput;
  handoffPacket: FabLabHandoffPacket | null;
  timeline: SnapshotTimelineEvent[];
  activeHours: number;
  rawSerialLog?: string;
}

const VALID_TABS = new Set<CanvasTabId>(['S0', 'S1', 'S2', 'S3', 'S4', 'S5', 'DRILLS', 'COLLAB']);

export function serializeProjectSnapshot(snapshot: BenchPassProjectSnapshot): string {
  return JSON.stringify(snapshot, null, 2);
}

export function parseProjectSnapshot(raw: string | unknown): BenchPassProjectSnapshot {
  const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Partial<BenchPassProjectSnapshot> | null;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid project file: expected JSON object.');
  }
  if (parsed.schemaVersion !== 1) {
    throw new Error(`Unsupported BenchPass snapshot version: ${String(parsed.schemaVersion)}`);
  }
  if (!parsed.spec || typeof parsed.spec.projectId !== 'string' || !Array.isArray(parsed.spec.components)) {
    throw new Error('Invalid project file: missing ProjectSpecGraph components.');
  }
  if (!parsed.safetyLog || parsed.safetyLog.gateId !== 'G2' || !Array.isArray(parsed.safetyLog.entries)) {
    throw new Error('Invalid project file: missing G2 safetyLog.');
  }
  if (!parsed.metricGate || !parsed.metricGate.threshold || !parsed.metricGate.metric) {
    throw new Error('Invalid project file: missing ValidationMetricGate.');
  }
  const activeTab: CanvasTabId =
    parsed.activeTab && VALID_TABS.has(parsed.activeTab) ? parsed.activeTab : 'S0';

  return {
    schemaVersion: 1,
    savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    activeTab,
    spec: parsed.spec,
    simResults: Array.isArray(parsed.simResults) ? parsed.simResults : [],
    safetyLog: parsed.safetyLog,
    metricGate: parsed.metricGate,
    pcbSkipped: Boolean(parsed.pcbSkipped),
    enclosure: parsed.enclosure ?? { watertight: false, minWallMm: 2.0, clearanceMm: 0.25, process: 'fdm' },
    handoffPacket: parsed.handoffPacket ?? null,
    timeline: Array.isArray(parsed.timeline) ? parsed.timeline.slice(0, 60) : [],
    activeHours: typeof parsed.activeHours === 'number' && Number.isFinite(parsed.activeHours) ? parsed.activeHours : 0.5,
    rawSerialLog: typeof parsed.rawSerialLog === 'string' ? parsed.rawSerialLog : '',
  };
}
