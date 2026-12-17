import React, { useEffect, useRef, useState } from 'react';
import {
  BOARD_CATALOG,
  type BenchKitItem,
  type BoardPresetId,
  type FabLabHandoffPacket,
  type McuFamily,
  type ProjectSpecGraph,
  type SafetyEntry,
  type SafetyGateLog,
  type StageId,
  type ValidationMetricGate,
} from '@benchpass/schemas';
import type { EnclosureCheckInput, ProjectEvaluationSummary, SimRailResult } from '@benchpass/rule-engine';
import type { DrillAttemptState } from '@benchpass/tutor-guardrails';
import { computeMeasuredBatteryHours, type ImuStats } from '../lib/serial.js';
import { buildCircuitJsPayloadForSpec } from '../lib/circuitjs-bridge.js';
import { formatHandoffBriefMarkdown } from '../lib/handoff-format.js';
import type { LaserEnclosureOutput } from '../lib/laser-enclosure.js';
import { generateStarterArduinoSketch } from '../lib/sketch-generator.js';
import type { RailSimResponse } from '../workers/ngspice.worker.js';
import type { EnclosureBuildResponse } from '../workers/enclosure.worker.js';
import { SafetyGatePanel } from './SafetyGatePanel.js';
import { DrillsTab } from './DrillsTab.js';
import { CollaborateTab } from './CollaborateTab.js';
import { BenchConsole } from './BenchConsole.js';
import { SerialPlotCanvas } from './SerialPlotCanvas.js';
import { S0LandingFlow, type S0Phase } from './S0LandingFlow.js';
import type { ModuleId } from '../lib/drills.js';

const LazyStlViewer = React.lazy(() => import('./StlViewer.js').then((m) => ({ default: m.StlViewer })));

export type CanvasTabId = StageId | 'DRILLS' | 'COLLAB';

export interface DatasheetExtractUiData {
  lcsc: string;
  status: string;
  pages?: number;
  abs_max_supply_v: number | null;
  pins: Record<string, string>;
  citations: Array<{ kind: string; page: number; excerptHash: string; excerpt: string }>;
  note?: string;
}

export interface PcbExportUiData {
  elapsedMs: number;
  projectId?: string;
  boardDimensionsMm: { width: number; height: number; layers: number };
  gerberFiles: string[];
  gerbersZipBase64: string;
  bomCsv: string;
  cplCsv: string;
  fabPresets?: {
    lioncircuits: { bomCsv: string; capabilityNote: string };
    pcbpower: { bomCsv: string; capabilityNote: string };
  };
  pcbSvg: string;
  schematicSvg: string;
  pcbErrorsCount: number;
  rotationWarnings: Array<{ designator: string; message: string }>;
  checksSummary: Array<{ type: string; message: string }>;
  circuitJsonPreview?: unknown[];
}

export interface KicadCheckUiData {
  ok: boolean;
  mode: string;
  kicad: {
    kicadCliAvailable: boolean;
    ercErrors: number | null;
    drcErrors: number | null;
    note?: string;
  };
  gerbers: {
    filesCount: number;
    missingLayers: string[];
    headerErrors: string[];
    gerberValid: boolean;
  } | null;
}

export interface CadStepUiData {
  ok: boolean;
  build123dAvailable: boolean;
  elapsedMs?: number;
  bottomStepBase64?: string;
  topStepBase64?: string;
  error?: string;
}

export interface SubcircuitOption {
  id: string;
  name: string;
  category: string;
  summary: string;
  datasheetCitation: string;
}

interface StageCanvasProps {
  activeTab: CanvasTabId;
  onSelectTab: (tab: CanvasTabId) => void;
  s0Phase?: S0Phase;
  onChangeS0Phase?: (next: S0Phase) => void;
  spec: ProjectSpecGraph;
  benchKit: BenchKitItem[];
  benchKitCsv: string;
  evalSummary: ProjectEvaluationSummary;
  selectedComponentId: string | null;
  onSelectComponent: (id: string) => void;
  onLoadPreset: (preset: 'soil_monitor' | 'slouch_clip' | 'co2_monitor' | 'xiao' | 'capstone' | 'm1_drill') => void;
  onSynthesizeFromIdea: (params: {
    ideaText: string;
    preferredMcu?: McuFamily;
    boardPreset?: BoardPresetId;
    needsWifi?: boolean;
    batteryPowered?: boolean;
  }) => Promise<void>;
  boardSelectionReason?: string | null;
  ideaClarification?: string | null;
  onIngestAiSpec: (rawText: string) => Promise<void>;
  onRefreshStock: () => Promise<void>;
  extractedDatasheet: DatasheetExtractUiData | null;
  onExtractDatasheet: (params: { lcsc: string; pdfBase64?: string; pdfUrl?: string }) => Promise<void>;
  onConfirmClaim: (claimId: string, status: 'verified' | 'contradicted', docId: string, page: number, excerpt: string) => void;
  isApiBusy: boolean;
  simResults: SimRailResult[];
  simWaveforms: RailSimResponse[];
  onRunRailSim: () => Promise<void>;
  safetyLog: SafetyGateLog;
  onLogSafetyEntry: (entry: SafetyEntry) => void;
  onTriggerFlashSmokeTest: (firmwareBytes?: Uint8Array) => Promise<void>;
  imuStats: ImuStats;
  noiseFloor: { sampleCount: number; axStdDev: number; ayStdDev: number; azStdDev: number };
  rawSerialLines?: string[];
  onPushSerialText?: (text: string, source?: 'web_serial' | 'web_bluetooth' | 'manual_upload') => void;
  uiTheme?: 'studio' | 'midnight';
  onAddBenchNote?: (note: string) => void;
  metricGate: ValidationMetricGate;
  onUpdateMetricGate: (next: ValidationMetricGate) => void;
  onLockAndScoreMetric: (acceptedRiskNote?: string) => void;
  pcbExport: PcbExportUiData | null;
  pcbExportError: string | null;
  pcbSkipped?: boolean;
  onSkipPcb?: () => void;
  onBuildPcbPackage: () => Promise<void>;
  kicadCheck: KicadCheckUiData | null;
  onRunKicadCheck: () => Promise<void>;
  enclosure: EnclosureCheckInput;
  enclosureBuild: EnclosureBuildResponse | null;
  laserEnclosure?: LaserEnclosureOutput | null;
  cadStepExport: CadStepUiData | null;
  onUpdateEnclosure: (next: EnclosureCheckInput) => void;
  onBuildEnclosureStl: (dims: { pcbW: number; pcbD: number; wallMm: number; clearanceMm: number }) => Promise<void>;
  onExportCadStep: (dims: { pcbW: number; pcbD: number; wallMm: number; clearanceMm: number }) => Promise<void>;
  handoffPacket: FabLabHandoffPacket | null;
  onGenerateHandoff: (dims?: { pcbW: number; pcbD: number }) => void;
  drillState: DrillAttemptState;
  completedModules?: Partial<Record<ModuleId, { passed: boolean; assisted: boolean }>>;
  activeDrillModule?: ModuleId;
  onSelectDrillModule?: (mod: ModuleId) => void;
  onOpenSkillLab?: (mod?: ModuleId) => void;
  onBackFromUtility?: () => void;
  onLoadM1Seed?: (seed: number) => void;
  onLogDrillResult: (drillId: ModuleId, passed: boolean, summary: string) => void;
  subcircuits?: SubcircuitOption[];
  onAddModuleBlock?: (blockId: string, name: string) => Promise<string | null>;
  onSubmitBriefToMentor?: () => Promise<string | null>;
  onCreateAssemblyChecklist?: () => Promise<string | null>;
  onLogV2Event?: (kind: string, message: string) => void;
}

function downloadBlob(filename: string, data: BlobPart, mime = 'application/octet-stream') {
  const blob = new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function renderWaveformSvg(wave: RailSimResponse): React.ReactNode {
  if (!wave.ok || wave.voltageV.length < 2) return null;
  const w = 540;
  const h = 130;
  const pad = 24;
  const minT = wave.timeMs[0] ?? 0;
  const maxT = wave.timeMs[wave.timeMs.length - 1] || 5;
  const minV = 0;
  const maxV = Math.max(wave.maxV * 1.12, 3.6);

  const pts = wave.voltageV
    .map((v, i) => {
      const t = wave.timeMs[i] ?? 0;
      const x = pad + ((t - minT) / Math.max(1e-6, maxT - minT)) * (w - pad * 2);
      const y = h - pad - ((v - minV) / Math.max(1e-6, maxV - minV)) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  return (
    <svg
      width="100%"
      viewBox={`0 0 ${w} ${h}`}
      style={{
        background: 'var(--bp-surface-2)',
        borderRadius: 8,
        border: '1px solid var(--bp-border)',
        marginTop: 8,
      }}
    >
      <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} stroke="var(--bp-border-strong)" strokeWidth="1" />
      <line x1={pad} y1={pad} x2={pad} y2={h - pad} stroke="var(--bp-border-strong)" strokeWidth="1" />
      <polyline fill="none" stroke="var(--bp-accent)" strokeWidth="2.5" points={pts} />
      <text x={pad + 4} y={16} fill="var(--bp-ink)" fontSize="12" fontWeight="600">
        {wave.railId}: min {wave.minV} V / max {wave.maxV} V (droop {wave.droopMv} mV, {wave.elapsedMs} ms)
      </text>
      <text x={w - 86} y={h - 6} fill="var(--bp-muted)" fontSize="12">0 – {maxT} ms</text>
    </svg>
  );
}

export const StageCanvas: React.FC<StageCanvasProps> = ({
  activeTab,
  onSelectTab,
  s0Phase = 'workbench',
  onChangeS0Phase,
  spec,
  benchKit,
  benchKitCsv,
  evalSummary,
  selectedComponentId,
  onSelectComponent,
  onLoadPreset,
  onSynthesizeFromIdea,
  boardSelectionReason = null,
  ideaClarification = null,
  onIngestAiSpec,
  onRefreshStock,
  extractedDatasheet,
  onExtractDatasheet,
  onConfirmClaim,
  isApiBusy,
  simResults,
  simWaveforms,
  onRunRailSim,
  safetyLog,
  onLogSafetyEntry,
  onTriggerFlashSmokeTest,
  imuStats,
  noiseFloor,
  rawSerialLines = [],
  onPushSerialText,
  uiTheme = 'studio',
  onAddBenchNote,
  metricGate,
  onUpdateMetricGate,
  onLockAndScoreMetric,
  pcbExport,
  pcbExportError,
  pcbSkipped = false,
  onSkipPcb,
  onBuildPcbPackage,
  kicadCheck,
  onRunKicadCheck,
  enclosure,
  enclosureBuild,
  laserEnclosure = null,
  cadStepExport,
  onUpdateEnclosure,
  onBuildEnclosureStl,
  onExportCadStep,
  handoffPacket,
  onGenerateHandoff,
  drillState,
  completedModules,
  activeDrillModule = 'M1',
  onSelectDrillModule,
  onOpenSkillLab,
  onBackFromUtility,
  onLoadM1Seed,
  onLogDrillResult,
  subcircuits = [],
  onAddModuleBlock,
  onSubmitBriefToMentor,
  onCreateAssemblyChecklist,
  onLogV2Event,
}) => {
  const [overrideNote, setOverrideNote] = useState('');
  const [s0StartMode, setS0StartMode] = useState<'idea' | 'paste'>('idea');
  const [showAddModuleTray, setShowAddModuleTray] = useState(false);
  const [showBoardPicker, setShowBoardPicker] = useState(false);
  const [ideaText, setIdeaText] = useState('');
  const [boardPreset, setBoardPreset] = useState<BoardPresetId | 'auto'>('auto');
  const [needsWifi, setNeedsWifi] = useState(false);
  const [ideaBattery, setIdeaBattery] = useState(false);
  const [aiSpecText, setAiSpecText] = useState('');
  const [dsLcsc, setDsLcsc] = useState('C2913202');
  const [manualDocId, setManualDocId] = useState('DS-C2913202');
  const [manualPage, setManualPage] = useState(16);
  const [manualExcerpt, setManualExcerpt] = useState('Verified from vendor datasheet table');
  const [batMah, setBatMah] = useState(500);
  const [activeMa, setActiveMa] = useState(48);
  const [sleepMa, setSleepMa] = useState(0.5);
  const [dutyPct, setDutyPct] = useState(50);
  const [pcbView, setPcbView] = useState<'pcb' | 'schematic'>('pcb');
  const [fabPreset, setFabPreset] = useState<'jlcpcb' | 'lioncircuits' | 'pcbpower'>('jlcpcb');
  const [pcbW, setPcbW] = useState(60);
  const [pcbD, setPcbD] = useState(54);
  const [stlThumbnailUrl, setStlThumbnailUrl] = useState<string | null>(null);
  const [moduleFeedback, setModuleFeedback] = useState<string | null>(null);
  const [collabQuickMsg, setCollabQuickMsg] = useState<string | null>(null);
  const circuitIframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (!enclosureBuild?.ok) {
      setStlThumbnailUrl(null);
    }
  }, [enclosureBuild]);

  const postCircuitToIframe = () => {
    const payload = buildCircuitJsPayloadForSpec(spec);
    if (payload && circuitIframeRef.current?.contentWindow) {
      circuitIframeRef.current.contentWindow.postMessage(payload, '*');
    }
  };

  useEffect(() => {
    if (activeTab === 'S1') {
      postCircuitToIframe();
    }
  }, [activeTab, spec]);

  const batteryEst = computeMeasuredBatteryHours({
    batteryMah: batMah,
    activeMa,
    sleepMa,
    activeDutyPct: dutyPct,
  });

  const handlePdfFileUpload = async (file: File | null) => {
    if (!file) return;
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    await onExtractDatasheet({ lcsc: dsLcsc.trim() || 'UPLOADED', pdfBase64: btoa(bin) });
  };

  const currentMetricVal =
    metricGate.metric.method === 'serial_kv'
      ? imuStats.latestMetrics[metricGate.metric.name.toLowerCase()] ?? 0
      : imuStats.effectiveHz;

  return (
    <section className="bp-canvas">
      <div className="bp-scroll">
        {/* STEP 1 (S0): IDEA & SHOPPING LIST */}
        {activeTab === 'S0' && s0Phase !== 'workbench' && onChangeS0Phase && (
          <S0LandingFlow
            phase={s0Phase}
            onChangePhase={onChangeS0Phase}
            spec={spec}
            benchKit={benchKit}
            evalSummary={evalSummary}
            isApiBusy={isApiBusy}
            boardSelectionReason={boardSelectionReason}
            ideaClarification={ideaClarification}
            subcircuits={subcircuits}
            onLoadPreset={(p) => onLoadPreset(p)}
            onSynthesizeFromIdea={onSynthesizeFromIdea}
            onIngestAiSpec={onIngestAiSpec}
            onRefreshStock={onRefreshStock}
            onConfirmClaim={onConfirmClaim}
            onAddModuleBlock={onAddModuleBlock}
            onContinueToStep2={() => onSelectTab('S1')}
          />
        )}

        {activeTab === 'S0' && (s0Phase === 'workbench' || !onChangeS0Phase) && (
          <div>
            <div className="bp-hero">
              <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <h2 style={{ margin: '0 0 4px 0' }}>Step 1: Describe Your Idea &amp; Get a Verified Shopping List</h2>
                  <p style={{ margin: 0 }}>
                    Describe your idea to generate a safe breadboard shopping list and validate your prototype on the bench before booking lab time.
                  </p>
                </div>
                {onChangeS0Phase && (
                  <div className="bp-row" style={{ gap: 6 }}>
                    <button type="button" className="bp-btn" onClick={() => onChangeS0Phase('landing')}>
                      ← Starter Gallery
                    </button>
                    <button type="button" className="bp-btn" onClick={() => onChangeS0Phase('intake')}>
                      G0 Questions
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="bp-station-grid">
            <div className="bp-station-col">
            <div className="bp-card" style={{ marginBottom: 0 }}>
              <div className="bp-row" style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                <h3 style={{ margin: 0 }}>1. Start Your Project</h3>
                <div className="bp-row" role="tablist" aria-label="Project starting method" style={{ gap: 6 }}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={s0StartMode === 'idea'}
                    className={`bp-btn ${s0StartMode === 'idea' ? 'primary' : ''}`}
                    onClick={() => setS0StartMode('idea')}
                  >
                    Describe Idea or Example
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={s0StartMode === 'paste'}
                    className={`bp-btn ${s0StartMode === 'paste' ? 'primary' : ''}`}
                    onClick={() => setS0StartMode('paste')}
                  >
                    Paste AI / ChatGPT Notes
                  </button>
                </div>
              </div>

              {s0StartMode === 'idea' ? (
                <>
                  <textarea
                    className="bp-textarea"
                    rows={2}
                    placeholder="e.g. Indoor CO2 air-quality monitor with OLED display on battery, or wearable vibration alert..."
                    value={ideaText}
                    onChange={(e) => setIdeaText(e.target.value)}
                  />
                  <div className="bp-row" style={{ marginTop: 8, flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' }}>
                    <div className="bp-row" style={{ flexWrap: 'wrap', gap: 12 }}>
                      <label style={{ fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={ideaBattery}
                          onChange={(e) => setIdeaBattery(e.target.checked)}
                        />{' '}
                        Runs on battery / portable
                      </label>
                      <label style={{ fontSize: 12.5 }}>
                        <input
                          type="checkbox"
                          checked={needsWifi}
                          onChange={(e) => setNeedsWifi(e.target.checked)}
                        />{' '}
                        Needs Wi-Fi / internet
                      </label>
                    </div>
                    <div className="bp-row" style={{ flexWrap: 'wrap', gap: 8 }}>
                      <button
                        type="button"
                        className="bp-btn"
                        onClick={() => setShowBoardPicker((v) => !v)}
                        title="Optional: choose a specific board or one you already own"
                      >
                        {boardPreset === 'auto'
                          ? 'Board: Auto-pick (Smart) ▾'
                          : `Board: ${BOARD_CATALOG.find((b) => b.id === boardPreset)?.displayName.split('(')[0].trim() ?? boardPreset} ▾`}
                      </button>
                      <button
                        className="bp-btn primary"
                        disabled={isApiBusy || !ideaText.trim()}
                        onClick={() =>
                          void onSynthesizeFromIdea({
                            ideaText,
                            boardPreset: boardPreset === 'auto' ? undefined : boardPreset,
                            needsWifi,
                            batteryPowered: ideaBattery,
                          })
                        }
                      >
                        {isApiBusy ? 'Creating Shopping List...' : 'Build My Shopping List'}
                      </button>
                    </div>
                  </div>

                  {showBoardPicker && (
                    <div className="bp-subbox" style={{ marginTop: 8 }}>
                      <div className="bp-row" style={{ flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                        <label style={{ fontSize: 12.5, fontWeight: 600 }} htmlFor="s0-board-select">
                          I already own a board (or prefer a specific one):
                        </label>
                        <select
                          id="s0-board-select"
                          className="bp-input"
                          style={{ width: '100%', maxWidth: 320, display: 'inline-block' }}
                          value={boardPreset}
                          onChange={(e) => setBoardPreset(e.target.value as BoardPresetId | 'auto')}
                        >
                          <option value="auto">Auto-pick best board for my idea (Recommended)</option>
                          {([
                            'Wearable & Long Battery (BLE)',
                            'Wi-Fi & Connected Sensors',
                            'Wired & Starter Boards',
                            'Other Board on Desk',
                          ] as const).map((group) => (
                            <optgroup key={group} label={group}>
                              {BOARD_CATALOG.filter((b) => b.group === group).map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.displayName}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                      </div>
                      <p className="bp-muted" style={{ margin: '6px 0 0 0', fontSize: 11.5 }}>
                        {boardPreset === 'auto'
                          ? 'Auto-pick selects Seeed XIAO nRF52840 for battery wearables, ESP32-S3 for Wi-Fi, or Raspberry Pi Pico for simple wired USB projects.'
                          : BOARD_CATALOG.find((b) => b.id === boardPreset)?.summary}
                      </p>
                    </div>
                  )}

                  {ideaText.trim().length > 0 &&
                    !ideaClarification &&
                    (spec.projectId === 'plant-soil-monitor-v1' ||
                      spec.projectId === 'seeed-xiao-nrf52840-bench-v1' ||
                      spec.projectId === 'desk-co2-monitor-v1') && (
                      <p className="bp-muted" style={{ margin: '8px 0 0 0', fontSize: 12 }}>
                        Still showing the starter example below — click <strong>Build My Shopping List</strong> to replace it with your typed idea.
                      </p>
                    )}

                  {ideaClarification && (
                    <div className="bp-alert warn" style={{ marginTop: 10 }}>
                      <div style={{ fontWeight: 700, marginBottom: 4 }}>Describe your project idea clearly</div>
                      <p style={{ margin: '0 0 8px 0', fontSize: 12.5 }}>{ideaClarification}</p>
                      <div className="bp-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                        <button
                          type="button"
                          className="bp-btn"
                          onClick={() => setS0StartMode('paste')}
                        >
                          Paste AI / ChatGPT Notes Instead
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="bp-example-grid">
                    <button
                      type="button"
                      className={`bp-example-card ${spec.projectId === 'plant-soil-monitor-v1' ? 'active' : ''}`}
                      aria-pressed={spec.projectId === 'plant-soil-monitor-v1'}
                      onClick={() => onLoadPreset('soil_monitor')}
                    >
                      <div className="bp-example-card-head">
                        <strong>1. Smart Plant Soil Monitor</strong>
                        {spec.projectId === 'plant-soil-monitor-v1' && (
                          <span className="bp-example-badge">Selected ✓</span>
                        )}
                      </div>
                      <span>USB-C • ESP32-S3 + 16-bit Soil ADC + Temp/Humidity</span>
                    </button>
                    <button
                      type="button"
                      className={`bp-example-card ${spec.projectId === 'seeed-xiao-nrf52840-bench-v1' ? 'active' : ''}`}
                      aria-pressed={spec.projectId === 'seeed-xiao-nrf52840-bench-v1'}
                      onClick={() => onLoadPreset('slouch_clip')}
                    >
                      <div className="bp-example-card-head">
                        <strong>2. Chair / Collar Slouch &amp; Tilt Clip</strong>
                        {spec.projectId === 'seeed-xiao-nrf52840-bench-v1' && (
                          <span className="bp-example-badge">Selected ✓</span>
                        )}
                      </div>
                      <span>Battery • Seeed XIAO nRF52840 + 6-Axis IMU + Haptic Buzz</span>
                    </button>
                    <button
                      type="button"
                      className={`bp-example-card ${spec.projectId === 'desk-co2-monitor-v1' ? 'active' : ''}`}
                      aria-pressed={spec.projectId === 'desk-co2-monitor-v1'}
                      onClick={() => onLoadPreset('co2_monitor')}
                    >
                      <div className="bp-example-card-head">
                        <strong>3. Desk CO₂ &amp; Air Monitor</strong>
                        {spec.projectId === 'desk-co2-monitor-v1' && (
                          <span className="bp-example-badge">Selected ✓</span>
                        )}
                      </div>
                      <span>USB-C • ESP32-S3 + SCD41 CO₂ + OLED Display</span>
                    </button>
                  </div>
                </>
              ) : (
                <div>
                  <p className="bp-muted" style={{ marginTop: 0 }}>
                    Already asked ChatGPT or Claude for a parts list or pinout? Paste those notes here so BenchPass checks voltages, pin conflicts, and creates a safe shopping list.
                  </p>
                  <textarea
                    className="bp-textarea"
                    rows={4}
                    placeholder="Paste ChatGPT/Claude BOM, sensors, voltages, or pinout notes here..."
                    value={aiSpecText}
                    onChange={(e) => setAiSpecText(e.target.value)}
                  />
                  <div className="bp-row" style={{ marginTop: 8, justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <span className="bp-muted" style={{ fontSize: 12 }}>
                      Checks every part against real voltage limits and bus rules before you buy.
                    </span>
                    <button
                      className="bp-btn primary"
                      disabled={isApiBusy || !aiSpecText.trim()}
                      onClick={() => {
                        void onIngestAiSpec(aiSpecText);
                        setAiSpecText('');
                      }}
                    >
                      {isApiBusy ? 'Auditing Notes...' : 'Audit Notes & Build Kit'}
                    </button>
                  </div>
                </div>
              )}
            </div>
            </div>

            <div className="bp-station-col">
            {spec.components.length > 0 && (
              <div className="bp-card" style={{ marginBottom: 0 }}>
                <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <h3>2. Parts, Compatibility &amp; Extra Modules</h3>
                  <p className="bp-muted" style={{ margin: 0 }}>
                    Project: <strong>{spec.concept.summary}</strong>
                  </p>
                </div>
                <div className="bp-row" style={{ flexWrap: 'wrap', gap: 6 }}>
                  {subcircuits.length > 0 && (
                    <button
                      type="button"
                      className={`bp-btn ${showAddModuleTray ? 'primary' : ''}`}
                      onClick={() => setShowAddModuleTray((v) => !v)}
                    >
                      {showAddModuleTray ? 'Hide Extra Modules' : `+ Add Sensor / Power Module (${subcircuits.length})`}
                    </button>
                  )}
                  <button className="bp-btn" disabled={isApiBusy} onClick={() => void onRefreshStock()}>
                    {isApiBusy ? 'Checking...' : 'Check Live Stock'}
                  </button>
                  <span className={`bp-pill ${evalSummary.gates.G0.passed ? 'ok' : 'bad'}`}>
                    {evalSummary.gates.G0.passed ? 'All Parts Compatible ✓' : `${evalSummary.gates.G0.blockers.length} Issue(s) to Fix`}
                  </span>
                </div>
              </div>

              {boardSelectionReason && (
                <div className="bp-alert ok" style={{ marginTop: 8 }}>
                  {boardSelectionReason}
                </div>
              )}

              {showAddModuleTray && subcircuits.length > 0 && (
                <div className="bp-subbox" style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <p className="bp-muted" style={{ margin: 0 }}>
                    Pick any datasheet-verified sensor or power block below to add it to your project and shopping list right away:
                  </p>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 8 }}>
                    {subcircuits.map((blk) => (
                      <div key={blk.id} className="bp-card" style={{ padding: 10 }}>
                        <div className="bp-row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                          <strong style={{ fontSize: 12 }}>{blk.name}</strong>
                          <span className="bp-pill">{blk.category}</span>
                        </div>
                        <p className="bp-muted" style={{ fontSize: 11, margin: '4px 0 6px' }}>{blk.summary}</p>
                        <div className="bp-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                          <span className="bp-muted" style={{ fontSize: 10 }}>{blk.datasheetCitation}</span>
                          <button
                            type="button"
                            className="bp-btn"
                            disabled={isApiBusy}
                            onClick={async () => {
                              if (!onAddModuleBlock) return;
                              const msg = await onAddModuleBlock(blk.id, blk.name);
                              if (msg) setModuleFeedback(msg);
                            }}
                          >
                            + Add Module
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                  {moduleFeedback && <div className="bp-alert ok">{moduleFeedback}</div>}
                </div>
              )}

              {evalSummary.gates.G0.blockers.length > 0 && (
                <div className="bp-diag">
                  <strong>Fix these before ordering ({evalSummary.gates.G0.blockers.length}):</strong>
                  <ul style={{ margin: '6px 0 0 0', paddingLeft: 18, fontSize: 12.5 }}>
                    {evalSummary.gates.G0.blockers.map((b, i) => (
                      <li key={`${b.code}-${i}`}>{b.message}</li>
                    ))}
                  </ul>
                </div>
              )}

              {spec.components.length === 0 ? (
                <p className="bp-muted" style={{ margin: '10px 0 0 0' }}>
                  No parts added yet — describe what your project measures/moves above (or pick modules via <strong>+ Add Sensor / Power Module</strong>).
                </p>
              ) : (
                <div className="bp-table-wrap">
                <table className="bp-table" style={{ marginTop: 8 }}>
                  <thead>
                    <tr>
                      <th>Part</th>
                      <th>Role</th>
                      <th>Safe Voltage</th>
                      <th>Stock Status</th>
                      <th>Verified</th>
                    </tr>
                  </thead>
                  <tbody>
                    {spec.components.map((c) => (
                      <tr
                        key={c.id}
                        className={selectedComponentId === c.id ? 'selected' : ''}
                        onClick={() => onSelectComponent(c.id)}
                      >
                        <td><strong>{c.mpn}</strong> <span className="bp-muted">({c.id})</span></td>
                        <td>{c.role}</td>
                        <td>{c.operatingV ? `${c.operatingV.min}–${c.operatingV.max} V` : '—'}</td>
                        <td>
                          {c.distributor
                            ? `${c.distributor.partNo} (${c.distributor.stock ?? 0} in stock)`
                            : 'Click "Check Live Stock"'}
                        </td>
                        <td>
                          <span className={`bp-pill ${c.status === 'verified' ? 'ok' : c.status === 'contradicted' ? 'bad' : 'warn'}`}>
                            {c.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
              </div>
            )}

            {benchKit.length > 0 && (
              <div className="bp-card">
                <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <div>
                    <h3>3. Your Ready-to-Buy Bench Shopping List ({benchKit.length} items)</h3>
                    <p className="bp-muted" style={{ margin: '0 0 6px 0' }}>
                      Order these breadboard-friendly modules first. You do <strong>not</strong> need a custom PCB yet.
                    </p>
                  </div>
                  <button
                    className="bp-btn primary"
                    onClick={() => downloadBlob('bench-kit-shopping-list.csv', benchKitCsv, 'text/csv')}
                  >
                    Download Shopping List (.csv)
                  </button>
                </div>
                <div className="bp-table-wrap">
                <table className="bp-table">
                  <thead>
                    <tr>
                      <th>What to Buy</th>
                      <th>Qty</th>
                      <th>Why You Need It</th>
                      <th>Where to Buy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {benchKit.map((item) => (
                      <tr key={item.id}>
                        <td><strong>{item.name}</strong></td>
                        <td>{item.qty}</td>
                        <td className="bp-muted">{item.whyNeeded}</td>
                        <td>
                          <div className="bp-row" style={{ flexWrap: 'wrap', gap: 4 }}>
                            {item.orderLinks.map((lnk) => (
                              <a
                                key={lnk.distributor}
                                href={lnk.url}
                                target="_blank"
                                rel="noreferrer"
                                className="bp-pill"
                                style={{ textDecoration: 'none' }}
                              >
                                {lnk.distributor} ↗
                              </a>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
            )}

            {spec.components.length > 0 && (
              <details className="bp-details">
                <summary>Manual Datasheet &amp; Claim Verification (Optional — for custom parts, {spec.claims.length} checks)</summary>
              <div style={{ marginTop: 10 }}>
                <div className="bp-row" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
                  <input className="bp-input" style={{ width: 120 }} value={dsLcsc} onChange={(e) => setDsLcsc(e.target.value)} placeholder="LCSC e.g. C2913202" />
                  <button
                    className="bp-btn"
                    disabled={isApiBusy}
                    onClick={() => {
                      const comp = spec.components.find((c) => c.distributor?.partNo?.toUpperCase() === dsLcsc.trim().toUpperCase());
                      void onExtractDatasheet({ lcsc: dsLcsc.trim(), pdfUrl: comp?.datasheetRef?.url });
                    }}
                  >
                    Auto-Read Linked PDF
                  </button>
                  <label className="bp-btn" style={{ display: 'inline-block' }}>
                    Upload PDF
                    <input type="file" accept="application/pdf" style={{ display: 'none' }} onChange={(e) => void handlePdfFileUpload(e.target.files?.[0] ?? null)} />
                  </label>
                </div>
                {extractedDatasheet && (
                  <div className="bp-card" style={{ background: 'var(--bp-surface-2)' }}>
                    <span className="bp-pill ok">{extractedDatasheet.status}</span>{' '}
                    <span className="bp-pill">Abs Max: {extractedDatasheet.abs_max_supply_v ?? 'n/a'} V</span>{' '}
                    <span className="bp-pill">Pins: {Object.keys(extractedDatasheet.pins).length}</span>
                  </div>
                )}
                <div className="bp-row" style={{ flexWrap: 'wrap', marginBottom: 6 }}>
                  <input className="bp-input" style={{ width: 120 }} value={manualDocId} onChange={(e) => setManualDocId(e.target.value)} placeholder="Doc ID" />
                  <input className="bp-input" style={{ width: 70 }} type="number" value={manualPage} onChange={(e) => setManualPage(Number(e.target.value))} placeholder="Page" />
                  <input className="bp-input" style={{ flex: 1 }} value={manualExcerpt} onChange={(e) => setManualExcerpt(e.target.value)} placeholder="Datasheet quote / note" />
                </div>
                <div className="bp-table-wrap">
                <table className="bp-table">
                  <tbody>
                    {spec.claims.map((cl) => (
                      <tr key={cl.id} onClick={() => cl.componentId && onSelectComponent(cl.componentId)}>
                        <td>{cl.text}</td>
                        <td>{cl.verification.evidence ? `${cl.verification.evidence.docId} p.${cl.verification.evidence.page}` : 'Unverified'}</td>
                        <td>
                          <div className="bp-row">
                            {cl.verification.status !== 'verified' && (
                              <button className="bp-btn" onClick={(e) => { e.stopPropagation(); onConfirmClaim(cl.id, 'verified', manualDocId, manualPage, manualExcerpt); }}>
                                Verify
                              </button>
                            )}
                            {cl.verification.status !== 'contradicted' && (
                              <button className="bp-btn" onClick={(e) => { e.stopPropagation(); onConfirmClaim(cl.id, 'contradicted', manualDocId, manualPage, manualExcerpt); }}>
                                Flag Wrong
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              </div>
              </details>
            )}
            </div>
            </div>

            <div className="bp-row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
              <button
                type="button"
                className="bp-btn"
                onClick={() => (onOpenSkillLab ? onOpenSkillLab('M1') : onSelectTab('DRILLS'))}
                style={{ fontSize: 11 }}
              >
                Practice: Spot 5 spec mistakes (3 min) →
              </button>
              <button className="bp-btn primary" onClick={() => onSelectTab('S1')}>
                Next: Step 2 (Check Power Safety) →
              </button>
            </div>
          </div>
        )}

        {/* STEP 2 (S1): POWER STRESS TEST */}
        {activeTab === 'S1' && (
          <div>
            <div className="bp-hero">
              <h2>Step 2: Check That Your Power Supply Won&apos;t Crash the Board</h2>
              <p>
                Many first-time prototypes randomly reboot because motors or radios draw sudden spikes of current. Click the button below to simulate a power spike in your browser.
              </p>
            </div>

            <div className="bp-station-grid">
              <div className="bp-station-col">
                <div className="bp-card" style={{ marginBottom: 0 }}>
                  <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                    <div>
                      <h3>1-Click Power Safety Test</h3>
                      <p className="bp-muted" style={{ margin: 0 }}>
                        Checks that your battery/regulator has at least 20% spare current headroom.
                      </p>
                    </div>
                    <button className="bp-btn primary" disabled={isApiBusy} onClick={() => void onRunRailSim()}>
                      {isApiBusy ? 'Testing Power...' : 'Run Power Stress Test'}
                    </button>
                  </div>
                  <div className="bp-table-wrap">
                  <table className="bp-table" style={{ marginTop: 10 }}>
                    <thead>
                      <tr>
                        <th>Power Rail</th>
                        <th>Target Voltage</th>
                        <th>Peak Draw vs Limit</th>
                        <th>20% Safety Margin</th>
                        <th>Simulated Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {spec.rails.map((r) => {
                        const peak = r.loads.reduce((a, b) => a + b.peakA, 0);
                        const limit80 = r.maxCurrentA * 0.8;
                        const sim = simResults.find((s) => s.railId === r.id);
                        return (
                          <tr key={r.id}>
                            <td><strong>{r.id}</strong></td>
                            <td>{r.nominalV} V (±{r.tolerancePct}%)</td>
                            <td>{peak.toFixed(3)} A / {r.maxCurrentA} A</td>
                            <td>
                              <span className={`bp-pill ${peak <= limit80 ? 'ok' : 'bad'}`}>
                                {peak <= limit80 ? 'Safe Margin ✓' : 'Overloaded'}
                              </span>
                            </td>
                            <td>
                              {sim ? `${sim.simulatedMinV.toFixed(2)}–${sim.simulatedMaxV.toFixed(2)} V` : 'Click "Run Power Stress Test"'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </div>
                </div>
              </div>

              <div className="bp-station-col">
                <div className="bp-card" style={{ marginBottom: 0 }}>
                  <div className="bp-row" style={{ justifyContent: 'space-between', marginBottom: 6, flexWrap: 'wrap' }}>
                    <h3 style={{ margin: 0 }}>Interactive Circuit Sandbox (circuitjs1) &amp; Voltage Waveforms</h3>
                    <button className="bp-btn" onClick={postCircuitToIframe}>Sync Rail</button>
                  </div>
                  <p className="bp-muted" style={{ marginTop: 0 }}>
                    Isolated GPL circuitjs1 sandbox — toggle the switch to inspect transient load current and rail ripple.
                  </p>
                  {simWaveforms.map((w) => (
                    <div key={w.railId} style={{ marginBottom: 10 }}>{renderWaveformSvg(w)}</div>
                  ))}
                  <iframe
                    ref={circuitIframeRef}
                    title="circuitjs1 GPL Isolated Sandbox"
                    src="/circuitjs-sandbox/index.html"
                    sandbox="allow-scripts"
                    onLoad={postCircuitToIframe}
                    className="bp-sandbox-frame"
                  />
                </div>
              </div>
            </div>

            <div className="bp-row" style={{ justifyContent: 'space-between', marginTop: 12 }}>
              <button className="bp-btn" onClick={() => onSelectTab('S0')}>← Back to Step 1</button>
              <button className="bp-btn primary" onClick={() => onSelectTab('S2')}>Next: Step 3 (Wire &amp; Multimeter Check) →</button>
            </div>
          </div>
        )}

        {/* STEP 3 (S2): WIRE & MULTIMETER SAFETY CHECK */}
        {activeTab === 'S2' && (
          <div>
            <div className="bp-hero">
              <h2>Step 3: Wire Your Breadboard &amp; Run the 3-Minute Safety Check</h2>
              <p>
                Connect your wires while everything is unplugged, then verify with a basic multimeter so you never fry a board.
              </p>
            </div>
            <SafetyGatePanel
              spec={spec}
              circuitJson={pcbExport?.circuitJsonPreview}
              safetyLog={safetyLog}
              selectedComponentId={selectedComponentId}
              onSelectComponent={onSelectComponent}
              onLogEntry={onLogSafetyEntry}
              onTriggerFlashSmokeTest={onTriggerFlashSmokeTest}
              onAddBenchNote={onAddBenchNote}
            />
            <div className="bp-row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
              <div className="bp-row" style={{ gap: 6 }}>
                <button className="bp-btn" onClick={() => onSelectTab('S1')}>← Back to Step 2</button>
                <button
                  type="button"
                  className="bp-btn"
                  onClick={() => (onOpenSkillLab ? onOpenSkillLab('M2') : onSelectTab('DRILLS'))}
                  style={{ fontSize: 11 }}
                >
                  Practice: Find a short circuit →
                </button>
              </div>
              <button className="bp-btn primary" onClick={() => onSelectTab('S3')}>Next: Step 4 (Plug USB &amp; Prove It Works) →</button>
            </div>
          </div>
        )}

        {/* STEP 4 (S3): PLUG USB & PROVE IT WORKS */}
        {activeTab === 'S3' && (
          <div>
            <div className="bp-hero">
              <h2>Step 4: Plug In USB &amp; Prove Your Idea Works</h2>
              <p>
                Pick one simple number that proves your concept works (before spending money on a custom PCB or polished 3D case). Stream live data or try demo data on the right stage.
              </p>
            </div>

            <div className="bp-station-grid">
            <div className="bp-station-col">
            {(() => {
              const sketch = generateStarterArduinoSketch(spec);
              return (
                <details className="bp-details">
                  <summary>
                    Starter Test Firmware (.ino for Arduino IDE — {sketch.boardLabel})
                  </summary>
                  <div style={{ marginTop: 8 }}>
                    <p className="bp-muted" style={{ marginTop: 0 }}>
                      Starter bench smoke-test sketch only. Complete Step 3 Safety Gate checks before plugging USB power, then flash this sketch to report sensors cleanly to the USB Device Reader.
                    </p>
                    <div className="bp-row" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="bp-btn primary"
                        onClick={() => downloadBlob(sketch.filename, sketch.code, 'text/plain')}
                      >
                        Download {sketch.filename}
                      </button>
                      <button
                        type="button"
                        className="bp-btn"
                        onClick={() => void navigator.clipboard?.writeText(sketch.code)}
                      >
                        Copy Sketch
                      </button>
                    </div>
                    <pre
                      style={{
                        maxHeight: 200,
                        overflow: 'auto',
                        padding: 10,
                        borderRadius: 6,
                        border: '1px solid var(--bp-border)',
                        background: 'var(--bp-surface)',
                        fontSize: 11.5,
                        margin: 0,
                      }}
                    >
                      {sketch.code}
                    </pre>
                  </div>
                </details>
              );
            })()}

            <div className="bp-card">
              <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                <h3>1. Define Your Pass / Fail Proof Target</h3>
                <span className={`bp-pill ${metricGate.verdict === 'pass' ? 'ok' : metricGate.verdict === 'fail' ? 'bad' : 'warn'}`}>
                  {metricGate.verdict === 'pass' ? 'PROVEN ✓' : metricGate.verdict.toUpperCase()}
                </span>
              </div>
              <p className="bp-muted">
                Rule: decide your pass threshold <strong>before</strong> running the test so you get honest evidence.
              </p>

              <div className="bp-row" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
                <select
                  className="bp-input"
                  style={{ width: '100%', maxWidth: 220 }}
                  disabled={Boolean(metricGate.lockedAt)}
                  value={metricGate.metric.method === 'serial_kv' ? 'serial_kv' : 'web_serial_sequence_check'}
                  onChange={(e) => {
                    if (e.target.value === 'serial_kv') {
                      onUpdateMetricGate({
                        ...metricGate,
                        gateId: 'MG-SERIAL-KV',
                        hypothesis: 'Sensor reports stable telemetry within target range over USB Serial',
                        metric: { name: 'co2', unit: 'ppm', method: 'serial_kv' },
                        threshold: { op: '<=', value: 1200 },
                      });
                    } else {
                      onUpdateMetricGate({
                        ...metricGate,
                        gateId: 'MG-IMU-100HZ',
                        hypothesis: 'IMU sustains >= 100 Hz over USB/Web Serial with < 1% dropped samples',
                        metric: { name: 'imu_sample_rate', unit: 'Hz', method: 'web_serial_sequence_check' },
                        threshold: { op: '>=', value: 100 },
                      });
                    }
                  }}
                >
                  <option value="web_serial_sequence_check">Sensor Streaming Speed (Hz)</option>
                  <option value="serial_kv">Any Sensor Reading (e.g. CO2, Temp, BPM)</option>
                </select>
                <input
                  className="bp-input"
                  style={{ width: 112 }}
                  disabled={Boolean(metricGate.lockedAt)}
                  value={metricGate.metric.name}
                  onChange={(e) =>
                    onUpdateMetricGate({ ...metricGate, metric: { ...metricGate.metric, name: e.target.value } })
                  }
                  placeholder="Name (e.g. co2)"
                />
                <select
                  className="bp-input"
                  style={{ width: 64 }}
                  disabled={Boolean(metricGate.lockedAt)}
                  value={metricGate.threshold.op}
                  onChange={(e) =>
                    onUpdateMetricGate({
                      ...metricGate,
                      threshold: { ...metricGate.threshold, op: e.target.value as '>=' | '<=' },
                    })
                  }
                >
                  <option value=">=">&gt;=</option>
                  <option value="<=">&lt;=</option>
                </select>
                <input
                  className="bp-input"
                  style={{ width: 78 }}
                  type="number"
                  disabled={Boolean(metricGate.lockedAt)}
                  value={metricGate.threshold.value}
                  onChange={(e) =>
                    onUpdateMetricGate({
                      ...metricGate,
                      threshold: { ...metricGate.threshold, value: Number(e.target.value) },
                    })
                  }
                />
                <input
                  className="bp-input"
                  style={{ width: 66 }}
                  disabled={Boolean(metricGate.lockedAt)}
                  value={metricGate.metric.unit}
                  onChange={(e) =>
                    onUpdateMetricGate({ ...metricGate, metric: { ...metricGate.metric, unit: e.target.value } })
                  }
                  placeholder="Unit"
                />
              </div>

              <div className="bp-row" style={{ marginTop: 8 }}>
                <button className="bp-btn primary" onClick={() => onLockAndScoreMetric()}>
                  Score Live USB Reading ({currentMetricVal} {metricGate.metric.unit})
                </button>
              </div>
              {metricGate.verdict === 'fail' && (
                <div className="bp-row" style={{ marginTop: 10 }}>
                  <input
                    id="s3-override-note"
                    name="overrideNote"
                    className="bp-input"
                    placeholder="Why proceed anyway? (prints on Fab Lab sheet)"
                    value={overrideNote}
                    onChange={(e) => setOverrideNote(e.target.value)}
                  />
                  <button
                    className="bp-btn"
                    disabled={overrideNote.trim().length < 5}
                    onClick={() => onLockAndScoreMetric(overrideNote.trim())}
                  >
                    Accept Risk &amp; Continue
                  </button>
                </div>
              )}
            </div>

            <div className="bp-card">
              <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                <h3>2. Real Battery Life Estimator</h3>
                <span className={`bp-pill ${batteryEst.meets8HourGate ? 'ok' : 'bad'}`}>
                  {batteryEst.estimatedHours} hours ({batteryEst.meets8HourGate ? 'Meets 8h ✓' : 'Below 8h'})
                </span>
              </div>
              <p className="bp-muted">
                Enter what your multimeter measured (active mA and sleep mA) for an honest battery estimate:
              </p>
              <div className="bp-row" style={{ flexWrap: 'wrap' }}>
                <label style={{ fontSize: 12 }} htmlFor="s3-lipo-mah">
                  Battery mAh: <input id="s3-lipo-mah" name="batMah" className="bp-input" style={{ width: 70, display: 'inline-block' }} type="number" value={batMah} onChange={(e) => setBatMah(Number(e.target.value))} />
                </label>
                <label style={{ fontSize: 12 }} htmlFor="s3-active-ma">
                  Active mA: <input id="s3-active-ma" name="activeMa" className="bp-input" style={{ width: 65, display: 'inline-block' }} type="number" step="0.5" value={activeMa} onChange={(e) => setActiveMa(Number(e.target.value))} />
                </label>
                <label style={{ fontSize: 12 }} htmlFor="s3-sleep-ma">
                  Sleep mA: <input id="s3-sleep-ma" name="sleepMa" className="bp-input" style={{ width: 65, display: 'inline-block' }} type="number" step="0.1" value={sleepMa} onChange={(e) => setSleepMa(Number(e.target.value))} />
                </label>
                <label style={{ fontSize: 12 }} htmlFor="s3-duty-pct">
                  Active %: <input id="s3-duty-pct" name="dutyPct" className="bp-input" style={{ width: 60, display: 'inline-block' }} type="number" value={dutyPct} onChange={(e) => setDutyPct(Number(e.target.value))} />
                </label>
                <span className="bp-pill">Avg: {batteryEst.avgCurrentMa} mA · Resting jitter: {noiseFloor.azStdDev}</span>
              </div>
            </div>
            </div>

            <div className="bp-station-col">
              <div className="bp-card" style={{ marginBottom: 0 }}>
                <div className="bp-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <h3 style={{ margin: 0 }}>Live USB Serial Plot</h3>
                  <span className="bp-pill">
                    {currentMetricVal} {metricGate.metric.unit}
                  </span>
                </div>
                <SerialPlotCanvas
                  metricGate={metricGate}
                  imuStats={imuStats}
                  currentValue={currentMetricVal}
                  uiTheme={uiTheme}
                />
              </div>
              {onPushSerialText && (
                <BenchConsole
                  spec={spec}
                  powerOnUnlocked={evalSummary.powerOnUnlocked}
                  imuStats={imuStats}
                  rawLines={rawSerialLines}
                  onPushSerialText={onPushSerialText}
                />
              )}
            </div>
            </div>

            <div className="bp-row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
              <div className="bp-row" style={{ gap: 6 }}>
                <button className="bp-btn" onClick={() => onSelectTab('S2')}>← Back to Step 3</button>
                <button
                  type="button"
                  className="bp-btn"
                  onClick={() => (onOpenSkillLab ? onOpenSkillLab('M3') : onSelectTab('DRILLS'))}
                  style={{ fontSize: 11 }}
                >
                  Practice: Test log &amp; brownout drills →
                </button>
              </div>
              <button className="bp-btn primary" onClick={() => onSelectTab('S4')}>Next: Step 5 (Optional Custom PCB) →</button>
            </div>
          </div>
        )}

        {/* STEP 5 (S4): OPTIONAL CUSTOM PCB */}
        {activeTab === 'S4' && (
          <div>
            <div className="bp-hero">
              <h2>Step 5 (Optional): Turn Your Working Breadboard Into a Real PCB</h2>
              <p>
                Only do this <strong>after Step 4 proved your idea works</strong>. BenchPass generates factory-ready files you can upload directly to JLCPCB so you never have to hand-solder tiny chips.
              </p>
            </div>

            <div className="bp-station-grid">
            <div className="bp-station-col">
            <div className="bp-card" style={{ marginBottom: 0 }}>
              <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <h3>Generate Factory Circuit Board Files (2-Layer)</h3>
                <div className="bp-row" style={{ flexWrap: 'wrap' }}>
                  <span
                    className={`bp-pill ${
                      pcbExport && evalSummary.gates.G4.passed
                        ? 'ok'
                        : pcbSkipped
                          ? 'ok'
                          : evalSummary.gates.G4.passed
                            ? ''
                            : 'bad'
                    }`}
                  >
                    {pcbExport && evalSummary.gates.G4.passed
                      ? 'Board Files Built ✓'
                      : pcbSkipped
                        ? 'Breadboard Path Chosen ✓'
                        : evalSummary.gates.G4.passed
                          ? 'Optional — Ready to Build'
                          : 'Checks Pending'}
                  </span>
                  <button
                    className="bp-btn primary"
                    disabled={isApiBusy}
                    onClick={() => void onBuildPcbPackage()}
                  >
                    {isApiBusy ? 'Generating Board...' : 'Create Circuit Board Files'}
                  </button>
                  {onSkipPcb && (
                    <button className="bp-btn" onClick={onSkipPcb}>
                      Skip Custom PCB (Use Breadboard) →
                    </button>
                  )}
                </div>
              </div>
              {pcbExportError && (
                <div className="bp-diag">
                  <strong>Heads up:</strong> {pcbExportError}
                </div>
              )}
              {pcbExport && (
                <div style={{ marginTop: 10 }}>
                  <div className="bp-row" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
                    <span className="bp-pill ok">Built in {pcbExport.elapsedMs} ms</span>
                    <span className={`bp-pill ${pcbExport.pcbErrorsCount === 0 ? 'ok' : 'bad'}`}>
                      {pcbExport.pcbErrorsCount} errors
                    </span>
                    <button className="bp-btn" onClick={() => setPcbView('pcb')}>View Board</button>
                    <button className="bp-btn" onClick={() => setPcbView('schematic')}>View Wiring</button>
                    <button
                      className="bp-btn primary"
                      onClick={() =>
                        downloadBlob('gerbers.zip', base64ToBytes(pcbExport.gerbersZipBase64).buffer as ArrayBuffer, 'application/zip')
                      }
                    >
                      Download Gerbers (.zip)
                    </button>
                    <select
                      className="bp-input"
                      style={{ width: '100%', maxWidth: 200 }}
                      value={fabPreset}
                      onChange={(e) => setFabPreset(e.target.value as 'jlcpcb' | 'lioncircuits' | 'pcbpower')}
                      title="Select PCB fab BOM preset"
                    >
                      <option value="jlcpcb">Fab: JLCPCB</option>
                      <option value="lioncircuits">Fab: LionCircuits (India)</option>
                      <option value="pcbpower">Fab: PCB Power (India)</option>
                    </select>
                    <button
                      className="bp-btn"
                      onClick={() => {
                        const csv =
                          fabPreset === 'lioncircuits'
                            ? pcbExport.fabPresets?.lioncircuits.bomCsv ?? pcbExport.bomCsv
                            : fabPreset === 'pcbpower'
                              ? pcbExport.fabPresets?.pcbpower.bomCsv ?? pcbExport.bomCsv
                              : pcbExport.bomCsv;
                        downloadBlob(`${fabPreset}-bom.csv`, csv, 'text/csv');
                      }}
                    >
                      BOM (.csv)
                    </button>
                    <button className="bp-btn" onClick={() => downloadBlob('jlcpcb-cpl.csv', pcbExport.cplCsv, 'text/csv')}>
                      Placement (.csv)
                    </button>
                    <button className="bp-btn" disabled={isApiBusy} onClick={() => void onRunKicadCheck()}>
                      Verify Files (KiCad/Gerber)
                    </button>
                  </div>
                  {kicadCheck && (
                    <div className="bp-card" style={{ background: 'var(--bp-surface-2)', marginBottom: 8 }}>
                      <div className="bp-row" style={{ flexWrap: 'wrap' }}>
                        <span className={`bp-pill ${kicadCheck.gerbers?.gerberValid ? 'ok' : 'bad'}`}>
                          Gerber Layers: {kicadCheck.gerbers?.gerberValid ? 'ALL PRESENT ✓' : 'ISSUES'} ({kicadCheck.gerbers?.filesCount ?? 0} files)
                        </span>
                        <span className={`bp-pill ${kicadCheck.kicad.kicadCliAvailable ? 'ok' : 'warn'}`}>
                          kicad-cli: {kicadCheck.kicad.kicadCliAvailable ? `ERC=${kicadCheck.kicad.ercErrors}, DRC=${kicadCheck.kicad.drcErrors}` : 'Local Structural Check Only'}
                        </span>
                      </div>
                      {kicadCheck.kicad.note && <p className="bp-muted" style={{ marginTop: 4, marginBottom: 0 }}>{kicadCheck.kicad.note}</p>}
                    </div>
                  )}
                </div>
              )}
            </div>
            </div>

            <div className="bp-station-col">
              <div className="bp-card" style={{ marginBottom: 0 }}>
                <div className="bp-row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                  <h3 style={{ margin: 0 }}>{pcbView === 'pcb' ? '2-Layer Board Preview' : 'Schematic Wiring Preview'}</h3>
                  {pcbExport && (
                    <span className="bp-pill">
                      {pcbExport.boardDimensionsMm.width} × {pcbExport.boardDimensionsMm.height} mm
                    </span>
                  )}
                </div>
                {pcbExport ? (
                  <div
                    style={{
                      background: pcbView === 'pcb' ? '#18181b' : '#fff',
                      borderRadius: 8,
                      border: '1px solid var(--bp-border)',
                      padding: 8,
                      maxHeight: 380,
                      overflow: 'auto',
                    }}
                    dangerouslySetInnerHTML={{
                      __html: pcbView === 'pcb' ? pcbExport.pcbSvg : pcbExport.schematicSvg,
                    }}
                  />
                ) : (
                  <div className="bp-subbox" style={{ padding: 24, textAlign: 'center' }}>
                    <p className="bp-muted" style={{ margin: 0 }}>
                      Click <strong>Create Circuit Board Files</strong> on the left to preview your 2-layer board &amp; wiring, or skip straight to the 3D Case &amp; Fab Lab Brief.
                    </p>
                  </div>
                )}
              </div>
            </div>
            </div>

            <div className="bp-row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
              <div className="bp-row" style={{ gap: 6 }}>
                <button className="bp-btn" onClick={() => onSelectTab('S3')}>← Back to Step 4</button>
                <button
                  type="button"
                  className="bp-btn"
                  onClick={() => (onOpenSkillLab ? onOpenSkillLab('M4') : onSelectTab('DRILLS'))}
                  style={{ fontSize: 11 }}
                >
                  Practice: Spot PCB antenna error →
                </button>
              </div>
              <button className="bp-btn primary" onClick={() => onSelectTab('S5')}>Next: Step 6 (3D Case &amp; Fab Lab Sheet) →</button>
            </div>
          </div>
        )}

        {/* STEP 6 (S5): 3D CASE & 1-PAGE FAB LAB BRIEF */}
        {activeTab === 'S5' && (
          <div>
            <div className="bp-hero">
              <h2>Step 6: Create Your 3D Case &amp; 1-Page Fab Lab Brief</h2>
              <p>
                Walk into the Fab Lab with watertight 3D print files and a crystal-clear 1-page job sheet so technicians can review and approve your machine slot faster.
              </p>
            </div>

            <div className="bp-station-grid">
            <div className="bp-station-col">
            <div className="bp-card" style={{ marginBottom: 0 }}>
              <h3>1. Size &amp; Generate Your 2-Part 3D Enclosure</h3>
              <div className="bp-row" style={{ flexWrap: 'wrap', marginTop: 8 }}>
                <label style={{ fontSize: 12 }} htmlFor="s5-process">
                  Process:{' '}
                  <select
                    id="s5-process"
                    className="bp-input"
                    style={{ width: '100%', maxWidth: 220, display: 'inline-block' }}
                    value={enclosure.process}
                    onChange={(e) => {
                      const nextProc = e.target.value as 'fdm' | 'sla' | 'laser';
                      onUpdateEnclosure({
                        ...enclosure,
                        process: nextProc,
                        minWallMm: nextProc === 'sla' ? 1.2 : nextProc === 'laser' ? 3.0 : 2.0,
                        clearanceMm: nextProc === 'sla' ? 0.12 : nextProc === 'laser' ? 0.15 : 0.25,
                      });
                    }}
                  >
                    <option value="fdm">FDM 3D Print (STL)</option>
                    <option value="sla">SLA Resin (STL)</option>
                    <option value="laser">Laser Cut (DXF/SVG)</option>
                  </select>
                </label>
                <label style={{ fontSize: 12 }} htmlFor="s5-pcb-w">
                  Board Width (mm):{' '}
                  <input id="s5-pcb-w" name="pcbW" className="bp-input" style={{ width: 68, display: 'inline-block' }} type="number" value={pcbW} onChange={(e) => setPcbW(Number(e.target.value))} />
                </label>
                <label style={{ fontSize: 12 }} htmlFor="s5-pcb-d">
                  Board Depth (mm):{' '}
                  <input id="s5-pcb-d" name="pcbD" className="bp-input" style={{ width: 68, display: 'inline-block' }} type="number" value={pcbD} onChange={(e) => setPcbD(Number(e.target.value))} />
                </label>
                <label style={{ fontSize: 12 }} htmlFor="s5-wall-mm">
                  Wall (mm):{' '}
                  <input
                    id="s5-wall-mm"
                    name="wallMm"
                    className="bp-input"
                    style={{ width: 65, display: 'inline-block' }}
                    type="number"
                    step="0.1"
                    value={enclosure.minWallMm}
                    onChange={(e) => onUpdateEnclosure({ ...enclosure, minWallMm: Number(e.target.value) })}
                  />
                </label>
                <label style={{ fontSize: 12 }} htmlFor="s5-clearance-mm">
                  Fit Gap (mm):{' '}
                  <input
                    id="s5-clearance-mm"
                    name="clearanceMm"
                    className="bp-input"
                    style={{ width: 65, display: 'inline-block' }}
                    type="number"
                    step="0.05"
                    value={enclosure.clearanceMm}
                    onChange={(e) => onUpdateEnclosure({ ...enclosure, clearanceMm: Number(e.target.value) })}
                  />
                </label>
              </div>
              <div className="bp-row" style={{ flexWrap: 'wrap', marginTop: 10 }}>
                <button
                  className="bp-btn primary"
                  disabled={isApiBusy}
                  onClick={() =>
                    void onBuildEnclosureStl({
                      pcbW,
                      pcbD,
                      wallMm: enclosure.minWallMm,
                      clearanceMm: enclosure.clearanceMm,
                    })
                  }
                >
                  {isApiBusy
                    ? 'Building Enclosure...'
                    : enclosure.process === 'laser'
                      ? '1. Generate Laser Cut Files (DXF)'
                      : '1. Generate 3D Case (STL)'}
                </button>
                <button className="bp-btn primary" onClick={() => onGenerateHandoff({ pcbW, pcbD })}>
                  2. Generate 1-Page Fab Lab Brief
                </button>
                <button
                  className="bp-btn"
                  disabled={isApiBusy}
                  onClick={() =>
                    void onExportCadStep({
                      pcbW,
                      pcbD,
                      wallMm: enclosure.minWallMm,
                      clearanceMm: enclosure.clearanceMm,
                    })
                  }
                >
                  Optional: Export STEP (CAD)
                </button>
              </div>
              {cadStepExport && (
                <div className="bp-card" style={{ background: 'var(--bp-surface-2)', marginTop: 10, marginBottom: 0 }}>
                  <div className="bp-row" style={{ flexWrap: 'wrap' }}>
                    <span className={`bp-pill ${cadStepExport.ok ? 'ok' : 'warn'}`}>
                      build123d STEP: {cadStepExport.ok ? `Ready (${cadStepExport.elapsedMs} ms)` : 'Docker Worker Not Running'}
                    </span>
                    {cadStepExport.bottomStepBase64 && (
                      <button className="bp-btn" onClick={() => downloadBlob(`${spec.projectId}_bottom.step`, base64ToBytes(cadStepExport.bottomStepBase64!).buffer as ArrayBuffer)}>
                        Download Bottom STEP
                      </button>
                    )}
                    {cadStepExport.topStepBase64 && (
                      <button className="bp-btn" onClick={() => downloadBlob(`${spec.projectId}_top.step`, base64ToBytes(cadStepExport.topStepBase64!).buffer as ArrayBuffer)}>
                        Download Top STEP
                      </button>
                    )}
                  </div>
                  {cadStepExport.error && <p className="bp-muted" style={{ marginTop: 4, marginBottom: 0 }}>{cadStepExport.error}</p>}
                </div>
              )}
            </div>
            </div>

            <div className="bp-station-col">
              {(laserEnclosure || enclosureBuild?.ok) ? (
                <div className="bp-card" style={{ marginBottom: 0 }}>
                  <h3 style={{ marginTop: 0 }}>Enclosure Preview</h3>
                  {laserEnclosure && (
                    <div>
                      <div className="bp-row" style={{ flexWrap: 'wrap', marginBottom: 8 }}>
                        <span className="bp-pill ok">
                          Laser Sheet: {laserEnclosure.panelCount} Panels ({laserEnclosure.outerW}×{laserEnclosure.outerD}×{laserEnclosure.outerH} mm) ✓
                        </span>
                        <button className="bp-btn primary" onClick={() => downloadBlob(`${spec.projectId}_laser_cut.dxf`, laserEnclosure.dxf, 'application/dxf')}>
                          Download Cut Sheet (.dxf)
                        </button>
                        <button className="bp-btn" onClick={() => downloadBlob(`${spec.projectId}_laser_preview.svg`, laserEnclosure.svg, 'image/svg+xml')}>
                          Download Preview (.svg)
                        </button>
                      </div>
                      <div dangerouslySetInnerHTML={{ __html: laserEnclosure.svg }} />
                    </div>
                  )}

                  {enclosureBuild?.ok && (
                    <div>
                      <div className="bp-row" style={{ flexWrap: 'wrap' }}>
                        <span className={`bp-pill ${enclosureBuild.bottomCheck?.watertight && enclosureBuild.topCheck?.watertight ? 'ok' : 'bad'}`}>
                          Print Check: {enclosureBuild.bottomCheck?.watertight && enclosureBuild.topCheck?.watertight ? 'WATERTIGHT (Ready to Print) ✓' : 'MESH ERROR'}
                        </span>
                        {enclosureBuild.bottomStl && (
                          <button className="bp-btn" onClick={() => downloadBlob(`${spec.projectId}_bottom.stl`, enclosureBuild.bottomStl!)}>
                            Download Bottom STL
                          </button>
                        )}
                        {enclosureBuild.topStl && (
                          <button className="bp-btn" onClick={() => downloadBlob(`${spec.projectId}_top.stl`, enclosureBuild.topStl!)}>
                            Download Top STL
                          </button>
                        )}
                      </div>
                      <React.Suspense fallback={<p className="bp-muted">Loading 3D STL viewer...</p>}>
                        <LazyStlViewer
                          bottomStl={enclosureBuild.bottomStl}
                          topStl={enclosureBuild.topStl}
                          uiTheme={uiTheme}
                          onSnapshot={setStlThumbnailUrl}
                        />
                      </React.Suspense>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bp-card" style={{ marginBottom: 0 }}>
                  <h3 style={{ marginTop: 0 }}>3D Case &amp; Cut Sheet Stage</h3>
                  <div className="bp-subbox" style={{ padding: 20, textAlign: 'center' }}>
                    <p className="bp-muted" style={{ margin: 0 }}>
                      Pick FDM, SLA, or Laser on the left and click <strong>1. Generate 3D Case (STL)</strong> to inspect your 2-part enclosure here.
                    </p>
                  </div>
                </div>
              )}

            {handoffPacket && (
              <div className="bp-card" style={{ marginBottom: 0 }}>
                <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 8 }}>
                  <h3>2. Your 1-Page Fab Lab Brief (Hand This to the Technician)</h3>
                  <div className="bp-row" style={{ flexWrap: 'wrap', gap: 8 }}>
                    <button
                      className="bp-btn primary"
                      onClick={() => downloadBlob(`${spec.projectId}_fablab_brief.md`, formatHandoffBriefMarkdown(handoffPacket), 'text/markdown')}
                    >
                      Download Brief (.md)
                    </button>
                    <button className="bp-btn" onClick={() => window.print()}>
                      Print Page
                    </button>
                    <button
                      className="bp-btn"
                      onClick={() => downloadBlob('FabLabHandoffPacket.json', JSON.stringify(handoffPacket, null, 2), 'application/json')}
                    >
                      Raw JSON
                    </button>
                    {onSubmitBriefToMentor && (
                      <button
                        type="button"
                        className="bp-btn primary"
                        disabled={isApiBusy}
                        onClick={async () => {
                          const msg = await onSubmitBriefToMentor();
                          if (msg) setCollabQuickMsg(msg);
                        }}
                      >
                        Submit for Mentor Review
                      </button>
                    )}
                    {onCreateAssemblyChecklist && (
                      <button
                        type="button"
                        className="bp-btn"
                        disabled={isApiBusy}
                        onClick={async () => {
                          const msg = await onCreateAssemblyChecklist();
                          if (msg) setCollabQuickMsg(msg);
                        }}
                      >
                        Create Assembly Checklist
                      </button>
                    )}
                    <button
                      className="bp-btn"
                      onClick={() => onSelectTab('COLLAB')}
                    >
                      Open Mentor Queue →
                    </button>
                  </div>
                  {collabQuickMsg && (
                    <div className="bp-alert ok" style={{ marginTop: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <span>{collabQuickMsg}</span>
                      <button type="button" className="bp-btn" onClick={() => onSelectTab('COLLAB')}>
                        View in Mentor Queue →
                      </button>
                    </div>
                  )}
                </div>
                <div className="bp-brief-sheet">
                  <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', borderBottom: '1px solid var(--bp-border)', paddingBottom: 8 }}>
                    <strong style={{ fontSize: 15 }}>Fab Lab Job Brief — {handoffPacket.projectId}</strong>
                    <span className="bp-muted">{handoffPacket.generatedAt}</span>
                  </div>
                  <div className="bp-brief-thumbs">
                    <div className="bp-brief-thumb-card" data-testid="brief-enclosure-thumb">
                      <div className="bp-brief-thumb-head">
                        <strong>Enclosure Preview</strong>
                        <span className="bp-muted">
                          {enclosure.process.toUpperCase()} •{' '}
                          {enclosure.process === 'laser' && laserEnclosure
                            ? `${laserEnclosure.outerW}×${laserEnclosure.outerD}×${laserEnclosure.outerH} mm`
                            : `${(pcbW + 2 * (enclosure.clearanceMm + enclosure.minWallMm)).toFixed(1)}×${(pcbD + 2 * (enclosure.clearanceMm + enclosure.minWallMm)).toFixed(1)} mm`}
                        </span>
                      </div>
                      <div className="bp-brief-thumb-frame">
                        {enclosure.process === 'laser' && laserEnclosure?.svg ? (
                          <div
                            className="bp-brief-thumb-svg"
                            dangerouslySetInnerHTML={{ __html: laserEnclosure.svg }}
                          />
                        ) : enclosureBuild?.ok && stlThumbnailUrl ? (
                          <img
                            src={stlThumbnailUrl}
                            alt="3D enclosure STL preview thumbnail"
                            className="bp-brief-thumb-img"
                          />
                        ) : (
                          <svg
                            viewBox="0 0 220 120"
                            className="bp-brief-thumb-svg"
                            role="img"
                            aria-label="Enclosure mechanical footprint blueprint"
                          >
                            <rect x="28" y="14" width="164" height="92" rx="8" fill="none" stroke="currentColor" strokeWidth="2.5" />
                            <rect x="40" y="26" width="140" height="68" rx="4" fill="none" stroke="#ea580c" strokeWidth="1.5" strokeDasharray="4 3" />
                            <circle cx="48" cy="34" r="3" fill="#ea580c" />
                            <circle cx="172" cy="34" r="3" fill="#ea580c" />
                            <circle cx="48" cy="86" r="3" fill="#ea580c" />
                            <circle cx="172" cy="86" r="3" fill="#ea580c" />
                            <rect x="96" y="10" width="28" height="7" rx="2" fill="#ea580c" />
                            <text x="110" y="60" textAnchor="middle" fontSize="10" fill="currentColor" fontWeight="700">
                              PCB {pcbW}×{pcbD} mm
                            </text>
                            <text x="110" y="74" textAnchor="middle" fontSize="8.5" fill="currentColor" opacity="0.75">
                              Wall {enclosure.minWallMm} mm · Gap {enclosure.clearanceMm} mm
                            </text>
                          </svg>
                        )}
                      </div>
                    </div>
                    <div className="bp-brief-thumb-card" data-testid="brief-pcb-thumb">
                      <div className="bp-brief-thumb-head">
                        <strong>{pcbExport?.pcbSvg ? 'Custom PCB Layout' : 'Carrier / Breadboard Envelope'}</strong>
                        <span className="bp-muted">
                          {pcbExport
                            ? `${pcbExport.boardDimensionsMm.width}×${pcbExport.boardDimensionsMm.height} mm`
                            : `${pcbW}×${pcbD} mm`}
                        </span>
                      </div>
                      <div
                        className={`bp-brief-thumb-frame ${pcbExport?.pcbSvg ? 'pcb-dark' : ''}`}
                      >
                        {pcbExport?.pcbSvg ? (
                          <div
                            className="bp-brief-thumb-svg"
                            dangerouslySetInnerHTML={{ __html: pcbExport.pcbSvg }}
                          />
                        ) : (
                          <svg
                            viewBox="0 0 220 120"
                            className="bp-brief-thumb-svg"
                            role="img"
                            aria-label="Carrier electronics footprint thumbnail"
                          >
                            <rect x="20" y="16" width="180" height="88" rx="6" fill="none" stroke="#16a34a" strokeWidth="2" />
                            <rect x="34" y="34" width="66" height="52" rx="4" fill="#16a34a" fillOpacity="0.14" stroke="#16a34a" strokeWidth="1.2" />
                            <text x="67" y="63" textAnchor="middle" fontSize="9.5" fill="currentColor" fontWeight="700">
                              MCU / DevKit
                            </text>
                            <rect x="114" y="30" width="72" height="24" rx="3" fill="#ea580c" fillOpacity="0.12" stroke="#ea580c" strokeWidth="1.2" />
                            <text x="150" y="45" textAnchor="middle" fontSize="8.5" fill="currentColor">
                              Sensors / I2C
                            </text>
                            <rect x="114" y="64" width="72" height="24" rx="3" fill="currentColor" fillOpacity="0.08" stroke="currentColor" strokeWidth="1" />
                            <text x="150" y="79" textAnchor="middle" fontSize="8.5" fill="currentColor">
                              Power / USB-C
                            </text>
                          </svg>
                        )}
                      </div>
                    </div>
                  </div>
                  <h4>1. What This Part Is &amp; Exact Ask</h4>
                  <div><strong>Project Summary:</strong> {handoffPacket.brief.summary}</div>
                  <div><strong>What I Need From the Lab:</strong> {handoffPacket.brief.explicitAsk}</div>
                  <h4>2. Already Validated on Bench</h4>
                  <ul>
                    {handoffPacket.brief.whatIsValidated.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                  <h4>3. Machine Jobs &amp; Files</h4>
                  <ul>
                    {handoffPacket.jobs.map((job, idx) => (
                      <li key={idx}>
                        <strong>{job.machine.toUpperCase()}</strong> • {job.material} • Qty: {job.quantity} • Units: {job.units}
                        {job.estimatedMachineHours ? ` • Est. ${job.estimatedMachineHours}h` : ''} • Files:{' '}
                        <code>{job.files.map((f) => f.path).join(', ')}</code>
                      </li>
                    ))}
                  </ul>
                  <h4>4. Critical Tolerances &amp; Fasteners</h4>
                  <ul>
                    {handoffPacket.toleranceTable.map((t, idx) => (
                      <li key={idx}>
                        <strong>{t.feature}:</strong> {t.nominalMm} mm (±{t.toleranceMm} mm, {t.fit} fit, source: {t.source})
                      </li>
                    ))}
                    {handoffPacket.fasteners.map((f, idx) => (
                      <li key={`f-${idx}`}>
                        <strong>Fastener:</strong> {f.qty}× {f.type} ({f.size})
                      </li>
                    ))}
                  </ul>
                  <h4>5. Assembly Order</h4>
                  <ol>
                    {handoffPacket.assemblyOrder.map((st) => (
                      <li key={st.step}>{st.instruction}</li>
                    ))}
                  </ol>
                  <h4>6. Open Risks / Overrides</h4>
                  <ul>
                    {handoffPacket.openRisks.length > 0 ? (
                      handoffPacket.openRisks.map((r, idx) => <li key={idx}>{r}</li>)
                    ) : (
                      <li>None recorded.</li>
                    )}
                  </ul>
                </div>
              </div>
            )}
            </div>
            </div>

            <div className="bp-row" style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
              <button className="bp-btn" onClick={() => onSelectTab('S4')}>← Back to Step 5</button>
              <button
                type="button"
                className="bp-btn"
                onClick={() => (onOpenSkillLab ? onOpenSkillLab('M5') : onSelectTab('DRILLS'))}
                style={{ fontSize: 11 }}
              >
                Practice: Check 3D clearance fit →
              </button>
            </div>
          </div>
        )}

        {/* SKILL LAB */}
        {activeTab === 'DRILLS' && (
          <DrillsTab
            m1DrillState={drillState}
            completedModules={completedModules}
            activeModule={activeDrillModule}
            onSelectModule={onSelectDrillModule}
            onBackToBuild={onBackFromUtility}
            onLoadM1Seed={onLoadM1Seed}
            onLogDrillResult={onLogDrillResult}
          />
        )}

        {/* MENTOR QUEUE & ASSEMBLY CHECKLISTS */}
        {activeTab === 'COLLAB' && (
          <CollaborateTab
            spec={spec}
            handoffPacket={handoffPacket}
            onBackToBuild={onBackFromUtility}
            onJumpToBrief={() => onSelectTab('S5')}
            onLogEvent={(kind, msg) => onLogV2Event?.(kind, msg)}
          />
        )}
      </div>
    </section>
  );
};
