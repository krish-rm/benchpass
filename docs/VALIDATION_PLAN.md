# BenchPass Pre-Build Validation Plan (`PRD §7.3`)

Run these **Lean Validation Experiments (`E1–E4`)** alongside the **6 Architecture Spikes (`E6`)** before committing to full platform engineering.

---

## Experiment Tracker

| ID | Experiment | Target Cohort | Success Signal | Status |
|---|---|---|---|---|
| **E1** | **Spec Audit Concierge** | 5 real AI-generated hardware specs | ≥ 4/5 founders confirm found issues would have wasted money/time | `PENDING` |
| **E2** | **Wizard-of-Oz Socratic Bench** | 5 novices following `G-2` (measure first) on a real bring-up | ≥ 3/5 reach clean power-on + smoke test in one session | `PENDING` |
| **E3** | **Fab Lab Brief Test** | 3 Fab Lab mentors reviewing handwritten 1-page handoff brief | ≥ 2/3 would approve machine time from the brief alone | `PENDING` |
| **E4** | **Fail-Fast Threshold Test** | 3 founders defining numeric kill criteria before testing | ≥ 2/3 run bench test and honor threshold | `PENDING` |
| **E6** | **6 Technical Spikes (`PRD §4.6`)** | Engineering verification in `spikes/` | Zero unresolved blockers on core loop; named fallback for any blocked spike | `IN PROGRESS (4 PASS, 2 pending physical JLCPCB/ESP32-S3 check)` |

---

## Locked Assumptions (`PRD §7.4` — Confirmed 2026-12-11)

1. **Target fab for MVP export presets:** `JLCPCB` only for MVP (Indian local fabs such as LionCircuits / PCB Power deferred to V1).
2. **Browser support:** `Chromium-only` desktop (Chrome/Edge for Web Serial + Web Bluetooth) for MVP, with manual paste-log fallback.
3. **Dogfood benchmark capstone:** `ESP32-S3 + 6-axis IMU + I2C haptic driver + single-cell LiPo` wearable capstone.
