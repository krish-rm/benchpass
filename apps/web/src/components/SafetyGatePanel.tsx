import React, { useMemo, useState } from 'react';
import {
  BOARD_PROFILES,
  inferMcuFamily,
  type ProjectSpecGraph,
  type SafetyEntry,
  type SafetyGateLog,
} from '@benchpass/schemas';
import {
  DIAGNOSTIC_TREES,
  FIXED_LIPO_SAFETY_RULES,
  canUnlockPowerOn,
  evaluateSafetyEntryPlausibility,
} from '@benchpass/rule-engine';
import { CircuitJsonExplorer } from './CircuitJsonExplorer.js';

interface SafetyGatePanelProps {
  spec: ProjectSpecGraph;
  circuitJson?: unknown[];
  safetyLog: SafetyGateLog;
  selectedComponentId: string | null;
  onSelectComponent: (id: string) => void;
  onLogEntry: (entry: SafetyEntry) => void;
  onTriggerFlashSmokeTest: (firmwareBytes?: Uint8Array) => Promise<void>;
  onAddBenchNote?: (note: string) => void;
}

type G2StepKey =
  | 'G2-01-visual-inspection'
  | 'G2-02-supply-gnd-continuity'
  | 'G2-03-supply-polarity'
  | 'G2-04-i2c-3v3-continuity'
  | 'G2-05-current-limit-psu'
  | 'G2-06-lipo-safety-attestation'
  | 'G2-07-post-power-rail-voltage';

export const SafetyGatePanel: React.FC<SafetyGatePanelProps> = ({
  spec,
  circuitJson,
  safetyLog,
  selectedComponentId,
  onSelectComponent,
  onLogEntry,
  onTriggerFlashSmokeTest,
  onAddBenchNote,
}) => {
  const [photoRef, setPhotoRef] = useState('');
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [visualAttested, setVisualAttested] = useState(false);
  const [vbatOhms, setVbatOhms] = useState('');
  const [polarityV, setPolarityV] = useState('');
  const [i2cOhms, setI2cOhms] = useState('');
  const [psuCurrentA, setPsuCurrentA] = useState('');
  const [psuAttested, setPsuAttested] = useState(false);
  const [lipoProtected, setLipoProtected] = useState(false);
  const [lipoBag, setLipoBag] = useState(false);
  const [lipoAttended, setLipoAttended] = useState(false);
  const [postPowerV, setPostPowerV] = useState('');
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [showNoteInput, setShowNoteInput] = useState(false);
  const [noteText, setNoteText] = useState('');

  const mcuFamily = inferMcuFamily(spec);
  const boardProfile = BOARD_PROFILES[mcuFamily];
  const primaryRail = spec.rails[0];
  const expectedNominalV = primaryRail?.nominalV ?? 3.3;
  const tolerancePct = primaryRail?.tolerancePct ?? 5;
  const minRailV = (expectedNominalV * (1 - tolerancePct / 100)).toFixed(2);
  const maxRailV = (expectedNominalV * (1 + tolerancePct / 100)).toFixed(2);

  const hasLiPo = spec.components.some(
    (c) => c.status !== 'removed' && (c.role === 'lipo_battery' || c.role === 'charger'),
  );
  const powerOnUnlocked = canUnlockPowerOn(safetyLog, hasLiPo);

  const latestMap = new Map(safetyLog.entries.map((e) => [e.checkId, e]));
  const rejectedEntries = [...latestMap.values()].filter((e) => e.plausibility === 'rejected');
  const activeTreeId = rejectedEntries.find(
    (e) => e.diagnosticHint && e.diagnosticHint in DIAGNOSTIC_TREES,
  )?.diagnosticHint;
  const activeTree = activeTreeId ? DIAGNOSTIC_TREES[activeTreeId] : null;

  const steps = useMemo(() => {
    const base: Array<{ id: G2StepKey; shortLabel: string; probeCaption: string; dmmMode: string }> = [
      {
        id: 'G2-01-visual-inspection',
        shortLabel: '1. Photo',
        probeCaption: 'Inspect bare leads & solder clearances before probing',
        dmmMode: 'Visual Check',
      },
      {
        id: 'G2-02-supply-gnd-continuity',
        shortLabel: '2. Short Ω',
        probeCaption: `Black probe → GND · Red probe → ${primaryRail?.id ?? '3V3'} (Power OFF)`,
        dmmMode: 'Mode: Ω Continuity',
      },
      {
        id: 'G2-03-supply-polarity',
        shortLabel: '3. Polarity V',
        probeCaption: 'Black probe → - Supply · Red probe → + Supply',
        dmmMode: 'Mode: DC Volts (V)',
      },
      {
        id: 'G2-04-i2c-3v3-continuity',
        shortLabel: '4. Data Ω',
        probeCaption: `Black probe → ${primaryRail?.id ?? '3V3'} · Red probe → ${boardProfile.defaultI2cPins.sda}/${boardProfile.defaultI2cPins.scl}`,
        dmmMode: 'Mode: Ω Pull-Up',
      },
      {
        id: 'G2-05-current-limit-psu',
        shortLabel: '5. Limit A',
        probeCaption: 'Cap USB hub or bench PSU at ≤ 0.15 A before first power',
        dmmMode: 'Limit ≤ 0.15 A',
      },
    ];
    if (hasLiPo) {
      base.push({
        id: 'G2-06-lipo-safety-attestation',
        shortLabel: '6. LiPo',
        probeCaption: 'Confirm protected PCM battery, JST polarity, and fireproof bag',
        dmmMode: 'LiPo PCM Check',
      });
    }
    base.push({
      id: 'G2-07-post-power-rail-voltage',
      shortLabel: `${hasLiPo ? '7' : '6'}. Power On`,
      probeCaption: `USB connected · Probe GND and ${primaryRail?.id ?? '3V3'} (${minRailV}–${maxRailV} V)`,
      dmmMode: `Expect ${expectedNominalV} V`,
    });
    return base;
  }, [hasLiPo, primaryRail?.id, boardProfile.defaultI2cPins.sda, boardProfile.defaultI2cPins.scl, minRailV, maxRailV, expectedNominalV]);

  const safeIdx = Math.min(activeStepIdx, steps.length - 1);
  const currentStep = steps[safeIdx];
  const nextStep = safeIdx < steps.length - 1 ? steps[safeIdx + 1] : null;

  const submitCheck = (raw: Omit<SafetyEntry, 'plausibility' | 'diagnosticHint' | 'timestamp' | 'userId'>) => {
    const now = new Date().toISOString();
    const res = evaluateSafetyEntryPlausibility(
      { ...raw, timestamp: now, userId: 'founder-local' },
      { expectedNominalV, tolerancePct },
    );
    onLogEntry({
      ...raw,
      ...res,
      timestamp: now,
      userId: 'founder-local',
    });
    if (res.plausibility === 'ok' && safeIdx < steps.length - 1) {
      setActiveStepIdx(safeIdx + 1);
    }
  };

  const handlePhotoFileChange = (file: File | null) => {
    if (!file) return;
    setPhotoRef(`photo://${file.name}`);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setPhotoPreviewUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const activeComponents = spec.components.filter((c) => c.status !== 'removed');
  const mcuComp = activeComponents.find((c) => c.role === 'mcu') ?? activeComponents[0];
  const peripherals = activeComponents.filter((c) => c.id !== mcuComp?.id);

  const i2cAddrsByComp = new Map<string, string>();
  for (const bus of spec.buses) {
    for (const m of bus.members) {
      if (m.address) i2cAddrsByComp.set(m.componentId, m.address);
    }
  }

  const currentReadingDisplay = (() => {
    const entry = latestMap.get(currentStep.id);
    if (entry?.measured) return `${entry.measured.value} ${entry.measured.unit}`;
    if (entry?.plausibility === 'ok') return 'VERIFIED ✓';
    if (entry?.plausibility === 'rejected') return 'FAULT !';
    return 'READY';
  })();

  const currentReadingColor =
    latestMap.get(currentStep.id)?.plausibility === 'rejected'
      ? 'var(--bp-bad)'
      : latestMap.get(currentStep.id)?.plausibility === 'ok'
        ? 'var(--bp-ok)'
        : 'var(--bp-accent)';

  return (
    <div className="bp-station-grid">
      {/* LEFT PANE: Focused 1-Check-at-a-Time Sub-Stepper */}
      <div className="bp-station-col">
        <div className="bp-card" style={{ marginBottom: 0 }}>
          <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>3-Minute Pre-Power Safety Gate</h3>
            <span className={`bp-pill ${powerOnUnlocked ? 'ok' : 'bad'}`}>
              {powerOnUnlocked ? 'SAFE TO POWER ON ✓' : 'POWER LOCKED UNTIL CHECKS PASS'}
            </span>
          </div>

          {/* Clickable Sub-Stepper Pills */}
          <div className="bp-substepper" role="tablist" aria-label="Safety gate checks">
            {steps.map((st, idx) => {
              const entry = latestMap.get(st.id);
              const cls =
                idx === safeIdx
                  ? 'active'
                  : entry?.plausibility === 'ok'
                    ? 'ok'
                    : entry?.plausibility === 'rejected'
                      ? 'bad'
                      : '';
              return (
                <button
                  key={st.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === safeIdx}
                  className={`bp-substep-pill ${cls}`}
                  onClick={() => setActiveStepIdx(idx)}
                >
                  <span>{entry?.plausibility === 'ok' ? '✓' : ''}</span>
                  <span>{st.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Active Check Card */}
          {currentStep.id === 'G2-01-visual-inspection' && (
            <div className="bp-subbox" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                <strong>1. Snap a quick bench photo &amp; check for loose wires</strong>
                <span className={`bp-pill ${latestMap.get('G2-01-visual-inspection')?.plausibility === 'ok' ? 'ok' : 'warn'}`}>
                  {latestMap.get('G2-01-visual-inspection')?.plausibility === 'ok' ? 'Done ✓' : 'Needed'}
                </span>
              </div>
              <div className="bp-row" style={{ flexWrap: 'wrap' }}>
                <label className="bp-btn" style={{ display: 'inline-block' }}>
                  Choose Photo
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={(e) => handlePhotoFileChange(e.target.files?.[0] ?? null)}
                  />
                </label>
                <input
                  className="bp-input"
                  style={{ flex: '1 1 140px', minWidth: 0 }}
                  placeholder="Selected photo name (or camera note)..."
                  value={photoRef}
                  onChange={(e) => setPhotoRef(e.target.value)}
                />
              </div>
              {photoPreviewUrl && (
                <img
                  src={photoPreviewUrl}
                  alt="Uploaded breadboard wiring preview"
                  style={{ width: '100%', maxHeight: 150, objectFit: 'cover', borderRadius: 6, border: '1px solid var(--bp-border)' }}
                />
              )}
              <label className="bp-row" style={{ fontSize: 12.5 }}>
                <input type="checkbox" checked={visualAttested} onChange={(e) => setVisualAttested(e.target.checked)} />
                No touching bare wires / solder bridges
              </label>
              <button
                className="bp-btn primary"
                onClick={() =>
                  submitCheck({
                    checkId: 'G2-01-visual-inspection',
                    kind: 'photo',
                    expected: 'Photo + attestation',
                    photoRef: photoRef.trim() || undefined,
                    attestationText: visualAttested ? 'No solder bridges or misplaced polarized parts' : undefined,
                  })
                }
              >
                Save Check 1
              </button>
            </div>
          )}

          {currentStep.id === 'G2-02-supply-gnd-continuity' && (
            <div className="bp-subbox" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                <strong>2. Check for a power short circuit (Power UNPLUGGED)</strong>
                <span className={`bp-pill ${latestMap.get('G2-02-supply-gnd-continuity')?.plausibility === 'ok' ? 'ok' : latestMap.get('G2-02-supply-gnd-continuity')?.plausibility === 'rejected' ? 'bad' : 'warn'}`}>
                  {latestMap.get('G2-02-supply-gnd-continuity')?.plausibility === 'ok' ? 'No Short ✓' : latestMap.get('G2-02-supply-gnd-continuity')?.plausibility ?? 'Needed'}
                </span>
              </div>
              <div className="bp-hint" style={{ margin: 0 }}>
                Set multimeter to <strong>Ω (Ohms)</strong>. Touch Black to GND and Red to + Supply. Enter the number you see (e.g. <code>15000</code>). Near <code>0</code> means a short!
              </div>
              <div className="bp-row">
                <input
                  className="bp-input"
                  type="number"
                  placeholder="Enter multimeter Ω reading (e.g. 15000)"
                  value={vbatOhms}
                  onChange={(e) => setVbatOhms(e.target.value)}
                />
                <button
                  className="bp-btn primary"
                  onClick={() =>
                    submitCheck({
                      checkId: 'G2-02-supply-gnd-continuity',
                      kind: 'measurement',
                      expected: '> 1000 ohm (OL)',
                      measured: vbatOhms ? { value: Number(vbatOhms), unit: 'ohm', instrument: 'DMM' } : undefined,
                    })
                  }
                >
                  Check Short
                </button>
              </div>
            </div>
          )}

          {currentStep.id === 'G2-03-supply-polarity' && (
            <div className="bp-subbox" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                <strong>3. Check battery / power +/- direction</strong>
                <span className={`bp-pill ${latestMap.get('G2-03-supply-polarity')?.plausibility === 'ok' ? 'ok' : latestMap.get('G2-03-supply-polarity')?.plausibility === 'rejected' ? 'bad' : 'warn'}`}>
                  {latestMap.get('G2-03-supply-polarity')?.plausibility === 'ok' ? 'Correct + ✓' : latestMap.get('G2-03-supply-polarity')?.plausibility ?? 'Needed'}
                </span>
              </div>
              <div className="bp-hint" style={{ margin: 0 }}>
                Set multimeter to <strong>DC Volts (V)</strong>. Measure your battery or power plug before connecting it to the board (must be positive, e.g. <code>+3.85</code>).
              </div>
              <div className="bp-row">
                <input
                  className="bp-input"
                  type="number"
                  placeholder="Enter measured Volts (e.g. 3.85)"
                  value={polarityV}
                  onChange={(e) => setPolarityV(e.target.value)}
                />
                <button
                  className="bp-btn primary"
                  onClick={() =>
                    submitCheck({
                      checkId: 'G2-03-supply-polarity',
                      kind: 'measurement',
                      expected: 'Positive nominal supply voltage',
                      measured: polarityV ? { value: Number(polarityV), unit: 'V', instrument: 'DMM' } : undefined,
                    })
                  }
                >
                  Check Polarity
                </button>
              </div>
            </div>
          )}

          {currentStep.id === 'G2-04-i2c-3v3-continuity' && (
            <div className="bp-subbox" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                <strong>4. Check sensor data wires (SDA/SCL) aren&apos;t shorted</strong>
                <span className={`bp-pill ${latestMap.get('G2-04-i2c-3v3-continuity')?.plausibility === 'ok' ? 'ok' : latestMap.get('G2-04-i2c-3v3-continuity')?.plausibility === 'rejected' ? 'bad' : 'warn'}`}>
                  {latestMap.get('G2-04-i2c-3v3-continuity')?.plausibility === 'ok' ? 'Clear ✓' : latestMap.get('G2-04-i2c-3v3-continuity')?.plausibility ?? 'Needed'}
                </span>
              </div>
              <div className="bp-hint" style={{ margin: 0 }}>
                With power UNPLUGGED, measure Ω between <code>{primaryRail?.id ?? '3V3'}</code> and <code>SDA</code>/<code>SCL</code>. Typical pull-up reading is <code>4700</code> Ω (anything &gt; 100 Ω is safe).
              </div>
              <div className="bp-row">
                <input
                  className="bp-input"
                  type="number"
                  placeholder="Enter Ω reading (e.g. 4700)"
                  value={i2cOhms}
                  onChange={(e) => setI2cOhms(e.target.value)}
                />
                <button
                  className="bp-btn primary"
                  onClick={() =>
                    submitCheck({
                      checkId: 'G2-04-i2c-3v3-continuity',
                      kind: 'measurement',
                      expected: '> 100 ohm (pull-up ~4.7k)',
                      measured: i2cOhms ? { value: Number(i2cOhms), unit: 'ohm', instrument: 'DMM' } : undefined,
                    })
                  }
                >
                  Check Data Wires
                </button>
              </div>
            </div>
          )}

          {currentStep.id === 'G2-05-current-limit-psu' && (
            <div className="bp-subbox" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                <strong>5. Set a safe power current limit (&le; 0.15 A)</strong>
                <span className={`bp-pill ${latestMap.get('G2-05-current-limit-psu')?.plausibility === 'ok' ? 'ok' : latestMap.get('G2-05-current-limit-psu')?.plausibility === 'rejected' ? 'bad' : 'warn'}`}>
                  {latestMap.get('G2-05-current-limit-psu')?.plausibility === 'ok' ? 'Safe Limit ✓' : latestMap.get('G2-05-current-limit-psu')?.plausibility ?? 'Needed'}
                </span>
              </div>
              <div className="bp-hint" style={{ margin: 0 }}>
                Use a current-limited bench power supply set to <code>0.10</code> A (100 mA) or a protected USB port before turning on a fresh circuit.
              </div>
              <input
                className="bp-input"
                type="number"
                step="0.01"
                placeholder="Amps limit (e.g. 0.10)"
                value={psuCurrentA}
                onChange={(e) => setPsuCurrentA(e.target.value)}
              />
              <label className="bp-row" style={{ fontSize: 12.5 }}>
                <input type="checkbox" checked={psuAttested} onChange={(e) => setPsuAttested(e.target.checked)} />
                Current limit confirmed
              </label>
              <button
                className="bp-btn primary"
                onClick={() =>
                  submitCheck({
                    checkId: 'G2-05-current-limit-psu',
                    kind: 'measurement',
                    expected: '<= 0.15 A',
                    measured: psuCurrentA ? { value: Number(psuCurrentA), unit: 'A', instrument: 'Bench PSU' } : undefined,
                    attestationText: psuAttested ? 'Bench PSU current limit confirmed' : undefined,
                  })
                }
              >
                Save Limit
              </button>
            </div>
          )}

          {currentStep.id === 'G2-06-lipo-safety-attestation' && hasLiPo && (
            <div className="bp-subbox" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                <strong>6. Battery (LiPo) Fire-Safety Rules</strong>
                <span className={`bp-pill ${latestMap.get('G2-06-lipo-safety-attestation')?.plausibility === 'ok' ? 'ok' : 'warn'}`}>
                  {latestMap.get('G2-06-lipo-safety-attestation')?.plausibility === 'ok' ? 'Confirmed ✓' : 'Needed'}
                </span>
              </div>
              <ul className="bp-muted" style={{ margin: 0, paddingLeft: 18 }}>
                {FIXED_LIPO_SAFETY_RULES.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
              <label className="bp-row" style={{ fontSize: 12.5 }}>
                <input type="checkbox" checked={lipoProtected} onChange={(e) => setLipoProtected(e.target.checked)} /> Protected battery
              </label>
              <label className="bp-row" style={{ fontSize: 12.5 }}>
                <input type="checkbox" checked={lipoBag} onChange={(e) => setLipoBag(e.target.checked)} /> Fireproof bag ready
              </label>
              <label className="bp-row" style={{ fontSize: 12.5 }}>
                <input type="checkbox" checked={lipoAttended} onChange={(e) => setLipoAttended(e.target.checked)} /> Won&apos;t charge unattended
              </label>
              <button
                className="bp-btn primary"
                onClick={() =>
                  submitCheck({
                    checkId: 'G2-06-lipo-safety-attestation',
                    kind: 'attestation',
                    expected: 'All 3 LiPo safety attestations confirmed',
                    attestationText:
                      [
                        lipoProtected ? 'protected cell' : '',
                        lipoBag ? 'fireproof bag' : '',
                        lipoAttended ? 'no unattended charging' : '',
                      ]
                        .filter(Boolean)
                        .join(', ') || 'incomplete',
                  })
                }
              >
                Confirm Battery Safety
              </button>
            </div>
          )}

          {currentStep.id === 'G2-07-post-power-rail-voltage' && (
            <div className="bp-subbox" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <strong>{hasLiPo ? '7' : '6'}. Turn Power On &amp; Verify {expectedNominalV} V Rail</strong>
              <div className="bp-muted">{boardProfile.plainEnglishFlashGuide}</div>
              <button
                className="bp-btn primary"
                disabled={!powerOnUnlocked}
                onClick={() => void onTriggerFlashSmokeTest()}
              >
                {powerOnUnlocked
                  ? `Connect ${boardProfile.displayName}`
                  : hasLiPo
                    ? 'Complete Checks 1–6 Above to Unlock'
                    : 'Complete Checks 1–5 Above to Unlock'}
              </button>
              {powerOnUnlocked && (
                <div className="bp-row">
                  <input
                    className="bp-input"
                    type="number"
                    step="0.01"
                    placeholder={`Measure ${primaryRail?.id ?? '3V3'} after power on (expect ${minRailV}–${maxRailV} V)`}
                    value={postPowerV}
                    onChange={(e) => setPostPowerV(e.target.value)}
                  />
                  <button
                    className="bp-btn primary"
                    onClick={() =>
                      submitCheck({
                        checkId: 'G2-07-post-power-rail-voltage',
                        kind: 'measurement',
                        expected: `${expectedNominalV} V ±${tolerancePct}% (${minRailV}–${maxRailV} V)`,
                        measured: postPowerV ? { value: Number(postPowerV), unit: 'V', instrument: 'DMM' } : undefined,
                      })
                    }
                  >
                    Log {primaryRail?.id ?? 'Power'} Voltage
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTree && (
            <div className="bp-diag">
              <strong>Stop &amp; Fix First: {activeTree.title}</strong>
              <ol style={{ margin: '6px 0 0 0', paddingLeft: 18, fontSize: 12.5 }}>
                {activeTree.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            </div>
          )}

          {/* Inline Note Composer */}
          {onAddBenchNote && (
            <div style={{ marginTop: 10 }}>
              {!showNoteInput ? (
                <button
                  type="button"
                  className="bp-btn"
                  style={{ width: '100%', borderStyle: 'dashed', background: 'transparent' }}
                  onClick={() => setShowNoteInput(true)}
                >
                  + Add a bench note on {currentStep.shortLabel}
                </button>
              ) : (
                <div className="bp-row">
                  <input
                    className="bp-input"
                    placeholder="What you observed on the bench..."
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && noteText.trim()) {
                        onAddBenchNote(`${currentStep.shortLabel}: ${noteText.trim()}`);
                        setNoteText('');
                        setShowNoteInput(false);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="bp-btn primary"
                    onClick={() => {
                      if (!noteText.trim()) return;
                      onAddBenchNote(`${currentStep.shortLabel}: ${noteText.trim()}`);
                      setNoteText('');
                      setShowNoteInput(false);
                    }}
                  >
                    Save
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Sub-step footer */}
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--bp-border)' }}>
            <div className="bp-muted" style={{ marginBottom: 6 }}>
              <strong>NEXT:</strong> {nextStep ? nextStep.shortLabel : 'Step 4 (USB Test & Proof)'}
            </div>
            <div className="bp-row" style={{ justifyContent: 'space-between' }}>
              <button
                type="button"
                className="bp-btn"
                disabled={safeIdx === 0}
                onClick={() => setActiveStepIdx((i) => Math.max(0, i - 1))}
              >
                ← Prev Check
              </button>
              <button
                type="button"
                className="bp-btn primary"
                disabled={safeIdx >= steps.length - 1}
                onClick={() => setActiveStepIdx((i) => Math.min(steps.length - 1, i + 1))}
              >
                Next Check →
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* RIGHT PANE: Visual Probe & Wiring Stage */}
      <div className="bp-station-col">
        <div className="bp-card" style={{ marginBottom: 0 }}>
          <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 6 }}>
            <h3 style={{ margin: 0 }}>Visual Probe &amp; Wiring Stage ({boardProfile.displayName})</h3>
            <span className="bp-pill">{currentStep.dmmMode}</span>
          </div>
          <p className="bp-muted" style={{ marginTop: 0 }}>{currentStep.probeCaption}</p>

          {/* Harmonized Studio Probe SVG */}
          <svg
            viewBox="0 0 560 220"
            style={{
              width: '100%',
              background: 'var(--bp-surface-2)',
              borderRadius: 8,
              border: '1px solid var(--bp-border)',
              marginBottom: 10,
            }}
          >
            <rect x="20" y="20" width="300" height="180" rx="8" fill="var(--bp-surface)" stroke="var(--bp-border-strong)" strokeWidth="1.5" />
            {mcuComp && (
              <g onClick={() => onSelectComponent(mcuComp.id)} style={{ cursor: 'pointer' }}>
                <rect
                  x="40"
                  y="34"
                  width="260"
                  height="48"
                  rx="6"
                  fill={selectedComponentId === mcuComp.id ? 'var(--bp-accent-soft)' : 'var(--bp-surface-2)'}
                  stroke={selectedComponentId === mcuComp.id ? 'var(--bp-accent)' : 'var(--bp-border-strong)'}
                  strokeWidth="1.5"
                />
                <text x="170" y="55" textAnchor="middle" fill="var(--bp-ink)" fontSize="12" fontWeight="bold">
                  Brain: {mcuComp.mpn.slice(0, 24)}
                </text>
                <text x="170" y="72" textAnchor="middle" fill="var(--bp-muted)" fontSize="12">
                  {primaryRail?.id ?? 'V3P3'} ({expectedNominalV} V) · {boardProfile.defaultI2cPins.sda}/{boardProfile.defaultI2cPins.scl}
                </text>
              </g>
            )}

            {peripherals.slice(0, 3).map((comp, idx) => {
              const x = 40 + idx * 90;
              const addr = i2cAddrsByComp.get(comp.id);
              const sel = selectedComponentId === comp.id;
              return (
                <g key={comp.id} onClick={() => onSelectComponent(comp.id)} style={{ cursor: 'pointer' }}>
                  <line x1="170" y1="82" x2={x + 40} y2="108" stroke="var(--bp-border-strong)" strokeWidth="1.5" />
                  <rect
                    x={x}
                    y="108"
                    width="82"
                    height="50"
                    rx="5"
                    fill={sel ? 'var(--bp-accent-soft)' : 'var(--bp-surface-2)'}
                    stroke={sel ? 'var(--bp-accent)' : 'var(--bp-border)'}
                    strokeWidth="1.5"
                  />
                  <text x={x + 41} y="129" textAnchor="middle" fill="var(--bp-ink)" fontSize="12" fontWeight="bold">
                    {comp.id}
                  </text>
                  <text x={x + 41} y="147" textAnchor="middle" fill="var(--bp-accent)" fontSize="12">
                    {addr ?? comp.role.slice(0, 9)}
                  </text>
                </g>
              );
            })}

            {/* Probe Lead Callout */}
            <circle cx="305" cy="58" r="6" fill="var(--bp-accent)" />
            <circle cx="305" cy="133" r="6" fill="var(--bp-ink)" />
            <path d="M311 58 L358 76" stroke="var(--bp-accent)" strokeWidth="2" strokeDasharray="4 3" />
            <path d="M311 133 L358 144" stroke="var(--bp-ink)" strokeWidth="2" strokeDasharray="4 3" />

            {/* DMM Display Card */}
            <rect x="358" y="32" width="180" height="156" rx="10" fill="var(--bp-surface)" stroke="var(--bp-border-strong)" strokeWidth="1.5" />
            <rect x="372" y="48" width="152" height="44" rx="6" fill="var(--bp-surface-2)" stroke="var(--bp-border)" />
            <text x="448" y="75" textAnchor="middle" fill={currentReadingColor} fontSize="14" fontWeight="bold" fontFamily="monospace">
              {currentReadingDisplay}
            </text>
            <text x="448" y="116" textAnchor="middle" fill="var(--bp-muted)" fontSize="12">
              {currentStep.dmmMode}
            </text>
            <text x="448" y="156" textAnchor="middle" fill={powerOnUnlocked ? 'var(--bp-ok)' : 'var(--bp-warn)'} fontSize="12" fontWeight="bold">
              {powerOnUnlocked ? 'USB: UNLOCKED ✓' : 'USB: LOCKED'}
            </text>
          </svg>

          {spec.pinMappings.length > 0 ? (
            <div className="bp-table-wrap">
            <table className="bp-table">
              <thead>
                <tr>
                  <th>Wire #</th>
                  <th>From Brain Pin</th>
                  <th>To Module Pin</th>
                  <th>Purpose</th>
                </tr>
              </thead>
              <tbody>
                {spec.pinMappings.map((pm, idx) => (
                  <tr
                    key={`${pm.mcuPin}-${pm.componentId}-${idx}`}
                    className={selectedComponentId === pm.componentId ? 'selected' : ''}
                    onClick={() => onSelectComponent(pm.componentId)}
                  >
                    <td>{idx + 1}</td>
                    <td><code>{pm.mcuPin}</code></td>
                    <td><strong>{pm.componentId}</strong> ({pm.componentPin})</td>
                    <td>{pm.function}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ) : (
            <p className="bp-muted">
              Connect each module&apos;s VCC to {primaryRail?.id ?? '3V3'} ({expectedNominalV}V), GND to GND, and SDA/SCL to {boardProfile.defaultI2cPins.sda}/{boardProfile.defaultI2cPins.scl}.
            </p>
          )}
        </div>

        <details className="bp-details" style={{ marginBottom: 0 }}>
          <summary>Advanced: Interactive Board Pad &amp; Trace Map (Circuit JSON)</summary>
          <div style={{ marginTop: 8 }}>
            <CircuitJsonExplorer
              spec={spec}
              circuitJson={circuitJson}
              selectedComponentId={selectedComponentId}
              onSelectComponent={onSelectComponent}
            />
          </div>
        </details>
      </div>
    </div>
  );
};
