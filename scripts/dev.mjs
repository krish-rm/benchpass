#!/usr/bin/env node
/**
 * Single-command local launcher for BenchPass (API :4000 + Web :5173).
 * Loads optional root .env variables, ensures @benchpass/api is built, and forwards Ctrl+C cleanly.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(ROOT, '.env');
const env = { ...process.env };

if (fs.existsSync(envPath)) {
  for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(k in env) && v) env[k] = v;
  }
}

const apiEntry = path.join(ROOT, 'apps', 'api', 'dist', 'index.js');
if (!fs.existsSync(apiEntry)) {
  console.log('[dev] Building @benchpass/api before startup...');
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const r = spawnSync(npmBin, ['run', 'build', '-w', '@benchpass/api'], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

const apiProc = spawn(process.execPath, [apiEntry], { cwd: ROOT, env, stdio: 'inherit' });
const viteBin = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const webProc = spawn(viteBin, ['vite', '--host', '127.0.0.1', '--port', '5173'], {
  cwd: path.join(ROOT, 'apps', 'web'),
  env,
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

function shutdown(code = 0) {
  if (!apiProc.killed) apiProc.kill();
  if (!webProc.killed) webProc.kill();
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
apiProc.on('exit', (c) => {
  if (c && c !== 0) shutdown(c);
});
webProc.on('exit', (c) => shutdown(c ?? 0));
