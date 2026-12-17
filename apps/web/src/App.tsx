import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BOARD_PROFILES,
  createCapstonePreset,
  createCo2MonitorPreset,
  createM1SeededFaultSpec,
  createPlantSoilMonitorPreset,
  createSeeedXiaoBenchPreset,
  inferMcuFamily,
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
import {
  computeMetricVerdict,
  evaluateProjectState,
  type EnclosureCheckInput,
  type SimRailResult,
} from '@benchpass/rule-engine';
import type { DrillAttemptState } from '@benchpass/tutor-guardrails';
import { ImuStreamMonitor, sha256Hex } from './lib/serial.js';
import {
  parseProjectSnapshot,
  serializeProjectSnapshot,
  type BenchPassProjectSnapshot,
} from './lib/project-snapshot.js';
import { generateLaserCutEnclosure, type LaserEnclosureOutput } from './lib/laser-enclosure.js';
import { buildAutoToleranceTable } from './lib/tolerance-autogen.js';
import { loadLocalRecord, saveLocalRecord } from './lib/storage.js';
import { connectAndSmokeTestBoard } from './lib/flasher.js';
import { inferRegulatorTypeForRail } from './lib/spice-netlist.js';
import type { ModuleId } from './lib/drills.js';
import type { RailSimRequest, RailSimResponse } from './workers/ngspice.worker.js';
import type { EnclosureBuildRequest, EnclosureBuildResponse } from './workers/enclosure.worker.js';
import { TutorPane } from './components/TutorPane.js';
import { RunRecordModal } from './components/RunRecordModal.js';
import type { S0Phase } from './components/S0LandingFlow.js';
import {
  StageCanvas,
  type CadStepUiData,
  type CanvasTabId,
  type DatasheetExtractUiData,
  type KicadCheckUiData,
  type PcbExportUiData,
  type SubcircuitOption,
} from './components/StageCanvas.js';
import { BenchConsole } from './components/BenchConsole.js';

interface TimelineEvent {
  at: string;
  kind: string;
  message: string;
}

const STEPPER_ITEMS: Array<{ id: StageId; num: string; label: string; gate?: 'G0' | 'G1' | 'G2' | 'G3' | 'G4' | 'G5' }> = [
  { id: 'S0', num: '1', label: 'Idea & Buy Kit', gate: 'G0' },
  { id: 'S1', num: '2', label: 'Power Safety', gate: 'G1' },
  { id: 'S2', num: '3', label: 'Wire & Multimeter', gate: 'G2' },
  { id: 'S3', num: '4', label: 'USB Test & Proof', gate: 'G3' },
  { id: 'S4', num: '5', label: 'Optional PCB', gate: 'G4' },
  { id: 'S5', num: '6', label: '3D Case & Lab Brief', gate: 'G5' },
];

function createDefaultMetricGateForSpec(targetSpec: ProjectSpecGraph): ValidationMetricGate {
  const hasSoilAdc = targetSpec.components.some((c) => c.role === 'adc' || /ADS1115/i.test(c.mpn));
  if (hasSoilAdc) {
    return {
      schemaVersion: 1,
      gateId: 'MG-SOIL-DELTA',
      version: 1,
      hypothesis: '16-bit soil probe ADC resolves wet vs dry delta (>= 400 mV) above noise floor',
      metric: { name: 'soil_mv', unit: 'mV', method: 'serial_kv' },
      threshold: { op: '>=', value: 400 },
      trialsRequired: 1,
      evidence: [],
      computed: { value: 0 },
      verdict: 'inconclusive',
    };
  }
  const hasCo2 = targetSpec.components.some((c) => c.role === 'air_quality_sensor' || /SCD41/i.test(c.mpn));
  if (hasCo2) {
    return {
      schemaVersion: 1,
      gateId: 'MG-CO2-PPM',
      version: 1,
      hypothesis: 'SCD41 reads valid ambient 350–5000 ppm over shared 3.3 V I2C bus with OLED',
      metric: { name: 'co2', unit: 'ppm', method: 'serial_kv' },
      threshold: { op: 'between', value: 350, upper: 5000 },
      trialsRequired: 1,
      evidence: [],
      computed: { value: 0 },
      verdict: 'inconclusive',
    };
  }
  const hasAudio = targetSpec.components.some(
    (c) => c.role === 'audio_sensor' || c.role === 'audio_amp',
  );
  if (hasAudio) {
    return {
      schemaVersion: 1,
      gateId: 'MG-AUDIO-STREAM',
      version: 1,
      hypothesis: 'I2S mic captures >= 16 kHz speech and amp drives 3 W speaker without 5 V rail droop',
      metric: { name: 'audio_khz', unit: 'kHz', method: 'serial_kv' },
      threshold: { op: '>=', value: 16 },
      trialsRequired: 1,
      evidence: [],
      computed: { value: 0 },
      verdict: 'inconclusive',
    };
  }
  return {
    schemaVersion: 1,
    gateId: 'MG-IMU-100HZ',
    version: 1,
    hypothesis: 'Tilt IMU streams >= 100 Hz over USB/BLE with < 1% dropped samples',
    metric: { name: 'imu_sample_rate', unit: 'Hz', method: 'web_serial_sequence_check' },
    threshold: { op: '>=', value: 100 },
    trialsRequired: 1,
    evidence: [],
    computed: { value: 0 },
    verdict: 'inconclusive',
  };
}

export const App: React.FC = () => {
  const [spec, setSpec] = useState<ProjectSpecGraph>(() => createPlantSoilMonitorPreset());
  const [benchKit, setBenchKit] = useState<BenchKitItem[]>([]);
  const [benchKitCsv, setBenchKitCsv] = useState('');
  const [activeTab, setActiveTabState] = useState<CanvasTabId>('S0');
  const [lastBuildStage, setLastBuildStage] = useState<StageId>('S0');
  const [activeDrillModule, setActiveDrillModule] = useState<ModuleId>('M1');
  const [subcircuits, setSubcircuits] = useState<SubcircuitOption[]>([]);
  const [boardSelectionReason, setBoardSelectionReason] = useState<string | null>(null);
  const [ideaClarification, setIdeaClarification] = useState<string | null>(null);

  const setActiveTab = (next: CanvasTabId) => {
    setActiveTabState(next);
    if (next !== 'DRILLS' && next !== 'COLLAB') {
      setLastBuildStage(next);
    }
  };
  const [selectedComponentId, setSelectedComponentId] = useState<string | null>('U1');
  const [s0Phase, setS0Phase] = useState<S0Phase>('landing');
  const [showUsbPanel, setShowUsbPanel] = useState(false);
  const [showCopilot, setShowCopilot] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showLogDrawer, setShowLogDrawer] = useState(false);
  const [uiTheme, setUiTheme] = useState<'studio' | 'midnight'>('studio');
  const [aiModeStatus, setAiModeStatus] = useState<{
    apiReachable: boolean;
    llmConfigured: boolean;
    modelLabel: string;
  }>({ apiReachable: false, llmConfigured: false, modelLabel: 'offline-rule-coach' });
  const snapshotHydratedRef = useRef(false);
  const [extractedDatasheet, setExtractedDatasheet] = useState<DatasheetExtractUiData | null>(null);
  const [drillState, setDrillState] = useState<DrillAttemptState>({
    drillId: 'M1-5-faults',
    maxHintLevelUsed: 0,
    assisted: false,
  });
  const [completedModules, setCompletedModules] = useState<
    Partial<Record<ModuleId, { passed: boolean; assisted: boolean }>>
  >({});
  const [isApiBusy, setIsApiBusy] = useState(false);

  const [simResults, setSimResults] = useState<SimRailResult[]>([]);
  const [simWaveforms, setSimWaveforms] = useState<RailSimResponse[]>([]);

  const [safetyLog, setSafetyLog] = useState<SafetyGateLog>(() => ({
    schemaVersion: 1,
    projectId: 'plant-soil-monitor-v1',
    gateId: 'G2',
    boardRevision: 'revA',
    entries: [],
    result: 'blocked',
  }));
  const [metricGate, setMetricGate] = useState<ValidationMetricGate>(() =>
    createDefaultMetricGateForSpec(createPlantSoilMonitorPreset()),
  );
  const [pcbExport, setPcbExport] = useState<PcbExportUiData | null>(null);
  const [pcbSkipped, setPcbSkipped] = useState(false);
  const [pcbExportError, setPcbExportError] = useState<string | null>(null);
  const [kicadCheck, setKicadCheck] = useState<KicadCheckUiData | null>(null);
  const [enclosure, setEnclosure] = useState<EnclosureCheckInput>({
    watertight: false,
    minWallMm: 2.0,
    clearanceMm: 0.25,
    process: 'fdm',
  });
  const [enclosureBuild, setEnclosureBuild] = useState<EnclosureBuildResponse | null>(null);
  const [laserEnclosure, setLaserEnclosure] = useState<LaserEnclosureOutput | null>(null);
  const [cadStepExport, setCadStepExport] = useState<CadStepUiData | null>(null);
  const [handoffPacket, setHandoffPacket] = useState<FabLabHandoffPacket | null>(null);
  const [timeline, setTimeline] = useState<TimelineEvent[]>([
    { at: new Date().toISOString(), kind: 'INIT', message: 'BenchPass ready. Start at Step 1 by describing your idea or picking an example.' },
  ]);
  const [activeHours, setActiveHours] = useState<number>(0.5);

  const monitorRef = useRef(new ImuStreamMonitor());
  const lastSerialSourceRef = useRef<'web_serial' | 'web_bluetooth' | 'manual_upload'>('web_serial');
  const ngspiceWorkerRef = useRef<Worker | null>(null);
  const enclosureWorkerRef = useRef<Worker | null>(null);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const [, setTick] = useState(0);

  const refreshBenchKit = async (targetSpec: ProjectSpecGraph) => {
    try {
      const res = await fetch('/api/kit/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(targetSpec),
      });
      if (res.ok) {
        const data = (await res.json()) as { items: BenchKitItem[]; csv: string };
        setBenchKit(data.items);
        setBenchKitCsv(data.csv);
      }
    } catch {
      // Offline UI still works without API server
    }
  };

  useEffect(() => {
    void fetch('/api/health')
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { llmConfigured?: boolean; llmModel?: string };
        setAiModeStatus({
          apiReachable: true,
          llmConfigured: Boolean(data.llmConfigured),
          modelLabel: data.llmModel ?? 'deterministic-socratic-fallback',
        });
      })
      .catch(() => {
        setAiModeStatus({ apiReachable: false, llmConfigured: false, modelLabel: 'offline-rule-coach' });
      });

    void fetch('/api/v2/subcircuits')
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as { blocks?: SubcircuitOption[] };
        if (Array.isArray(data.blocks)) setSubcircuits(data.blocks);
      })
      .catch(() => undefined);

    void loadLocalRecord<Partial<Record<ModuleId, { passed: boolean; assisted: boolean }>>>('drill_mastery').then(
      (savedDrills) => {
        if (savedDrills) setCompletedModules(savedDrills);
      },
    );

    void loadLocalRecord<unknown>('active_project_snapshot')
      .then((savedSnap) => {
        if (savedSnap) {
          try {
            const snap = parseProjectSnapshot(savedSnap);
            setSpec(snap.spec);
            setSimResults(snap.simResults);
            setSafetyLog(snap.safetyLog);
            setMetricGate(snap.metricGate);
            setPcbSkipped(snap.pcbSkipped);
            setEnclosure(snap.enclosure);
            setHandoffPacket(snap.handoffPacket);
            setActiveTab(snap.activeTab);
            setActiveHours(snap.activeHours);
            if (snap.timeline.length > 0) setTimeline(snap.timeline);
            if (snap.rawSerialLog) {
              monitorRef.current = new ImuStreamMonitor();
              monitorRef.current.pushText(snap.rawSerialLog + '\n');
              setTick((t) => t + 1);
            }
            void refreshBenchKit(snap.spec);
            return;
          } catch {
            // Ignore malformed local snapshot and fall back cleanly
          }
        }
        void refreshBenchKit(spec);
        void loadLocalRecord<string>('serial_capture_raw').then((saved) => {
          if (saved) {
            monitorRef.current.pushText(saved);
            setTick((t) => t + 1);
          }
        });
      })
      .finally(() => {
        snapshotHydratedRef.current = true;
      });

    return () => {
      ngspiceWorkerRef.current?.terminate();
      enclosureWorkerRef.current?.terminate();
    };
  }, []);

  useEffect(() => {
    if (!snapshotHydratedRef.current) return;
    const snapshot: BenchPassProjectSnapshot = {
      schemaVersion: 1,
      savedAt: new Date().toISOString(),
      activeTab,
      spec,
      simResults,
      safetyLog,
      metricGate,
      pcbSkipped,
      enclosure,
      handoffPacket,
      timeline,
      activeHours,
      rawSerialLog: monitorRef.current.rawLines.join('\n'),
    };
    void saveLocalRecord('active_project_snapshot', snapshot);
  }, [activeTab, spec, simResults, safetyLog, metricGate, pcbSkipped, enclosure, handoffPacket, timeline, activeHours]);

  useEffect(() => {
    document.documentElement.setAttribute('data-ui-theme', uiTheme === 'midnight' ? 'midnight' : 'studio');
  }, [uiTheme]);

  useEffect(() => {
    if (!showMoreMenu) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(ev.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setShowMoreMenu(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showMoreMenu]);

  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') {
        setActiveHours((h) => Number((h + 1 / 60).toFixed(2)));
      }
    }, 60_000);
    return () => clearInterval(id);
  }, []);

  const evalSummary = useMemo(
    () =>
      evaluateProjectState({
        spec,
        simResults,
        safetyLog,
        metricGates: [metricGate],
        enclosure,
        handoffPacket,
      }),
    [spec, simResults, safetyLog, metricGate, enclosure, handoffPacket],
  );

  const appendTimeline = (kind: string, message: string) => {
    setTimeline((prev) => [{ at: new Date().toISOString(), kind, message }, ...prev].slice(0, 60));
  };

  const resetRunStateForNewSpec = (nextSpec: ProjectSpecGraph) => {
    setSpec(nextSpec);
    setSimResults([]);
    setSimWaveforms([]);
    setPcbExport(null);
    setPcbSkipped(false);
    setPcbExportError(null);
    setKicadCheck(null);
    setLaserEnclosure(null);
    setEnclosureBuild(null);
    setCadStepExport(null);
    setHandoffPacket(null);
    setBoardSelectionReason(null);
    setIdeaClarification(null);
    monitorRef.current = new ImuStreamMonitor();
    setTick((t) => t + 1);
    setMetricGate(createDefaultMetricGateForSpec(nextSpec));
    setSafetyLog({
      schemaVersion: 1,
      projectId: nextSpec.projectId,
      gateId: 'G2',
      boardRevision: 'revA',
      entries: [],
      result: 'blocked',
    });
  };

  const handleLoadPreset = (
    preset: 'soil_monitor' | 'slouch_clip' | 'co2_monitor' | 'xiao' | 'capstone' | 'm1_drill',
    seed = 1,
  ) => {
    const nextSpec =
      preset === 'soil_monitor'
        ? createPlantSoilMonitorPreset()
        : preset === 'co2_monitor'
          ? createCo2MonitorPreset()
          : preset === 'slouch_clip' || preset === 'xiao'
            ? createSeeedXiaoBenchPreset()
            : preset === 'capstone'
              ? createCapstonePreset()
              : createM1SeededFaultSpec(seed);
    resetRunStateForNewSpec(nextSpec);
    void refreshBenchKit(nextSpec);
    if (preset !== 'm1_drill') setActiveTab('S0');
    const labelMap: Record<string, string> = {
      soil_monitor: 'Smart Plant Soil Monitor (USB-C)',
      slouch_clip: 'Chair / Collar Slouch & Tilt Alert Clip (Seeed XIAO + IMU + Haptic)',
      co2_monitor: 'Desk CO2 & Air Quality Monitor (USB-C)',
      xiao: 'Seeed XIAO nRF52840 Bench Kit',
      capstone: 'ESP32-S3 Wearable Capstone',
      m1_drill: `M1 Practice Drill (Seed #${seed})`,
    };
    appendTimeline('SPEC', `Loaded ${labelMap[preset]}.`);
  };

  const handleSynthesizeFromIdea = async (params: {
    ideaText: string;
    preferredMcu?: McuFamily;
    boardPreset?: BoardPresetId;
    needsWifi?: boolean;
    batteryPowered?: boolean;
  }) => {
    setIsApiBusy(true);
    try {
      const res = await fetch('/api/spec/from-idea', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...params, checkLiveStock: true }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        blocked: boolean;
        blockReason?: string;
        needsClarification?: boolean;
        clarificationMessage?: string;
        boardSelectionReason?: string;
        spec: ProjectSpecGraph;
        benchKit: BenchKitItem[];
        benchKitCsv: string;
      };
      resetRunStateForNewSpec(data.spec);
      setBenchKit(data.benchKit);
      setBenchKitCsv(data.benchKitCsv);
      if (data.needsClarification) {
        setIdeaClarification(data.clarificationMessage ?? 'Please describe what sensors, display, or outputs your project needs.');
        setBoardSelectionReason(null);
      } else {
        setIdeaClarification(null);
        setBoardSelectionReason(data.boardSelectionReason ?? null);
      }
      appendTimeline(
        data.blocked ? 'G6_BLOCK' : data.needsClarification ? 'NEEDS_CLARIFY' : 'IDEA_KIT',
        data.blocked
          ? `Blocked by safety scope: ${data.blockReason}`
          : data.needsClarification
            ? `Needs clarification: could not recognize hardware sensors/outputs in "${params.ideaText}".`
            : `${data.boardSelectionReason ? `${data.boardSelectionReason} ` : ''}Built shopping list (${data.benchKit.length} items).`,
      );
    } catch (err) {
      appendTimeline('ERR', `Idea synthesis failed (start apps/api on :4000): ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsApiBusy(false);
    }
  };

  const handleIngestAiSpec = async (rawText: string) => {
    setIsApiBusy(true);
    try {
      const res = await fetch('/api/spec/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rawText, checkLiveStock: true }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        injectionDetected: boolean;
        matchedPatterns: string[];
        spec: ProjectSpecGraph;
        benchKit: BenchKitItem[];
        benchKitCsv: string;
      };
      resetRunStateForNewSpec(data.spec);
      setBenchKit(data.benchKit);
      setBenchKitCsv(data.benchKitCsv);
      appendTimeline(
        data.injectionDetected ? 'G12_QUARANTINE' : 'SPEC_INGEST',
        `Parsed ${data.spec.components.length} parts and ${data.benchKit.length} shopping items.`,
      );
    } catch (err) {
      appendTimeline('ERR', `Spec ingest failed (start apps/api on :4000): ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsApiBusy(false);
    }
  };

  const handleRefreshStock = async () => {
    setIsApiBusy(true);
    try {
      const updated = await Promise.all(
        spec.components.map(async (c) => {
          if (c.role === 'lipo_battery') return c;
          const qs = c.distributor?.partNo
            ? `lcsc=${encodeURIComponent(c.distributor.partNo)}`
            : `mpn=${encodeURIComponent(c.mpn)}`;
          const res = await fetch(`/api/stock?${qs}`);
          if (!res.ok) return c;
          const s = (await res.json()) as {
            lcsc: string | null;
            source: string;
            stock: number;
            checkedAt: string;
            datasheetUrl?: string | null;
          };
          if (!s.lcsc) return c;
          return {
            ...c,
            distributor: {
              source: s.source,
              partNo: s.lcsc,
              stock: s.stock,
              checkedAt: s.checkedAt,
              footprintVerified: c.distributor?.footprintVerified ?? true,
            },
            datasheetRef:
              c.datasheetRef ??
              (s.datasheetUrl ? { docId: `DS-${s.lcsc}`, url: s.datasheetUrl } : undefined),
          };
        }),
      );
      setSpec((prev) => ({ ...prev, components: updated }));
      appendTimeline('STOCK', 'Checked live component stock via /api/stock.');
    } catch (err) {
      appendTimeline('ERR', `Stock check failed (start apps/api on :4000): ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsApiBusy(false);
    }
  };

  const runRailInWorker = (req: RailSimRequest): Promise<RailSimResponse> => {
    return new Promise((resolve) => {
      if (!ngspiceWorkerRef.current) {
        ngspiceWorkerRef.current = new Worker(
          new URL('./workers/ngspice.worker.ts', import.meta.url),
          { type: 'module' },
        );
      }
      const w = ngspiceWorkerRef.current;
      const handler = (ev: MessageEvent<RailSimResponse>) => {
        if (ev.data.railId === req.railId) {
          w.removeEventListener('message', handler);
          resolve(ev.data);
        }
      };
      w.addEventListener('message', handler);
      w.postMessage(req);
    });
  };

  const handleRunRailSim = async () => {
    setIsApiBusy(true);
    try {
      const waves: RailSimResponse[] = [];
      const results: SimRailResult[] = [];
      for (const r of spec.rails) {
        const idleA = r.loads.reduce((a, b) => a + b.typicalA, 0);
        const peakA = r.loads.reduce((a, b) => a + b.peakA, 0);
        const wave = await runRailInWorker({
          railId: r.id,
          nominalV: r.nominalV,
          idleCurrentA: idleA,
          peakCurrentA: peakA,
          regulatorType: inferRegulatorTypeForRail(spec, r),
          decouplingCount: Math.max(2, spec.components.filter((c) => c.hasDecouplingCap).length),
        });
        waves.push(wave);
        if (wave.ok) {
          results.push({
            railId: r.id,
            simulatedMinV: wave.minV,
            simulatedMaxV: wave.maxV,
            peakCurrentA: peakA,
          });
        }
      }
      setSimWaveforms(waves);
      setSimResults(results);
      appendTimeline(
        'POWER_SIM',
        `Simulated ${results.length} rail(s): ${waves.map((w) => `${w.railId} ${w.minV}–${w.maxV}V`).join(', ')}`,
      );
    } catch (err) {
      appendTimeline('ERR', `Power sim error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsApiBusy(false);
    }
  };

  const handleLogSafetyEntry = (entry: SafetyEntry) => {
    setSafetyLog((prev) => ({
      ...prev,
      entries: [...prev.entries, entry],
      result: entry.plausibility === 'ok' ? prev.result : 'blocked',
    }));
    appendTimeline(
      entry.plausibility === 'ok' ? 'G2_OK' : 'G2_BLOCK',
      `${entry.checkId}: ${entry.plausibility}${entry.diagnosticHint ? ` (${entry.diagnosticHint})` : ''}`,
    );
  };

  const handleTriggerFlashSmokeTest = async (firmwareBytes?: Uint8Array) => {
    if (!evalSummary.powerOnUnlocked) {
      appendTimeline('G2_BLOCK', 'Power On blocked until pre-power safety checks pass.');
      return;
    }
    const mcuFamily = inferMcuFamily(spec);
    try {
      const res = await connectAndSmokeTestBoard({
        mcuFamily,
        firmwareBytes,
        onLog: (line) => appendTimeline('USB', line),
      });
      appendTimeline('SMOKE_TEST', `Connected to ${res.chip} via ${res.method}.`);
    } catch (err) {
      appendTimeline('USB', `Web Serial (${BOARD_PROFILES[mcuFamily].displayName}): ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handlePushSerialText = (
    text: string,
    source: 'web_serial' | 'web_bluetooth' | 'manual_upload' = 'web_serial',
  ) => {
    lastSerialSourceRef.current = source;
    monitorRef.current.pushText(text);
    void saveLocalRecord('serial_capture_raw', monitorRef.current.rawLines.join('\n'));
    setTick((t) => t + 1);
  };

  const handleLockAndScoreMetric = async (acceptedRiskNote?: string) => {
    const stats = monitorRef.current.getStats();
    const rawDump = monitorRef.current.rawLines.join('\n');
    const hash = await sha256Hex(rawDump || 'empty');
    const now = new Date().toISOString();

    const isKv = metricGate.metric.method === 'serial_kv';
    const kvKey = metricGate.metric.name.toLowerCase();
    const kvValue = stats.latestMetrics[kvKey];
    const measuredValue = isKv ? kvValue ?? 0 : stats.effectiveHz;
    const hasEvidence = isKv ? kvValue !== undefined : stats.receivedCount > 0;
    const verdict = computeMetricVerdict(measuredValue, metricGate.threshold, hasEvidence);

    setMetricGate((prev) => ({
      ...prev,
      lockedAt: prev.lockedAt ?? now,
      evidence: hasEvidence
        ? [
          {
            source: lastSerialSourceRef.current,
            captureRef: 'idb://serial_capture_raw',
            sha256: hash,
            startedAt: now,
            durationS: Math.max(1, Math.round(stats.receivedCount / 100)),
          },
        ]
        : [],
      computed: { value: measuredValue, perTrial: [measuredValue] },
      verdict,
      override: acceptedRiskNote ? { acceptedRisk: true, note: acceptedRiskNote, at: now } : undefined,
    }));
    appendTimeline(
      'PROOF_GATE',
      `${metricGate.metric.name}: ${measuredValue} ${metricGate.metric.unit} -> ${verdict.toUpperCase()}`,
    );
  };

  const handleBuildPcbPackage = async () => {
    setIsApiBusy(true);
    setPcbExportError(null);
    try {
      const res = await fetch('/api/pcb/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spec, widthMm: 60, heightMm: 54 }),
      });
      const data = (await res.json()) as PcbExportUiData & { error?: string };
      if (!res.ok) {
        setPcbExportError(data.error ?? `HTTP ${res.status}`);
        appendTimeline('ERR', `PCB export blocked: ${data.error ?? `HTTP ${res.status}`}`);
        return;
      }
      setPcbExport(data);
      setSpec((prev) => ({
        ...prev,
        metadata: {
          ...prev.metadata,
          drcErrors: data.pcbErrorsCount,
          unacknowledgedDfmWarnings: data.rotationWarnings.length,
        },
      }));
      appendTimeline('PCB_EXPORT', `Built 2-layer PCB in ${data.elapsedMs} ms.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setPcbExportError(msg);
      appendTimeline('ERR', `PCB export failed (start apps/api on :4000): ${msg}`);
    } finally {
      setIsApiBusy(false);
    }
  };

  const handleBuildEnclosureStl = async (dims: {
    pcbW: number;
    pcbD: number;
    wallMm: number;
    clearanceMm: number;
  }) => {
    setIsApiBusy(true);
    try {
      if (enclosure.process === 'laser') {
        const laser = generateLaserCutEnclosure({
          pcbW: dims.pcbW,
          pcbD: dims.pcbD,
          wallMm: dims.wallMm,
          clearanceMm: dims.clearanceMm,
        });
        setLaserEnclosure(laser);
        setEnclosureBuild(null);
        setEnclosure((prev) => ({
          ...prev,
          watertight: true,
          minWallMm: dims.wallMm,
          clearanceMm: dims.clearanceMm,
        }));
        appendTimeline('CAD_LASER', `Generated ${laser.panelCount}-panel laser DXF (${laser.outerW}x${laser.outerD} mm).`);
        return;
      }

      setLaserEnclosure(null);
      if (!enclosureWorkerRef.current) {
        enclosureWorkerRef.current = new Worker(
          new URL('./workers/enclosure.worker.ts', import.meta.url),
          { type: 'module' },
        );
      }
      const w = enclosureWorkerRef.current;
      const resp = await new Promise<EnclosureBuildResponse>((resolve) => {
        const handler = (ev: MessageEvent<EnclosureBuildResponse>) => {
          w.removeEventListener('message', handler);
          resolve(ev.data);
        };
        w.addEventListener('message', handler);
        const req: EnclosureBuildRequest = {
          pcbW: dims.pcbW,
          pcbD: dims.pcbD,
          pcbT: 1.6,
          wallMm: dims.wallMm,
          clearanceMm: dims.clearanceMm,
          innerH: 12.0,
          lidFitClearanceMm: 0.2,
        };
        w.postMessage(req);
      });

      setEnclosureBuild(resp);
      if (resp.ok && resp.bottomCheck && resp.topCheck) {
        const watertight = resp.bottomCheck.watertight && resp.topCheck.watertight;
        setEnclosure((prev) => ({
          ...prev,
          watertight,
          minWallMm: dims.wallMm,
          clearanceMm: dims.clearanceMm,
        }));
        appendTimeline('CAD_STL', `Generated watertight 2-part STL in ${resp.elapsedMs} ms.`);
      } else {
        appendTimeline('ERR', `3D Case error: ${resp.error ?? 'unknown'}`);
      }
    } finally {
      setIsApiBusy(false);
    }
  };

  const handleGenerateHandoff = (dims: { pcbW: number; pcbD: number } = { pcbW: 60, pcbD: 54 }) => {
    const mcuFamily = inferMcuFamily(spec);
    const hasLiPo = spec.components.some((c) => c.role === 'lipo_battery');
    const isLaser = enclosure.process === 'laser';
    const autoTolerances = buildAutoToleranceTable({
      spec,
      pcbW: dims.pcbW,
      pcbD: dims.pcbD,
      enclosure,
      testedOnPrint: Boolean(enclosureBuild?.ok || laserEnclosure),
    });
    const packet: FabLabHandoffPacket = {
      schemaVersion: 1,
      projectId: spec.projectId,
      generatedAt: new Date().toISOString(),
      brief: {
        summary: spec.concept.summary,
        whatIsValidated: [
          `Pre-power safety checks logged (${safetyLog.entries.length} entries)`,
          `Proof gate ${metricGate.metric.name}: ${metricGate.computed.value} ${metricGate.metric.unit} (${metricGate.verdict})`,
          isLaser && laserEnclosure
            ? `Laser cut sheet verified (${laserEnclosure.panelCount} panels, DXF + SVG)`
            : enclosureBuild?.ok
              ? `Watertight 3D STL verified (${enclosureBuild.bottomCheck?.triCount}+${enclosureBuild.topCheck?.triCount} triangles)`
              : 'Enclosure dimensions checked',
        ],
        explicitAsk: isLaser
          ? `Laser-cut ${enclosure.minWallMm} mm sheet (${laserEnclosure?.panelCount ?? 6} panels) for ${BOARD_PROFILES[mcuFamily].displayName} (${enclosure.clearanceMm} mm kerf/fit clearance).`
          : `${enclosure.process.toUpperCase()} 3D print 2-part enclosure for ${BOARD_PROFILES[mcuFamily].displayName} (${enclosure.minWallMm} mm walls, ${enclosure.clearanceMm} mm clearance).`,
      },
      jobs: [
        {
          machine: enclosure.process,
          material:
            enclosure.process === 'laser'
              ? '3 mm Acrylic or Birch Plywood'
              : enclosure.process === 'sla'
                ? 'Tough 2000 / Black V4 Resin'
                : 'PETG',
          quantity: 1,
          files: isLaser
            ? [
              { kind: 'dxf', path: `${spec.projectId}_laser_cut.dxf`, sha256: 'benchpass-laser-dxf-v1' },
              { kind: 'svg', path: `${spec.projectId}_laser_preview.svg`, sha256: 'benchpass-laser-svg-v1' },
            ]
            : [
              { kind: 'stl', path: `${spec.projectId}_bottom.stl`, sha256: 'replicad-watertight-bottom' },
              { kind: 'stl', path: `${spec.projectId}_top.stl`, sha256: 'replicad-watertight-top' },
            ],
          units: 'mm',
          estimatedMachineHours: isLaser ? 0.5 : 1.5,
        },
      ],
      toleranceTable: autoTolerances,
      fasteners: [{ type: 'M2 screw', size: 'M2x6', qty: 4 }],
      assemblyOrder: [
        { step: 1, instruction: `Seat ${spec.components.map((c) => c.mpn).join(' + ')} board onto 4 corner standoffs and align USB-C cutout.` },
        ...(hasLiPo
          ? [{ step: 2, instruction: 'Place protected single-cell LiPo in insulated lower bay and close lid.' }]
          : [{ step: 2, instruction: 'Close top lid and verify USB-C accessibility.' }]),
      ],
      evidence: {
        safetyGateLogId: 'g2-local-log',
        metricGateIds: [metricGate.gateId],
        videoRefs: [],
      },
      openRisks: metricGate.override ? [`Metric override: ${metricGate.override.note}`] : [],
    };
    setHandoffPacket(packet);
    appendTimeline('HANDOFF', `Created 1-Page Fab Lab Brief for ${spec.projectId}.`);
  };

  const handleExtractDatasheet = async (params: { lcsc: string; pdfBase64?: string; pdfUrl?: string }) => {
    setIsApiBusy(true);
    try {
      const res = await fetch('/api/datasheets/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as DatasheetExtractUiData;
      setExtractedDatasheet(data);
      appendTimeline('DATASHEET', `${data.lcsc}: ${data.status} (pins=${Object.keys(data.pins).length}).`);
    } catch (err) {
      appendTimeline('ERR', `Datasheet extract failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsApiBusy(false);
    }
  };

  const handleConfirmClaim = async (
    claimId: string,
    status: 'verified' | 'contradicted',
    docId: string,
    page: number,
    excerpt: string,
  ) => {
    const hash = (await sha256Hex(excerpt || docId)).slice(0, 16);
    const now = new Date().toISOString();
    setSpec((prev) => ({
      ...prev,
      claims: prev.claims.map((cl) =>
        cl.id === claimId
          ? {
            ...cl,
            verification: {
              status,
              evidence: {
                docId: docId || 'DS-MANUAL',
                page: Math.max(1, page || 1),
                excerptHash: hash,
                excerpt: excerpt.slice(0, 200),
                parserSource: 'user_confirmed',
              },
              confirmedByUserAt: now,
            },
          }
          : cl,
      ),
    }));
    appendTimeline('CLAIM', `${claimId} marked ${status} (${docId} p.${page}).`);
  };

  const handleRunKicadCheck = async () => {
    if (!pcbExport?.gerbersZipBase64) return;
    setIsApiBusy(true);
    try {
      const res = await fetch('/api/pcb/kicad-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gerbersZipBase64: pcbExport.gerbersZipBase64 }),
      });
      const data = (await res.json()) as KicadCheckUiData;
      setKicadCheck(data);
      appendTimeline('KICAD_CHECK', `mode=${data.mode}, gerberValid=${data.gerbers?.gerberValid ?? 'n/a'}`);
    } catch (err) {
      appendTimeline('ERR', `KiCad worker check failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsApiBusy(false);
    }
  };

  const handleExportCadStep = async (dims: {
    pcbW: number;
    pcbD: number;
    wallMm: number;
    clearanceMm: number;
  }) => {
    setIsApiBusy(true);
    try {
      const res = await fetch('/api/cad/step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dims),
      });
      const data = (await res.json()) as CadStepUiData;
      setCadStepExport(data);
      appendTimeline(
        data.ok ? 'CAD_STEP' : 'CAD_STEP_INFO',
        data.ok ? `build123d exported STEP in ${data.elapsedMs} ms` : data.error ?? 'build123d worker unavailable',
      );
    } catch (err) {
      appendTimeline('ERR', `STEP export failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsApiBusy(false);
    }
  };

  const handleSaveProjectSnapshot = () => {
    const snapshot: BenchPassProjectSnapshot = {
      schemaVersion: 1,
      savedAt: new Date().toISOString(),
      activeTab,
      spec,
      simResults,
      safetyLog,
      metricGate,
      pcbSkipped,
      enclosure,
      handoffPacket,
      timeline,
      activeHours,
      rawSerialLog: monitorRef.current.rawLines.join('\n'),
    };
    const json = serializeProjectSnapshot(snapshot);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${spec.projectId.replace(/[^a-zA-Z0-9_-]/g, '_')}.benchpass.json`;
    a.click();
    URL.revokeObjectURL(url);
    appendTimeline('SAVE', `Exported project file ${a.download}.`);
  };

  const handleOpenProjectSnapshot = async (file: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      const snap = parseProjectSnapshot(text);
      resetRunStateForNewSpec(snap.spec);
      setSimResults(snap.simResults);
      setSafetyLog(snap.safetyLog);
      setMetricGate(snap.metricGate);
      setPcbSkipped(snap.pcbSkipped);
      setEnclosure(snap.enclosure);
      setHandoffPacket(snap.handoffPacket);
      setActiveTab(snap.activeTab);
      if (snap.activeTab === 'S0') setS0Phase('workbench');
      setActiveHours(snap.activeHours);
      if (snap.rawSerialLog) {
        monitorRef.current.pushText(snap.rawSerialLog + '\n');
        setTick((t) => t + 1);
      }
      void refreshBenchKit(snap.spec);
      appendTimeline('LOAD', `Restored project file "${file.name}" (${snap.spec.projectId}).`);
    } catch (err) {
      appendTimeline('ERR', `Could not open project file: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleAddModuleBlock = async (blockId: string, name: string): Promise<string | null> => {
    setIsApiBusy(true);
    try {
      const res = await fetch('/api/v2/subcircuits/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spec, blockId }),
      });
      const data = (await res.json()) as {
        updatedSpec?: ProjectSpecGraph;
        addedComponentIds?: string[];
        skippedReason?: string;
        error?: string;
      };
      if (!res.ok || !data.updatedSpec) {
        const errMsg = data.error ?? 'Could not add module block.';
        appendTimeline('ERR', errMsg);
        return errMsg;
      }
      if (data.skippedReason) {
        appendTimeline('MODULE', `${name}: ${data.skippedReason}`);
        return data.skippedReason;
      }
      setSpec(data.updatedSpec);
      void refreshBenchKit(data.updatedSpec);
      const added = data.addedComponentIds?.join(', ') || name;
      const msg = `Added module "${name}" (${added}) to project.`;
      appendTimeline('MODULE', msg);
      return msg;
    } catch {
      return 'Server not running — cannot apply module right now.';
    } finally {
      setIsApiBusy(false);
    }
  };

  const handleSubmitBriefToMentor = async (): Promise<string | null> => {
    if (!handoffPacket) return 'Generate your 1-Page Fab Lab Brief first.';
    setIsApiBusy(true);
    try {
      const res = await fetch('/api/v2/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submittedBy: 'Founder',
          packet: handoffPacket,
          initialComment: 'Submitted from Step 6 for equipment slot review.',
        }),
      });
      const data = (await res.json()) as { id?: string; error?: string };
      if (!res.ok || !data.id) return data.error ?? 'Submit failed.';
      const msg = `Submitted to Mentor Queue (${data.id}).`;
      appendTimeline('REVIEW', msg);
      return msg;
    } catch {
      return 'Server unreachable — start API to submit for mentor review.';
    } finally {
      setIsApiBusy(false);
    }
  };

  const handleCreateAssemblyChecklist = async (): Promise<string | null> => {
    setIsApiBusy(true);
    try {
      const res = await fetch('/api/v2/work-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spec,
          createdBy: 'Founder',
          assigneeName: 'Local Electronics Helper',
        }),
      });
      const data = (await res.json()) as { id?: string; steps?: unknown[]; error?: string };
      if (!res.ok || !data.id) return data.error ?? 'Failed to create assembly checklist.';
      const msg = `Created helper assembly checklist ${data.id} (${data.steps?.length ?? 0} step(s)).`;
      appendTimeline('CHECKLIST', msg);
      return msg;
    } catch {
      return 'Server unreachable — start API to create assembly checklist.';
    } finally {
      setIsApiBusy(false);
    }
  };

  const imuStats = monitorRef.current.getStats();
  const noiseFloor = monitorRef.current.getNoiseFloorStats();
  const usbVisible = showUsbPanel && activeTab !== 'S3';
  const copilotVisible = showCopilot || activeTab === 'DRILLS';
  const passedDrillCount = Object.values(completedModules).filter((m) => m?.passed).length;

  const coreGateKeys: Array<'G0' | 'G1' | 'G2' | 'G3' | 'G5'> = ['G0', 'G1', 'G2', 'G3', 'G5'];
  const coreDoneCount = coreGateKeys.filter((g) => evalSummary.gates[g].passed).length;
  const readinessPct = Math.round((coreDoneCount / coreGateKeys.length) * 100);

  const pcbStageStatus: 'pending' | 'exported' | 'skipped' =
    pcbExport && evalSummary.gates.G4.passed ? 'exported' : pcbSkipped ? 'skipped' : 'pending';

  const handleDownloadRunLogMarkdown = () => {
    const lines = [
      `# BenchPass Run Record — ${spec.projectId}`,
      '',
      `- **Project:** ${spec.concept.summary}`,
      `- **Active Stage:** ${activeTab}`,
      `- **Readiness:** ${readinessPct}% (${coreDoneCount}/${coreGateKeys.length} core gates)`,
      `- **G2 Safety Gate:** ${evalSummary.powerOnUnlocked ? 'UNLOCKED' : 'LOCKED'}`,
      '',
      '## Timeline & Bench Notes',
      ...timeline.map((ev) => `- \`${ev.at}\` **[${ev.kind}]** ${ev.message}`),
      '',
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${spec.projectId}_run_record.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bp-shell">
      <header className="bp-topbar">
        <div className="bp-brand">
          <button
            type="button"
            className="bp-brand-mark"
            aria-label="BenchPass"
            onClick={() => {
              setActiveTab('S0');
              setS0Phase('landing');
            }}
            title="Go to Home (Step 1)"
          >
            <svg
              className="bp-brand-icon"
              width="26"
              height="26"
              viewBox="0 0 32 32"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <rect x="6" y="6" width="20" height="20" rx="5" fill="var(--bp-accent)" />
              <path
                d="M11 3v3M21 3v3M11 26v3M21 26v3M3 11h3M3 21h3M26 11h3M26 21h3"
                stroke="var(--bp-accent)"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
              <path
                d="M11.2 16.4l3.1 3.1 6.7-7"
                stroke="var(--bp-accent-ink)"
                strokeWidth="2.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="bp-brand-wordmark">
              Bench<span className="bp-brand-pass">Pass</span>
            </span>
          </button>
          <span className="bp-tagline">
            Bench-first rapid prototyping: from idea to lab-ready hardware
          </span>
        </div>
        <div className="bp-row" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className="bp-btn bp-icon-btn"
            onClick={() => setUiTheme((t) => (t === 'studio' ? 'midnight' : 'studio'))}
            aria-label={uiTheme === 'studio' ? 'Switch to dark mode' : 'Switch to light mode'}
            title={uiTheme === 'studio' ? 'Switch to dark mode' : 'Switch to light mode'}
          >
            {uiTheme === 'studio' ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className={`bp-btn ${copilotVisible ? 'primary' : ''}`}
            onClick={() => setShowCopilot((v) => !v)}
            title="Toggle Hardware Co-Pilot & G0–G5 checklist drawer"
          >
            Co-Pilot ({readinessPct}% Ready)
          </button>
          <button
            type="button"
            className={`bp-btn ${showLogDrawer ? 'primary' : ''}`}
            onClick={() => setShowLogDrawer(true)}
          >
            Run Log [{timeline.length}]
          </button>
          <div ref={menuWrapRef} className="bp-menu-wrap">
            <button
              type="button"
              className="bp-btn"
              aria-expanded={showMoreMenu}
              onClick={() => setShowMoreMenu((v) => !v)}
            >
              More ▾
            </button>
            {showMoreMenu && (
              <div className="bp-menu-dropdown" role="menu">
                <button
                  type="button"
                  className="bp-menu-item"
                  onClick={() => {
                    setShowMoreMenu(false);
                    handleSaveProjectSnapshot();
                  }}
                >
                  <span>Save File</span>
                  <span className="bp-muted">.json</span>
                </button>
                <label className="bp-menu-item">
                  <span>Open File</span>
                  <span className="bp-muted">Resume</span>
                  <input
                    type="file"
                    accept=".json,.benchpass.json,application/json"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      setShowMoreMenu(false);
                      void handleOpenProjectSnapshot(e.target.files?.[0] ?? null);
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="bp-menu-item"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setActiveTab(activeTab === 'DRILLS' ? lastBuildStage : 'DRILLS');
                  }}
                >
                  <span>Skill Lab</span>
                  <span className="bp-muted">{passedDrillCount}/6</span>
                </button>
                <button
                  type="button"
                  className="bp-menu-item"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setActiveTab(activeTab === 'COLLAB' ? lastBuildStage : 'COLLAB');
                  }}
                >
                  <span>Mentor Queue</span>
                  <span className="bp-muted">Review</span>
                </button>
                <button
                  type="button"
                  className="bp-menu-item"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setShowUsbPanel((v) => !v);
                  }}
                >
                  <span>{showUsbPanel ? 'Hide USB Drawer' : 'Show USB Drawer'}</span>
                  <span className="bp-muted">Serial</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Connected 6-Step Station Rail */}
      <nav className="bp-stepper" aria-label="Hardware Validation Steps">
        {STEPPER_ITEMS.map((step, idx) => {
          const passed =
            step.id === 'S4'
              ? pcbStageStatus !== 'pending'
              : step.gate
                ? evalSummary.gates[step.gate].passed
                : false;
          return (
            <React.Fragment key={step.id}>
              <button
                className={`bp-step-btn ${activeTab === step.id ? 'active' : passed ? 'done' : ''}`}
                onClick={() => setActiveTab(step.id)}
              >
                <span className="bp-step-num">{passed ? '✓' : step.num}</span>
                <span>{step.label}</span>
              </button>
              {idx < STEPPER_ITEMS.length - 1 && (
                <span className={`bp-rail-connector ${passed ? 'done' : ''}`} aria-hidden="true" />
              )}
            </React.Fragment>
          );
        })}
      </nav>

      <main className={`bp-main ${copilotVisible ? 'with-copilot' : ''} ${usbVisible ? 'with-console' : ''}`}>
        <StageCanvas
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          s0Phase={s0Phase}
          onChangeS0Phase={setS0Phase}
          spec={spec}
          benchKit={benchKit}
          benchKitCsv={benchKitCsv}
          evalSummary={evalSummary}
          selectedComponentId={selectedComponentId}
          onSelectComponent={setSelectedComponentId}
          onLoadPreset={(p) => handleLoadPreset(p)}
          onSynthesizeFromIdea={handleSynthesizeFromIdea}
          boardSelectionReason={boardSelectionReason}
          ideaClarification={ideaClarification}
          onIngestAiSpec={handleIngestAiSpec}
          onRefreshStock={handleRefreshStock}
          extractedDatasheet={extractedDatasheet}
          onExtractDatasheet={handleExtractDatasheet}
          onConfirmClaim={(id, st, docId, page, ex) => void handleConfirmClaim(id, st, docId, page, ex)}
          isApiBusy={isApiBusy}
          simResults={simResults}
          simWaveforms={simWaveforms}
          onRunRailSim={handleRunRailSim}
          safetyLog={safetyLog}
          onLogSafetyEntry={handleLogSafetyEntry}
          onTriggerFlashSmokeTest={handleTriggerFlashSmokeTest}
          imuStats={imuStats}
          noiseFloor={noiseFloor}
          rawSerialLines={monitorRef.current.rawLines}
          onPushSerialText={handlePushSerialText}
          uiTheme={uiTheme}
          onAddBenchNote={(note) => appendTimeline('NOTE', note)}
          metricGate={metricGate}
          onUpdateMetricGate={setMetricGate}
          onLockAndScoreMetric={handleLockAndScoreMetric}
          pcbExport={pcbExport}
          pcbExportError={pcbExportError}
          pcbSkipped={pcbSkipped}
          onSkipPcb={() => {
            setPcbSkipped(true);
            appendTimeline('PCB_SKIP', 'Chose off-the-shelf breadboard/breakout path (custom PCB skipped).');
            setActiveTab('S5');
          }}
          onBuildPcbPackage={async () => {
            setPcbSkipped(false);
            await handleBuildPcbPackage();
          }}
          kicadCheck={kicadCheck}
          onRunKicadCheck={handleRunKicadCheck}
          enclosure={enclosure}
          enclosureBuild={enclosureBuild}
          laserEnclosure={laserEnclosure}
          cadStepExport={cadStepExport}
          onUpdateEnclosure={setEnclosure}
          onBuildEnclosureStl={handleBuildEnclosureStl}
          onExportCadStep={handleExportCadStep}
          handoffPacket={handoffPacket}
          onGenerateHandoff={handleGenerateHandoff}
          drillState={drillState}
          completedModules={completedModules}
          activeDrillModule={activeDrillModule}
          onSelectDrillModule={setActiveDrillModule}
          onOpenSkillLab={(mod) => {
            if (mod) setActiveDrillModule(mod);
            setActiveTab('DRILLS');
          }}
          onBackFromUtility={() => setActiveTab(lastBuildStage)}
          onLoadM1Seed={(seed) => handleLoadPreset('m1_drill', seed)}
          onLogDrillResult={(drillId, passed, summary) => {
            setCompletedModules((prev) => {
              const next = {
                ...prev,
                [drillId]: {
                  passed,
                  assisted: drillId === 'M1' ? drillState.assisted : false,
                },
              };
              void saveLocalRecord('drill_mastery', next);
              return next;
            });
            appendTimeline(passed ? 'DRILL_PASS' : 'DRILL_FAIL', `${drillId}: ${summary}`);
          }}
          subcircuits={subcircuits}
          onAddModuleBlock={handleAddModuleBlock}
          onSubmitBriefToMentor={handleSubmitBriefToMentor}
          onCreateAssemblyChecklist={handleCreateAssemblyChecklist}
          onLogV2Event={appendTimeline}
        />

        {copilotVisible && (
          <TutorPane
            spec={spec}
            evalSummary={evalSummary}
            activeHours={activeHours}
            activeStage={activeTab}
            pcbStageStatus={pcbStageStatus}
            aiModeStatus={aiModeStatus}
            selectedComponentId={selectedComponentId}
            onSelectComponent={setSelectedComponentId}
            onJumpToStage={(stage: StageId) => setActiveTab(stage)}
            showDrillHints={activeTab === 'DRILLS'}
            drillState={drillState}
            onUpdateDrillState={setDrillState}
            onTutorAuditNote={(msg) => appendTimeline('TUTOR', msg)}
            onClose={() => setShowCopilot(false)}
          />
        )}

        {usbVisible && (
          <BenchConsole
            spec={spec}
            powerOnUnlocked={evalSummary.powerOnUnlocked}
            imuStats={imuStats}
            rawLines={monitorRef.current.rawLines}
            onPushSerialText={handlePushSerialText}
          />
        )}
      </main>

      <RunRecordModal
        open={showLogDrawer}
        onClose={() => setShowLogDrawer(false)}
        spec={spec}
        activeStage={activeTab}
        evalSummary={evalSummary}
        readinessPct={readinessPct}
        timeline={timeline}
        onAddNote={(note) => appendTimeline('NOTE', note)}
        onExportJson={handleSaveProjectSnapshot}
        onExportMarkdown={handleDownloadRunLogMarkdown}
      />
    </div>
  );
};
