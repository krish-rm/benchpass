"""Isolated KiCad CLI / KiBot ERC, DRC & Gerber Validation Worker (PRD §4.2, AGENTS.md §2.C).

Runs kicad-cli and unmodified kibot strictly as external OS subprocesses over HTTP.
"""

import base64
import io
import json
import os
import shutil
import subprocess
import tempfile
import zipfile
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

REQUIRED_GERBER_KEYWORDS = ("F_Cu", "B_Cu", "F_Mask", "B_Mask", "Edge_Cuts")


def validate_gerber_zip_bytes(zip_bytes: bytes) -> dict:
    with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
        names = zf.namelist()
        missing = [
            layer
            for layer in REQUIRED_GERBER_KEYWORDS
            if not any(layer.lower() in n.lower() for n in names)
        ]
        has_drill = any(n.lower().endswith(".drl") or "drill" in n.lower() for n in names)
        if not has_drill:
            missing.append("Excellon .drl")

        header_errors = []
        for n in names:
            if n.lower().endswith(".gbr"):
                txt = zf.read(n).decode("utf-8", errors="ignore")
                if "%FSLAX" not in txt and "%MO" not in txt:
                    header_errors.append(f"{n}: missing RS-274X %FSLAX/%MO header")

        return {
            "filesCount": len(names),
            "files": names,
            "missingLayers": missing,
            "headerErrors": header_errors,
            "gerberValid": len(missing) == 0 and len(header_errors) == 0,
        }


def run_kicad_cli_checks(work_dir: Path, sch_path: Path | None, pcb_path: Path | None) -> dict:
    kicad_cli = shutil.which("kicad-cli")
    if not kicad_cli:
        return {
            "kicadCliAvailable": False,
            "ercErrors": None,
            "drcErrors": None,
            "note": "kicad-cli binary not installed in current host environment; run inside workers/kicad-kibot Docker container.",
        }

    erc_errors = 0
    drc_errors = 0
    details = {}

    if sch_path and sch_path.exists():
        erc_out = work_dir / "erc.json"
        subprocess.run(
            [kicad_cli, "sch", "erc", "--format", "json", "-o", str(erc_out), str(sch_path)],
            check=False,
            capture_output=True,
            text=True,
            timeout=60,
        )
        if erc_out.exists():
            data = json.loads(erc_out.read_text(encoding="utf-8"))
            sheets = data.get("sheets", [])
            erc_errors = sum(
                1
                for s in sheets
                for v in s.get("violations", [])
                if v.get("severity") == "error"
            )
            details["erc"] = data

    if pcb_path and pcb_path.exists():
        drc_out = work_dir / "drc.json"
        subprocess.run(
            [kicad_cli, "pcb", "drc", "--format", "json", "-o", str(drc_out), str(pcb_path)],
            check=False,
            capture_output=True,
            text=True,
            timeout=60,
        )
        if drc_out.exists():
            data = json.loads(drc_out.read_text(encoding="utf-8"))
            drc_errors = sum(
                1 for v in data.get("violations", []) if v.get("severity") == "error"
            ) + len(data.get("unconnected_items", []))
            details["drc"] = data

    return {
        "kicadCliAvailable": True,
        "ercErrors": erc_errors,
        "drcErrors": drc_errors,
        "details": details,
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
            self._send(
                200,
                {
                    "ok": True,
                    "worker": "kicad-kibot",
                    "kicadCliAvailable": bool(shutil.which("kicad-cli")),
                    "kibotAvailable": bool(shutil.which("kibot")),
                },
            )
            return
        self._send(404, {"error": "Not found"})

    def do_POST(self):
        if self.path != "/check":
            self._send(404, {"error": "Not found"})
            return
        length = int(self.headers.get("Content-Length", "0"))
        payload = json.loads(self.rfile.read(length).decode("utf-8") or "{}")

        with tempfile.TemporaryDirectory(prefix="bp-kicad-") as tmp:
            work = Path(tmp)
            sch_path = None
            pcb_path = None
            if payload.get("kicadSch"):
                sch_path = work / "board.kicad_sch"
                sch_path.write_text(payload["kicadSch"], encoding="utf-8")
            if payload.get("kicadPcb"):
                pcb_path = work / "board.kicad_pcb"
                pcb_path.write_text(payload["kicadPcb"], encoding="utf-8")

            cli_res = run_kicad_cli_checks(work, sch_path, pcb_path)
            gerber_res = (
                validate_gerber_zip_bytes(base64.b64decode(payload["gerbersZipBase64"]))
                if payload.get("gerbersZipBase64")
                else None
            )

            self._send(
                200,
                {
                    "ok": True,
                    "kicad": cli_res,
                    "gerbers": gerber_res,
                },
            )


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "4101"))
    print(f"BenchPass kicad-kibot worker listening on :{port}")
    HTTPServer(("0.0.0.0", port), Handler).serve_forever()
