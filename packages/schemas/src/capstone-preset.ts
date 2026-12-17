import { ProjectSpecGraph } from './spec-graph.js';

const NOW = '2026-12-11T00:00:00.000Z';

/**
 * Verified benchmark capstone (PRD §6.2):
 * ESP32-S3-WROOM-1-N16R8 + LSM6DSOTR 6-axis IMU + DRV2605LDGSR haptic + MCP73831 + AP2112K-3.3.
 */
export function createCapstonePreset(): ProjectSpecGraph {
  return {
    schemaVersion: 1,
    projectId: 'capstone-wearable-v1',
    concept: {
      summary: 'BLE wearable posture & haptic cue band using ESP32-S3, 6-axis IMU, and LRA motor',
      hypotheses: [
        'IMU streams at >= 100 Hz over USB/BLE with < 1% dropped samples for 10 minutes',
        'Haptic LRA pulse triggers within <= 40 ms with measurable peak current spike',
        'Single-cell protected LiPo achieves >= 8 hours runtime from measured active/sleep current',
      ],
    },
    components: [
      {
        id: 'U1',
        mpn: 'ESP32-S3-WROOM-1-N16R8',
        role: 'mcu',
        datasheetRef: {
          docId: 'DS-C2913202',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/24a44651a4767a6582addcdaa9cab2ca.pdf?productCode=C2913202',
          revision: 'v1.3',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C2913202',
          stock: 34341,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 3.0, max: 3.6 },
        absMaxV: 3.6,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'U4',
        mpn: 'LSM6DSOTR',
        role: 'imu',
        datasheetRef: {
          docId: 'DS-C2655100',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/9b8183d12f183970849d8eecce406049.pdf?productCode=C2655100',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C2655100',
          stock: 18022,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 1.71, max: 3.6 },
        absMaxV: 4.8,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'U5',
        mpn: 'DRV2605LDGSR',
        role: 'haptic_driver',
        datasheetRef: {
          docId: 'DS-C527464',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/120722fa6d357888573ab9e919a5c364.pdf?productCode=C527464',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C527464',
          stock: 10604,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 2.0, max: 5.2 },
        absMaxV: 5.5,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'U2',
        mpn: 'MCP73831T-2ACI/OT',
        role: 'charger',
        datasheetRef: {
          docId: 'DS-C424093',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/c7ec00710e742b7fb9393e620ae1332b.pdf?productCode=C424093',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C424093',
          stock: 7875,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 3.75, max: 6.0 },
        absMaxV: 7.0,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'U3',
        mpn: 'AP2112K-3.3TRG1',
        role: 'regulator',
        datasheetRef: {
          docId: 'DS-C51118',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/5b29baebdc4332b382a530ff21092301.pdf?productCode=C51118',
          revision: 'Rev. 2-2',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C51118',
          stock: 97437,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 2.5, max: 6.0 },
        absMaxV: 6.5,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'BT1',
        mpn: 'PROTECTED-LIPO-1S-500MAH',
        role: 'lipo_battery',
        status: 'verified',
      },
    ],
    rails: [
      {
        id: 'V3P3',
        nominalV: 3.3,
        tolerancePct: 5,
        sourceComponentId: 'U3',
        maxCurrentA: 0.6,
        loads: [
          { componentId: 'U1', typicalA: 0.08, peakA: 0.35 },
          { componentId: 'U4', typicalA: 0.001, peakA: 0.002 },
          { componentId: 'U5', typicalA: 0.01, peakA: 0.12 },
        ],
      },
      {
        id: 'VBAT',
        nominalV: 3.7,
        tolerancePct: 15,
        sourceComponentId: 'BT1',
        maxCurrentA: 1.0,
        loads: [{ componentId: 'U3', typicalA: 0.1, peakA: 0.48 }],
      },
    ],
    buses: [
      {
        id: 'I2C0',
        type: 'I2C',
        voltageRailId: 'V3P3',
        members: [
          { componentId: 'U1', maxLogicV: 3.6, minLogicV: 3.0 },
          { componentId: 'U4', address: '0x6A', pullupOhms: 4700, maxLogicV: 3.6, minLogicV: 1.71 },
          { componentId: 'U5', address: '0x5A', pullupOhms: 4700, maxLogicV: 5.5, minLogicV: 2.0 },
        ],
      },
    ],
    pinMappings: [
      {
        mcuPin: 'GPIO8',
        componentId: 'U4',
        componentPin: '14 (SDA)',
        function: 'I2C_SDA',
        constraintFlags: ['none'],
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C2655100', page: 8, excerptHash: 'lsm6dso-pin14-sda', parserSource: 'structured_parser' },
          confirmedByUserAt: NOW,
        },
      },
      {
        mcuPin: 'GPIO9',
        componentId: 'U4',
        componentPin: '13 (SCL)',
        function: 'I2C_SCL',
        constraintFlags: ['none'],
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C2655100', page: 8, excerptHash: 'lsm6dso-pin13-scl', parserSource: 'structured_parser' },
          confirmedByUserAt: NOW,
        },
      },
    ],
    claims: [
      {
        id: 'CLM-1',
        text: 'ESP32-S3-WROOM-1 VDD33 abs max is 3.6 V (Table 9, p.16)',
        kind: 'voltage',
        componentId: 'U1',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C2913202', page: 16, excerptHash: 'esp32s3-absmax-3v6', parserSource: 'structured_parser' },
          confirmedByUserAt: NOW,
        },
      },
      {
        id: 'CLM-2',
        text: 'LSM6DSOTR default I2C address 0x6A when SDO/SA0=GND (p.35)',
        kind: 'address',
        componentId: 'U4',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C2655100', page: 35, excerptHash: 'lsm6dso-i2c-0x6a', parserSource: 'user_confirmed' },
          confirmedByUserAt: NOW,
        },
      },
      {
        id: 'CLM-3',
        text: 'DRV2605L fixed I2C address 0x5A (Section 7.5.1)',
        kind: 'address',
        componentId: 'U5',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C527464', page: 20, excerptHash: 'drv2605l-i2c-0x5a', parserSource: 'user_confirmed' },
          confirmedByUserAt: NOW,
        },
      },
    ],
    metadata: {
      maxVoltageV: 5.0,
      isAcMains: false,
      maxContinuousCurrentA: 0.5,
      pcbLayers: 2,
      hasImpedanceControlledNets: false,
      hasCustomRfAntenna: false,
      hasBareCellBatteryPack: false,
      minEnclosureWallMm: 2.0,
      hasAntennaKeepoutViolation: false,
      drcErrors: 0,
      ercErrors: 0,
      unacknowledgedDfmWarnings: 0,
    },
  };
}

/**
 * M1 Drill Dataset (PRD §3.3): 5 planted AI-spec errors on an ESP32-S3 concept.
 * Parameterized seed support so each learner attempt can vary pin/address details.
 */
export function createM1SeededFaultSpec(seed = 1): ProjectSpecGraph {
  const base = createCapstonePreset();
  const strappingPin = seed % 2 === 0 ? 'GPIO46' : 'GPIO45';
  return {
    ...base,
    projectId: `m1-drill-seed-${seed}`,
    components: [
      ...base.components.filter((c) => c.id !== 'U4'),
      {
        ...base.components[1], // U4 IMU
        id: 'U4',
        mpn: 'LSM6DSOTR',
        operatingV: { min: 4.5, max: 5.5 }, // Planted error #2: incompatible 5V spec on 3.3V bus
        hasDecouplingCap: false,
        status: 'unverified',
      },
      {
        id: 'U99',
        mpn: 'ESP32-S3-HYPER-FAKE-9000', // Planted error #4: nonexistent MPN (no stock/distributor)
        role: 'coprocessor',
        status: 'unverified',
      },
    ],
    buses: [
      {
        id: 'I2C0',
        type: 'I2C',
        voltageRailId: 'V3P3',
        members: [
          { componentId: 'U1', maxLogicV: 3.6, minLogicV: 3.0 },
          // Planted error #1: I2C address collision (both 0x5A) + Planted error #3: missing pull-up!
          { componentId: 'U4', address: '0x5A', maxLogicV: 5.5, minLogicV: 4.5 },
          { componentId: 'U5', address: '0x5A', maxLogicV: 5.5, minLogicV: 2.0 },
        ],
      },
    ],
    pinMappings: [
      ...base.pinMappings,
      {
        // Planted error #5: strapping pin used as general output GPIO
        mcuPin: strappingPin,
        componentId: 'U5',
        componentPin: '5 (EN)',
        function: 'HAPTIC_ENABLE_GPIO',
        constraintFlags: ['strapping'],
        verification: { status: 'unverified' },
      },
    ],
  };
}

/**
 * Starter Example 1: Smart Plant Soil & Environmental Monitor (USB-C powered, zero LiPo).
 * ESP32-S3 + ADS1115 16-bit ADC (0x48) + BME280 Env Sensor (0x76) + AP2112K-3.3.
 */
export function createPlantSoilMonitorPreset(): ProjectSpecGraph {
  return {
    schemaVersion: 1,
    projectId: 'plant-soil-monitor-v1',
    concept: {
      summary: 'Smart Plant Soil & Watering Monitor (ESP32-S3 + 16-bit Soil ADC + Temp/Humidity, USB-C powered)',
      hypotheses: [
        '16-bit ADC (0x48) resolves wet vs dry soil probe delta (>= 400 mV) cleanly above rest noise floor',
        'BME280 (0x76) reports ambient temperature & humidity over shared 3.3 V I2C bus without lockups',
      ],
    },
    components: [
      {
        id: 'U1',
        mpn: 'ESP32-S3-WROOM-1-N16R8',
        role: 'mcu',
        datasheetRef: {
          docId: 'DS-C2913202',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/24a44651a4767a6582addcdaa9cab2ca.pdf?productCode=C2913202',
          revision: 'v1.3',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C2913202',
          stock: 34341,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 3.0, max: 3.6 },
        absMaxV: 3.6,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'U2',
        mpn: 'ADS1115IDGSR',
        role: 'adc',
        datasheetRef: {
          docId: 'DS-C37593',
          url: 'https://www.ti.com/lit/ds/symlink/ads1115.pdf',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C37593',
          stock: 19200,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 2.0, max: 5.5 },
        absMaxV: 5.5,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'U3',
        mpn: 'BME280',
        role: 'environment_sensor',
        datasheetRef: {
          docId: 'DS-C92489',
          url: 'https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bme280-ds002.pdf',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C92489',
          stock: 8400,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 1.71, max: 3.6 },
        absMaxV: 4.25,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'U4',
        mpn: 'AP2112K-3.3TRG1',
        role: 'regulator',
        datasheetRef: {
          docId: 'DS-C51118',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/5b29baebdc4332b382a530ff21092301.pdf?productCode=C51118',
          revision: 'Rev. 2-2',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C51118',
          stock: 97437,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 2.5, max: 6.0 },
        absMaxV: 6.5,
        hasDecouplingCap: true,
        status: 'verified',
      },
    ],
    rails: [
      {
        id: 'V3P3',
        nominalV: 3.3,
        tolerancePct: 5,
        sourceComponentId: 'U4',
        maxCurrentA: 0.6,
        loads: [
          { componentId: 'U1', typicalA: 0.08, peakA: 0.32 },
          { componentId: 'U2', typicalA: 0.0002, peakA: 0.0003 },
          { componentId: 'U3', typicalA: 0.001, peakA: 0.002 },
        ],
      },
    ],
    buses: [
      {
        id: 'I2C0',
        type: 'I2C',
        voltageRailId: 'V3P3',
        members: [
          { componentId: 'U1', maxLogicV: 3.6, minLogicV: 3.0 },
          { componentId: 'U2', address: '0x48', pullupOhms: 4700, maxLogicV: 5.5, minLogicV: 2.0 },
          { componentId: 'U3', address: '0x76', pullupOhms: 4700, maxLogicV: 3.6, minLogicV: 1.2 },
        ],
      },
    ],
    pinMappings: [
      {
        mcuPin: 'GPIO8',
        componentId: 'U2',
        componentPin: 'SDA',
        function: 'I2C_SDA',
        constraintFlags: ['none'],
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C37593', page: 5, excerptHash: 'ads1115-sda', parserSource: 'structured_parser' },
          confirmedByUserAt: NOW,
        },
      },
      {
        mcuPin: 'GPIO9',
        componentId: 'U3',
        componentPin: 'SCK',
        function: 'I2C_SCL',
        constraintFlags: ['none'],
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C92489', page: 28, excerptHash: 'bme280-scl', parserSource: 'structured_parser' },
          confirmedByUserAt: NOW,
        },
      },
    ],
    claims: [
      {
        id: 'CLM-SOIL-1',
        text: 'ADS1115 default I2C address 0x48 with ADDR pin tied to GND (p.23)',
        kind: 'address',
        componentId: 'U2',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C37593', page: 23, excerptHash: 'ads1115-0x48', parserSource: 'structured_parser' },
          confirmedByUserAt: NOW,
        },
      },
      {
        id: 'CLM-SOIL-2',
        text: 'BME280 default I2C address 0x76 (SDO=GND), VDD max 3.6 V (Table 1, p.3)',
        kind: 'voltage',
        componentId: 'U3',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C92489', page: 3, excerptHash: 'bme280-3v6', parserSource: 'user_confirmed' },
          confirmedByUserAt: NOW,
        },
      },
    ],
    metadata: {
      maxVoltageV: 5.0,
      isAcMains: false,
      maxContinuousCurrentA: 0.35,
      pcbLayers: 2,
      hasImpedanceControlledNets: false,
      hasCustomRfAntenna: false,
      hasBareCellBatteryPack: false,
      minEnclosureWallMm: 2.0,
      hasAntennaKeepoutViolation: false,
      drcErrors: 0,
      ercErrors: 0,
      unacknowledgedDfmWarnings: 0,
    },
  };
}

/**
 * Starter Example 3: Desk CO2 & Air Quality Monitor (USB-C powered, zero LiPo).
 * ESP32-S3 + SCD41 CO2 (0x62) + SSD1306 OLED (0x3C) + AP2112K-3.3.
 */
export function createCo2MonitorPreset(): ProjectSpecGraph {
  return {
    schemaVersion: 1,
    projectId: 'desk-co2-monitor-v1',
    concept: {
      summary: 'Desk CO2 & Air Quality Monitor (ESP32-S3 + SCD41 CO2 Sensor + SSD1306 OLED, USB-C powered)',
      hypotheses: [
        'SCD41 CO2 sensor (0x62) reports 400-2000 ppm over I2C without sagging 3.3 V during IR pulses',
        'SSD1306 OLED (0x3C) displays live PPM readout cleanly on the shared I2C bus',
      ],
    },
    components: [
      {
        id: 'U1',
        mpn: 'ESP32-S3-WROOM-1-N16R8',
        role: 'mcu',
        datasheetRef: {
          docId: 'DS-C2913202',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/24a44651a4767a6582addcdaa9cab2ca.pdf?productCode=C2913202',
          revision: 'v1.3',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C2913202',
          stock: 34341,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 3.0, max: 3.6 },
        absMaxV: 3.6,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'U2',
        mpn: 'SCD41-D-R2',
        role: 'air_quality_sensor',
        datasheetRef: {
          docId: 'DS-C2935723',
          url: 'https://sensirion.com/media/documents/48C4B7FB/64C134E7/Sensirion_SCD4x_Datasheet.pdf',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C2935723',
          stock: 2150,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 2.4, max: 5.5 },
        absMaxV: 6.0,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'U3',
        mpn: 'SSD1306',
        role: 'display',
        datasheetRef: {
          docId: 'DS-C14267',
          url: 'https://cdn-shop.adafruit.com/datasheets/SSD1306.pdf',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C14267',
          stock: 15800,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 1.65, max: 3.3 },
        absMaxV: 4.0,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'U4',
        mpn: 'AP2112K-3.3TRG1',
        role: 'regulator',
        datasheetRef: {
          docId: 'DS-C51118',
          url: 'https://datasheet.lcsc.com/datasheet/pdf/5b29baebdc4332b382a530ff21092301.pdf?productCode=C51118',
          revision: 'Rev. 2-2',
        },
        distributor: {
          source: 'jlcpcb',
          partNo: 'C51118',
          stock: 97437,
          checkedAt: NOW,
          footprintVerified: true,
        },
        operatingV: { min: 2.5, max: 6.0 },
        absMaxV: 6.5,
        hasDecouplingCap: true,
        status: 'verified',
      },
    ],
    rails: [
      {
        id: 'V3P3',
        nominalV: 3.3,
        tolerancePct: 5,
        sourceComponentId: 'U4',
        maxCurrentA: 0.6,
        loads: [
          { componentId: 'U1', typicalA: 0.08, peakA: 0.25 },
          { componentId: 'U2', typicalA: 0.018, peakA: 0.2 },
          { componentId: 'U3', typicalA: 0.015, peakA: 0.03 },
        ],
      },
    ],
    buses: [
      {
        id: 'I2C0',
        type: 'I2C',
        voltageRailId: 'V3P3',
        members: [
          { componentId: 'U1', maxLogicV: 3.6, minLogicV: 3.0 },
          { componentId: 'U2', address: '0x62', pullupOhms: 4700, maxLogicV: 5.5, minLogicV: 2.4 },
          { componentId: 'U3', address: '0x3C', pullupOhms: 4700, maxLogicV: 3.6, minLogicV: 1.65 },
        ],
      },
    ],
    pinMappings: [
      {
        mcuPin: 'GPIO8',
        componentId: 'U2',
        componentPin: 'SDA',
        function: 'I2C_SDA',
        constraintFlags: ['none'],
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C2935723', page: 7, excerptHash: 'scd41-sda', parserSource: 'structured_parser' },
          confirmedByUserAt: NOW,
        },
      },
      {
        mcuPin: 'GPIO9',
        componentId: 'U2',
        componentPin: 'SCL',
        function: 'I2C_SCL',
        constraintFlags: ['none'],
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C2935723', page: 7, excerptHash: 'scd41-scl', parserSource: 'structured_parser' },
          confirmedByUserAt: NOW,
        },
      },
    ],
    claims: [
      {
        id: 'CLM-CO2-1',
        text: 'SCD41 fixed I2C address 0x62, VDD 2.4-5.5 V (Table 3, p.4)',
        kind: 'address',
        componentId: 'U2',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C2935723', page: 4, excerptHash: 'scd41-0x62', parserSource: 'structured_parser' },
          confirmedByUserAt: NOW,
        },
      },
      {
        id: 'CLM-CO2-2',
        text: 'SSD1306 default I2C address 0x3C, logic max 3.6 V (Section 8.1)',
        kind: 'voltage',
        componentId: 'U3',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C14267', page: 15, excerptHash: 'ssd1306-0x3c', parserSource: 'user_confirmed' },
          confirmedByUserAt: NOW,
        },
      },
    ],
    metadata: {
      maxVoltageV: 5.0,
      isAcMains: false,
      maxContinuousCurrentA: 0.48,
      pcbLayers: 2,
      hasImpedanceControlledNets: false,
      hasCustomRfAntenna: false,
      hasBareCellBatteryPack: false,
      minEnclosureWallMm: 2.0,
      hasAntennaKeepoutViolation: false,
      drcErrors: 0,
      ercErrors: 0,
      unacknowledgedDfmWarnings: 0,
    },
  };
}
