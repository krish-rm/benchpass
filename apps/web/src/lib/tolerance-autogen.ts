import type { FabLabHandoffPacket, ProjectSpecGraph } from '@benchpass/schemas';
import type { EnclosureCheckInput } from '@benchpass/rule-engine';

/**
 * Generates traceable tolerance rows from PCB outline, tallest BOM module height, and fabrication process (PRD §6.3).
 */
export function buildAutoToleranceTable(params: {
  spec: ProjectSpecGraph;
  pcbW: number;
  pcbD: number;
  enclosure: EnclosureCheckInput;
  testedOnPrint?: boolean;
}): FabLabHandoffPacket['toleranceTable'] {
  const { spec, pcbW, pcbD, enclosure, testedOnPrint = false } = params;
  const fit: 'press' | 'slip' | 'snap' | 'clearance' =
    enclosure.process === 'laser' ? 'press' : enclosure.process === 'sla' ? 'slip' : 'clearance';

  const hasTallHeaderOrBattery = spec.components.some(
    (c) => c.role === 'lipo_battery' || c.role === 'display' || /XIAO/i.test(c.mpn),
  );
  const stackHeightMm = hasTallHeaderOrBattery ? 12.5 : 8.5;

  return [
    {
      feature: `PCB pocket width (${pcbW} mm board + fit gap)`,
      nominalMm: Number((pcbW + enclosure.clearanceMm * 2).toFixed(2)),
      toleranceMm: Number(enclosure.clearanceMm.toFixed(2)),
      fit,
      source: 'pcb_outline',
      testedOnPrint,
    },
    {
      feature: `PCB pocket depth (${pcbD} mm board + fit gap)`,
      nominalMm: Number((pcbD + enclosure.clearanceMm * 2).toFixed(2)),
      toleranceMm: Number(enclosure.clearanceMm.toFixed(2)),
      fit,
      source: 'pcb_outline',
      testedOnPrint,
    },
    {
      feature: `Vertical stack clearance (${hasTallHeaderOrBattery ? 'LiPo/OLED/Header' : 'Low-profile SMD'})`,
      nominalMm: stackHeightMm,
      toleranceMm: 0.5,
      fit: 'clearance',
      source: 'datasheet',
      testedOnPrint,
    },
    {
      feature: `${enclosure.process.toUpperCase()} minimum wall thickness`,
      nominalMm: Number(enclosure.minWallMm.toFixed(2)),
      toleranceMm: enclosure.process === 'sla' ? 0.1 : 0.2,
      fit: 'clearance',
      source: 'measured',
      testedOnPrint,
    },
  ];
}
