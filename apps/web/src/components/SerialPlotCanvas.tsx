import React, { useEffect, useRef } from 'react';
import type { ValidationMetricGate } from '@benchpass/schemas';
import type { ImuStats } from '../lib/serial.js';

interface SerialPlotCanvasProps {
  metricGate: ValidationMetricGate;
  imuStats: ImuStats;
  currentValue: number;
  uiTheme: 'studio' | 'midnight';
}

/**
 * Live USB serial telemetry plot showing sample history relative to the Stage 4 (G3) pass threshold.
 */
export const SerialPlotCanvas: React.FC<SerialPlotCanvasProps> = ({
  metricGate,
  imuStats,
  currentValue,
  uiTheme,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const historyRef = useRef<number[]>([]);

  useEffect(() => {
    if (imuStats.receivedCount > 0 || currentValue > 0) {
      historyRef.current = [...historyRef.current.slice(-39), currentValue];
    }
  }, [imuStats.receivedCount, currentValue]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const styles = getComputedStyle(document.documentElement);
    const bg = styles.getPropertyValue('--bp-surface').trim() || (uiTheme === 'midnight' ? '#131a26' : '#fffdf8');
    const grid = styles.getPropertyValue('--bp-surface-2').trim() || (uiTheme === 'midnight' ? '#1b2434' : '#eae5d9');
    const accent = styles.getPropertyValue('--bp-accent').trim() || '#ea580c';
    const ok = styles.getPropertyValue('--bp-ok').trim() || '#15803d';
    const muted = styles.getPropertyValue('--bp-muted').trim() || '#52525b';

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = grid;
    ctx.lineWidth = 1;
    for (let y = 32; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    const threshold = Math.max(1, metricGate.threshold.value);
    const samples = historyRef.current.length > 0 ? historyRef.current : [currentValue];
    const peak = Math.max(threshold * 1.35, ...samples, 1);

    const yFor = (v: number) => h - 18 - (Math.max(0, v) / peak) * (h - 36);

    const threshY = yFor(threshold);
    ctx.strokeStyle = ok;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(0, threshY);
    ctx.lineTo(w, threshY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = ok;
    ctx.font = '12px monospace';
    ctx.fillText(`G3 Target (${metricGate.threshold.op} ${threshold} ${metricGate.metric.unit})`, 10, Math.max(14, threshY - 6));

    if (samples.length === 1) {
      const y = yFor(samples[0]);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(12, y);
      ctx.lineTo(w - 12, y);
      ctx.stroke();
    } else {
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      samples.forEach((val, idx) => {
        const x = 12 + (idx / Math.max(1, samples.length - 1)) * (w - 24);
        const y = yFor(val);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }

    ctx.fillStyle = muted;
    ctx.font = '12px monospace';
    ctx.fillText(`Live: ${currentValue} ${metricGate.metric.unit}`, w - 150, h - 6);
  }, [metricGate, imuStats.receivedCount, currentValue, uiTheme]);

  return (
    <canvas
      ref={canvasRef}
      width={560}
      height={165}
      style={{
        width: '100%',
        height: 165,
        borderRadius: 8,
        border: '1px solid var(--bp-border)',
        background: 'var(--bp-surface)',
      }}
      aria-label="Live USB serial telemetry plot"
    />
  );
};
