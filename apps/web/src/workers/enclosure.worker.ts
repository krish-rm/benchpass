import initOC from 'replicad-opencascadejs';
import wasmUrl from 'replicad-opencascadejs/wasm?url';
import { setOC, drawRoundedRectangle, makeBaseBox, type Solid } from 'replicad';

export interface EnclosureBuildRequest {
  pcbW: number;
  pcbD: number;
  pcbT: number;
  wallMm: number;
  clearanceMm: number;
  innerH: number;
  lidFitClearanceMm: number;
}

export interface StlMeshCheck {
  triCount: number;
  boundaryEdges: number;
  nonManifoldEdges: number;
  watertight: boolean;
}

export interface EnclosureBuildResponse {
  ok: boolean;
  bottomStl?: ArrayBuffer;
  topStl?: ArrayBuffer;
  bottomCheck?: StlMeshCheck;
  topCheck?: StlMeshCheck;
  elapsedMs: number;
  error?: string;
}

let ocInitialized = false;

function verifyStlWatertight(buf: ArrayBuffer): StlMeshCheck {
  const view = new DataView(buf);
  const triCount = view.getUint32(80, true);
  const edgeCounts = new Map<string, number>();
  const keyPt = (x: number, y: number, z: number) =>
    `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
  const addEdge = (a: string, b: string) => {
    const k = a < b ? `${a}|${b}` : `${b}|${a}`;
    edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + 1);
  };

  for (let i = 0; i < triCount; i++) {
    const off = 84 + i * 50 + 12;
    const pts: string[] = [];
    for (let v = 0; v < 3; v++) {
      const x = view.getFloat32(off + v * 12, true);
      const y = view.getFloat32(off + v * 12 + 4, true);
      const z = view.getFloat32(off + v * 12 + 8, true);
      pts.push(keyPt(x, y, z));
    }
    addEdge(pts[0], pts[1]);
    addEdge(pts[1], pts[2]);
    addEdge(pts[2], pts[0]);
  }

  let boundaryEdges = 0;
  let nonManifoldEdges = 0;
  for (const c of edgeCounts.values()) {
    if (c === 1) boundaryEdges++;
    else if (c !== 2) nonManifoldEdges++;
  }
  return {
    triCount,
    boundaryEdges,
    nonManifoldEdges,
    watertight: triCount > 0 && boundaryEdges === 0 && nonManifoldEdges === 0,
  };
}

self.onmessage = async (ev: MessageEvent<EnclosureBuildRequest>) => {
  const t0 = performance.now();
  try {
    if (!ocInitialized) {
      const oc = await initOC({
        locateFile: (file: string) => (file.endsWith('.wasm') ? wasmUrl : file),
      });
      setOC(oc);
      ocInitialized = true;
    }

    const { pcbW, pcbD, pcbT, wallMm, clearanceMm, innerH, lidFitClearanceMm } = ev.data;
    const floorT = wallMm;
    const outerW = pcbW + 2 * (clearanceMm + wallMm);
    const outerD = pcbD + 2 * (clearanceMm + wallMm);
    const totalBottomH = floorT + innerH;

    const outerBottom = drawRoundedRectangle(outerW, outerD, 4).sketchOnPlane().extrude(totalBottomH) as Solid;
    const cavity = drawRoundedRectangle(pcbW + 2 * clearanceMm, pcbD + 2 * clearanceMm, 2)
      .sketchOnPlane('XY', floorT)
      .extrude(innerH + 1) as Solid;
    let bottomShell: Solid = outerBottom.cut(cavity) as Solid;

    const sx = pcbW / 2 - 3.5;
    const sy = pcbD / 2 - 3.5;
    for (const [cx, cy] of [[-sx, -sy], [sx, -sy], [-sx, sy], [sx, sy]]) {
      const boss = makeBaseBox(4.5, 4.5, 3.0).translate([cx, cy, floorT]);
      bottomShell = bottomShell.fuse(boss) as Solid;
    }

    const usbcCut = makeBaseBox(wallMm + 4, 9.6, 3.8).translate([outerW / 2 - wallMm / 2, 0, floorT + 3.0 + pcbT]);
    bottomShell = bottomShell.cut(usbcCut) as Solid;

    const lidT = wallMm;
    const lipH = 2.5;
    const lidOuter = drawRoundedRectangle(outerW, outerD, 4).sketchOnPlane().extrude(lidT) as Solid;
    const lipW = Math.max(8, pcbW + 2 * clearanceMm - 2 * lidFitClearanceMm);
    const lipD = Math.max(8, pcbD + 2 * clearanceMm - 2 * lidFitClearanceMm);
    const lipOuter = drawRoundedRectangle(lipW, lipD, 2).sketchOnPlane('XY', lidT).extrude(lipH) as Solid;
    const lipInner = drawRoundedRectangle(Math.max(4, lipW - 3.0), Math.max(4, lipD - 3.0), 1)
      .sketchOnPlane('XY', lidT)
      .extrude(lipH + 1) as Solid;
    const topLid = lidOuter.fuse(lipOuter.cut(lipInner) as Solid) as Solid;

    const bottomStl = await bottomShell.blobSTL({ binary: true }).arrayBuffer();
    const topStl = await topLid.blobSTL({ binary: true }).arrayBuffer();

    const resp: EnclosureBuildResponse = {
      ok: true,
      bottomStl,
      topStl,
      bottomCheck: verifyStlWatertight(bottomStl),
      topCheck: verifyStlWatertight(topStl),
      elapsedMs: Math.round(performance.now() - t0),
    };
    const workerPost = (self as unknown as { postMessage: (msg: unknown, transfer?: Transferable[]) => void }).postMessage;
    workerPost(resp, [bottomStl, topStl]);
  } catch (err) {
    const resp: EnclosureBuildResponse = {
      ok: false,
      elapsedMs: Math.round(performance.now() - t0),
      error: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(resp);
  }
};
