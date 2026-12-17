import { handleApiRoute } from './_api_bundle.mjs';

function readRawJsonBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      return req.body.length ? JSON.parse(req.body) : undefined;
    }
    return req.body;
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (chunks.length === 0) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function resolveRouteUrl(rawUrl) {
  const parsed = new URL(rawUrl ?? '/api/health', 'http://localhost');
  const bp = parsed.searchParams.get('__bp');
  if (bp !== null) {
    parsed.searchParams.delete('__bp');
    const qs = parsed.searchParams.toString();
    return `/api/${bp}${qs ? `?${qs}` : ''}`;
  }
  return rawUrl ?? '/api/health';
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    const method = req.method ?? 'GET';
    const body = method === 'POST' ? await readRawJsonBody(req) : undefined;
    const out = await handleApiRoute(method, resolveRouteUrl(req.url), body);
    res.statusCode = out.status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(out.body));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Internal server error' }));
  }
}
