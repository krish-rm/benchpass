import React, { useEffect, useRef, useState } from 'react';
import {
  BOARD_CATALOG,
  type BenchKitItem,
  type BoardPresetId,
  type McuFamily,
  type ProjectSpecGraph,
} from '@benchpass/schemas';
import type { ProjectEvaluationSummary } from '@benchpass/rule-engine';
import type { SubcircuitOption } from './StageCanvas.js';

export type S0Phase = 'landing' | 'scanning' | 'intake' | 'workbench';

interface S0LandingFlowProps {
  phase: S0Phase;
  onChangePhase: (next: S0Phase) => void;
  spec: ProjectSpecGraph;
  benchKit: BenchKitItem[];
  evalSummary: ProjectEvaluationSummary;
  isApiBusy: boolean;
  boardSelectionReason?: string | null;
  ideaClarification?: string | null;
  subcircuits?: SubcircuitOption[];
  onLoadPreset: (preset: 'soil_monitor' | 'slouch_clip' | 'co2_monitor') => void;
  onSynthesizeFromIdea: (params: {
    ideaText: string;
    preferredMcu?: McuFamily;
    boardPreset?: BoardPresetId;
    needsWifi?: boolean;
    batteryPowered?: boolean;
  }) => Promise<void>;
  onIngestAiSpec: (rawText: string) => Promise<void>;
  onRefreshStock: () => Promise<void>;
  onConfirmClaim: (claimId: string, status: 'verified' | 'contradicted', docId: string, page: number, excerpt: string) => void;
  onAddModuleBlock?: (blockId: string, name: string) => Promise<string | null>;
  onContinueToStep2: () => void;
}

const STARTER_CARDS: Array<{
  preset: 'soil_monitor' | 'slouch_clip' | 'co2_monitor';
  projectId: string;
  title: string;
  subtitle: string;
  badge: string;
  finishedThumb: string;
  breadboardThumb: string;
}> = [
  {
    preset: 'soil_monitor',
    projectId: 'plant-soil-monitor-v1',
    title: '1. Smart Plant Soil Monitor',
    subtitle: 'USB-C • ESP32-S3 + 16-bit Soil ADC + Temp/Humidity',
    badge: 'ADS1115 · BME280',
    finishedThumb: '/thumbs/soil-monitor-finished.jpg',
    breadboardThumb: '/thumbs/soil-monitor.jpg',
  },
  {
    preset: 'slouch_clip',
    projectId: 'seeed-xiao-nrf52840-bench-v1',
    title: '2. Chair / Collar Slouch & Tilt Clip',
    subtitle: 'Battery • Seeed XIAO nRF52840 + 6-Axis IMU + Haptic',
    badge: 'IMU 100 HZ · LIPO 1S',
    finishedThumb: '/thumbs/slouch-clip-finished.jpg',
    breadboardThumb: '/thumbs/slouch-clip.jpg',
  },
  {
    preset: 'co2_monitor',
    projectId: 'desk-co2-monitor-v1',
    title: '3. Desk CO₂ & Air Monitor',
    subtitle: 'USB-C • ESP32-S3 + SCD41 CO₂ + OLED Display',
    badge: 'SCD41 · OLED 0x3C',
    finishedThumb: '/thumbs/co2-monitor-finished.jpg',
    breadboardThumb: '/thumbs/co2-monitor.jpg',
  },
];

/**
 * Option A Step 1 (S0) onboarding flow:
 * Landing Gallery -> Animated Spec Scan -> Pre-Bench G0 Gap Intake -> Workbench.
 */
export const S0LandingFlow: React.FC<S0LandingFlowProps> = ({
  phase,
  onChangePhase,
  spec,
  benchKit,
  evalSummary,
  isApiBusy,
  boardSelectionReason,
  ideaClarification,
  subcircuits = [],
  onLoadPreset,
  onSynthesizeFromIdea,
  onIngestAiSpec,
  onRefreshStock,
  onConfirmClaim,
  onAddModuleBlock,
  onContinueToStep2,
}) => {
  const [startMode, setStartMode] = useState<'idea' | 'paste'>('idea');
  const [ideaText, setIdeaText] = useState('');
  const [aiSpecText, setAiSpecText] = useState('');
  const [boardPreset, setBoardPreset] = useState<BoardPresetId | 'auto'>('auto');
  const [needsWifi, setNeedsWifi] = useState(false);
  const [ideaBattery, setIdeaBattery] = useState(false);
  const [showBoardPicker, setShowBoardPicker] = useState(false);
  const [dropHover, setDropHover] = useState(false);
  const [showExtraModules, setShowExtraModules] = useState(false);
  const [moduleFeedback, setModuleFeedback] = useState<string | null>(null);
  const byoRef = useRef<HTMLDivElement | null>(null);
  const ideaInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (phase === 'scanning' && !isApiBusy) {
      const timer = setTimeout(() => onChangePhase('intake'), 450);
      return () => clearTimeout(timer);
    }
  }, [phase, isApiBusy, onChangePhase]);

  const handleIdeaSubmit = async () => {
    if (!ideaText.trim()) return;
    onChangePhase('scanning');
    await onSynthesizeFromIdea({
      ideaText,
      boardPreset: boardPreset === 'auto' ? undefined : boardPreset,
      needsWifi,
      batteryPowered: ideaBattery,
    });
    onChangePhase('intake');
  };

  const handleNotesSubmit = async (raw: string) => {
    if (!raw.trim()) return;
    onChangePhase('scanning');
    await onIngestAiSpec(raw);
    setAiSpecText('');
    onChangePhase('intake');
  };

  const handleDroppedOrPickedFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text().catch(() => '');
    if (!text.trim()) return;
    setStartMode('paste');
    setAiSpecText(text);
    await handleNotesSubmit(text);
  };

  const handleStarterClick = (preset: 'soil_monitor' | 'slouch_clip' | 'co2_monitor') => {
    onLoadPreset(preset);
    onChangePhase('intake');
  };

  if (phase === 'scanning') {
    return (
      <div className="bp-card bp-scan-shell">
        <div style={{ textAlign: 'center', marginBottom: 14 }}>
          <span className="bp-brand-mark" style={{ cursor: 'default' }}>BenchPass</span>
        </div>
        <div className="bp-scan-grid">
          <div className="bp-scan-card left">
            <div className="bp-muted" style={{ fontWeight: 700, marginBottom: 8 }}>
              Raw Idea / Untrusted Notes
            </div>
            <div className="bp-scan-line" style={{ width: '82%' }} />
            <div className="bp-scan-line" style={{ width: '96%' }} />
            <div className="bp-scan-line" style={{ width: '74%' }} />
            <div className="bp-scan-line" style={{ width: '88%' }} />
            <div className="bp-scan-sweep" aria-hidden="true" />
          </div>
          <div className="bp-scan-arrow" aria-hidden="true">→</div>
          <div className="bp-scan-card right">
            <div style={{ fontWeight: 700, color: 'var(--bp-accent)', marginBottom: 8, fontSize: 12.5 }}>
              Rule-Checked Spec Graph
            </div>
            <div className="bp-scan-check">✓ Voltage &amp; bus rules audited</div>
            <div className="bp-scan-check">✓ Scope limits checked (&lt; 3 A)</div>
            <div className="bp-scan-check">✓ Flagging open G0 questions…</div>
          </div>
        </div>
        <p className="bp-muted" style={{ textAlign: 'center', marginTop: 14, marginBottom: 0 }}>
          Reading your hardware idea and checking parts against safety rules…
        </p>
      </div>
    );
  }

  if (phase === 'intake') {
    const unverifiedStockCount = spec.components.filter((c) => !c.distributor?.stock).length;
    const unverifiedClaims = spec.claims.filter((c) => c.verification.status !== 'verified');
    const totalQuestions =
      (unverifiedStockCount > 0 ? 1 : 0) + unverifiedClaims.length + (evalSummary.gates.G0.blockers.length > 0 ? 1 : 0);

    return (
      <div className="bp-intake-shell">
        <div className="bp-card" style={{ marginBottom: 12 }}>
          <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <span className="bp-muted" style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--bp-accent)' }}>
                Before You Wire (Stage 0 Gap Check)
              </span>
              <h2 style={{ margin: '2px 0 4px 0', fontSize: 18 }}>{spec.concept.summary}</h2>
            </div>
            <div className="bp-row" style={{ gap: 8 }}>
              <button type="button" className="bp-btn" onClick={() => onChangePhase('landing')}>
                ← Back to Examples
              </button>
              <span className={`bp-pill ${evalSummary.gates.G0.passed ? 'ok' : 'warn'}`}>
                {evalSummary.gates.G0.passed ? 'G0 Ready ✓' : `${evalSummary.gates.G0.blockers.length} G0 Check(s) Open`}
              </span>
            </div>
          </div>

          {boardSelectionReason && (
            <div className="bp-alert ok" style={{ marginTop: 8 }}>
              {boardSelectionReason}
            </div>
          )}

          {ideaClarification && (
            <div className="bp-alert warn" style={{ marginTop: 8 }}>
              <strong>Describe your project idea clearly:</strong> {ideaClarification}
            </div>
          )}
        </div>

        <div className="bp-card" style={{ marginBottom: 12 }}>
          <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 8 }}>
            <div>
              <h3 style={{ margin: 0 }}>Open Questions ({totalQuestions} item(s) to review)</h3>
              <p className="bp-muted" style={{ margin: '2px 0 0 0' }}>
                Resolve stock or datasheet checks right here, or jump straight into your Bench Shopping List.
              </p>
            </div>
            {subcircuits.length > 0 && (
              <button
                type="button"
                className={`bp-btn ${showExtraModules ? 'primary' : ''}`}
                onClick={() => setShowExtraModules((v) => !v)}
              >
                {showExtraModules ? 'Hide Extra Modules' : `+ Add Sensor / Power Module (${subcircuits.length})`}
              </button>
            )}
          </div>

          {showExtraModules && subcircuits.length > 0 && (
            <div className="bp-subbox" style={{ marginBottom: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 8 }}>
                {subcircuits.map((blk) => (
                  <div key={blk.id} className="bp-card" style={{ padding: 10, marginBottom: 0 }}>
                    <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                      <strong style={{ fontSize: 12 }}>{blk.name}</strong>
                      <span className="bp-pill">{blk.category}</span>
                    </div>
                    <p className="bp-muted" style={{ fontSize: 11.5, margin: '4px 0 6px' }}>{blk.summary}</p>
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
                ))}
              </div>
              {moduleFeedback && <div className="bp-alert ok" style={{ marginTop: 8 }}>{moduleFeedback}</div>}
            </div>
          )}

          <div className="bp-intake-grid">
            {/* Q1: Live Stock Check */}
            <div className="bp-subbox" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
              <div>
                <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                  <strong>1. Verify distributor stock &amp; MPNs</strong>
                  <span className={`bp-pill ${unverifiedStockCount === 0 ? 'ok' : 'warn'}`}>
                    {unverifiedStockCount === 0 ? 'Stocked ✓' : `${unverifiedStockCount} Unchecked`}
                  </span>
                </div>
                <p className="bp-muted" style={{ margin: '4px 0 0 0' }}>
                  Confirms real LCSC/JLCPCB availability before you order breadboard breakouts.
                </p>
              </div>
              <button type="button" className="bp-btn primary" disabled={isApiBusy} onClick={() => void onRefreshStock()}>
                {isApiBusy ? 'Checking...' : 'Check Live Stock'}
              </button>
            </div>

            {/* Q2: Unverified Datasheet Claims */}
            <div className="bp-subbox" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
              <div>
                <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                  <strong>2. Confirm sensor voltages &amp; addresses</strong>
                  <span className={`bp-pill ${unverifiedClaims.length === 0 ? 'ok' : 'warn'}`}>
                    {unverifiedClaims.length === 0 ? 'All Verified ✓' : `${unverifiedClaims.length} Pending`}
                  </span>
                </div>
                {unverifiedClaims.length === 0 ? (
                  <p className="bp-muted" style={{ margin: '4px 0 0 0' }}>
                    All component operating ranges and I2C addresses match linked datasheets.
                  </p>
                ) : (
                  <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
                    {unverifiedClaims.slice(0, 3).map((cl) => (
                      <div key={cl.id} className="bp-row" style={{ justifyContent: 'space-between', gap: 6, fontSize: 12 }}>
                        <span>{cl.text}</span>
                        <button
                          type="button"
                          className="bp-btn"
                          style={{ padding: '4px 8px', fontSize: 11.5 }}
                          onClick={() => onConfirmClaim(cl.id, 'verified', 'DS-USER-CHECK', 1, 'Confirmed in pre-bench intake')}
                        >
                          Confirm ✓
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {evalSummary.gates.G0.blockers.length > 0 && (
            <div className="bp-diag">
              <strong>Remaining G0 Blockers ({evalSummary.gates.G0.blockers.length}):</strong>
              <ul style={{ margin: '4px 0 0 0', paddingLeft: 18, fontSize: 12.5 }}>
                {evalSummary.gates.G0.blockers.map((b, idx) => (
                  <li key={`${b.code}-${idx}`}>{b.message}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="bp-card" style={{ marginBottom: 0 }}>
          <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Materials &amp; Parts Preview ({spec.components.length} modules · {benchKit.length} kit items)</h3>
            <span className="bp-muted">{spec.rails.map((r) => `${r.id} ${r.nominalV}V`).join(' · ')}</span>
          </div>
          <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
            {spec.components.map((c) => (
              <div
                key={c.id}
                className="bp-row"
                style={{ justifyContent: 'space-between', padding: '6px 10px', borderRadius: 6, background: 'var(--bp-surface-2)', border: '1px solid var(--bp-border)' }}
              >
                <span>
                  <strong>{c.mpn}</strong> <span className="bp-muted">({c.id} · {c.role})</span>
                </span>
                <span className={`bp-pill ${c.status === 'verified' ? 'ok' : 'warn'}`}>
                  {c.operatingV ? `${c.operatingV.min}–${c.operatingV.max} V` : c.status}
                </span>
              </div>
            ))}
          </div>
          <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="bp-btn primary" onClick={() => onChangePhase('workbench')}>
              Open Bench Kit &amp; Shopping List →
            </button>
            <button type="button" className="bp-btn" onClick={onContinueToStep2}>
              Skip to Step 2: Check Power Safety →
            </button>
          </div>
        </div>
      </div>
    );
  }

  // phase === 'landing'
  return (
    <div className="bp-landing-shell">
      {/* Hero Banner: Left Pitch + Right Studio Bench Image */}
      <div className="bp-card bp-landing-hero">
        <div className="bp-landing-copy">
          <div className="bp-row" style={{ gap: 8, marginBottom: 6 }}>
            <span className="bp-pill ok">Free &amp; Browser-First</span>
            <span className="bp-pill">S0–S5 Safety Gated</span>
          </div>
          <h2 style={{ margin: '0 0 8px 0', fontSize: 24, lineHeight: 1.2 }}>
            Describe a hardware idea or paste AI notes → a safety-gated, USB-verified breadboard walkthrough.
          </h2>
          <p className="bp-muted" style={{ fontSize: 14, margin: '0 0 14px 0' }}>
            Turn rough prose into an orderable breakout shopping list, multimeter safety checks, live USB proof, optional 2-layer PCB files, and a 1-page Fab Lab brief.
          </p>
          <div className="bp-row" style={{ flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="bp-btn primary"
              onClick={() => handleStarterClick('soil_monitor')}
            >
              Run a live example →
            </button>
            <button
              type="button"
              className="bp-btn"
              onClick={() => {
                byoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                ideaInputRef.current?.focus();
              }}
            >
              Bring your own ↓
            </button>
            <button
              type="button"
              className="bp-btn"
              onClick={() => onChangePhase('workbench')}
              title="Jump straight to the active project parts and shopping list"
            >
              Resume Workspace ({spec.components.length} parts)
            </button>
          </div>
        </div>

        <div className="bp-hero-media">
          <img
            src="/thumbs/bench-hero.jpg"
            alt="ESP32-S3 breadboard prototype next to a 3.30V digital multimeter on a warm studio bench"
          />
          <div className="bp-hero-media-cap">
            <span>Desk-first proof before custom PCBs</span>
            <code>G2 Multimeter · 3.30 V</code>
          </div>
        </div>
      </div>

      {/* Bring Your Own Section */}
      <div ref={byoRef} className="bp-card">
        <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 10 }}>
          <div>
            <h3 style={{ margin: 0 }}>Bring your own idea or AI notes</h3>
            <p className="bp-muted" style={{ margin: '2px 0 0 0' }}>
              Drop a spec file or describe what you want to build—untrusted notes are sanitized automatically.
            </p>
          </div>
          <div className="bp-row" role="tablist" aria-label="Project starting method" style={{ gap: 6 }}>
            <button
              type="button"
              role="tab"
              aria-selected={startMode === 'idea'}
              className={`bp-btn ${startMode === 'idea' ? 'primary' : ''}`}
              onClick={() => setStartMode('idea')}
            >
              Describe Idea or Example
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={startMode === 'paste'}
              className={`bp-btn ${startMode === 'paste' ? 'primary' : ''}`}
              onClick={() => setStartMode('paste')}
            >
              Paste AI / ChatGPT Notes
            </button>
          </div>
        </div>

        <div className="bp-byo-grid">
          <label
            className={`bp-dropzone ${dropHover ? 'hover' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDropHover(true);
            }}
            onDragLeave={() => setDropHover(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDropHover(false);
              void handleDroppedOrPickedFile(e.dataTransfer.files?.[0] ?? null);
            }}
          >
            <span className="bp-drop-icon" aria-hidden="true">↓</span>
            <strong>Drop a .txt / .md spec file</strong>
            <span className="bp-muted">or click to choose ChatGPT/Claude notes</span>
            <input
              type="file"
              accept=".txt,.md,.markdown,text/plain,text/markdown"
              style={{ display: 'none' }}
              onChange={(e) => void handleDroppedOrPickedFile(e.target.files?.[0] ?? null)}
            />
          </label>

          {startMode === 'idea' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <textarea
                ref={ideaInputRef}
                className="bp-textarea"
                rows={3}
                placeholder="e.g. Indoor CO2 air-quality monitor with OLED display on battery, or wearable vibration alert..."
                value={ideaText}
                onChange={(e) => setIdeaText(e.target.value)}
              />
              <div className="bp-row" style={{ flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
                <div className="bp-row" style={{ flexWrap: 'wrap', gap: 10 }}>
                  <label style={{ fontSize: 12.5 }}>
                    <input type="checkbox" checked={ideaBattery} onChange={(e) => setIdeaBattery(e.target.checked)} /> Battery
                  </label>
                  <label style={{ fontSize: 12.5 }}>
                    <input type="checkbox" checked={needsWifi} onChange={(e) => setNeedsWifi(e.target.checked)} /> Wi-Fi
                  </label>
                  <button
                    type="button"
                    className="bp-btn"
                    onClick={() => setShowBoardPicker((v) => !v)}
                  >
                    {boardPreset === 'auto'
                      ? 'Board: Auto-pick (Smart) ▾'
                      : `Board: ${BOARD_CATALOG.find((b) => b.id === boardPreset)?.displayName.split('(')[0].trim() ?? boardPreset} ▾`}
                  </button>
                </div>
                <button
                  type="button"
                  className="bp-btn primary"
                  disabled={isApiBusy || !ideaText.trim()}
                  onClick={() => void handleIdeaSubmit()}
                >
                  {isApiBusy ? 'Building Plan...' : 'Build My Shopping List'}
                </button>
              </div>

              {showBoardPicker && (
                <div className="bp-subbox">
                  <select
                    id="s0-board-select"
                    className="bp-input"
                    style={{ width: '100%', maxWidth: 320 }}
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
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <textarea
                className="bp-textarea"
                rows={4}
                placeholder="Paste ChatGPT/Claude BOM, sensors, voltages, or pinout notes here..."
                value={aiSpecText}
                onChange={(e) => setAiSpecText(e.target.value)}
              />
              <button
                type="button"
                className="bp-btn primary"
                disabled={isApiBusy || !aiSpecText.trim()}
                onClick={() => void handleNotesSubmit(aiSpecText)}
              >
                {isApiBusy ? 'Auditing Notes...' : 'Audit Notes & Build Kit'}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Visual Starter Project Gallery */}
      <div className="bp-card" style={{ marginBottom: 0 }}>
        <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 10 }}>
          <div>
            <h3 style={{ margin: 0 }}>Or run a starter hardware project</h3>
            <p className="bp-muted" style={{ margin: '2px 0 0 0' }}>
              Expected finished builds—hover any card to inspect its breadboard prototype.
            </p>
          </div>
          <span className="bp-pill">3 Verified Kits</span>
        </div>

        <div className="bp-gallery-grid">
          {STARTER_CARDS.map((card) => {
            const isSelected = spec.projectId === card.projectId;
            return (
              <button
                key={card.preset}
                type="button"
                className={`bp-gallery-card ${isSelected ? 'active' : ''}`}
                aria-pressed={isSelected}
                onClick={() => handleStarterClick(card.preset)}
              >
                <div className="bp-thumb-wrap">
                  <img
                    className="bp-thumb-finished"
                    src={card.finishedThumb}
                    alt={`${card.title} finished product`}
                    loading="lazy"
                  />
                  <img
                    className="bp-thumb-breadboard"
                    src={card.breadboardThumb}
                    alt={`${card.title} breadboard prototype`}
                    loading="lazy"
                  />
                  <span className="bp-thumb-mode bp-thumb-mode-rest">Finished Build</span>
                  <span className="bp-thumb-mode bp-thumb-mode-hover">Breadboard Prototype</span>
                  <span className="bp-thumb-run">Run →</span>
                </div>
                <div className="bp-gallery-body">
                  <strong>{card.title}</strong>
                  <span className="bp-muted">{card.subtitle}</span>
                  <span className="bp-gallery-tag">{card.badge}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
