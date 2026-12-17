"""Isolated build123d (Apache-2.0) Parametric STEP & STL Export Worker (PRD §4.2)."""

import argparse
import base64
import importlib.util
import json
import os
import tempfile
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path


def build123d_available() -> bool:
    return importlib.util.find_spec("build123d") is not None


def export_parametric_enclosure_step(params: dict) -> dict:
    if not build123d_available():
        return {
            "ok": False,
            "build123dAvailable": False,
            "error": "build123d Python package is not installed on this host; run workers/cad-build123d Docker container or install build123d.",
        }

    from build123d import (
        Align,
        Box,
        BuildPart,
        Location,
        Mode,
        export_step,
        export_stl,
        fillet,
    )

    t0 = time.perf_counter()
    pcb_w = float(params.get("pcbW", 60.0))
    pcb_d = float(params.get("pcbD", 54.0))
    pcb_t = float(params.get("pcbT", 1.6))
    wall = float(params.get("wallMm", 2.0))
    clearance = float(params.get("clearanceMm", 0.25))
    inner_h = float(params.get("innerH", 12.0))
    lid_fit = float(params.get("lidFitClearanceMm", 0.2))

    outer_w = pcb_w + 2.0 * (clearance + wall)
    outer_d = pcb_d + 2.0 * (clearance + wall)
    total_h = wall + inner_h

    with BuildPart() as bottom_bp:
        Box(outer_w, outer_d, total_h, align=(Align.CENTER, Align.CENTER, Align.MIN))
        fillet(bottom_bp.edges().filter_by(lambda e: abs(e.length - total_h) < 0.01), radius=3.5)
        with Location((0, 0, wall)):
            Box(
                pcb_w + 2.0 * clearance,
                pcb_d + 2.0 * clearance,
                inner_h + 1.0,
                align=(Align.CENTER, Align.CENTER, Align.MIN),
                mode=Mode.SUBTRACT,
            )
        sx = pcb_w / 2.0 - 3.5
        sy = pcb_d / 2.0 - 3.5
        for cx, cy in [(-sx, -sy), (sx, -sy), (-sx, sy), (sx, sy)]:
            with Location((cx, cy, wall)):
                Box(4.5, 4.5, 3.0, align=(Align.CENTER, Align.CENTER, Align.MIN))
        with Location((outer_w / 2.0 - wall / 2.0, 0, wall + 3.0 + pcb_t)):
            Box(wall + 4.0, 9.6, 3.8, align=(Align.CENTER, Align.CENTER, Align.MIN), mode=Mode.SUBTRACT)

    lip_w = max(8.0, pcb_w + 2.0 * clearance - 2.0 * lid_fit)
    lip_d = max(8.0, pcb_d + 2.0 * clearance - 2.0 * lid_fit)
    with BuildPart() as top_bp:
        Box(outer_w, outer_d, wall, align=(Align.CENTER, Align.CENTER, Align.MIN))
        with Location((0, 0, wall)):
            Box(lip_w, lip_d, 2.5, align=(Align.CENTER, Align.CENTER, Align.MIN))
            Box(
                max(4.0, lip_w - 3.0),
                max(4.0, lip_d - 3.0),
                3.0,
                align=(Align.CENTER, Align.CENTER, Align.MIN),
                mode=Mode.SUBTRACT,
            )

    with tempfile.TemporaryDirectory(prefix="bp-cad-") as tmp:
        td = Path(tmp)
        b_step = td / "enclosure_bottom.step"
        t_step = td / "enclosure_top.step"
        b_stl = td / "enclosure_bottom.stl"
        t_stl = td / "enclosure_top.stl"

        export_step(bottom_bp.part, str(b_step))
        export_step(top_bp.part, str(t_step))
        export_stl(bottom_bp.part, str(b_stl))
        export_stl(top_bp.part, str(t_stl))

        return {
            "ok": True,
            "build123dAvailable": True,
            "elapsedMs": round((time.perf_counter() - t0) * 1000),
            "outerDimensionsMm": {"width": outer_w, "depth": outer_d, "height": total_h + wall},
            "bottomStepBase64": base64.b64encode(b_step.read_bytes()).decode("ascii"),
            "topStepBase64": base64.b64encode(t_step.read_bytes()).decode("ascii"),
            "bottomStlBase64": base64.b64encode(b_stl.read_bytes()).decode("ascii"),
            "topStlBase64": base64.b64encode(t_stl.read_bytes()).decode("ascii"),
        }


class Handler(BaseHTTPRequestHandler):
    def _send(self, status: int, body: dict):
        raw = json.dumps(body).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/health":
            self._send(200, {"ok": True, "worker": "cad-build123d", "build123dAvailable": build123d_available()})
            return
        self._send(404, {"error": "Not found"})

    def do_POST(self):
        if self.path != "/export-step":
            self._send(404, {"error": "Not found"})
            return
        length = int(self.headers.get("Content-Length", "0"))
        payload = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
        res = export_parametric_enclosure_step(payload)
        self._send(200 if res.get("ok") else 503, res)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--serve", action="store_true")
    parser.add_argument("--pcb-w", type=float, default=60.0)
    parser.add_argument("--pcb-d", type=float, default=54.0)
    args = parser.parse_args()

    if args.serve:
        port = int(os.environ.get("PORT", "4102"))
        print(f"BenchPass cad-build123d worker listening on :{port}")
        HTTPServer(("0.0.0.0", port), Handler).serve_forever()
    else:
        print(json.dumps(export_parametric_enclosure_step({"pcbW": args.pcb_w, "pcbD": args.pcb_d})))
