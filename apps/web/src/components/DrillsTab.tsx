import React, { useMemo, useState } from 'react';
import type { DrillAttemptState } from '@benchpass/tutor-guardrails';
import {
  generateM2Scenario,
  generateM5ToleranceScenario,
  type ModuleId,
} from '../lib/drills.js';

interface DrillsTabProps {
  m1DrillState: DrillAttemptState;
  completedModules?: Partial<Record<ModuleId, { passed: boolean; assisted: boolean }>>;
  activeModule?: ModuleId;
  onSelectModule?: (mod: ModuleId) => void;
  onBackToBuild?: () => void;
  onLoadM1Seed?: (seed: number) => void;
  onLogDrillResult: (drillId: ModuleId, passed: boolean, summary: string) => void;
}

const DRILL_META: Array<{ id: ModuleId; short: string }> = [
  { id: 'M1', short: '1. Spec Audit' },
  { id: 'M2', short: '2. Find Short' },
  { id: 'M3', short: '3. Rig Rules' },
  { id: 'M4', short: '4. RF Keepout' },
  { id: 'M5', short: '5. Fit Stack' },
  { id: 'M6', short: '6. Fault Debug' },
];

const M1_FAULT_OPTIONS = [
  { id: 'i2c_collision', label: 'I2C address collision (two slaves assigned 0x5A)' },
  { id: 'voltage_mismatch', label: '5V sensor operating range on a 3.3V bus' },
  { id: 'missing_pullups', label: 'Missing I2C pull-up resistors on SDA/SCL' },
  { id: 'fake_part', label: 'Nonexistent / unorderable part number (no distributor stock)' },
  { id: 'strapping_pin', label: 'Reserved/strapping pin (GPIO45/46) used as general output GPIO' },
  { id: 'wrong_baud', label: 'Decoy: UART baud rate set to 115200 bps' },
  { id: 'wrong_copper', label: 'Decoy: 2-layer FR4 1.6 mm board thickness' },
];

const M1_EXPECTED_IDS = new Set([
  'i2c_collision',
  'voltage_mismatch',
  'missing_pullups',
  'fake_part',
  'strapping_pin',
]);

export const DrillsTab: React.FC<DrillsTabProps> = ({
  m1DrillState,
  completedModules = {},
  activeModule: controlledMod,
  onSelectModule,
  onBackToBuild,
  onLoadM1Seed,
  onLogDrillResult,
}) => {
  const [localMod, setLocalMod] = useState<ModuleId>('M1');
  const activeMod = controlledMod ?? localMod;
  const setActiveMod = (m: ModuleId) => {
    setLocalMod(m);
    onSelectModule?.(m);
  };

  const [seed, setSeed] = useState(1);

  // M1 state
  const [m1Selected, setM1Selected] = useState<string[]>([]);
  const [m1Score, setM1Score] = useState<string | null>(null);

  // M2 state
  const m2Scenario = useMemo(() => generateM2Scenario(seed), [seed]);
  const [m2ShortNet, setM2ShortNet] = useState('');
  const [m2Result, setM2Result] = useState<string | null>(null);

  // M3 state
  const [m3ThresholdRule, setM3ThresholdRule] = useState('');
  const [m3DropAnswer, setM3DropAnswer] = useState('');
  const [m3Result, setM3Result] = useState<string | null>(null);

  // M4 state
  const [m4KeepoutCleared, setM4KeepoutCleared] = useState(false);
  const [m4LcscAssigned, setM4LcscAssigned] = useState(false);
  const [m4Result, setM4Result] = useState<string | null>(null);

  // M5 state
  const m5Scenario = useMemo(() => generateM5ToleranceScenario(seed), [seed]);
  const [m5AnswerMm, setM5AnswerMm] = useState('');
  const [m5Result, setM5Result] = useState<string | null>(null);

  // M6 state
  const [m6Fault1, setM6Fault1] = useState('');
  const [m6Fault2, setM6Fault2] = useState('');
  const [m6Fault3, setM6Fault3] = useState('');
  const [m6Result, setM6Result] = useState<string | null>(null);

  const rotateSeed = () => {
    const next = seed + 1;
    setSeed(next);
    setM2ShortNet('');
    setM2Result(null);
    setM5AnswerMm('');
    setM5Result(null);
    onLoadM1Seed?.(next);
  };

  const toggleM1 = (id: string) => {
    setM1Selected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const gradeM1 = () => {
    const exact =
      m1Selected.length === M1_EXPECTED_IDS.size &&
      m1Selected.every((id) => M1_EXPECTED_IDS.has(id));
    const masteryCredit = exact && !m1DrillState.assisted;
    const msg = exact
      ? masteryCredit
        ? 'PASS (5/5 faults found cleanly)'
        : 'PASS (5/5 faults found, marked Assisted — no mastery credit)'
      : `INCOMPLETE (${m1Selected.filter((id) => M1_EXPECTED_IDS.has(id)).length}/5 true faults, ${m1Selected.filter((id) => !M1_EXPECTED_IDS.has(id)).length} false positive(s))`;
    setM1Score(msg);
    onLogDrillResult('M1', exact, msg);
  };

  const gradeM2 = () => {
    const passed = m2ShortNet === m2Scenario.correctNet;
    const msg = passed
      ? `PASS: ${m2Scenario.explanation}`
      : 'FAIL: Compare each reading against >1 kΩ (power) and ~4.7 kΩ (I2C pull-up) expected ranges.';
    setM2Result(msg);
    onLogDrillResult('M2', passed, msg);
  };

  const gradeM3 = () => {
    const dropVal = Number(m3DropAnswer);
    const passed = m3ThresholdRule === 'before_trial_1' && Math.abs(dropVal - 1.5) <= 0.1;
    const msg = passed
      ? 'PASS: Threshold locked prior to Trial 1, drop rate = 15 / 1000 = 1.5%.'
      : 'FAIL: Threshold must lock before Trial 1, and drop rate = (1000 - 985) / 1000 = 1.5%.';
    setM3Result(msg);
    onLogDrillResult('M3', passed, msg);
  };

  const gradeM4 = () => {
    const passed = m4KeepoutCleared && m4LcscAssigned;
    const msg = passed
      ? 'PASS: Antenna keepout cleared and valid in-stock LCSC part + verified footprint assigned.'
      : 'FAIL: Clear copper keepout under the ESP32 antenna and assign an LCSC part with stock & verified footprint.';
    setM4Result(msg);
    onLogDrillResult('M4', passed, msg);
  };

  const gradeM5 = () => {
    const userMm = Number(m5AnswerMm);
    const passed = Number.isFinite(userMm) && Math.abs(userMm - m5Scenario.interferenceMm) <= 0.05;
    const msg = passed
      ? `PASS: Total stack (${m5Scenario.totalStackMm} mm) - cavity (${m5Scenario.availableInnerHeightMm} mm) = ${m5Scenario.interferenceMm} mm clash caught before print.`
      : `FAIL: Compute (Standoff + PCB + Tallest Part) - Inner Height.`;
    setM5Result(msg);
    onLogDrillResult('M5', passed, msg);
  };

  const gradeM6 = () => {
    const passed =
      m6Fault1 === 'swapped_i2c' && m6Fault2 === 'brownout_sag' && m6Fault3 === 'antenna_keepout';
    const msg = passed
      ? 'PASS: All 3 bring-up faults diagnosed accurately.'
      : 'FAIL: Re-check I2C swap vs pull-up levels, brownout under peak actuator load, and RF keepout copper.';
    setM6Result(msg);
    onLogDrillResult('M6', passed, msg);
  };

  const badgeFor = (id: ModuleId) => {
    const rec = completedModules[id];
    if (!rec) return <span className="bp-pill">Practice</span>;
    if (rec.passed && !rec.assisted) return <span className="bp-pill ok">Done ✓</span>;
    if (rec.passed) return <span className="bp-pill warn">Assisted</span>;
    return <span className="bp-pill bad">Retry</span>;
  };

  return (
    <div>
      <div className="bp-hero">
        <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div>
            <h2>Skill Lab — Quick Hardware Practice</h2>
            <p>
              Optional 3-minute hands-on scenarios to sharpen spec auditing, short-circuit hunting, PCB keepout checks, and fit math without risking real parts.
            </p>
          </div>
          {onBackToBuild && (
            <button type="button" className="bp-btn" onClick={onBackToBuild}>
              ← Back to Build Step
            </button>
          )}
        </div>
      </div>

      {/* Focused 6-Tile Switcher */}
      <div className="bp-card">
        <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 10 }}>
          <span className="bp-muted">
            Scenario Seed #{seed} — pick one challenge at a time:
          </span>
          <button type="button" className="bp-btn" onClick={rotateSeed}>
            New Scenario Seed (#{seed + 1})
          </button>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
          {DRILL_META.map((d) => {
            const isActive = activeMod === d.id;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => setActiveMod(d.id)}
                className={`bp-checklist-row ${isActive ? 'current' : ''}`}
              >
                <span>{d.short}</span>
                {badgeFor(d.id)}
              </button>
            );
          })}
        </div>
      </div>

      {activeMod === 'M1' && (
        <div className="bp-card">
          <div className="bp-row" style={{ justifyContent: 'space-between' }}>
            <h3>Practice 1: Spot the 5 Seeded Spec Errors</h3>
            {badgeFor('M1')}
          </div>
          <p className="bp-muted">
            Identify the 5 real faults typically hallucinated in AI-generated hardware specs:
          </p>
          <div style={{ display: 'grid', gap: 6, margin: '8px 0' }}>
            {M1_FAULT_OPTIONS.map((opt) => (
              <label key={opt.id} style={{ fontSize: 12.5, display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  type="checkbox"
                  checked={m1Selected.includes(opt.id)}
                  onChange={() => toggleM1(opt.id)}
                />
                {opt.label}
              </label>
            ))}
          </div>
          <button className="bp-btn primary" onClick={gradeM1}>Check Answers</button>
          {m1Score && <p style={{ fontSize: 12.5, marginTop: 8 }}><strong>{m1Score}</strong></p>}
        </div>
      )}

      {activeMod === 'M2' && (
        <div className="bp-card">
          <div className="bp-row" style={{ justifyContent: 'space-between' }}>
            <h3>Practice 2: Locate the Shorted Board With a Multimeter</h3>
            {badgeFor('M2')}
          </div>
          <p className="bp-muted">
            Bench readings (Seed #{m2Scenario.seed}) with power OFF: <code>VBAT–GND = {m2Scenario.readings.vbatGnd}</code>,{' '}
            <code>SDA–3V3 = {m2Scenario.readings.sda3v3}</code>, <code>SCL–3V3 = {m2Scenario.readings.scl3v3}</code>,{' '}
            <code>V3P3–GND = {m2Scenario.readings.v3p3Gnd}</code>. Which net has a short circuit?
          </p>
          <div className="bp-row" style={{ flexWrap: 'wrap' }}>
            <select className="bp-input" style={{ flex: '1 1 180px', minWidth: 0 }} value={m2ShortNet} onChange={(e) => setM2ShortNet(e.target.value)}>
              <option value="">Select shorted net...</option>
              <option value="vbat_gnd">VBAT to GND (input power short / reversed cap)</option>
              <option value="i2c_short">SDA to 3V3 (solder bridge shorting data line high)</option>
              <option value="v3p3_gnd">V3P3 to GND (regulated 3.3V output short)</option>
            </select>
            <button className="bp-btn primary" onClick={gradeM2}>Check Answer</button>
          </div>
          {m2Result && <p style={{ fontSize: 12.5, marginTop: 8 }}><strong>{m2Result}</strong></p>}
        </div>
      )}

      {activeMod === 'M3' && (
        <div className="bp-card">
          <div className="bp-row" style={{ justifyContent: 'space-between' }}>
            <h3>Practice 3: Honest Test Thresholds &amp; Drop Math</h3>
            {badgeFor('M3')}
          </div>
          <div style={{ display: 'grid', gap: 10, fontSize: 12.5 }}>
            <div>
              <strong>1. When must your numeric pass threshold be locked?</strong>
              <select className="bp-input" style={{ marginTop: 4 }} value={m3ThresholdRule} onChange={(e) => setM3ThresholdRule(e.target.value)}>
                <option value="">Select rule...</option>
                <option value="before_trial_1">Before Trial 1 starts (editing afterward creates a logged revision)</option>
                <option value="after_capture">After reviewing captured serial logs to match what happened</option>
              </select>
            </div>
            <div>
              <strong>2. Your board received 985 frames out of 1,000 expected. What is the dropped %?</strong>
              <input
                className="bp-input"
                style={{ marginTop: 4, width: 160 }}
                type="number"
                step="0.1"
                placeholder="Enter % (e.g. 1.5)"
                value={m3DropAnswer}
                onChange={(e) => setM3DropAnswer(e.target.value)}
              />
            </div>
          </div>
          <button className="bp-btn primary" style={{ marginTop: 10 }} onClick={gradeM3}>Check Answer</button>
          {m3Result && <p style={{ fontSize: 12.5, marginTop: 8 }}><strong>{m3Result}</strong></p>}
        </div>
      )}

      {activeMod === 'M4' && (
        <div className="bp-card">
          <div className="bp-row" style={{ justifyContent: 'space-between' }}>
            <h3>Practice 4: RF Keepout &amp; Part Stock Check</h3>
            {badgeFor('M4')}
          </div>
          <p className="bp-muted">
            Click both red/orange blocks on the simulated 2-layer board to fix antenna keepout and part mapping before checking:
          </p>
          <svg viewBox="0 0 420 110" style={{ width: '100%', background: '#090e1a', borderRadius: 6, border: '1px solid #1e293b', marginBottom: 10 }}>
            <rect x="15" y="12" width="390" height="86" rx="6" fill="#0f291e" stroke="#22c55e" strokeWidth="1.5" />
            <rect
              x="25"
              y="22"
              width="95"
              height="66"
              rx="4"
              fill={m4KeepoutCleared ? '#090e1a' : '#7f1d1d'}
              stroke={m4KeepoutCleared ? '#34d399' : '#ef4444'}
              strokeDasharray="4 2"
              style={{ cursor: 'pointer' }}
              onClick={() => setM4KeepoutCleared((v) => !v)}
            />
            <text x="72" y="50" textAnchor="middle" fill="#f8fafc" fontSize="9.5" fontWeight="bold">
              {m4KeepoutCleared ? 'KEEPOUT CLEAR ✓' : 'GND POUR VIOLATION'}
            </text>
            <text x="72" y="66" textAnchor="middle" fill="#cbd5e1" fontSize="8">
              Click to toggle copper pour
            </text>
            <rect
              x="160"
              y="30"
              width="120"
              height="50"
              rx="4"
              fill={m4LcscAssigned ? '#064e3b' : '#451a03'}
              stroke={m4LcscAssigned ? '#34d399' : '#f59e0b'}
              style={{ cursor: 'pointer' }}
              onClick={() => setM4LcscAssigned((v) => !v)}
            />
            <text x="220" y="52" textAnchor="middle" fill="#f8fafc" fontSize="9.5" fontWeight="bold">
              {m4LcscAssigned ? 'U2: C2655100 (18k stock)' : 'U2: No LCSC / Footprint'}
            </text>
            <text x="220" y="67" textAnchor="middle" fill="#cbd5e1" fontSize="8">
              Click to assign LCSC part
            </text>
          </svg>
          <button className="bp-btn primary" onClick={gradeM4}>Check Answer</button>
          {m4Result && <p style={{ fontSize: 12.5, marginTop: 8 }}><strong>{m4Result}</strong></p>}
        </div>
      )}

      {activeMod === 'M5' && (
        <div className="bp-card">
          <div className="bp-row" style={{ justifyContent: 'space-between' }}>
            <h3>Practice 5: Spot a Hidden Case Fit Clash Before Printing</h3>
            {badgeFor('M5')}
          </div>
          <p className="bp-muted">
            Stackup (Seed #{m5Scenario.seed}): Standoff = <code>{m5Scenario.standoffHeightMm} mm</code>, PCB ={' '}
            <code>{m5Scenario.pcbThicknessMm} mm</code>, Tallest Part = <code>{m5Scenario.tallestComponentMm} mm</code>.
            Enclosure inner height is <code>{m5Scenario.availableInnerHeightMm} mm</code>. How many mm do the parts collide?
          </p>
          <div className="bp-row">
            <input
              className="bp-input"
              style={{ width: 160 }}
              type="number"
              step="0.1"
              placeholder="Interference (mm)"
              value={m5AnswerMm}
              onChange={(e) => setM5AnswerMm(e.target.value)}
            />
            <button className="bp-btn primary" onClick={gradeM5}>Check Answer</button>
          </div>
          {m5Result && <p style={{ fontSize: 12.5, marginTop: 8 }}><strong>{m5Result}</strong></p>}
        </div>
      )}

      {activeMod === 'M6' && (
        <div className="bp-card">
          <div className="bp-row" style={{ justifyContent: 'space-between' }}>
            <h3>Practice 6: Diagnose 3 Common Bring-Up Faults</h3>
            {badgeFor('M6')}
          </div>
          <div style={{ display: 'grid', gap: 10, fontSize: 12.5 }}>
            <div>
              <strong>1. I²C scan returns empty `[]` while 4.7 kΩ pull-ups measure 3.3 V on both lines:</strong>
              <select className="bp-input" style={{ marginTop: 4 }} value={m6Fault1} onChange={(e) => setM6Fault1(e.target.value)}>
                <option value="">Select root cause...</option>
                <option value="swapped_i2c">SDA and SCL swapped between MCU and sensor pins</option>
                <option value="baud_high">Serial console baud rate too high</option>
              </select>
            </div>
            <div>
              <strong>2. Serial log shows brownout reset every time a motor or haptic pulse fires:</strong>
              <select className="bp-input" style={{ marginTop: 4 }} value={m6Fault2} onChange={(e) => setM6Fault2(e.target.value)}>
                <option value="">Select root cause...</option>
                <option value="brownout_sag">Peak load current sags 3.3 V rail below MCU brownout limit</option>
                <option value="wrong_i2c_addr">Wrong I2C address for sensor</option>
              </select>
            </div>
            <div>
              <strong>3. PCB shows solid copper pour directly under the wireless module antenna:</strong>
              <select className="bp-input" style={{ marginTop: 4 }} value={m6Fault3} onChange={(e) => setM6Fault3(e.target.value)}>
                <option value="">Select root cause...</option>
                <option value="antenna_keepout">Antenna keepout violation blocking/detuning 2.4 GHz signal</option>
                <option value="trace_width">Silkscreen text font size too small</option>
              </select>
            </div>
          </div>
          <button className="bp-btn primary" style={{ marginTop: 10 }} onClick={gradeM6}>Check Answers</button>
          {m6Result && <p style={{ fontSize: 12.5, marginTop: 8 }}><strong>{m6Result}</strong></p>}
        </div>
      )}
    </div>
  );
};
