import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApiServer } from './server.js';

export * from './server.js';
export * from './stock-service.js';
export * from './kit-service.js';
export * from './spec-ingest.js';
export * from './worker-clients.js';
export * from './subcircuits.js';
export * from './v2-store.js';

function loadRootEnv(): void {
  const rootEnv = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.env');
  if (!fs.existsSync(rootEnv)) return;
  for (const raw of fs.readFileSync(rootEnv, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env) && val) process.env[key] = val;
  }
}

loadRootEnv();

const port = Number(process.env.PORT ?? 4000);
if (process.argv[1]?.endsWith('index.js')) {
  const server = createApiServer();
  server.listen(port, () => {
    console.log(`BenchPass API listening on http://localhost:${port}`);
  });
}
