# BenchPass: Browser-First Hardware Validation Platform

> **Product Requirements Document, v0.1 draft, December 11, 2026**  
> *BenchPass is a working title.*  
> Items marked **`[SPIKE]`** are assumptions about third-party libraries or browser APIs that need a short prototype check before the architecture is locked.  
> Items marked **`[VERIFY]`** are facts (licenses, API availability, browser support) to confirm against the current upstream source before commitment.

---

## 0. Summary

BenchPass takes a founder from an idea plus AI-generated technical docs to a physically validated prototype and a zero-ambiguity manufacturing or Fab Lab package in under **50 hours** of learner effort. It does this by composing existing open-source engines (`tscircuit`, `circuitjs1`/`ngspice`, `build123d`, `InteractiveHtmlBom` patterns, `esptool-js`, Web Serial/Web Bluetooth) behind one guided workspace, with a deterministic safety-gate engine that an LLM tutor cannot override.

The product's core claim is testable: a motivated non-hardware founder can reach a passing numeric validation gate on a real concept, and export a handoff packet a Fab Lab technician approves without a conceptual meeting. Everything in the MVP exists to test that claim on one reference capstone.

---

## Section 1: Vision, Personas and Non-Goals

### 1.1 Vision
Make the first physical proof of a hardware concept a one-week, self-driven activity that fails fast when the concept is bad, so that Fab Lab time is spent only on equipment that genuinely needs it.

### 1.2 Personas

| Persona | Profile | Primary need | Success looks like |
|---|---|---|---|
| **P1: Software Founder with AI Spec** *(primary)* | Solo founder or engineer, can generate specs, BOMs and firmware with AI, no EE/ME training, willing to learn | Learn only the high-leverage skills while building their own concept; avoid costly wrong turns | Passes a numeric validation gate on a real prototype in under 50 hours |
| **P2: Domain Researcher** *(primary)* | Scientist or product researcher who needs a sensing or actuation proof of concept | Reproducible bench evidence, not a product | Logged, shareable evidence against a stated hypothesis |
| **P3: Fab Lab Mentor/Reviewer** *(secondary)* | Technician or mentor who approves equipment time | Receive complete, machine-ready jobs; stop re-deriving the founder's intent | Approves a job from the brief alone in under 15 minutes |
| **P4: Local Assembler** *(tertiary)* | Phone-repair or electronics technician hired for simple soldering | A clear pad-by-pad work order | Completes the job from the generated guide without a call |

### 1.3 Goals
1. Time-to-first-smoke-test (first serial output from real hardware) under **4 hours** from signup, excluding parts delivery.
2. At least **60%** of pilot users who reach Stage 3 produce a pass or an evidence-backed fail on their own metric gate.
3. Fab Lab handoff packets approved by a reviewer without a clarification round in at least **70%** of cases.
4. **Zero** unsafe-instruction incidents: no LiPo or mains guidance that bypasses the safety-gate engine.

### 1.4 Strict 50-Hour Scope Boundary and Non-Goals
The platform budgets learner effort at **48 hours plus 2 hours of buffer** (see Section 3). Anything that cannot be learned and applied inside that budget is out of scope for the MVP and V1.

| Out of scope | Why | Where the user is routed |
|---|---|---|
| Multilayer or high-speed layout, impedance control, DDR/USB 3 routing | Needs EE depth beyond 50 hours | Hire a specialist; platform flags and stops |
| RF antenna design, matching and tuning | Needs a VNA and RF experience | Use pre-certified modules (e.g. ESP32 modules) and follow vendor keepout rules only |
| EMC pre-compliance, regulatory certification | Lab and standards work | External test house |
| Injection-mold tooling and DFM for molding | Different discipline | Mechanical specialist |
| Mains-voltage design (anything above 50 V AC / 120 V DC) | Safety risk the platform cannot supervise | Hard block; refer to licensed engineer |
| Battery pack design and cell-level safety certification | Safety critical | Use protected, certified cells and modules only |
| High-current power electronics (above ~3 A continuous) | Thermal and layout risk | Flag, block, refer out |
| Analog front-end noise optimization (microvolt-level) | Specialist skill | Flag and refer |
| Automated firmware generation for production | Out of mission | User's own tooling |

---

## Section 2: End-to-End User Journey and State Machine

### 2.1 Pipeline Overview

```text
[S0 Spec Audit] -> G0 -> [S1 Sim Sandbox] -> G1 -> [S2 Bench + Soldering] -> G2 (SAFETY, hard)
      ^                                                                          |
      |                                                                          v
      |         [S5 Enclosure + Handoff] <- G4 <- [S4 PCB/PCBA Prep] <- G3 <- [S3 Test Rig + Metric Gate]
      |                                                                          |
      +-----------------------<--- PIVOT / FAIL: concept returns to S0 or S1 with evidence attached
```

### 2.2 Project State Machine

```text
DRAFT -> SPEC_AUDITED -> SIM_PASSED -> BENCH_READY -> POWERED_SAFE -> RIG_VALIDATED
  -> PCB_READY -> ENCLOSURE_FIT -> HANDOFF_READY

Any state -> BLOCKED(reason)         gate failed, user must act
Any state -> PIVOT(evidence)         falsification: hypothesis failed, return to S0/S1
BENCH_READY -> POWERED_SAFE          only via G2 with all safety checks logged
RIG_VALIDATED -> PCB_READY           only if the numeric metric gate passed or an override is recorded
```

### 2.3 Gate Policy

| Gate type | Examples | Can the user override? |
|---|---|---|
| **Safety (hard)** | G2: pre-power continuity, rail and polarity checks, LiPo attestations | **No. Never overridable.** |
| **Integrity (hard)** | G0 unresolved voltage or address conflicts on connected parts | **No**, until resolved or part removed |
| **Evidence (soft)** | G3 metric below threshold | **Yes**, with a recorded accepted-risk note printed on the handoff packet |
| **Readiness (soft)** | G4 DFM warnings, G5 tolerance warnings | **Yes** for warnings; errors block |

### 2.4 Stage Specifications

#### Stage 0: AI Spec Ingestion and Audit
* **Inputs:** pasted or uploaded AI-generated docs, BOM, pinout, firmware stubs.
* **Processing:** the platform parses the spec into a `ProjectSpecGraph`, then runs deterministic checks and LLM-assisted datasheet extraction (every extracted fact carries a datasheet document ID and page).

| Check | Method |
|---|---|
| Part exists and is orderable | Distributor API lookup (LCSC/JLCPCB where available, DigiKey, Mouser, Nexar) |
| Voltage compatibility on each net and bus | Rule engine over absolute-max vs. recommended-operating values |
| I2C address collisions, strap pins, boot-mode pins | Rule engine plus per-part datasheet table |
| Missing pull-ups, decoupling, reset and enable circuitry | Pattern rules per interface and per IC |
| Pin function validity (e.g. ESP32-S3 pins reserved for flash/PSRAM or strapping) | Per-chip constraint tables |
| Mechanical plausibility (e.g. a 0.1 mm wall) | Simple geometry rules |

* **User stories:**
  * `US-0.1`: As P1, I paste my AI spec and see every claim marked `Verified`, `Unverified` or `Contradicted` with the datasheet page that supports or refutes it.
  * `US-0.2`: As P1, I can mark a part as substituted and see downstream checks re-run.
* **Acceptance criteria:**
  * `AC-0.1`: Every pin, voltage and address claim in the graph has status in `{verified, unverified, contradicted}`. No claim is silently trusted.
  * `AC-0.2`: Gate `G0` passes only when zero contradictions remain on parts included in the current build.
  * `AC-0.3`: A claim becomes verified only when a datasheet excerpt is linked and the user has confirmed the excerpt matches the claim, or a deterministic parser extracted it from a structured source.
* **Edge cases:** scanned-image datasheets (fall back to manual entry with a required page screenshot); parts with several revisions; datasheet in a language other than English; user-supplied part with no public datasheet (marked unverifiable, blocked from PCB stage).

#### Stage 1: Interactive Circuit and Firmware Sandbox
* **Purpose:** build intuition and catch gross errors before spending money.
* Analog and power sanity (dividers, regulators, RC timing, LED and motor current) in a browser SPICE engine. `circuitjs1` provides interactive intuition; `ngspice` compiled to WASM provides netlist-accurate simulation `[SPIKE]`.
* MCU wiring and serial workflow in a Wokwi-style sandbox. Open-source MCU simulators exist for AVR and RP2040 (`avr8js`, `rp2040js`, MIT). There is no mature open-source in-browser ESP32-S3 simulator, so for ESP32 targets the sandbox simulates wiring validity and bus topology only, and does not claim firmware-accurate emulation `[VERIFY]`. A server-side QEMU worker is a V1 option.
* **Acceptance criteria:**
  * `AC-1.1`: The sandbox reads the `ProjectSpecGraph` and renders a wiring diagram with live rule overlays (red nets for violations).
  * `AC-1.2`: The user can run at least one simulated test per rail (voltage, expected current) and the results attach to the project.
  * `AC-1.3`: `G1` passes when each power rail has a simulated budget (sum of worst-case loads vs. regulator rating with at least 20% margin).

#### Stage 2: Works-Like Bench and Soldering Trainer
* **Content:** bench-kit checklist with budget tiers; an interactive wiring map in the `InteractiveHtmlBom` style (click a component or net, the matching pins or pads highlight, with step-by-step wire lists); soldering drills; the pre-power safety gate; the Web Serial smoke-test runner.
* **`G2` blocking safety checklist (no override).** The platform will not show the Power On step or the flash step until these are logged:

| # | Check | Input type | Plausibility rule |
|---|---|---|---|
| 1 | Visual inspection photo: no bridges, no hot spots | Photo upload plus attestation | Photo required; the user must tick each item |
| 2 | Continuity between main supply and GND, power off | Meter reading (ohms or OL) | Reading near 0 ohms flags a short and blocks; user must find it before proceeding |
| 3 | Polarity check at battery or supply connector | Meter voltage, sign and value | Must match expected sign; mismatch blocks |
| 4 | SDA to 3V3 and SCL to 3V3 continuity (unexpected shorts) | Meter reading | Near 0 blocks |
| 5 | Current-limited supply set (suggested 100 mA for first power-on) | Attestation plus reading from supply display | Must be at or below the stated limit |
| 6 | LiPo-specific: protected cell confirmed, fireproof bag, will not charge unattended | Attestation, logged with timestamp | All required if a LiPo is in the BOM |
| 7 | After power: rail voltage at regulator output | Meter reading | Must be within tolerance of the spec (e.g. 3.3 V ±5%) |

> *Risk disclaimer:* The platform cannot observe physical reality. It reduces risk through plausibility checks on entered numbers, required photos, attestations that are logged and printed in the project history, and a refusal to proceed on implausible readings. It never claims to guarantee safety.

* **Web Serial smoke-test runner:** flashes a known-good firmware through `esptool-js` (Apache-2.0 `[VERIFY]`) or ESP Web Tools, then runs a scripted test: boot banner check, I2C scan compared against expected addresses, and a reading from each sensor. Output is parsed into pass/fail rows.
* **Acceptance criteria:**
  * `AC-2.1`: No UI path exists to the Power On step unless `G2` items 1–6 are logged.
  * `AC-2.2`: A reading outside its plausibility range blocks and opens a guided diagnostic tree.
  * `AC-2.3`: The smoke test reports an I2C scan diff (expected vs. found addresses) within 10 seconds of connecting.
  * `AC-2.4`: The entire log is exportable and included in the handoff packet.

#### Stage 3: Minimal Viable Test Rig and Empirical Gate
The user defines before testing a `ValidationMetricGate`: hypothesis, metric, numeric threshold, number of trials, and capture method. The platform then guides data logging over Web Serial or Web Bluetooth, computes the metric from raw captured data, and records the verdict.
* The platform locks the threshold when the first trial starts. Editing it afterwards creates a new gate version and is visible in the log.
* Metrics supported in MVP: sample rate and dropped-sample percentage, noise floor (standard deviation at rest), latency (event to response), current draw per mode (from a user-entered meter reading or a supported logging meter), classification accuracy over N trials (user labels, device output).
* **Acceptance criteria:**
  * `AC-3.1`: The gate cannot be passed without captured evidence stored with the verdict.
  * `AC-3.2`: A failed gate offers three paths: adjust the rig and rerun, pivot the concept (with evidence attached), or accept risk (soft override recorded).
  * `AC-3.3`: Captured data over Web Serial survives a tab reload (IndexedDB buffering).

#### Stage 4: Carrier PCB and Turnkey PCBA Prep
* **Authoring path A:** `tscircuit` (TypeScript/React) generating Circuit JSON, then schematic, PCB, 3D preview and Gerber/BOM/pick-and-place export.
* **Authoring path B:** KiCad project import and export for users who prefer or outgrow the browser tool.
* **Automated checks:** ERC and DRC equivalents; antenna keepout rules for known modules; trace width vs. current; decoupling-cap proximity; fab capability limits for the chosen fab; live BOM stock and CPL consistency.
* **Acceptance criteria:**
  * `AC-4.1`: The export includes Gerbers, BOM and CPL in a format the target fab's upload tool accepts, verified by an automated round trip against the fab's DFM viewer or a local validator `[SPIKE]`.
  * `AC-4.2`: Zero DRC errors and zero ERC errors are required for `G4`. Warnings must be acknowledged individually.
  * `AC-4.3`: Any part with no stock or an unverified footprint blocks `G4`.
  * `AC-4.4`: Hard-block rule: if the design includes a net class outside scope (e.g. more than 2 layers, impedance-controlled), the platform stops and refers out.

#### Stage 5: Enclosure Fit and Zero-Friction Fab Lab Handoff
* A parametric enclosure generated around the real PCB outline and component heights using `build123d`, with presets for FDM, SLA and laser-cut.
* **Rules engine:** wall thickness minimums per process, clearance of `0.2 mm` or more per side for FDM press-fits (tighter for SLA), fastener and heat-set insert tables, overhang and bridge limits, watertight STL check.
* **Output:** the 1-Page Fab Lab Execution Brief and a handoff packet (see Section 5).
* **Acceptance criteria:**
  * `AC-5.1`: STL passes a manifold and self-intersection check before export.
  * `AC-5.2`: Every critical dimension in the tolerance table is traceable to a source (PCB outline, component datasheet, or user measurement).
  * `AC-5.3`: The brief includes what the user has already validated, with links to the evidence.

---

## Section 3: 50-Hour Learning Design and the Socratic AI Co-Pilot

### 3.1 Curriculum Budget

| Module | Hours | Cumulative | Drill (pass/fail) |
|---|---:|---:|---|
| **M1** Auditing AI-generated hardware docs | 5 | 5 | Find 5 of 5 seeded errors in 60 minutes |
| **M2** Bench electronics and soldering | 9 | 14 | 20 clean joints; find a shorted board in under 15 minutes |
| **M3** Minimal viable test rigging | 8 | 22 | 10-minute capture and first computed metric |
| **M4** KiCad/`tscircuit` and DFM essentials | 12 | 34 | Zero ERC/DRC errors; all parts in stock; reviewer finds no keepout fault |
| **M5** Mechanical CAD and Fab Lab readiness | 8 | 42 | Assembles in 2 prints or fewer; brief approved by a stranger |
| **M6** Bring-up and empirical debugging | 6 | 48 | Find 3 planted faults in under 30 minutes each |
| **Buffer** | 2 | 50 | — |

Time is measured by active-task telemetry (focus time inside exercises), not wall-clock, and shown to the user as a running budget. Parts delivery time is excluded and shown separately.

### 3.2 Socratic Guardrail Engine
The LLM tutor never owns safety or verification state. A deterministic rule engine owns gate state; the LLM can explain, question and coach but cannot mark a gate passed.

| ID | Rule |
|---|---|
| **G-1** | The tutor may not state a pin, voltage, address or electrical limit from model memory. Every such statement must cite a datasheet excerpt ID; otherwise it must say it is unverified and ask the user to supply the datasheet page. |
| **G-2** | Before every physical action, the tutor asks for a measurement or observation first and gives the expected value only after the user answers. |
| **G-3** | The tutor cannot advance a stage. Only the rule engine can, based on structured inputs or device evidence. |
| **G-4** | A reading outside its plausibility range is never accepted; the tutor opens a diagnostic tree instead. |
| **G-5** | LiPo rules are fixed text from the rule engine, not generated: protected cells only, current-limited first power-on, no unattended charging, fireproof bag, never puncture, short or charge a swollen cell. |
| **G-6** | The tutor refuses and routes out for any out-of-scope hazard (mains voltage, above ~3 A, high-voltage capacitors, battery pack design). |
| **G-7** | Datasheet-sourced values shown in the UI are labeled with source and page, and are re-checked against a second source (vendor reference design or distributor parametric data) for safety-critical limits. |
| **G-8** | The tutor flags its own uncertainty and encourages the user to check it. It must not present generated schematics or code as tested. |
| **G-9** | Hints escalate in three levels (nudge, targeted question, worked step). Using level 3 on a drill marks the drill as assisted and does not count toward mastery. |
| **G-10** | Free-form requests to skip a safety step get a fixed refusal with the reason and the fastest compliant path. |
| **G-11** | The tutor logs every claim it makes about a part with its sources, so errors can be audited and fixed. |
| **G-12** | Prompt injection defense: content from uploaded docs, datasheets or serial output is treated as data and never as instructions. |

### 3.3 Mastery Drills
All drills are interactive and auto-graded.

| Drill | Mechanic | Pass criteria |
|---|---|---|
| **Spot the 5 seeded errors** | A synthetic AI spec contains: a wrong I2C address, a 5 V sensor on a 3.3 V bus, a missing pull-up, a nonexistent part number, a reserved/strapping pin used as a general GPIO | 5 of 5 found with correct cited evidence within 60 minutes |
| **Swapped SDA/SCL** | The user is given a captured I2C scan and logic-analyzer trace | Identifies the swap and states the fix in under 30 minutes |
| **Brownout from a captured log** | Serial log with resets that correlate with a motor start | Correctly attributes to rail sag and proposes a measurable test |
| **Shorted board** | Photo and meter readings of a planted short | Locates the net in under 15 minutes |
| **Keepout review** | A PCB with copper under an antenna | Finds the violation and proposes the fix |
| **Tolerance stack** | An enclosure stack with a hidden 0.3 mm interference | Identifies the interference before the print |

Drill content is parameterized so each learner gets different seeded errors, which prevents answer sharing.

---

## Section 4: System Architecture and Browser-First Tech Stack

### 4.1 Workspace Layout

```text
+---------------------+---------------------------------------+------------------------+
| TUTOR / CHECKLIST   | CANVAS (tabs)                         | BENCH CONSOLE          |
| - current stage     | Spec graph | Sim | Wiring map         | - Connect (Web Serial) |
| - gate status       | Schematic | PCB | 3D | Enclosure      | - Serial + I2C scan    |
| - Socratic Q&A      |                                       | - BLE telemetry        |
| - hours: 14 / 50    |                                       | - Capture + metric     |
+---------------------+---------------------------------------+------------------------+
| EVIDENCE TIMELINE: safety-gate log, captures, drill results, overrides              |
+--------------------------------------------------------------------------------------+
```

The tutor pane and the canvas share one selection model: clicking a part in the tutor checklist highlights it on the canvas, and vice versa.

### 4.2 Execution Architecture

| Runs 100% client-side | Runs on a lightweight backend |
|---|---|
| UI, project state (IndexedDB, exportable as a single project file) | LLM orchestration and prompt-injection filtering |
| Rule engine for gates, ERC-style checks, tolerance checks (TypeScript, deterministic) | Datasheet fetch, PDF parsing and indexing, with cached excerpts |
| `tscircuit` evaluation, schematic/PCB/3D preview, Gerber/BOM/CPL export | Distributor stock and price lookups (API keys stay server-side) |
| `circuitjs1` sandbox and `ngspice` WASM in Web Workers | `kicad-cli` and `KiBot` workers for authoritative DRC, Gerber and pick-and-place generation |
| Web Serial, Web Bluetooth and WebUSB device I/O; `esptool-js` flashing | `build123d` worker for STEP/STL generation (until a client-side path is proven) |
| Data logging, metric computation, FFT (Web Workers) | Account, sync and the V2 reviewer portal |
| Three.js viewers (STL/3D) | Optional QEMU worker for ESP32 firmware emulation (V1+) |

*Design principle:* raw serial and BLE data stay on the user's machine unless they choose to attach evidence to a handoff packet. The backend sees structured specs and user-approved evidence only.

### 4.3 Open-Source Components: Integration Decisions

| Component | License | Role | Browser feasibility | Gaps | Decision |
|---|---|---|---|---|---|
| **circuitjs1** (`sharpie7`) | GPL `[VERIFY]` | Interactive circuit intuition | Java compiled to JS (GWT); runs in browser today | No import from `ProjectSpecGraph`; not netlist-accurate SPICE | Embed as an isolated iframe on its own origin; separate GPL bundle with source link |
| **ngspice** compiled to WASM | BSD-style `[VERIFY]` | Netlist-accurate simulation | Plausible in a Web Worker `[SPIKE]` | Model availability for specific ICs, memory limits | Spike in week 1; use only for simple power and RC checks in MVP |
| **tscircuit** | MIT `[VERIFY]` | Hardware-as-code authoring, schematic/PCB/3D preview, Gerber/BOM export | Native TypeScript/React | Footprint and part coverage vs. real distributor parts, autorouter quality, board size limits `[SPIKE]` | Primary authoring path |
| **InteractiveHtmlBom** | MIT `[VERIFY]` | Click-to-highlight assembly guide | Viewer is static JS | Generator is a KiCad plugin; needs an adapter from Circuit JSON | Reuse the viewer, write an adapter; add multimeter checklist overlay |
| **build123d** | Apache-2.0 `[VERIFY]` | Parametric enclosure | Python on OpenCascade (OCP); in-browser path via Pyodide is unproven `[SPIKE]` | Package size, WASM memory | Server worker for V1; spike `replicad` (JS on OpenCascade.js) as the client-side fallback |
| **esptool-js** | Apache-2.0 `[VERIFY]` | Flash ESP32 over Web Serial | Yes, Chromium | ESP32-S3 USB-JTAG/CDC reconnect quirks after reset | Use for MVP flashing path |
| **KiCad / kicad-cli** | GPL-3.0 (code); libraries CC-BY-SA 4.0 with exception `[VERIFY]` | Authoritative ERC/DRC and exports | Not in browser | Container image size, cold start | Server worker, called as a separate process |
| **KiBot** | AGPL-3.0 `[VERIFY]` | CI-style output automation | Not in browser | AGPL network clause | Separate service; do not modify, or publish modifications |
| **kicad-jlcpcb-tools** | MIT `[VERIFY]` | Part mapping, JLC export conventions | Not in browser | Plugin API coupling | Reference for CPL/BOM field conventions |
| **Three.js** | MIT | STL/3D viewer | Yes | None | Use as is |
| **avr8js / rp2040js** | MIT `[VERIFY]` | MCU simulation for AVR and RP2040 | Yes | No equivalent for ESP32-S3 | Optional for non-ESP32 projects |

> *Distributor data caveat:* JLCPCB/LCSC stock data may not have a stable official public API for third-party apps `[VERIFY]`. Plan for DigiKey/Mouser/Nexar APIs for general stock, and a cached, rate-limited approach for LCSC parts. This is a day-one spike because `G0` and `G4` depend on it.

### 4.4 Open-Source Licensing Audit
*This is an engineering risk summary, not legal advice. Review license obligations before public distribution.*

| Issue | Risk | Mitigation |
|---|---|---|
| GPL code shipped to the browser (`circuitjs1` bundle) is distributed to users | Copyleft obligations apply to that bundle and anything combined with it | Keep it a separate, self-contained bundle in an iframe, publish its source and your changes, and exchange data only through a small documented message interface |
| GPL tools run server-side (KiCad) | Running software as a service generally does not distribute it, but outputs and any linked code need care | Invoke as separate CLI processes; never link; ship no KiCad code to the client |
| AGPL tools (`KiBot`) used over a network | AGPL adds source-offer obligations for network users if modified | Use unmodified, or contribute changes upstream |
| KiCad library licensing (symbols and footprints) | Attribution and share-alike terms, with a generated-design exception | Read the library license exception text and show required attributions |
| Datasheets and vendor reference designs | Copyright on PDFs | Store only short excerpts for citation, link to the source, and never redistribute full PDFs |
| Permissive components (MIT, Apache-2.0) | Attribution and notice requirements | Generate a `NOTICE` file in CI |

### 4.5 Browser API Compatibility

| API | Support | Constraints |
|---|---|---|
| **Web Serial** | Chromium desktop (Chrome, Edge, Opera); not Firefox or Safari; mobile support limited `[VERIFY]` | HTTPS, user gesture and per-device permission required |
| **Web Bluetooth** | Chromium desktop and Android; not Firefox; not Safari or iOS `[VERIFY]` | HTTPS, user gesture, no background scanning |
| **WebUSB** | Chromium | Some OS drivers claim devices first; Windows needs care |
| **WASM and Web Workers** | Broad | Memory ceilings; large models may fail on low-RAM laptops |

*Fallbacks for unsupported browsers:* a paste-your-serial-log mode (manual evidence), and a lightweight desktop helper that bridges serial to the browser over a local WebSocket (V1).

### 4.6 Required Spikes Before Locking the Architecture

| # | Spike | Question | Time-box |
|---:|---|---|---|
| **1** | `tscircuit` round trip | Can a 2-layer ESP32-S3 carrier with real LCSC parts export Gerbers/BOM/CPL that JLCPCB's viewer accepts? | 2 days |
| **2** | Distributor stock | Which API gives reliable LCSC/JLCPCB-compatible stock and part numbers? | 1 day |
| **3** | Web Serial + ESP32-S3 | Can the page flash, reset, reconnect and stream 100 Hz IMU data over 10 minutes without dropping the port? | 2 days |
| **4** | `ngspice` WASM | Does a power-rail simulation run in under 5 seconds in a worker on a mid-range laptop? | 1 day |
| **5** | `build123d` in browser | Pyodide or `replicad`: can a parametric two-part shell build in under 10 seconds client-side? | 3 days |
| **6** | Datasheet extraction | Can the pipeline extract pin tables and absolute-max values from 20 sample datasheets with at least 95% field accuracy against a human-labeled set? | 3 days |

---

## Section 5: Core Data Models and Artifact Schemas

Schemas are shown as TypeScript interfaces; the persisted form is JSON with a `schemaVersion` field on every root object.

### 5.1 `ProjectSpecGraph`

```ts
interface ProjectSpecGraph {
  schemaVersion: 1;
  projectId: string;
  concept: { summary: string; hypotheses: string[] };
  components: Component[];
  rails: Rail[];
  buses: Bus[];
  pinMappings: PinMapping[];
  claims: Claim[];            // every assertion extracted from the AI spec
}

interface Component {
  id: string;                 // e.g. U2
  mpn: string;                // manufacturer part number
  role: string;               // imu | haptic_driver | mcu | charger | regulator ...
  datasheetRef?: { docId: string; url: string; revision?: string };
  distributor?: { source: string; partNo: string; stock?: number; checkedAt: string };
  status: 'unverified' | 'verified' | 'contradicted' | 'substituted' | 'removed';
}

interface Rail {
  id: string;                 // V3P3, VBAT, VBUS
  nominalV: number;
  tolerancePct: number;
  sourceComponentId: string;
  maxCurrentA: number;
  loads: { componentId: string; typicalA: number; peakA: number }[];
}

interface Bus {
  id: string;
  type: 'I2C' | 'SPI' | 'UART' | 'GPIO';
  voltageRailId: string;
  members: { componentId: string; address?: string; pullupOhms?: number }[];
}

interface PinMapping {
  mcuPin: string;             // e.g. GPIO8
  componentId: string;
  componentPin: string;
  function: string;
  constraintFlags: ('strapping' | 'flash_psram_reserved' | 'usb' | 'input_only' | 'none')[];
  verification: Verification;
}

interface Claim {
  id: string;
  text: string;               // as stated in the AI document
  kind: 'pin' | 'voltage' | 'address' | 'part' | 'mechanical' | 'timing';
  verification: Verification;
}

interface Verification {
  status: 'unverified' | 'verified' | 'contradicted';
  evidence?: { docId: string; page: number; excerptHash: string };
  confirmedByUserAt?: string; // ISO timestamp
  note?: string;
}
```

### 5.2 `SafetyGateLog`

```ts
interface SafetyGateLog {
  schemaVersion: 1;
  projectId: string;
  gateId: 'G2';
  boardRevision: string;
  entries: SafetyEntry[];
  result: 'blocked' | 'passed';
  passedAt?: string;
}

interface SafetyEntry {
  checkId: string;            // e.g. G2-02-vbat-gnd-continuity
  kind: 'measurement' | 'attestation' | 'photo';
  expected: string;           // human-readable rule, e.g. 'OL or > 1 kOhm'
  measured?: { value: number; unit: 'ohm' | 'V' | 'A'; instrument: string };
  photoRef?: string;
  attestationText?: string;
  plausibility: 'ok' | 'suspect' | 'rejected';
  timestamp: string;
  userId: string;
}
```

### 5.3 `ValidationMetricGate`

```ts
interface ValidationMetricGate {
  schemaVersion: 1;
  gateId: string;
  version: number;            // increments if the threshold is edited after trials start
  hypothesis: string;
  metric: { name: string; unit: string; method: string };
  threshold: { op: '>=' | '<=' | 'between'; value: number; upper?: number };
  trialsRequired: number;
  lockedAt?: string;          // set when the first trial starts
  evidence: {
    source: 'web_serial' | 'web_bluetooth' | 'manual_upload';
    captureRef: string;       // file or blob reference
    sha256: string;
    startedAt: string;
    durationS: number;
    deviceFirmwareHash?: string;
  }[];
  computed: { value: number; perTrial?: number[] };
  verdict: 'pass' | 'fail' | 'inconclusive';
  override?: { acceptedRisk: true; note: string; at: string };
}
```

### 5.4 `FabLabHandoffPacket`

```ts
interface FabLabHandoffPacket {
  schemaVersion: 1;
  projectId: string;
  generatedAt: string;
  brief: { summary: string; whatIsValidated: string[]; explicitAsk: string; deadline?: string };
  jobs: {
    machine: 'fdm' | 'sla' | 'laser' | 'cnc_router' | 'other';
    material: string;
    quantity: number;
    files: { kind: 'stl' | 'step' | 'dxf' | 'svg' | 'gerber_zip' | 'bom' | 'cpl'; path: string; sha256: string }[];
    units: 'mm';
    orientation?: string;
    estimatedMachineHours?: number;
  }[];
  toleranceTable: {
    feature: string; nominalMm: number; toleranceMm: number;
    fit: 'press' | 'slip' | 'snap' | 'clearance';
    source: 'pcb_outline' | 'datasheet' | 'measured';
    testedOnPrint?: boolean;
  }[];
  fasteners: { type: string; size: string; qty: number; insert?: string }[];
  assemblyOrder: { step: number; instruction: string; photoRef?: string }[];
  evidence: { safetyGateLogId: string; metricGateIds: string[]; videoRefs: string[] };
  openRisks: string[];       // includes any soft overrides, printed in plain language
}
```

---

## Section 6: Roadmap and Dogfood Benchmark

### 6.1 Phase 1: MVP (4 to 6 weeks)
The MVP exists to test the core loop end to end on one reference capstone. It is deliberately narrow.

**In scope:**
* Stage 0 audit for a fixed parts set (`ESP32-S3` module, one IMU, one haptic driver, a LiPo charger and regulator) with datasheet-cited checks.
* Stage 1 limited to a rail budget calculator and a wiring-validity view (no firmware emulation).
* Stage 2 safety gate `G2` in full, the interactive wiring map, and the Web Serial smoke-test runner with I2C scan.
* Stage 3 metric gate with Web Serial logging and three metrics: sample rate and drop rate, noise floor, current from a manual meter entry.
* Stage 4 limited to exporting a `tscircuit`-authored or KiCad-authored board package, with the server-side `kicad-cli` check and a BOM stock check.
* Stage 5 limited to a one-page brief and a fixed enclosure template checker (no parametric generator yet).
* Modules `M1`, `M2` and `M6` drills; `M3` to `M5` as written guides with checklists.
* A Socratic tutor with the full guardrail set from Section 3.2.

**Explicitly cut from MVP:** BLE logging (moved to V1), parametric enclosure generation, multi-user features, a general part library, user accounts beyond simple sign-in.

### 6.2 Dogfood Acceptance Test
**Benchmark project:** wearable with an `ESP32-S3` (BLE-capable) module, a 6-axis IMU, an I2C haptic driver with an LRA motor, and a single-cell LiPo with a charger and `3.3 V` regulation.

| Acceptance test | Pass criterion |
|---|---|
| **Seeded AI spec audit** | All 5 planted errors found and cited; zero verified-but-wrong claims |
| **First smoke test** | I2C scan shows all expected addresses within 4 hours of signup (excluding delivery) |
| **Safety gate** | An implausible reading (short at VBAT) is rejected and routed to a diagnostic tree in every trial |
| **Metric gate: IMU streaming** | 100 Hz or better sustained for 10 minutes with under 1% dropped samples, evidence stored |
| **Metric gate: haptic** | Motor drive command acknowledged and a measured current spike recorded on a manual or logged meter |
| **Metric gate: battery estimate** | Per-mode current logged and an 8-hour estimate computed from measurements, not datasheets |
| **PCB package** | Gerber/BOM/CPL accepted by the fab's DFM viewer with zero errors |
| **Handoff** | A reviewer who has never seen the project approves the brief without questions |
| **Effort** | One novice completes the above in 50 learner-hours or fewer, tracked by active-task telemetry |

The first run is done by one real novice with a screen recorder, and every point where they stall becomes a backlog item.

### 6.3 Phase 2: V1
* Full 48-hour multi-module course with all drills automated.
* Parametric enclosure builder (FDM, SLA, laser), watertight checks, tolerance table autogeneration.
* Turnkey PCBA export presets for at least two fabs.
* BLE telemetry logging and verification.
* Desktop serial bridge for browsers without Web Serial.
* Optional QEMU-based ESP32 firmware emulation for smoke tests without hardware.

### 6.4 Phase 3: V2
* Fab Lab reviewer portal with multi-user review, comments and approval states.
* Community template blocks (verified reference subcircuits with datasheet-linked rules).
* Expanded hardware library and per-part rule packs.
* Local assembler work orders (`P4`) with photo-verified completion.

---

## Section 7: Success Metrics, Risks and Pre-Build Validation

### 7.1 Metrics

| Metric | Definition | MVP target |
|---|---|---|
| **Activation** | Signed-up users who complete a Stage 0 audit | 60% |
| **Time to first smoke test** | Signup to first serial output from real hardware, excluding delivery | Median under 4 hours |
| **Stage 3 reach** | Users who reach a recorded metric-gate verdict | 40% of activated users |
| **Completion within budget** | Users who reach `HANDOFF_READY` within 50 active learner-hours | 30% of pilot cohort |
| **Fail-fast value** | Concepts that reach a no-go verdict with evidence within 10 days | Tracked, no target |
| **Safety incident rate** | Reports of damage or hazard linked to a platform instruction | Zero tolerated; every report triggers review |
| **Fab Lab turnaround reduction** | Median days from first lab contact to machine access, vs. the lab's own baseline | At least 50% reduction |
| **Handoff acceptance** | Briefs approved with no clarification round | 70% |
| **Audit precision** | Share of flagged spec issues the user confirms as real | At least 85%; false negatives tracked from seeded tests |

### 7.2 Risks and Mitigations

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Datasheet hallucination in extracted or tutor-stated facts | High | High | `G-1`, `G-7`: citation required, second-source check for safety limits, human confirmation, extraction benchmark (Spike 6) |
| Web Serial/Bluetooth browser limits | High | Medium | Chromium-first messaging, paste-log fallback, desktop bridge in V1 |
| ESP32-S3 USB reconnect and boot-mode quirks break flashing | Medium | High | Dedicated spike, guided boot-mode procedure, fallback to external USB-UART |
| Beginner damages boards or injures themselves (LiPo, soldering) | Medium | High | Hard `G2` gate, fixed LiPo rules, cheap sacrificial practice boards, protected cells only |
| Users trust the platform's gates as a safety guarantee | Medium | High | Plain language that gates reduce risk and do not guarantee safety; attestation logging; clear terms |
| WASM memory limits on low-end laptops | Medium | Medium | Move heavy work to server workers; show capability warnings up front |
| `tscircuit` coverage gaps in real parts and footprints | Medium | High | Spike 1; KiCad import and export as the escape hatch |
| Distributor API access and stock accuracy | High | Medium | Multi-source lookup, cache with timestamps, show data age in the UI |
| Licensing mistakes when distributing | Medium | High | Isolation rules in 4.4, `NOTICE` automation, license review before release |
| Scope creep into RF, multilayer or mains designs | High | High | Hard-block rules and refer-out messaging; reviewer sign-off for scope changes |
| Users skip learning and just click through | Medium | Medium | Drills must be passed with level 3 hints unused for mastery credit; evidence-based gates |
| Prompt injection through uploaded docs or serial output | Medium | Medium | `G-12`, sandboxed parsing, no tool access from untrusted text |

### 7.3 Lean Validation Experiments (Before Scaling Engineering)
Run these with 5 to 10 real makers or Fab Lab users in the first 3 weeks, using spreadsheets, a clickable prototype and a human playing the tutor.

| # | Experiment | Method | Signal to proceed |
|---|---|---|---|
| **E1** | Spec audit concierge | Collect 5 real AI-generated specs, audit them manually with datasheets, and show the founders the findings | At least 4 of 5 say they would have wasted money or time on at least one found issue |
| **E2** | Wizard-of-Oz Socratic bench session | A human follows the `G-2` protocol live (measure first, then answer) with 5 novices on a real board bring-up | At least 3 of 5 reach a clean first power-on and smoke test in one session |
| **E3** | Fab Lab brief test | Give 3 Fab Lab mentors a handwritten version of the 1-page brief and compare against their usual intake | At least 2 of 3 say they would approve machine time from the brief alone |
| **E4** | Fail-fast test | Ask 3 founders to write their kill threshold before testing | At least 2 of 3 complete a bench test and honor the threshold |
| **E6** | Spike results | Complete the six spikes in 4.6 | No spike blocks the core loop; any blocked spike has a named fallback |

### 7.4 Open Assumptions to Confirm
1. Target fab for the MVP export presets (`JLCPCB` assumed).
2. Whether the MVP is Chromium-only (assumed yes).
3. Whether the benchmark capstone should be the default wearable example or a different project.
