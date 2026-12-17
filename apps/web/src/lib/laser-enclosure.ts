/**
 * Parametric Laser-Cut Flat-Pack Enclosure Generator (PRD §6.3 V1).
 * Outputs standard R12 ASCII DXF (mm) + preview SVG for laser cutters (acrylic/plywood).
 */

export interface LaserEnclosureParams {
  pcbW: number;
  pcbD: number;
  wallMm: number; // sheet thickness (e.g. 3.0 mm acrylic)
  clearanceMm: number; // fit gap + kerf allowance per side
  innerH?: number;
}

export interface LaserEnclosureOutput {
  dxf: string;
  svg: string;
  panelCount: number;
  outerW: number;
  outerD: number;
  outerH: number;
}

function rectLines(x: number, y: number, w: number, h: number): Array<[number, number, number, number]> {
  return [
    [x, y, x + w, y],
    [x + w, y, x + w, y + h],
    [x + w, y + h, x, y + h],
    [x, y + h, x, y],
  ];
}

export function generateLaserCutEnclosure(params: LaserEnclosureParams): LaserEnclosureOutput {
  const innerH = params.innerH ?? 14;
  const outerW = Number((params.pcbW + 2 * (params.clearanceMm + params.wallMm)).toFixed(2));
  const outerD = Number((params.pcbD + 2 * (params.clearanceMm + params.wallMm)).toFixed(2));
  const outerH = Number((innerH + 2 * params.wallMm).toFixed(2));
  const gap = 6;

  // 6 flat panels arranged neatly on a single cutting sheet
  const panels: Array<{ label: string; x: number; y: number; w: number; h: number }> = [
    { label: 'Bottom Plate', x: 0, y: 0, w: outerW, h: outerD },
    { label: 'Top Lid', x: outerW + gap, y: 0, w: outerW, h: outerD },
    { label: 'Front Wall (USB-C)', x: 0, y: outerD + gap, w: outerW, h: outerH },
    { label: 'Back Wall', x: outerW + gap, y: outerD + gap, w: outerW, h: outerH },
    { label: 'Left Wall', x: 0, y: outerD + outerH + gap * 2, w: outerD, h: outerH },
    { label: 'Right Wall', x: outerD + gap, y: outerD + outerH + gap * 2, w: outerD, h: outerH },
  ];

  const allLines: Array<[number, number, number, number]> = [];
  for (const p of panels) {
    allLines.push(...rectLines(p.x, p.y, p.w, p.h));
  }

  // USB-C cutout centered on Front Wall
  const usbCutW = 10.0;
  const usbCutH = 4.2;
  const front = panels[2];
  allLines.push(
    ...rectLines(
      front.x + (front.w - usbCutW) / 2,
      front.y + (front.h - usbCutH) / 2,
      usbCutW,
      usbCutH,
    ),
  );

  // 4x M2.5 standoff holes inside Bottom Plate matching PCB footprint
  const sx = Math.max(4, params.pcbW / 2 - 3.5);
  const sy = Math.max(4, params.pcbD / 2 - 3.5);
  const cx = outerW / 2;
  const cy = outerD / 2;
  const holes: Array<{ x: number; y: number; r: number }> = [
    { x: cx - sx, y: cy - sy, r: 1.35 },
    { x: cx + sx, y: cy - sy, r: 1.35 },
    { x: cx - sx, y: cy + sy, r: 1.35 },
    { x: cx + sx, y: cy + sy, r: 1.35 },
  ];

  // Minimal valid R12 ASCII DXF
  const dxfParts: string[] = [
    '0',
    'SECTION',
    '2',
    'HEADER',
    '9',
    '$INSUNITS',
    '70',
    '4', // millimeters
    '0',
    'ENDSEC',
    '0',
    'SECTION',
    '2',
    'ENTITIES',
  ];

  for (const [x1, y1, x2, y2] of allLines) {
    dxfParts.push(
      '0',
      'LINE',
      '8',
      'CUT',
      '10',
      x1.toFixed(3),
      '20',
      y1.toFixed(3),
      '11',
      x2.toFixed(3),
      '21',
      y2.toFixed(3),
    );
  }
  for (const h of holes) {
    dxfParts.push('0', 'CIRCLE', '8', 'HOLES', '10', h.x.toFixed(3), '20', h.y.toFixed(3), '40', h.r.toFixed(3));
  }
  dxfParts.push('0', 'ENDSEC', '0', 'EOF', '');

  const sheetW = Math.max(outerW * 2 + gap * 2, outerD * 2 + gap * 2);
  const sheetH = outerD + outerH * 2 + gap * 3;
  const svgRects = panels
    .map(
      (p) =>
        `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="none" stroke="#ea580c" stroke-width="0.6" />` +
        `<text x="${p.x + p.w / 2}" y="${p.y + 5.5}" text-anchor="middle" fill="#e2e8f0" font-size="4.4">${p.label}</text>`,
    )
    .join('\n');
  const svgCircles = holes
    .map((h) => `<circle cx="${h.x}" cy="${h.y}" r="${h.r}" fill="none" stroke="#38bdf8" stroke-width="0.6" />`)
    .join('\n');
  const usbRect = `<rect x="${front.x + (front.w - usbCutW) / 2}" y="${front.y + (front.h - usbCutH) / 2}" width="${usbCutW}" height="${usbCutH}" fill="none" stroke="#38bdf8" stroke-width="0.6" />`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ${sheetW + 8} ${sheetH + 8}" style="background:#090e1a;border-radius:6px;width:100%;max-height:260px">
${svgRects}
${usbRect}
${svgCircles}
</svg>`;

  return {
    dxf: dxfParts.join('\n'),
    svg,
    panelCount: panels.length,
    outerW,
    outerD,
    outerH,
  };
}
