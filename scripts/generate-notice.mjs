import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NODE_MODULES = path.join(ROOT, 'node_modules');

async function detectLicenseFromDisk(pkgDir) {
  for (const fname of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license', 'LICENCE']) {
    try {
      const text = await fs.readFile(path.join(pkgDir, fname), 'utf8');
      if (/Permission is hereby granted, free of charge/i.test(text) || /\bMIT License\b/i.test(text)) {
        return 'MIT (from LICENSE file)';
      }
      if (/ISC License/i.test(text) || /Permission to use, copy, modify, and\/or distribute this software/i.test(text)) {
        return 'ISC (from LICENSE file)';
      }
      if (/Apache License\s*,?\s*Version 2\.0/i.test(text)) {
        return 'Apache-2.0 (from LICENSE file)';
      }
      if (/Redistribution and use in source and binary forms/i.test(text)) {
        return /neither the name of/i.test(text) ? 'BSD-3-Clause (from LICENSE file)' : 'BSD-2-Clause (from LICENSE file)';
      }
      if (/GNU LESSER GENERAL PUBLIC LICENSE/i.test(text)) {
        return 'LGPL (from LICENSE file)';
      }
      if (/GNU GENERAL PUBLIC LICENSE/i.test(text)) {
        return 'GPL (from LICENSE file)';
      }
    } catch {
      // try next filename
    }
  }
  return 'UNSPECIFIED';
}

async function collectPackages(dir, results = []) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return results;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.name.startsWith('@')) {
      await collectPackages(full, results);
      continue;
    }
    const pkgPath = path.join(full, 'package.json');
    try {
      const pkg = JSON.parse(await fs.readFile(pkgPath, 'utf8'));
      if (pkg.name && pkg.version) {
        let license =
          typeof pkg.license === 'string'
            ? pkg.license
            : pkg.license
              ? JSON.stringify(pkg.license)
              : await detectLicenseFromDisk(full);
        results.push({
          name: pkg.name,
          version: pkg.version,
          license,
          repository: typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url ?? '',
        });
      }
    } catch {
      // ignore non-package directory
    }
  }
  return results;
}

async function main() {
  const pkgs = await collectPackages(NODE_MODULES);
  const unique = new Map();
  for (const p of pkgs) {
    unique.set(`${p.name}@${p.version}`, p);
  }
  const sorted = [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));

  const lines = [
    '# BenchPass Third-Party Notices',
    '',
    `Generated automatically by \`scripts/generate-notice.mjs\` (${sorted.length} packages).`,
    '',
    '## Isolation & License Notes (`AGENTS.md §2.C`)',
    '- `replicad-opencascadejs` (`LGPL-2.1-only`) is loaded lazily in an isolated Web Worker (`apps/web/src/workers/enclosure.worker.ts`) with separable WASM asset.',
    '- `esptool-js` (`Apache-2.0`), `eecircuit-engine` (`MIT`), `three` (`MIT`), `@tscircuit/*` (`MIT`/`ISC`) are permissive packages attributed below.',
    '',
    '| Package | Version | License | Repository |',
    '|---|---|---|---|',
    ...sorted.map((p) => `| ${p.name} | ${p.version} | ${p.license.replace(/\|/g, '/')} | ${p.repository} |`),
    '',
  ];

  await fs.writeFile(path.join(ROOT, 'NOTICE'), lines.join('\n'), 'utf8');
  console.log(`Wrote NOTICE with ${sorted.length} third-party package attributions.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
