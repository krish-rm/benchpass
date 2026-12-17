# `workers/kicad-kibot` — Isolated `kicad-cli` / `KiBot` Worker

> **License Isolation (PRD §4.4):** Runs `KiCad` (`GPL-3.0`) and unmodified `KiBot` (`AGPL-3.0`) strictly in an isolated container invoked over HTTP (`POST /check`). Never link into `apps/web` or `apps/api`.

## Run With Docker

```bash
docker build -t benchpass-kicad-worker ./workers/kicad-kibot
docker run --rm -p 4101:4101 benchpass-kicad-worker
```

Set `KICAD_WORKER_URL=http://localhost:4101` before starting `@benchpass/api`.
When `KICAD_WORKER_URL` is unset (e.g., local Windows dev without Docker/KiCad), `@benchpass/api` runs structural RS-274X Gerber/Excellon checks and explicitly reports `kicadCliAvailable: false` rather than faking a KiCad DRC pass.
