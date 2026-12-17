import React, { useState } from 'react';
import type { ProjectSpecGraph, StageId } from '@benchpass/schemas';
import type { ProjectEvaluationSummary } from '@benchpass/rule-engine';

export interface RunLogEvent {
  at: string;
  kind: string;
  message: string;
}

interface RunRecordModalProps {
  open: boolean;
  onClose: () => void;
  spec: ProjectSpecGraph;
  activeStage: string;
  evalSummary: ProjectEvaluationSummary;
  readinessPct: number;
  timeline: RunLogEvent[];
  onAddNote: (note: string) => void;
  onExportJson: () => void;
  onExportMarkdown: () => void;
}

/**
 * Bench Run Record modal displaying project metadata, gate status, and timestamped session logs/notes.
 */
export const RunRecordModal: React.FC<RunRecordModalProps> = ({
  open,
  onClose,
  spec,
  activeStage,
  evalSummary,
  readinessPct,
  timeline,
  onAddNote,
  onExportJson,
  onExportMarkdown,
}) => {
  const [noteDraft, setNoteDraft] = useState('');

  if (!open) return null;

  const submitNote = () => {
    const trimmed = noteDraft.trim();
    if (!trimmed) return;
    onAddNote(trimmed);
    setNoteDraft('');
  };

  return (
    <div
      className="bp-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Bench Run Record"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bp-modal-card">
        <div className="bp-row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', paddingBottom: 10, borderBottom: '1px solid var(--bp-border)' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16 }}>Bench Run Record</h3>
            <p className="bp-muted" style={{ margin: '2px 0 0 0' }}>
              Session timeline &amp; notes — stage transitions enforced by deterministic <code>rule-engine</code>.
            </p>
          </div>
          <button type="button" className="bp-btn" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="bp-record-strip">
          <div>
            <span className="bp-record-label">PROJECT</span>
            <strong>{spec.projectId}</strong>
          </div>
          <div>
            <span className="bp-record-label">ACTIVE VIEW</span>
            <strong>{activeStage as StageId | string}</strong>
          </div>
          <div>
            <span className="bp-record-label">G2 SAFETY</span>
            <strong style={{ color: evalSummary.powerOnUnlocked ? 'var(--bp-ok)' : 'var(--bp-warn)' }}>
              {evalSummary.powerOnUnlocked ? 'UNLOCKED ✓' : 'LOCKED'}
            </strong>
          </div>
          <div>
            <span className="bp-record-label">READINESS</span>
            <strong style={{ color: 'var(--bp-accent)' }}>{readinessPct}% Ready</strong>
          </div>
        </div>

        <div className="bp-row" style={{ gap: 8 }}>
          <input
            className="bp-input"
            placeholder="Add a bench note (e.g. swapped 4.7k pull-ups on SDA/SCL)..."
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submitNote()}
          />
          <button type="button" className="bp-btn primary" onClick={submitNote}>
            Save Note
          </button>
        </div>

        <div className="bp-record-list">
          {timeline.map((ev, idx) => {
            const isNote = ev.kind === 'NOTE';
            return (
              <div key={`${ev.at}-${idx}`} className={`bp-record-item ${isNote ? 'note' : ''}`}>
                <div style={{ minWidth: 0 }}>
                  <code style={{ color: 'var(--bp-accent)', fontWeight: 700, marginRight: 6 }}>[{ev.kind}]</code>
                  <span>{ev.message}</span>
                </div>
                <span className="bp-muted" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
                  {ev.at.slice(11, 19)}
                </span>
              </div>
            );
          })}
        </div>

        <div className="bp-row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap', paddingTop: 10, borderTop: '1px solid var(--bp-border)' }}>
          <button type="button" className="bp-btn" onClick={onExportMarkdown}>
            Download Log (.md)
          </button>
          <button type="button" className="bp-btn primary" onClick={onExportJson}>
            Save Project (.benchpass.json)
          </button>
        </div>
      </div>
    </div>
  );
};
