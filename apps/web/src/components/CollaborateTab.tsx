import React, { useEffect, useState } from 'react';
import type { FabLabHandoffPacket, ProjectSpecGraph } from '@benchpass/schemas';

interface ReviewUiSubmission {
  id: string;
  projectId: string;
  projectSummary: string;
  submittedBy: string;
  submittedAt: string;
  status: 'pending' | 'approved' | 'changes_requested';
  machineSlotNote?: string;
  decidedBy?: string;
  packet: FabLabHandoffPacket;
  comments: Array<{ id: string; authorName: string; role: string; text: string; createdAt: string }>;
}

interface WorkOrderUiItem {
  id: string;
  projectId: string;
  projectSummary: string;
  createdBy: string;
  assigneeName: string;
  createdAt: string;
  status: 'open' | 'in_progress' | 'completed';
  steps: Array<{
    step: number;
    title: string;
    padFrom: string;
    padTo: string;
    instruction: string;
    status: 'pending' | 'completed';
    completedBy?: string;
    photoRef?: string;
  }>;
}

interface CollaborateTabProps {
  spec: ProjectSpecGraph;
  handoffPacket: FabLabHandoffPacket | null;
  onBackToBuild?: () => void;
  onJumpToBrief: () => void;
  onLogEvent: (kind: string, message: string) => void;
}

export const CollaborateTab: React.FC<CollaborateTabProps> = ({
  spec,
  handoffPacket,
  onBackToBuild,
  onJumpToBrief,
  onLogEvent,
}) => {
  const [reviews, setReviews] = useState<ReviewUiSubmission[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderUiItem[]>([]);
  const [actorName, setActorName] = useState('Founder / Mentor');
  const [reviewComment, setReviewComment] = useState('');
  const [slotNote, setSlotNote] = useState('FDM Printer #2 — Approved 1.5h slot');
  const [stepPhotoByKey, setStepPhotoByKey] = useState<Record<string, string>>({});
  const [stepPhotoPreviewByKey, setStepPhotoPreviewByKey] = useState<Record<string, string>>({});
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleStepPhotoFileChange = (key: string, file: File | null) => {
    if (!file) return;
    setStepPhotoByKey((prev) => ({ ...prev, [key]: `photo://${file.name}` }));
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const resultUrl = reader.result;
        setStepPhotoPreviewByKey((prev) => ({ ...prev, [key]: resultUrl }));
      }
    };
    reader.readAsDataURL(file);
  };

  const clearStepPhoto = (key: string) => {
    setStepPhotoByKey((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setStepPhotoPreviewByKey((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const refreshAll = async () => {
    try {
      const [revRes, woRes] = await Promise.all([
        fetch('/api/v2/reviews'),
        fetch('/api/v2/work-orders'),
      ]);
      if (revRes.ok) {
        const d = (await revRes.json()) as { reviews: ReviewUiSubmission[] };
        setReviews(d.reviews);
      }
      if (woRes.ok) {
        const d = (await woRes.json()) as { workOrders: WorkOrderUiItem[] };
        setWorkOrders(d.workOrders);
      }
    } catch {
      // Offline mode tolerated
    }
  };

  useEffect(() => {
    void refreshAll();
  }, []);

  const handleSubmitReview = async () => {
    if (!handoffPacket) return;
    setBusy(true);
    setStatusNote(null);
    try {
      const res = await fetch('/api/v2/reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submittedBy: actorName,
          packet: handoffPacket,
          initialComment: reviewComment || undefined,
        }),
      });
      if (res.ok) {
        const created = (await res.json()) as ReviewUiSubmission;
        setReviews((prev) => [created, ...prev]);
        setReviewComment('');
        setStatusNote(`Submitted ${created.id} for lab mentor review.`);
        onLogEvent('REVIEW_SUBMIT', `Submitted brief ${created.id} for mentor sign-off.`);
      } else {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        setStatusNote(`Submit failed (${res.status}): ${errBody.error ?? 'API error'}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDecideReview = async (reviewId: string, decision: 'approved' | 'changes_requested') => {
    setBusy(true);
    try {
      const res = await fetch('/api/v2/reviews/decide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reviewId,
          reviewerName: actorName,
          status: decision,
          comment: reviewComment || (decision === 'approved' ? 'Approved from brief cleanly.' : 'Please check tolerances.'),
          machineSlotNote: decision === 'approved' ? slotNote : undefined,
        }),
      });
      if (res.ok) {
        const updated = (await res.json()) as ReviewUiSubmission;
        setReviews((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
        setReviewComment('');
        onLogEvent('REVIEW_DECISION', `Mentor marked ${updated.id} as ${updated.status}.`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateWorkOrder = async () => {
    setBusy(true);
    setStatusNote(null);
    try {
      const res = await fetch('/api/v2/work-orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          spec,
          createdBy: actorName,
          assigneeName: 'Assembly Helper',
        }),
      });
      if (res.ok) {
        const created = (await res.json()) as WorkOrderUiItem;
        setWorkOrders((prev) => [created, ...prev]);
        setStatusNote(`Created assembly checklist ${created.id} (${created.steps.length} steps).`);
        onLogEvent('WORK_ORDER', `Created assembly checklist ${created.id} for ${spec.projectId}.`);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteStep = async (workOrderId: string, stepNumber: number) => {
    const key = `${workOrderId}:${stepNumber}`;
    const photoRef = (stepPhotoByKey[key] ?? '').trim() || `photo://step-${stepNumber}-verified.jpg`;
    setBusy(true);
    try {
      const res = await fetch('/api/v2/work-orders/complete-step', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workOrderId,
          stepNumber,
          technicianName: actorName,
          photoRef,
        }),
      });
      if (res.ok) {
        const updated = (await res.json()) as WorkOrderUiItem;
        setWorkOrders((prev) => prev.map((w) => (w.id === updated.id ? updated : w)));
        onLogEvent('STEP_DONE', `Assembly checklist ${updated.id} step ${stepNumber} photo-verified.`);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="bp-hero">
        <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div>
            <h2>Mentor Review Queue &amp; Assembly Checklists</h2>
            <p>
              For prototype-facility mentors reviewing submitted briefs and booking machine slots, or helpers verifying outsourced wiring step by step.
            </p>
          </div>
          {onBackToBuild && (
            <button type="button" className="bp-btn" onClick={onBackToBuild}>
              ← Back to Build Step
            </button>
          )}
        </div>
      </div>

      <div className="bp-card">
        <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <label className="bp-row" style={{ fontSize: 12.5 }}>
            <strong>Your Name:</strong>
            <input
              className="bp-input"
              style={{ width: '100%', maxWidth: 220 }}
              value={actorName}
              onChange={(e) => setActorName(e.target.value)}
            />
          </label>
          <button className="bp-btn" onClick={() => void refreshAll()}>
            Refresh Queue
          </button>
        </div>
        {statusNote && (
          <div className="bp-hint" style={{ marginTop: 8 }}>
            {statusNote}
          </div>
        )}
      </div>

      <div className="bp-card">
        <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div>
            <h3>1. Submitted Prototype Briefs (Mentor Sign-Off)</h3>
            <p className="bp-muted" style={{ margin: '0 0 8px 0' }}>
              Review validated tolerances and bench proof to approve machine slots cleanly.
            </p>
          </div>
          {handoffPacket ? (
            <button className="bp-btn primary" disabled={busy} onClick={() => void handleSubmitReview()}>
              Submit Current Brief for Review
            </button>
          ) : (
            <button className="bp-btn" onClick={onJumpToBrief}>
              Go to Step 6 to Generate Brief First →
            </button>
          )}
        </div>
        <div className="bp-row" style={{ flexWrap: 'wrap', marginBottom: 10 }}>
          <input
            className="bp-input"
            style={{ flex: '1 1 180px', minWidth: 0 }}
            placeholder="Review comment or approval note..."
            value={reviewComment}
            onChange={(e) => setReviewComment(e.target.value)}
          />
          <input
            className="bp-input"
            style={{ width: '100%', maxWidth: 240 }}
            placeholder="Approved machine slot (e.g. FDM #2)"
            value={slotNote}
            onChange={(e) => setSlotNote(e.target.value)}
          />
        </div>
        {reviews.length === 0 ? (
          <p className="bp-muted">No briefs submitted yet. Generate a brief in Step 6 and submit it here.</p>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {reviews.map((rev) => (
              <div
                key={rev.id}
                style={{
                  padding: 12,
                  borderRadius: 8,
                  border: '1px solid var(--bp-border)',
                  background: 'var(--bp-surface-2)',
                }}
              >
                <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <strong>{rev.id} — {rev.projectId}</strong>
                  <span className={`bp-pill ${rev.status === 'approved' ? 'ok' : rev.status === 'changes_requested' ? 'bad' : 'warn'}`}>
                    {rev.status.toUpperCase()}
                  </span>
                </div>
                <p className="bp-muted" style={{ margin: '4px 0' }}>
                  By {rev.submittedBy} • Ask: {rev.packet.brief.explicitAsk}
                </p>
                {rev.machineSlotNote && (
                  <div className="bp-hint"><strong>Machine Slot:</strong> {rev.machineSlotNote}</div>
                )}
                {rev.comments.length > 0 && (
                  <ul className="bp-muted" style={{ margin: '4px 0', paddingLeft: 18 }}>
                    {rev.comments.map((c) => (
                      <li key={c.id}><strong>{c.authorName}:</strong> {c.text}</li>
                    ))}
                  </ul>
                )}
                <div className="bp-row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                  <button
                    className="bp-btn primary"
                    disabled={busy}
                    onClick={() => void handleDecideReview(rev.id, 'approved')}
                  >
                    Approve Machine Slot ✓
                  </button>
                  <button
                    className="bp-btn"
                    disabled={busy}
                    onClick={() => void handleDecideReview(rev.id, 'changes_requested')}
                  >
                    Request Changes
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bp-card">
        <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div>
            <h3>2. Helper Assembly &amp; Wiring Checklists</h3>
            <p className="bp-muted" style={{ margin: '0 0 8px 0' }}>
              Step-by-step pin-to-pad wiring guide with photo verification when a local technician assists assembly.
            </p>
          </div>
          <button className="bp-btn primary" disabled={busy} onClick={() => void handleCreateWorkOrder()}>
            Create Assembly Checklist
          </button>
        </div>

        {workOrders.length === 0 ? (
          <p className="bp-muted">No assembly checklists created yet.</p>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {workOrders.map((wo) => (
              <div
                key={wo.id}
                style={{
                  padding: 12,
                  borderRadius: 8,
                  border: '1px solid var(--bp-border)',
                  background: 'var(--bp-surface-2)',
                }}
              >
                <div className="bp-row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <strong>{wo.id} — {wo.projectId}</strong>
                  <span className={`bp-pill ${wo.status === 'completed' ? 'ok' : 'warn'}`}>
                    {wo.status.toUpperCase()}
                  </span>
                </div>
                <div style={{ display: 'grid', gap: 6 }}>
                  {wo.steps.map((st) => {
                    const key = `${wo.id}:${st.step}`;
                    const inlinePreview =
                      stepPhotoPreviewByKey[key] ??
                      (st.photoRef && /^(data:image\/|https?:\/\/|\/)/.test(st.photoRef) ? st.photoRef : undefined);
                    return (
                      <div
                        key={st.step}
                        style={{
                          padding: 8,
                          borderRadius: 6,
                          border: '1px solid var(--bp-border)',
                          background: 'var(--bp-surface)',
                          fontSize: 12.5,
                        }}
                      >
                        <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                          <strong>Step {st.step}: {st.title}</strong>
                          <span className={`bp-pill ${st.status === 'completed' ? 'ok' : 'warn'}`}>
                            {st.status === 'completed' ? 'Photo Verified ✓' : 'Pending'}
                          </span>
                        </div>
                        <div className="bp-muted" style={{ marginTop: 2 }}>
                          Connect <code>{st.padFrom}</code> → <code>{st.padTo}</code> • {st.instruction}
                        </div>
                        {st.status === 'pending' ? (
                          <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 8 }}>
                            <div className="bp-row" style={{ flexWrap: 'wrap' }}>
                              <label className="bp-btn" style={{ display: 'inline-block' }}>
                                Choose Photo
                                <input
                                  type="file"
                                  accept="image/*"
                                  style={{ display: 'none' }}
                                  onChange={(e) => handleStepPhotoFileChange(key, e.target.files?.[0] ?? null)}
                                />
                              </label>
                              <input
                                className="bp-input"
                                style={{ flex: '1 1 160px', minWidth: 0 }}
                                placeholder={`Photo note/file (e.g. photo://step-${st.step}.jpg)`}
                                value={stepPhotoByKey[key] ?? ''}
                                onChange={(e) => setStepPhotoByKey((p) => ({ ...p, [key]: e.target.value }))}
                              />
                              <button
                                className="bp-btn primary"
                                disabled={busy}
                                onClick={() => void handleCompleteStep(wo.id, st.step)}
                              >
                                Verify Photo &amp; Mark Done
                              </button>
                            </div>
                            {inlinePreview && (
                              <div className="bp-step-photo-box">
                                <img
                                  src={inlinePreview}
                                  alt={`Assembly step ${st.step} wiring preview`}
                                  className="bp-step-photo-preview"
                                />
                                <div className="bp-row" style={{ justifyContent: 'space-between' }}>
                                  <span className="bp-muted">{stepPhotoByKey[key] || 'Attached bench photo'}</span>
                                  <button type="button" className="bp-btn" onClick={() => clearStepPhoto(key)}>
                                    Remove Photo
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 6 }}>
                            <div className="bp-muted">
                              Verified by {st.completedBy} ({st.photoRef})
                            </div>
                            {inlinePreview && (
                              <div className="bp-step-photo-box">
                                <img
                                  src={inlinePreview}
                                  alt={`Verified assembly step ${st.step} photo`}
                                  className="bp-step-photo-preview"
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
