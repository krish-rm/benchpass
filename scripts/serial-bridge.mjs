#!/usr/bin/env node
/**
 * BenchPass Local Desktop WebSocket Serial Bridge (PRD §4.5 & §6.3).
 * Zero-dependency RFC-6455 WebSocket server on ws://127.0.0.1:8765 for browsers without Web Serial (Firefox/Safari).
 *
 * Usage:
 *   node scripts/serial-bridge.mjs --demo          # Stream simulated telemetry for testing
 *   node scripts/serial-bridge.mjs COM5 115200     # Bridge Windows COM5 at 115200 baud
 *   node scripts/serial-bridge.mjs /dev/ttyUSB0 115200
 */

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawn } from 'node:child_process';

const PORT = Number(process.env.BRIDGE_PORT ?? 8765);
const args = process.argv.slice(2);
const demoMode = args.includes('--demo') || args.length === 0;
const serialPort = !demoMode ? args[0] : null;
const baudRate = Number(args[1] ?? 115200);

const clients = new Set();

function encodeWsTextFrame(str) {
  const payload = Buffer.from(str, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function broadcastLine(line) {
  const frame = encodeWsTextFrame(line.endsWith('\n') ? line : `${line}\n`);
  for (const sock of clients) {
    if (!sock.destroyed) sock.write(frame);
  }
}

const server = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: true, service: 'benchpass-serial-bridge', demoMode, serialPort, baudRate }));
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash('sha1')
    .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest('base64');

  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n'),
  );
  clients.add(socket);
  socket.on('close', () => clients.delete(socket));
  socket.on('error', () => clients.delete(socket));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`BenchPass Serial Bridge listening on ws://127.0.0.1:${PORT} (${demoMode ? 'demo' : `${serialPort}@${baudRate}`})`);
});

if (demoMode) {
  let seq = 0;
  setInterval(() => {
    if (clients.size === 0) return;
    if (seq === 0) {
      broadcastLine('BENCHPASS_BOOT fw=0.1.0 target=desktop-bridge');
      broadcastLine('I2C_FOUND: 0x48, 0x76');
    }
    broadcastLine(`SOIL_MV=1420 TEMP=24.6 HUM=58.2 IMU,${seq},${seq * 10000},0.01,0.00,9.81,0,0,0`);
    seq++;
  }, 500);
} else if (serialPort) {
  if (process.platform === 'win32') {
    const psCmd = `$p = New-Object System.IO.Ports.SerialPort '${serialPort}',${baudRate},'None',8,'One'; $p.Open(); while ($true) { try { $l = $p.ReadLine(); Write-Output $l } catch {} }`;
    const child = spawn('powershell', ['-NoProfile', '-Command', psCmd]);
    child.stdout.on('data', (chunk) => broadcastLine(chunk.toString('utf8')));
    child.stderr.on('data', (chunk) => console.error('[serial-bridge]', chunk.toString('utf8')));
  } else {
    const stream = fs.createReadStream(serialPort, { encoding: 'utf8' });
    stream.on('data', (chunk) => broadcastLine(String(chunk)));
    stream.on('error', (err) => console.error('[serial-bridge]', err.message));
  }
}
