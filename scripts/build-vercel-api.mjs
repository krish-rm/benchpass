import path from 'node:path';
import { createRequire } from 'node:module';

const requireFromApi = createRequire(path.resolve('apps/api/package.json'));
const esbuild = requireFromApi('esbuild');

await esbuild.build({
  entryPoints: ['apps/api/dist/index.js'],
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  outfile: 'api/_api_bundle.mjs',
  external: ['esbuild'],
  banner: {
    js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
  },
});

console.log('Built api/_api_bundle.mjs for Vercel');
