import type { ProjectSpecGraph } from '@benchpass/schemas';

export interface ExplorerComponent {
  pcbComponentId: string;
  sourceComponentId: string;
  name: string;
  mpn: string;
  lcsc: string;
  x: number;
  y: number;
  width: number;
  height: number;
  layer: string;
}

export interface ExplorerPad {
  id: string;
  pcbComponentId: string;
  pcbPortId?: string;
  netName?: string;
  pinLabel: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: 'smt' | 'tht';
}

export interface ExplorerTrace {
  id: string;
  netName: string;
  points: Array<{ x: number; y: number }>;
  layer: string;
}

export interface CircuitJsonExplorerModel {
  boardWidthMm: number;
  boardHeightMm: number;
  components: ExplorerComponent[];
  pads: ExplorerPad[];
  traces: ExplorerTrace[];
  nets: string[];
  source: 'circuit_json' | 'spec_synthesized';
}

/**
 * Parses raw Circuit JSON (from tscircuit / spikes/01_tscircuit_jlcpcb/out/circuit.json)
 * into an InteractiveHtmlBom-style pad & net explorer model.
 */
export function parseCircuitJsonToExplorer(rawElements: unknown[]): CircuitJsonExplorerModel {
  let boardWidthMm = 60;
  let boardHeightMm = 54;

  const sourceCompById = new Map<
    string,
    { name: string; mpn: string; lcsc: string }
  >();
  const sourcePortById = new Map<string, { name: string; netKey?: string }>();
  const pcbPortToSourcePort = new Map<string, string>();
  const netById = new Map<string, string>();
  const netKeyToName = new Map<string, string>();
  const traceToNet = new Map<string, string>();

  for (const raw of rawElements) {
    const el = raw as Record<string, unknown>;
    if (el.type === 'pcb_board') {
      if (typeof el.width === 'number') boardWidthMm = el.width;
      if (typeof el.height === 'number') boardHeightMm = el.height;
    } else if (el.type === 'source_component') {
      const spn = el.supplier_part_numbers as { jlcpcb?: string[] } | undefined;
      sourceCompById.set(String(el.source_component_id), {
        name: String(el.name ?? el.source_component_id),
        mpn: String(el.manufacturer_part_number ?? el.name ?? ''),
        lcsc: spn?.jlcpcb?.[0] ?? '',
      });
    } else if (el.type === 'source_net') {
      const netName = String(el.name ?? el.source_net_id);
      netById.set(String(el.source_net_id), netName);
      if (el.subcircuit_connectivity_map_key) {
        netKeyToName.set(String(el.subcircuit_connectivity_map_key), netName);
      }
    } else if (el.type === 'source_port') {
      sourcePortById.set(String(el.source_port_id), {
        name: String(el.name ?? `pin${el.pin_number ?? ''}`),
        netKey: el.subcircuit_connectivity_map_key
          ? String(el.subcircuit_connectivity_map_key)
          : undefined,
      });
    } else if (el.type === 'pcb_port') {
      if (el.pcb_port_id && el.source_port_id) {
        pcbPortToSourcePort.set(String(el.pcb_port_id), String(el.source_port_id));
      }
    } else if (el.type === 'source_trace') {
      const connIds = (el.connected_source_net_ids as string[] | undefined) ?? [];
      const netName = connIds.map((id) => netById.get(id)).find(Boolean);
      if (netName && el.source_trace_id) {
        traceToNet.set(String(el.source_trace_id), netName);
      }
    }
  }

  const components: ExplorerComponent[] = [];
  const pads: ExplorerPad[] = [];
  const traces: ExplorerTrace[] = [];
  const netSet = new Set<string>();

  for (const raw of rawElements) {
    const el = raw as Record<string, unknown>;
    if (el.type === 'pcb_component') {
      const scId = String(el.source_component_id ?? '');
      const sc = sourceCompById.get(scId);
      const center = (el.center as { x?: number; y?: number } | undefined) ?? {};
      components.push({
        pcbComponentId: String(el.pcb_component_id),
        sourceComponentId: scId,
        name: sc?.name ?? String(el.pcb_component_id),
        mpn: sc?.mpn ?? '',
        lcsc: sc?.lcsc ?? '',
        x: Number(center.x ?? 0),
        y: Number(center.y ?? 0),
        width: Number(el.width ?? 6),
        height: Number(el.height ?? 6),
        layer: String(el.layer ?? 'top'),
      });
    } else if (el.type === 'pcb_smtpad' || el.type === 'pcb_plated_hole') {
      const pcbPortId = el.pcb_port_id ? String(el.pcb_port_id) : undefined;
      const srcPortId = pcbPortId ? pcbPortToSourcePort.get(pcbPortId) : undefined;
      const srcPort = srcPortId ? sourcePortById.get(srcPortId) : undefined;
      const netName = srcPort?.netKey ? netKeyToName.get(srcPort.netKey) : undefined;
      if (netName) netSet.add(netName);
      const hints = (el.port_hints as string[] | undefined) ?? [];
      pads.push({
        id: String(el.pcb_smtpad_id ?? el.pcb_plated_hole_id ?? pads.length),
        pcbComponentId: String(el.pcb_component_id ?? ''),
        pcbPortId,
        netName,
        pinLabel: srcPort?.name ?? hints[0] ?? 'pad',
        x: Number(el.x ?? 0),
        y: Number(el.y ?? 0),
        width: Number(el.width ?? el.rect_pad_width ?? el.outer_diameter ?? 1.2),
        height: Number(el.height ?? el.rect_pad_height ?? el.outer_diameter ?? 1.0),
        kind: el.type === 'pcb_plated_hole' ? 'tht' : 'smt',
      });
    } else if (el.type === 'pcb_trace') {
      const route = (el.route as Array<{ route_type?: string; x?: number; y?: number; layer?: string }> | undefined) ?? [];
      const pts = route
        .filter((r) => typeof r.x === 'number' && typeof r.y === 'number')
        .map((r) => ({ x: r.x!, y: r.y! }));
      if (pts.length >= 2) {
        const netFromTrace =
          typeof el.source_trace_id === 'string' ? traceToNet.get(el.source_trace_id) : undefined;
        const netName = netFromTrace ?? String(el.connection_name ?? 'NET');
        netSet.add(netName);
        traces.push({
          id: String(el.pcb_trace_id ?? traces.length),
          netName,
          points: pts,
          layer: String(route[0]?.layer ?? 'top'),
        });
      }
    }
  }

  return {
    boardWidthMm,
    boardHeightMm,
    components,
    pads,
    traces,
    nets: [...netSet].sort(),
    source: 'circuit_json',
  };
}

/**
 * Fallback InteractiveHtmlBom-style pad layout derived from ProjectSpecGraph
 * before Stage 4 Circuit JSON has been compiled.
 */
export function buildExplorerFromSpec(spec: ProjectSpecGraph): CircuitJsonExplorerModel {
  const comps = spec.components.filter((c) => c.status !== 'removed');
  const cols = Math.max(2, Math.ceil(Math.sqrt(comps.length)));
  const components: ExplorerComponent[] = [];
  const pads: ExplorerPad[] = [];
  const netSet = new Set<string>(['GND', ...spec.rails.map((r) => r.id)]);

  comps.forEach((c, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const cx = -16 + col * 16;
    const cy = 10 - row * 18;
    components.push({
      pcbComponentId: c.id,
      sourceComponentId: c.id,
      name: c.id,
      mpn: c.mpn,
      lcsc: c.distributor?.partNo ?? '',
      x: cx,
      y: cy,
      width: 10,
      height: 8,
      layer: 'top',
    });
    const railName = spec.rails[0]?.id ?? 'V3P3';
    pads.push(
      { id: `${c.id}-vcc`, pcbComponentId: c.id, netName: railName, pinLabel: 'VCC', x: cx - 3, y: cy + 2, width: 1.5, height: 1.2, kind: 'tht' },
      { id: `${c.id}-gnd`, pcbComponentId: c.id, netName: 'GND', pinLabel: 'GND', x: cx + 3, y: cy + 2, width: 1.5, height: 1.2, kind: 'tht' },
    );
    if (spec.buses.some((b) => b.members.some((m) => m.componentId === c.id))) {
      netSet.add('I2C_SDA');
      netSet.add('I2C_SCL');
      pads.push(
        { id: `${c.id}-sda`, pcbComponentId: c.id, netName: 'I2C_SDA', pinLabel: 'SDA', x: cx - 3, y: cy - 2, width: 1.5, height: 1.2, kind: 'tht' },
        { id: `${c.id}-scl`, pcbComponentId: c.id, netName: 'I2C_SCL', pinLabel: 'SCL', x: cx + 3, y: cy - 2, width: 1.5, height: 1.2, kind: 'tht' },
      );
    }
  });

  return {
    boardWidthMm: 60,
    boardHeightMm: 50,
    components,
    pads,
    traces: [],
    nets: [...netSet].sort(),
    source: 'spec_synthesized',
  };
}
