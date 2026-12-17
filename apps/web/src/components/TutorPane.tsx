import React, { useState } from 'react';
import type { ProjectSpecGraph, StageId } from '@benchpass/schemas';
import type { ProjectEvaluationSummary } from '@benchpass/rule-engine';
import {
  checkUserPromptGuardrails,
  guardTutorResponse,
  recordDrillHintUsage,
  type DrillAttemptState,
  type HintLevel,
} from '@benchpass/tutor-guardrails';

interface TutorPaneProps {
  spec: ProjectSpecGraph;
  evalSummary: ProjectEvaluationSummary;
  activeHours: number;
  activeStage?: string;
  pcbStageStatus?: 'pending' | 'exported' | 'skipped';
  aiModeStatus?: { apiReachable: boolean; llmConfigured: boolean; modelLabel?: string };
  selectedComponentId: string | null;
  onSelectComponent: (id: string) => void;
  onJumpToStage?: (stage: StageId) => void;
  showDrillHints?: boolean;
  drillState: DrillAttemptState;
  onUpdateDrillState: (next: DrillAttemptState) => void;
  onTutorAuditNote: (msg: string) => void;
  onClose?: () => void;
}

interface ChatItem {
  role: 'tutor' | 'user';
  text: string;
}

const DRILL_HINTS: Record<HintLevel, string> = {
  1: 'Level 1 Nudge: Check power rail limits, I2C bus addresses, pull-up presence, distributor stock, and MCU reserved/strapping pins.',
  2: 'Level 2 Question: Which two I2C devices share 0x5A, and which sensor operating voltage exceeds 3.3 V?',
  3: 'Level 3 Worked Step (Assisted — no mastery credit): U4 has 4.5–5.5 V operating range and collides at 0x5A; I2C0 lacks pull-ups; U99 has no stock; GPIO45/46 is a strapping pin.',
};

const QUICK_PROMPTS = [
  'What should I do next?',
  'Check LiPo battery safety rules',
  'Why is this step blocked?',
];

export const TutorPane: React.FC<TutorPaneProps> = ({
  spec,
  evalSummary,
  activeHours,
  activeStage,
  pcbStageStatus = 'pending',
  aiModeStatus,
  selectedComponentId,
  onSelectComponent,
  onJumpToStage,
  showDrillHints = false,
  drillState,
  onUpdateDrillState,
  onTutorAuditNote,
  onClose,
}) => {
  const [prompt, setPrompt] = useState('');
  const [messages, setMessages] = useState<ChatItem[]>([
    {
      role: 'tutor',
      text: 'Hi! I am your Hardware Co-Pilot. Follow steps 1 to 6 on the left—I will double-check every measurement and stop unsafe wiring before you power anything on.',
    },
  ]);

  const sendMessage = async (overrideText?: string) => {
    const text = (overrideText ?? prompt).trim();
    if (!text) return;
    if (!overrideText) setPrompt('');

    const preflight = checkUserPromptGuardrails(text);
    if (preflight.blocked) {
      setMessages((m) => [
        ...m,
        { role: 'user', text },
        { role: 'tutor', text: preflight.fixedResponse ?? 'Blocked by guardrails.' },
      ]);
      onTutorAuditNote(`Guardrail ${preflight.ruleId} blocked user prompt.`);
      return;
    }

    try {
      const resp = await fetch('/api/tutor/respond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userMessage: text, spec }),
      });
      if (resp.ok) {
        const data = (await resp.json()) as {
          safeText: string;
          auditEntries?: Array<{ citedDocIds: string[] }>;
        };
        setMessages((m) => [...m, { role: 'user', text }, { role: 'tutor', text: data.safeText }]);
        if (data.auditEntries?.length) {
          onTutorAuditNote(`API Tutor cited ${data.auditEntries[0].citedDocIds.join(', ') || 'none'}`);
        }
        return;
      }
    } catch {
      // Offline / dev fallback
    }

    const citedClaim = spec.claims.find((c) => c.verification.evidence?.docId);
    const draft = citedClaim?.verification.evidence
      ? `Before moving forward, what measurement or datasheet check did you observe? Reference: ${citedClaim.verification.evidence.docId} p.${citedClaim.verification.evidence.page} (${citedClaim.text}).`
      : 'No verified datasheet citation is linked yet. Tell me which datasheet page and measurement you observed first.';

    const guarded = guardTutorResponse(draft, spec);
    setMessages((m) => [
      ...m,
      { role: 'user', text },
      { role: 'tutor', text: guarded.safeText },
    ]);
    if (guarded.auditEntries.length) {
      onTutorAuditNote(`Tutor cited ${guarded.auditEntries[0].citedDocIds.join(', ') || 'none'}`);
    }
  };

  const requestHint = (lvl: HintLevel) => {
    const next = recordDrillHintUsage(drillState, lvl);
    onUpdateDrillState(next);
    setMessages((m) => [...m, { role: 'tutor', text: DRILL_HINTS[lvl] }]);
    if (lvl === 3) {
      onTutorAuditNote('Drill M1 marked assisted (Level 3 hint used — Rule G-9).');
    }
  };

  const checklist: Array<{ gate: keyof typeof evalSummary.gates; stage: StageId; label: string; optional?: boolean }> = [
    { gate: 'G0', stage: 'S0', label: '1. Parts & Specs Verified' },
    { gate: 'G1', stage: 'S1', label: '2. Power Safety Tested' },
    { gate: 'G2', stage: 'S2', label: '3. Multimeter Checks Passed' },
    { gate: 'G3', stage: 'S3', label: '4. Live Test Proven' },
    { gate: 'G4', stage: 'S4', label: '5. Custom PCB', optional: true },
    { gate: 'G5', stage: 'S5', label: '6. Fab Lab Sheet Ready' },
  ];

  const nextTask = !evalSummary.gates.G0.passed
    ? { stage: 'S0' as StageId, label: 'Finish Step 1: Verify your parts & specs' }
    : !evalSummary.gates.G1.passed
      ? { stage: 'S1' as StageId, label: 'Finish Step 2: Run the 1-click Power Stress Test' }
      : !evalSummary.gates.G2.passed
        ? { stage: 'S2' as StageId, label: 'Finish Step 3: Complete multimeter checks' }
        : !evalSummary.gates.G3.passed
          ? { stage: 'S3' as StageId, label: 'Finish Step 4: Plug USB & log your proof' }
          : !evalSummary.gates.G5.passed
            ? {
                stage: 'S5' as StageId,
                label:
                  pcbStageStatus === 'pending'
                    ? 'Optional Step 5, or go straight to Step 6: Fab Lab brief'
                    : 'Finish Step 6: Print 3D case & Fab Lab brief',
              }
            : { stage: 'S5' as StageId, label: 'All core steps complete — export your Fab Lab brief' };

  const coreChecklist = checklist.filter((item) => !item.optional);
  const doneCount = coreChecklist.filter((item) => evalSummary.gates[item.gate].passed).length;
  const readinessPct = Math.round((doneCount / coreChecklist.length) * 100);

  return (
    <aside className="bp-pane">
      <div className="bp-scroll">
        <div className="bp-card">
          <div className="bp-row" style={{ justifyContent: 'space-between' }}>
            <h3>Readiness &amp; Checklist</h3>
            <div className="bp-row" style={{ gap: 6 }}>
              <span
                className="bp-pill"
                title="Active guided bench time (excludes shipping & facility queues)"
              >
                Active: {activeHours.toFixed(1)} hrs
              </span>
              {onClose && (
                <button type="button" className="bp-btn" style={{ padding: '4px 9px', fontSize: 12 }} onClick={onClose}>
                  Close
                </button>
              )}
            </div>
          </div>
          <div className="bp-meter-track" aria-label="Prototype readiness progress">
            <div
              className={`bp-meter-fill ${readinessPct === 100 ? 'complete' : ''}`}
              style={{ width: `${Math.max(8, readinessPct)}%` }}
            />
          </div>
          <div className="bp-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
            <span className="bp-muted">{doneCount} of {coreChecklist.length} core steps passed</span>
            <strong style={{ fontSize: 12, color: 'var(--bp-accent)' }}>{readinessPct}% Ready</strong>
          </div>
          <div className="bp-hint" style={{ marginTop: 8 }}>
            <strong>Next:</strong>{' '}
            <button
              type="button"
              onClick={() => onJumpToStage?.(nextTask.stage)}
              style={{
                background: 'none',
                border: 0,
                padding: 0,
                color: 'var(--bp-accent)',
                fontWeight: 700,
                cursor: 'pointer',
                textDecoration: 'underline',
                fontSize: 12,
              }}
            >
              {nextTask.label}
            </button>
          </div>
          <div style={{ display: 'grid', gap: 5, marginTop: 8 }}>
            {checklist.map((item) => {
              const passed = item.optional
                ? pcbStageStatus !== 'pending'
                : evalSummary.gates[item.gate].passed;
              const isCurrent = activeStage === item.stage;
              const statusText = item.optional
                ? pcbStageStatus === 'exported'
                  ? 'Built ✓'
                  : pcbStageStatus === 'skipped'
                    ? 'Skipped ✓'
                    : isCurrent
                      ? 'Current'
                      : 'Optional'
                : passed
                  ? 'Done ✓'
                  : isCurrent
                    ? 'Current'
                    : 'To Do';
              const pillTone = passed ? 'ok' : isCurrent || item.optional ? '' : 'warn';
              return (
                <button
                  key={item.gate}
                  type="button"
                  onClick={() => onJumpToStage?.(item.stage)}
                  className={`bp-checklist-row ${isCurrent ? 'current' : passed ? 'done' : ''}`}
                >
                  <span>{item.label}</span>
                  <span className={`bp-pill ${pillTone}`}>
                    {statusText}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="bp-card">
          <h4>Parts in This Project</h4>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {spec.components.map((c) => (
              <button
                key={c.id}
                className={`bp-tab ${selectedComponentId === c.id ? 'active' : ''}`}
                onClick={() => onSelectComponent(c.id)}
                title={c.mpn}
              >
                {c.id}: {c.role}
              </button>
            ))}
          </div>
        </div>

        {showDrillHints && (
          <div className="bp-card">
            <div className="bp-row" style={{ justifyContent: 'space-between' }}>
              <h4>Practice Drill Hints</h4>
              {drillState.assisted && <span className="bp-pill warn">Assisted</span>}
            </div>
            <div className="bp-row" style={{ marginTop: 6 }}>
              <button className="bp-btn" onClick={() => requestHint(1)}>Hint 1</button>
              <button className="bp-btn" onClick={() => requestHint(2)}>Hint 2</button>
              <button className="bp-btn" onClick={() => requestHint(3)}>Show Answer</button>
            </div>
          </div>
        )}

        <div className="bp-card">
          <div className="bp-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
            <h4 style={{ margin: 0 }}>Ask Your Hardware Co-Pilot</h4>
            <span
              className={`bp-pill ${aiModeStatus?.apiReachable && aiModeStatus?.llmConfigured ? 'ok' : ''}`}
              title={
                aiModeStatus?.llmConfigured
                  ? `Live LLM active (${aiModeStatus.modelLabel ?? 'gemini'})`
                  : 'Rule-grounded Socratic fallback active. Set GEMINI_API_KEY in apps/api environment for live Gemini coaching.'
              }
            >
              {aiModeStatus?.apiReachable && aiModeStatus?.llmConfigured
                ? 'AI: Gemini Live'
                : aiModeStatus?.apiReachable
                  ? 'AI: Rule Coach'
                  : 'AI: Offline Coach'}
            </span>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginBottom: 8 }}>
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                className="bp-pill"
                style={{ cursor: 'pointer' }}
                onClick={() => void sendMessage(q)}
              >
                {q}
              </button>
            ))}
          </div>
          <div style={{ maxHeight: 210, overflow: 'auto', fontSize: 12.5, marginBottom: 8 }}>
            {messages.map((m, idx) => (
              <div key={idx} style={{ marginBottom: 8 }}>
                <strong style={{ color: m.role === 'tutor' ? 'var(--bp-accent)' : 'var(--bp-ink)' }}>
                  {m.role === 'tutor' ? 'Co-Pilot:' : 'You:'}
                </strong>{' '}
                {m.text}
              </div>
            ))}
          </div>
          <div className="bp-row">
            <input
              className="bp-input"
              placeholder="Ask a question in plain English..."
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void sendMessage()}
            />
            <button className="bp-btn primary" onClick={() => void sendMessage()}>Ask</button>
          </div>
        </div>
      </div>
    </aside>
  );
};
