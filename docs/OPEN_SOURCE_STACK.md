# Curated Open-Source Building Blocks for BenchPass

> Verified reference repositories and tools identified during discovery (`2026-12-10` / `2026-12-11`).  
> Upstream licenses marked `[VERIFY]` must be checked directly against each repository's current `LICENSE` file before production bundling.

---

## 1. Interactive Hardware Co-Pilot & Design-Review References

| Project | URL | Role & Relevance to BenchPass |
|---|---|---|
| **Copperplane** | https://github.com/GittieLabs/copperplane | Tauri + Python companion app ("co-pilot for your first real circuit board"): parses KiCad projects, explains ERC/DRC checks instead of hiding them, and bridges into FreeCAD enclosure sizing. Closest conceptual UX reference. |
| **kicad-happy** | https://github.com/aklofas/kicad-happy | Open-source AI agent skills for KiCad review: net tracing, rail voltage verification, DFM/fab readiness, EMC pre-compliance, datasheet checks, and SPICE analysis. |

---

## 2. Browser-First Hardware-as-Code, Simulation & Guided Assembly

| Project | URL | Role & Relevance to BenchPass |
|---|---|---|
| **tscircuit** | https://github.com/tscircuit/tscircuit | Primary browser authoring candidate (`TypeScript/React` → `Circuit JSON` → 2D schematic, PCB layout, 3D preview, Gerber/BOM/CPL). |
| **atopile** | https://github.com/atopile/atopile | Declarative `.ato` hardware DSL with reusable circuit blocks, assertions/constraints, and KiCad integration (reference for constraint-checking language). |
| **circuitjs1** (`sharpie7`) | https://github.com/sharpie7/circuitjs1 | Browser circuit intuition simulator (animated current/voltage flow). Embed strictly inside an isolated GPL iframe bundle (`PRD §4.4`). |
| **Wokwi** | https://wokwi.com/ | Interactive browser MCU/sensor/logic simulator UX benchmark (note: open-source MCU engines exist for AVR/RP2040 via `avr8js`/`rp2040js`; no mature open-source browser ESP32-S3 emulator). |
| **InteractiveHtmlBom** | https://github.com/openscopeproject/InteractiveHtmlBom | Gold-standard click-to-highlight PCB assembly guide. Reuse static JS viewer + build adapter from `Circuit JSON` + overlay `G2` multimeter checklist. |

---

## 3. Code-CAD Enclosures & Fab-Lab Readiness

| Project | URL | Role & Relevance to BenchPass |
|---|---|---|
| **build123d** | https://github.com/build123d/build123d | Python BREP CAD library (OpenCascade) for parametric PCB enclosures, tolerances, and watertight STL/STEP generation. Evaluate server worker vs. `replicad` client-side (`Spike 5`). |
| **CadQuery** | https://github.com/CadQuery/cadquery | Alternative Python parametric CAD library. |
| **Awesome Fab Academy** | https://github.com/Academany/awesome-fabacademy | Reference index for Fab Lab workflows, version control, and `FabLib` standardized fab inventories. |
| **SolderingTutorial** | https://github.com/Binary-Kitchen/SolderingTutorial | Open-source hands-on soldering training material adaptable for Module `M2`. |
| **pcb-soldering-workshop** | https://github.com/ANG13T/pcb-soldering-workshop | Open-source workshop guides & placement references for Module `M2`. |

---

## 4. Authoritative KiCad MCP, DFM & Manufacturing Automation (Server Workers / Escape Hatch)

| Project | URL | Role & Relevance to BenchPass |
|---|---|---|
| **kicad-mcp-pro** | https://github.com/oaslananka/kicad-mcp-pro | KiCad MCP server focused on ERC/DRC validation, DFM checks, BOM analysis, and human-gated manufacturing release controls. |
| **kicad-copilot** | https://github.com/biosshot/kicad-copilot | KiCad MCP server with natural-language schematic control, MPN search, local WASM routing, and `kicad-cli` ERC/DRC/exports. |
| **KiCAD-MCP-Server** | https://github.com/mixelpixx/KiCAD-MCP-Server | Python/TS KiCad MCP server with JLCPCB catalog + Freerouting support (evolving into Rust *Konnect* IPC). |
| **pcb-editor** | https://github.com/cherryblossomhq/pcb-editor | Open-source web-based AI PCB workbench with MCP + KiCad import/export. |
| **KiBot** | https://github.com/INTI-CMNB/KiBot | Automated CLI/CI fab output generator (Gerbers, drills, BOM, 3D renders). **AGPL-3.0 `[VERIFY]`**: run unmodified as an isolated worker service. |
| **kicad-jlcpcb-tools** | https://github.com/Bouni/kicad-jlcpcb-tools | Reference conventions for LCSC part mapping and JLCPCB BOM/CPL footprint rotation exports. |
