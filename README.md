# BenchPass

**Test your hardware idea safely on a desk before building custom PCBs or booking lab equipment.**

Many hardware ideas stall for weeks because people jump straight from AI notes or a rough sketch into custom PCB design or Fab Lab queues—only to hit missing parts, wiring mistakes, brownouts, or burned boards.

BenchPass guides you through a simple, step-by-step browser workspace so you can buy the right off-the-shelf modules, prove your idea works on a breadboard over USB, and only then generate PCB, 3D enclosure, and Fab Lab handoff files.

**Live App:** [https://benchpass.vercel.app](https://benchpass.vercel.app)

---

## How It Works (6 Simple Steps)

1. **Describe Your Idea & Get a Shopping List**
   Type what you want to build in plain English (or paste notes from ChatGPT/Claude). BenchPass checks component stock and builds a ready-to-buy shopping list of dev boards, sensor breakouts, wires, and safety gear—with distributor links (`Robu.in`, `LCSC`, `DigiKey`, `Mouser`) and CSV export.

2. **Test Power Limits Before Wiring**
   Run a quick in-browser power simulation to verify your battery or USB regulator can handle peak current without brownouts.

3. **Safety Checklist Before Power-On**
   Follow a guided multimeter check (continuity/shorts, polarity, supply limit, and LiPo safety). Software power-on stays locked until your readings are safe.

4. **Plug In Over USB & Verify Real Readings**
   Flash a starter sketch and read live serial sensor data right inside Chrome or Edge (no separate terminal tools required), then check whether your prototype meets your pass/fail goal. *(Includes a local bridge script if you prefer Firefox or Safari.)*

5. **Optional Custom PCB Files**
   Once the breadboard works, generate 2-layer PCB previews, Gerbers, BOM, and pick-and-place files ready for fabrication (JLCPCB-compatible).

6. **3D Case & 1-Page Fab Lab Brief**
   Generate a 3D-printable two-part enclosure (`.stl`) or laser-cut panel layout right in the browser, save your project snapshot, and export a clear 1-page handoff brief for a Fab Lab or makerspace technician.

---

## Built-In Starter Projects

You can start from your own idea or try any included example in one click:
- **Smart Plant Soil Monitor**
- **Chair / Collar Posture Clip**
- **Desk CO₂ Air Monitor**
- **Or any custom hardware idea** — type your goal in plain English to generate a tailored shopping list and validation plan

---

## Quick Start

### What You Need
- **Node.js 20+** and **npm**
- **Google Chrome** or **Microsoft Edge** (for direct USB serial connection in the browser)

### Run Locally
```bash
# 1. Install dependencies
npm install

# 2. Optional: copy .env.example to .env and add GEMINI_API_KEY
#    (Works offline with built-in coaching even without an API key)

# 3. Build and launch
npm run build
npm run dev
```

Open **http://127.0.0.1:5173** in Chrome or Edge.

### Run Checks
```bash
npm test            # Unit tests
npm run typecheck   # TypeScript checks
npm run e2e         # Full browser walkthrough test
```

### Non-Chromium Serial Bridge (Optional)
If you want to stream serial data into Firefox or Safari (or test without hardware attached):
```bash
node scripts/serial-bridge.mjs --demo
```

---

## Project Folders

- `apps/web/` — Browser workspace UI
- `apps/api/` — Local backend API (shopping list, stock lookup, PCB export, optional Gemini coaching)
- `packages/` — Core schemas, safety rules, and tutoring guardrails
- `workers/` — Optional Docker containers for `KiCad` DRC and `build123d` STEP CAD export
- `scripts/` — Dev launcher, serial bridge, and license attribution generator
- `docs/` — [PRD](docs/PRD_v0.1.md), [Open-Source Stack](docs/OPEN_SOURCE_STACK.md), and [Validation Plan](docs/VALIDATION_PLAN.md)
- `spikes/` — Technical feasibility prototypes
- [NOTICE](NOTICE) — Third-party open-source license attributions
