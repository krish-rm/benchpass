import type { Claim, Component, ProjectSpecGraph } from '@benchpass/schemas';

export interface VerifiedSubcircuitBlock {
  id: string;
  name: string;
  category: 'power' | 'bus' | 'sensing' | 'actuation';
  summary: string;
  datasheetCitation: string;
  notes: string;
  components: Component[];
  typicalRailCurrentA: number;
  peakRailCurrentA: number;
  i2cDevices?: Array<{
    componentId: string;
    address?: string;
    pullupOhms?: number;
    maxLogicV: number;
    minLogicV: number;
  }>;
  claims: Claim[];
}

const CITATION_AT = '2026-12-16T00:00:00.000Z';

export const VERIFIED_SUBCIRCUITS: VerifiedSubcircuitBlock[] = [
  {
    id: 'usb-c-3v3-ldo',
    name: '3.3 V Linear Regulator Block (AP2112K-3.3)',
    category: 'power',
    summary: '5 V USB-C to clean 3.3 V (600 mA max) rail with bulk + decoupling capacitors.',
    datasheetCitation: 'DS-C51118 p.2',
    notes: 'Use for USB-powered prototypes drawing <= 480 mA peak.',
    typicalRailCurrentA: 0.005,
    peakRailCurrentA: 0.01,
    components: [
      {
        id: 'SUB_LDO',
        mpn: 'AP2112K-3.3TRG1',
        role: 'regulator',
        datasheetRef: {
          docId: 'DS-C51118',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/5b29baebdc4332b382a530ff21092301.pdf?productCode=C51118',
          revision: 'Rev. 2-2',
        },
        distributor: { source: 'jlcpcb', partNo: 'C51118', stock: 97437, checkedAt: CITATION_AT, footprintVerified: true },
        operatingV: { min: 2.5, max: 6.0 },
        absMaxV: 6.5,
        hasDecouplingCap: true,
        status: 'verified',
      },
    ],
    claims: [
      {
        id: 'CLM-SUB-LDO',
        text: 'AP2112K-3.3 provides 600 mA max output with 250 mV dropout (DS-C51118 p.2)',
        kind: 'voltage',
        componentId: 'SUB_LDO',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C51118', page: 2, excerptHash: 'sub-ap2112k-p2', parserSource: 'structured_parser' },
          confirmedByUserAt: CITATION_AT,
        },
      },
    ],
  },
  {
    id: 'protected-lipo-mcp73831',
    name: 'Protected 1S LiPo Charger (MCP73831 + Protected Cell)',
    category: 'power',
    summary: 'Single-cell 500 mA USB LiPo charger paired with a PCM-protected cell (Rule G-5 compliant).',
    datasheetCitation: 'DS-C424093 p.1',
    notes: 'Requires protected cell + fireproof bag check in Step 3 Safety Gate G2.',
    typicalRailCurrentA: 0.002,
    peakRailCurrentA: 0.005,
    components: [
      {
        id: 'SUB_CHG',
        mpn: 'MCP73831T-2ACI/OT',
        role: 'charger',
        datasheetRef: {
          docId: 'DS-C424093',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/c7ec00710e742b7fb9393e620ae1332b.pdf?productCode=C424093',
        },
        distributor: { source: 'jlcpcb', partNo: 'C424093', stock: 7875, checkedAt: CITATION_AT, footprintVerified: true },
        operatingV: { min: 3.75, max: 6.0 },
        absMaxV: 7.0,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'SUB_BAT',
        mpn: 'PROTECTED-LIPO-1S-500MAH',
        role: 'lipo_battery',
        status: 'verified',
      },
    ],
    claims: [
      {
        id: 'CLM-SUB-CHG',
        text: 'MCP73831 regulates 4.20 V CV cutoff for 1S LiPo cells (DS-C424093 p.1)',
        kind: 'voltage',
        componentId: 'SUB_CHG',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C424093', page: 1, excerptHash: 'sub-mcp73831-p1', parserSource: 'structured_parser' },
          confirmedByUserAt: CITATION_AT,
        },
      },
    ],
  },
  {
    id: 'imu-6axis-lsm6dso',
    name: '6-Axis IMU Motion Sensor Block (LSM6DSOTR @ 0x6A)',
    category: 'sensing',
    summary: '3.3 V Qwiic-compatible accelerometer + gyroscope ready for 100 Hz streaming.',
    datasheetCitation: 'DS-C2655100 p.35',
    notes: 'SDO/SA0 tied to GND selects address 0x6A.',
    typicalRailCurrentA: 0.001,
    peakRailCurrentA: 0.002,
    components: [
      {
        id: 'SUB_IMU',
        mpn: 'LSM6DSOTR',
        role: 'imu',
        datasheetRef: {
          docId: 'DS-C2655100',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/9b8183d12f183970849d8eecce406049.pdf?productCode=C2655100',
        },
        distributor: { source: 'jlcpcb', partNo: 'C2655100', stock: 18022, checkedAt: CITATION_AT, footprintVerified: true },
        operatingV: { min: 1.71, max: 3.6 },
        absMaxV: 4.8,
        hasDecouplingCap: true,
        status: 'verified',
      },
    ],
    i2cDevices: [{ componentId: 'SUB_IMU', address: '0x6A', pullupOhms: 4700, maxLogicV: 3.6, minLogicV: 1.71 }],
    claims: [
      {
        id: 'CLM-SUB-IMU',
        text: 'LSM6DSOTR I2C address 0x6A when SA0=GND, VDD 1.71-3.6 V (DS-C2655100 p.35)',
        kind: 'address',
        componentId: 'SUB_IMU',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C2655100', page: 35, excerptHash: 'sub-lsm6dso-p35', parserSource: 'structured_parser' },
          confirmedByUserAt: CITATION_AT,
        },
      },
    ],
  },
  {
    id: 'haptic-drv2605l',
    name: 'Haptic LRA Buzz Feedback Block (DRV2605LDGSR @ 0x5A)',
    category: 'actuation',
    summary: 'I2C haptic driver for alerts and tactile feedback on wearables or posture clips.',
    datasheetCitation: 'DS-C527464 p.20',
    notes: 'Ensure 3.3 V rail handles 120 mA peak haptic burst without browning out MCU.',
    typicalRailCurrentA: 0.01,
    peakRailCurrentA: 0.12,
    components: [
      {
        id: 'SUB_HAP',
        mpn: 'DRV2605LDGSR',
        role: 'haptic_driver',
        datasheetRef: {
          docId: 'DS-C527464',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/120722fa6d357888573ab9e919a5c364.pdf?productCode=C527464',
        },
        distributor: { source: 'jlcpcb', partNo: 'C527464', stock: 10604, checkedAt: CITATION_AT, footprintVerified: true },
        operatingV: { min: 2.0, max: 5.2 },
        absMaxV: 5.5,
        hasDecouplingCap: true,
        status: 'verified',
      },
    ],
    i2cDevices: [{ componentId: 'SUB_HAP', address: '0x5A', pullupOhms: 4700, maxLogicV: 5.5, minLogicV: 2.0 }],
    claims: [
      {
        id: 'CLM-SUB-HAP',
        text: 'DRV2605L fixed 7-bit I2C address 0x5A (DS-C527464 p.20)',
        kind: 'address',
        componentId: 'SUB_HAP',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C527464', page: 20, excerptHash: 'sub-drv2605-p20', parserSource: 'structured_parser' },
          confirmedByUserAt: CITATION_AT,
        },
      },
    ],
  },
  {
    id: 'oled-status-ssd1306',
    name: 'Compact 0.96" OLED Display Block (SSD1306 @ 0x3C)',
    category: 'actuation',
    summary: 'Plug-and-play I2C status screen showing sensor readings without needing a laptop.',
    datasheetCitation: 'DS-C14267 p.15',
    notes: 'Runs directly off 3.3 V with onboard charge pump.',
    typicalRailCurrentA: 0.015,
    peakRailCurrentA: 0.03,
    components: [
      {
        id: 'SUB_OLED',
        mpn: 'SSD1306',
        role: 'display',
        datasheetRef: {
          docId: 'DS-C14267',
          url: 'https://cdn-shop.adafruit.com/datasheets/SSD1306.pdf',
        },
        distributor: { source: 'jlcpcb', partNo: 'C14267', stock: 15800, checkedAt: CITATION_AT, footprintVerified: true },
        operatingV: { min: 1.65, max: 3.3 },
        absMaxV: 4.0,
        hasDecouplingCap: true,
        status: 'verified',
      },
    ],
    i2cDevices: [{ componentId: 'SUB_OLED', address: '0x3C', pullupOhms: 4700, maxLogicV: 3.6, minLogicV: 1.65 }],
    claims: [
      {
        id: 'CLM-SUB-OLED',
        text: 'SSD1306 I2C display address 0x3C (DS-C14267 p.15)',
        kind: 'address',
        componentId: 'SUB_OLED',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C14267', page: 15, excerptHash: 'sub-ssd1306-p15', parserSource: 'structured_parser' },
          confirmedByUserAt: CITATION_AT,
        },
      },
    ],
  },
];

/**
 * Merges a verified subcircuit block cleanly into an existing ProjectSpecGraph,
 * avoiding duplicate component IDs or duplicate MPNs.
 */
export function applySubcircuitBlockToSpec(
  spec: ProjectSpecGraph,
  blockId: string,
): { updatedSpec: ProjectSpecGraph; addedComponentIds: string[]; skippedReason?: string } {
  const block = VERIFIED_SUBCIRCUITS.find((b) => b.id === blockId);
  if (!block) {
    throw new Error(`Unknown subcircuit block: ${blockId}`);
  }

  const existingMpns = new Set(
    spec.components.filter((c) => c.status !== 'removed').map((c) => c.mpn.toUpperCase()),
  );
  const nextComponents = [...spec.components];
  const idRenameMap = new Map<string, string>();
  const addedComponentIds: string[] = [];

  for (const comp of block.components) {
    if (existingMpns.has(comp.mpn.toUpperCase())) continue;
    let candidateId = comp.id;
    let suffix = 1;
    while (nextComponents.some((c) => c.id === candidateId)) {
      candidateId = `${comp.id}_${suffix++}`;
    }
    idRenameMap.set(comp.id, candidateId);
    addedComponentIds.push(candidateId);
    nextComponents.push({ ...comp, id: candidateId });
  }

  if (addedComponentIds.length === 0) {
    return {
      updatedSpec: spec,
      addedComponentIds: [],
      skippedReason: `Project already contains ${block.components.map((c) => c.mpn).join(', ')}.`,
    };
  }

  const nextRails = spec.rails.map((rail, idx) => {
    if (idx !== 0 && rail.id !== 'V3P3') return rail;
    const extraLoads = addedComponentIds
      .filter((cid) => !nextComponents.find((c) => c.id === cid && c.role === 'lipo_battery'))
      .map((cid) => ({
        componentId: cid,
        typicalA: Number((block.typicalRailCurrentA / Math.max(1, addedComponentIds.length)).toFixed(4)),
        peakA: Number((block.peakRailCurrentA / Math.max(1, addedComponentIds.length)).toFixed(4)),
      }));
    return { ...rail, loads: [...rail.loads, ...extraLoads] };
  });

  const nextBuses = spec.buses.map((bus) => {
    if (bus.type !== 'I2C' || !block.i2cDevices?.length) return bus;
    const additions = block.i2cDevices
      .filter((dev) => idRenameMap.has(dev.componentId))
      .map((dev) => ({
        ...dev,
        componentId: idRenameMap.get(dev.componentId)!,
      }));
    return { ...bus, members: [...bus.members, ...additions] };
  });

  const nextClaims = [
    ...spec.claims,
    ...block.claims
      .filter((cl) => !cl.componentId || idRenameMap.has(cl.componentId))
      .map((cl, i) => ({
        ...cl,
        id: `${cl.id}-${spec.claims.length + i + 1}`,
        componentId: cl.componentId ? idRenameMap.get(cl.componentId) : undefined,
      })),
  ];

  return {
    updatedSpec: {
      ...spec,
      components: nextComponents,
      rails: nextRails,
      buses: nextBuses,
      claims: nextClaims,
    },
    addedComponentIds,
  };
}
