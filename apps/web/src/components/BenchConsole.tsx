import React, { useRef, useState } from 'react';
import { BOARD_PROFILES, inferMcuFamily, type ProjectSpecGraph } from '@benchpass/schemas';
import { diffI2cScan, type ImuStats } from '../lib/serial.js';
import { connectBleUartStream, isWebBluetoothSupported, type BleStreamSession } from '../lib/ble.js';

interface BenchConsoleProps {
  spec: ProjectSpecGraph;
  powerOnUnlocked: boolean;
  imuStats: ImuStats;
  rawLines: string[];
  onPushSerialText: (text: string, source?: 'web_serial' | 'web_bluetooth' | 'manual_upload') => void;
}

function buildSampleLogForSpec(spec: ProjectSpecGraph): string {
  const mcuFamily = inferMcuFamily(spec);
  const i2cAddrs: string[] = [];
  for (const b of spec.buses) {
    if (b.type !== 'I2C') continue;
    for (const m of b.members) {
      if (m.address) i2cAddrs.push(m.address.toLowerCase());
    }
  }
  const addrList = i2cAddrs.join(', ');
  return [
    `BENCHPASS_BOOT fw=0.1.0 target=${mcuFamily}`,
    ...(addrList ? [`I2C_FOUND: ${addrList}`] : []),
    'SOIL_MV=1420 TEMP=24.6 HUM=58.2 CO2=580 AUDIO_DB=28 AUDIO_KHZ=16 VBAT_MV=3890',
    ...Array.from({ length: 120 }, (_, i) => `IMU,${i},${i * 10000},0.02,-0.01,9.81,0.001,0.000,-0.002`),
  ].join('\n');
}

export const BenchConsole: React.FC<BenchConsoleProps> = ({
  spec,
  powerOnUnlocked,
  imuStats,
  rawLines,
  onPushSerialText,
}) => {
  const [pasteLog, setPasteLog] = useState('');
  const [showAllPorts, setShowAllPorts] = useState(true);
  const [serialCmd, setSerialCmd] = useState('s');
  const [serialStatus, setSerialStatus] = useState<'disconnected' | 'connected' | 'unsupported'>(
    typeof navigator !== 'undefined' && 'serial' in navigator ? 'disconnected' : 'unsupported',
  );
  const [bleStatus, setBleStatus] = useState<'disconnected' | 'connected' | 'unsupported'>(
    isWebBluetoothSupported() ? 'disconnected' : 'unsupported',
  );
  const [bleDeviceName, setBleDeviceName] = useState<string>('');
  const [bridgeStatus, setBridgeStatus] = useState<'disconnected' | 'connected' | 'error'>('disconnected');
  const writerRef = useRef<WritableStreamDefaultWriter<Uint8Array> | null>(null);
  const bleSessionRef = useRef<BleStreamSession | null>(null);
  const bridgeWsRef = useRef<WebSocket | null>(null);

  const mcuFamily = inferMcuFamily(spec);
  const profile = BOARD_PROFILES[mcuFamily];
  const i2cDiff = diffI2cScan(spec, imuStats.i2cFoundAddresses);
  const metricEntries = Object.entries(imuStats.latestMetrics);

  const connectWebSerial = async () => {
    const navSerial = (navigator as unknown as {
      serial?: {
        requestPort: (opts?: { filters?: Array<{ usbVendorId?: number }> }) => Promise<{
          open: (opts: { baudRate: number }) => Promise<void>;
          readable?: ReadableStream<Uint8Array>;
          writable?: WritableStream<Uint8Array>;
        }>;
      };
    }).serial;

    if (!navSerial) {
      setSerialStatus('unsupported');
      return;
    }

    try {
      const filters =
        !showAllPorts && profile.usbVendorIds.length > 0
          ? profile.usbVendorIds.map((usbVendorId) => ({ usbVendorId }))
          : undefined;
      const port = await navSerial.requestPort(filters ? { filters } : undefined);
      await port.open({ baudRate: profile.defaultBaud });
      setSerialStatus('connected');

      if (port.writable) {
        writerRef.current = port.writable.getWriter();
      }

      const reader = port.readable?.getReader();
      if (!reader) return;
      const decoder = new TextDecoder();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) onPushSerialText(decoder.decode(value, { stream: true }), 'web_serial');
      }
    } catch {
      writerRef.current = null;
      setSerialStatus('disconnected');
    }
  };

  const connectBle = async () => {
    try {
      const session = await connectBleUartStream({
        onText: (chunk) => onPushSerialText(chunk, 'web_bluetooth'),
        onDisconnect: () => {
          bleSessionRef.current = null;
          setBleStatus('disconnected');
        },
      });
      bleSessionRef.current = session;
      setBleDeviceName(session.deviceName);
      setBleStatus('connected');
    } catch {
      bleSessionRef.current = null;
      setBleStatus(isWebBluetoothSupported() ? 'disconnected' : 'unsupported');
    }
  };

  const connectLocalBridge = () => {
    try {
      bridgeWsRef.current?.close();
      const ws = new WebSocket('ws://127.0.0.1:8765');
      ws.onopen = () => setBridgeStatus('connected');
      ws.onmessage = (ev) => {
        if (typeof ev.data === 'string' && ev.data) {
          onPushSerialText(ev.data, 'web_serial');
        }
      };
      ws.onerror = () => setBridgeStatus('error');
      ws.onclose = () => setBridgeStatus((prev) => (prev === 'error' ? 'error' : 'disconnected'));
      bridgeWsRef.current = ws;
    } catch {
      setBridgeStatus('error');
    }
  };

  const sendSerialCommand = async (cmd: string) => {
    if (!writerRef.current) return;
    await writerRef.current.write(new TextEncoder().encode(`${cmd}\n`));
  };

  return (
    <aside className="bp-pane">
      <div className="bp-scroll">
        <div className="bp-card">
          <div className="bp-row" style={{ justifyContent: 'space-between' }}>
            <h3>USB Device Reader</h3>
            <span className={`bp-pill ${serialStatus === 'connected' ? 'ok' : 'warn'}`}>
              {serialStatus === 'connected' ? 'Connected' : serialStatus === 'unsupported' ? 'Use Chrome/Edge' : 'Not Connected'}
            </span>
          </div>
          <p className="bp-muted" style={{ margin: '4px 0 8px 0' }}>
            Board: <strong>{profile.displayName}</strong>
          </p>
          {!powerOnUnlocked && (
            <div className="bp-hint">
              Finish Step 3 safety checks first so USB connection unlocks safely.
            </div>
          )}
          <label style={{ fontSize: 12, color: 'var(--bp-muted)', display: 'flex', gap: 6, alignItems: 'center', marginBottom: 8 }}>
            <input
              type="checkbox"
              checked={showAllPorts}
              onChange={(e) => setShowAllPorts(e.target.checked)}
            />
            Show all USB ports (recommended)
          </label>
          <div className="bp-row" style={{ flexWrap: 'wrap' }}>
            <button
              className="bp-btn primary"
              disabled={!powerOnUnlocked || serialStatus === 'unsupported'}
              onClick={connectWebSerial}
            >
              Plug &amp; Connect USB
            </button>
            <button
              className="bp-btn"
              disabled={!powerOnUnlocked || bleStatus === 'unsupported'}
              onClick={() => void (bleStatus === 'connected' ? bleSessionRef.current?.disconnect() : connectBle())}
              title={bleStatus === 'unsupported' ? 'Web Bluetooth requires Chrome/Edge' : 'Connect via Nordic UART BLE'}
            >
              {bleStatus === 'connected' ? `BLE: ${bleDeviceName} (Disconnect)` : 'Connect BLE'}
            </button>
            <button
              className="bp-btn"
              disabled={!powerOnUnlocked}
              onClick={() => onPushSerialText(buildSampleLogForSpec(spec) + '\n', 'manual_upload')}
            >
              Try Demo Data
            </button>
          </div>
          {serialStatus === 'connected' && (
            <div className="bp-row" style={{ marginTop: 8 }}>
              <input
                className="bp-input"
                style={{ width: 90 }}
                value={serialCmd}
                onChange={(e) => setSerialCmd(e.target.value)}
                placeholder="s / t / 1"
              />
              <button className="bp-btn" onClick={() => void sendSerialCommand(serialCmd)}>
                Send
              </button>
              <button className="bp-btn" onClick={() => void sendSerialCommand('s')}>
                Run Check &apos;s&apos;
              </button>
            </div>
          )}
        </div>

        <div className="bp-card">
          <h4>Did Your Sensors Respond?</h4>
          {i2cDiff.expected.length === 0 ? (
            <>
              <p className="bp-muted">
                Bus type: Direct I2S / GPIO (no I2C scan required)
              </p>
              <p className="bp-muted">
                Detected over USB: {imuStats.bootBannerSeen ? 'Board booted & streaming cleanly' : 'Waiting for connection...'}
              </p>
              <span className={`bp-pill ${imuStats.bootBannerSeen ? 'ok' : 'warn'}`}>
                {imuStats.bootBannerSeen ? 'BOARD & STREAM ACTIVE ✓' : 'WAITING'}
              </span>
            </>
          ) : (
            <>
              <p className="bp-muted">
                Expected parts: {i2cDiff.expected.map((e) => `${e.address} (${e.componentId})`).join(', ')}
              </p>
              <p className="bp-muted">
                Detected over USB: {i2cDiff.found.length ? i2cDiff.found.join(', ') : 'Waiting for connection...'}
              </p>
              <span className={`bp-pill ${i2cDiff.matched ? 'ok' : i2cDiff.found.length ? 'bad' : 'warn'}`}>
                {i2cDiff.matched ? 'ALL SENSORS FOUND ✓' : i2cDiff.found.length ? 'MISSING / MISMATCH' : 'WAITING'}
              </span>
            </>
          )}
        </div>

        <div className="bp-card">
          <h4>Live Readings</h4>
          <div className="bp-telemetry-grid">
            <div>Frames: <strong>{imuStats.receivedCount}</strong></div>
            <div>Speed: <strong>{imuStats.effectiveHz} Hz</strong></div>
            <div>Dropped: <strong>{imuStats.droppedCount} ({imuStats.dropPct}%)</strong></div>
            <div>Board Boot: <strong>{imuStats.bootBannerSeen ? 'Yes' : 'No'}</strong></div>
          </div>
          {metricEntries.length > 0 && (
            <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {metricEntries.map(([k, v]) => (
                <span key={k} className="bp-pill ok">
                  {k}: {v}
                </span>
              ))}
            </div>
          )}
        </div>

        <details className="bp-details">
          <summary>Paste Output / Local Bridge (No USB / Firefox)</summary>
          <div className="bp-row" style={{ marginTop: 8, marginBottom: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="bp-btn"
              disabled={!powerOnUnlocked}
              onClick={connectLocalBridge}
            >
              {bridgeStatus === 'connected' ? 'Bridge Connected ✓' : 'Connect Local Bridge (:8765)'}
            </button>
            <span className="bp-muted" style={{ fontSize: 11.5 }}>
              Run <code>node scripts/serial-bridge.mjs</code>
            </span>
          </div>
          <textarea
            className="bp-textarea"
            rows={4}
            style={{ marginTop: 8 }}
            placeholder="Paste Arduino Serial Monitor output here..."
            value={pasteLog}
            onChange={(e) => setPasteLog(e.target.value)}
          />
          <button
            className="bp-btn"
            style={{ marginTop: 6 }}
            disabled={!pasteLog.trim()}
            onClick={() => {
              onPushSerialText(pasteLog + '\n', 'manual_upload');
              setPasteLog('');
            }}
          >
            Load Pasted Log
          </button>
          <pre style={{ fontSize: 11, margin: '8px 0 0 0', maxHeight: 100, overflow: 'auto', color: 'var(--bp-muted)' }}>
            {rawLines.slice(-10).join('\n') || 'No lines captured yet.'}
          </pre>
        </details>
      </div>
    </aside>
  );
};
