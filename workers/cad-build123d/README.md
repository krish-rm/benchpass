# `workers/cad-build123d` — Parametric STEP / STL Worker (`Apache-2.0`)

Retained alongside browser `replicad` (`LGPL-2.1-only` Web Worker) for low-RAM fallback and authoritative **ISO 10303-21 `.step`** CAD exports (`PRD §4.2`, `Spike 5`).

## Run With Docker

```bash
docker build -t benchpass-cad-worker ./workers/cad-build123d
docker run --rm -p 4102:4102 benchpass-cad-worker
```

Set `CAD_WORKER_URL=http://localhost:4102` before starting `@benchpass/api`.
