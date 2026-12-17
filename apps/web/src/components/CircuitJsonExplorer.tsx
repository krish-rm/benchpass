import React, { useMemo, useState } from 'react';
import type { ProjectSpecGraph } from '@benchpass/schemas';
import {
  buildExplorerFromSpec,
  parseCircuitJsonToExplorer,
} from '../lib/circuit-explorer.js';

interface CircuitJsonExplorerProps {
  spec: ProjectSpecGraph;
  circuitJson?: unknown[];
  selectedComponentId: string | null;
  onSelectComponent: (id: string) => void;
}

export const CircuitJsonExplorer: React.FC<CircuitJsonExplorerProps> = ({
  spec,
  circuitJson,
  selectedComponentId,
  onSelectComponent,
}) => {
  const [uploadedElements, setUploadedElements] = useState<unknown[] | null>(null);
  const [selectedNet, setSelectedNet] = useState<string | null>(null);

  const model = useMemo(() => {
    const raw = uploadedElements ?? circuitJson;
    if (raw && raw.length > 0) {
      return parseCircuitJsonToExplorer(raw);
    }
    return buildExplorerFromSpec(spec);
  }, [uploadedElements, circuitJson, spec]);

  const handleUploadCircuitJson = async (file: File | null) => {
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      if (Array.isArray(parsed)) {
        setUploadedElements(parsed);
        setSelectedNet(null);
      }
    } catch {
      // ignore invalid JSON file
    }
  };

  const w = model.boardWidthMm + 10;
  const h = model.boardHeightMm + 10;
  const vbX = -w / 2;
  const vbY = -h / 2;

  const activeComp = model.components.find(
    (c) => c.name === selectedComponentId || c.pcbComponentId === selectedComponentId,
  );

  return (
    <div className="bp-card">
      <div className="bp-row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div>
          <h4>Circuit JSON Pad &amp; Net Explorer (InteractiveHtmlBom Pattern)</h4>
          <span className="bp-muted">
            Source: <code>{model.source}</code> ({model.components.length} parts, {model.pads.length} pads, {model.traces.length} routed traces)
          </span>
        </div>
        <label className="bp-btn" style={{ display: 'inline-block' }}>
          Load circuit.json
          <input
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={(e) => void handleUploadCircuitJson(e.target.files?.[0] ?? null)}
          />
        </label>
      </div>

      {/* Net Filter Chips */}
      <div className="bp-row" style={{ flexWrap: 'wrap', margin: '8px 0' }}>
        <button
          className={`bp-tab ${selectedNet === null ? 'active' : ''}`}
          onClick={() => setSelectedNet(null)}
        >
          All Nets
        </button>
        {model.nets.slice(0, 12).map((net) => (
          <button
            key={net}
            className={`bp-tab ${selectedNet === net ? 'active' : ''}`}
            onClick={() => setSelectedNet((prev) => (prev === net ? null : net))}
          >
            {net}
          </button>
        ))}
      </div>

      <div className="bp-explorer-grid">
        {/* BOM Selector List */}
        <div style={{ maxHeight: 230, overflow: 'auto', border: '1px solid var(--bp-border)', borderRadius: 8, padding: 6, background: 'var(--bp-surface-2)' }}>
          {model.components.map((comp) => {
            const isSel = comp.name === selectedComponentId || comp.pcbComponentId === selectedComponentId;
            return (
              <div
                key={comp.pcbComponentId}
                onClick={() => onSelectComponent(comp.name)}
                style={{
                  padding: '5px 6px',
                  borderRadius: 6,
                  marginBottom: 4,
                  cursor: 'pointer',
                  fontSize: 12,
                  background: isSel ? 'var(--bp-accent-soft)' : 'var(--bp-surface)',
                  border: `1px solid ${isSel ? 'var(--bp-accent)' : 'var(--bp-border)'}`,
                }}
              >
                <strong>{comp.name}</strong> {comp.lcsc ? <span style={{ color: 'var(--bp-muted)' }}>({comp.lcsc})</span> : null}
                <div style={{ fontSize: 11, color: 'var(--bp-muted)' }}>{comp.mpn.slice(0, 22)}</div>
              </div>
            );
          })}
        </div>

        {/* Interactive 2D Board + Pad Highlighting */}
        <svg
          viewBox={`${vbX} ${vbY} ${w} ${h}`}
          style={{ width: '100%', height: 230, background: 'var(--bp-surface-2)', borderRadius: 8, border: '1px solid var(--bp-border)' }}
        >
          {/* Flip Y in SVG so +Y is up like PCB coordinates */}
          <g transform="scale(1, -1)">
            <rect
              x={-model.boardWidthMm / 2}
              y={-model.boardHeightMm / 2}
              width={model.boardWidthMm}
              height={model.boardHeightMm}
              rx="1.5"
              fill="#0b1d13"
              stroke="#22c55e"
              strokeWidth="0.35"
            />
            {model.traces.map((tr) => {
              const netHit = selectedNet && tr.netName === selectedNet;
              const pts = tr.points.map((p) => `${p.x},${p.y}`).join(' ');
              return (
                <polyline
                  key={tr.id}
                  fill="none"
                  points={pts}
                  stroke={netHit ? '#fbbf24' : tr.layer === 'bottom' ? '#1d4ed8' : '#dc2626'}
                  strokeWidth={netHit ? 0.45 : 0.18}
                  opacity={selectedNet && !netHit ? 0.2 : 0.85}
                />
              );
            })}
            {model.components.map((comp) => {
              const isSel = comp.name === selectedComponentId || comp.pcbComponentId === selectedComponentId;
              return (
                <g key={comp.pcbComponentId} onClick={() => onSelectComponent(comp.name)} style={{ cursor: 'pointer' }}>
                  <rect
                    x={comp.x - comp.width / 2}
                    y={comp.y - comp.height / 2}
                    width={comp.width}
                    height={comp.height}
                    fill={isSel ? 'rgba(56,189,248,0.22)' : 'rgba(30,41,59,0.5)'}
                    stroke={isSel ? '#38bdf8' : '#64748b'}
                    strokeWidth={isSel ? 0.4 : 0.2}
                  />
                </g>
              );
            })}
            {model.pads.map((pad) => {
              const compHit = activeComp && pad.pcbComponentId === activeComp.pcbComponentId;
              const netHit = selectedNet && pad.netName === selectedNet;
              const highlighted = Boolean(compHit || netHit);
              return (
                <rect
                  key={pad.id}
                  x={pad.x - pad.width / 2}
                  y={pad.y - pad.height / 2}
                  width={Math.max(0.4, pad.width)}
                  height={Math.max(0.4, pad.height)}
                  fill={netHit ? '#fbbf24' : compHit ? '#38bdf8' : pad.kind === 'tht' ? '#34d399' : '#cbd5e1'}
                  opacity={selectedNet || activeComp ? (highlighted ? 1 : 0.25) : 0.85}
                >
                  <title>{`${pad.pinLabel}${pad.netName ? ` (${pad.netName})` : ''} @ (${pad.x.toFixed(2)}, ${pad.y.toFixed(2)} mm)`}</title>
                </rect>
              );
            })}
          </g>
        </svg>
      </div>
    </div>
  );
};
