import type { McuFamily, ProjectSpecGraph } from './spec-graph.js';

export interface BoardProfile {
  family: McuFamily;
  displayName: string;
  usbVendorIds: number[];
  flashMethod: 'esptool-js' | 'uf2-drag-drop' | 'serial-only';
  defaultBaud: number;
  defaultI2cPins: { sda: string; scl: string };
  plainEnglishFlashGuide: string;
}

export const BOARD_PROFILES: Record<McuFamily, BoardProfile> = {
  'esp32-s3': {
    family: 'esp32-s3',
    displayName: 'ESP32-S3 (USB-JTAG/CDC)',
    usbVendorIds: [0x303a],
    flashMethod: 'esptool-js',
    defaultBaud: 115200,
    defaultI2cPins: { sda: 'GPIO8', scl: 'GPIO9' },
    plainEnglishFlashGuide:
      'Plug USB-C into the ESP32-S3 port. Use esptool-js to probe/flash or connect Web Serial directly if smoke-test firmware is already loaded.',
  },
  'seeed-xiao-nrf52840': {
    family: 'seeed-xiao-nrf52840',
    displayName: 'Seeed Studio XIAO nRF52840',
    usbVendorIds: [0x2886],
    flashMethod: 'uf2-drag-drop',
    defaultBaud: 115200,
    defaultI2cPins: { sda: 'D4 (SDA)', scl: 'D5 (SCL)' },
    plainEnglishFlashGuide:
      'Seeed XIAO nRF52840 uses UF2 / Arduino CDC (not esptool-js). Double-tap the tiny Reset button to mount the XIAO-SENSE USB drive and drop a .uf2 file, or connect directly over Web Serial at 115200 baud.',
  },
  rp2040: {
    family: 'rp2040',
    displayName: 'RP2040 (Pico / XIAO RP2040)',
    usbVendorIds: [0x2e8a, 0x2886],
    flashMethod: 'uf2-drag-drop',
    defaultBaud: 115200,
    defaultI2cPins: { sda: 'GP4', scl: 'GP5' },
    plainEnglishFlashGuide:
      'Hold BOOTSEL while plugging USB-C to mount RPI-RP2 and drag a .uf2 firmware file, or connect Web Serial at 115200 baud.',
  },
  stm32: {
    family: 'stm32',
    displayName: 'STM32 (USB-UART / DFU)',
    usbVendorIds: [0x0483, 0x10c4, 0x1a86, 0x0403],
    flashMethod: 'serial-only',
    defaultBaud: 115200,
    defaultI2cPins: { sda: 'PB7', scl: 'PB6' },
    plainEnglishFlashGuide:
      'Flash via ST-Link / CubeProgrammer or STM32 DFU, then connect Web Serial over your USB-UART / CDC port at 115200 baud.',
  },
  'generic-cdc': {
    family: 'generic-cdc',
    displayName: 'Generic USB-Serial / DevKit',
    usbVendorIds: [],
    flashMethod: 'serial-only',
    defaultBaud: 115200,
    defaultI2cPins: { sda: 'SDA', scl: 'SCL' },
    plainEnglishFlashGuide:
      'Flash your board using its native IDE (Arduino CLI / PlatformIO / UF2), then select any USB-Serial port in Chromium Web Serial.',
  },
};

export type BoardPresetId =
  | 'xiao-nrf52840'
  | 'xiao-esp32s3'
  | 'esp32-s3'
  | 'esp32-c3'
  | 'pico-w'
  | 'pico-rp2040'
  | 'arduino-nano-5v'
  | 'stm32-blackpill'
  | 'generic-usb';

export interface BoardCatalogEntry {
  id: BoardPresetId;
  family: McuFamily;
  group: 'Wearable & Long Battery (BLE)' | 'Wi-Fi & Connected Sensors' | 'Wired & Starter Boards' | 'Other Board on Desk';
  displayName: string;
  kitName: string;
  mpn: string;
  lcsc: string;
  operatingV: { min: number; max: number };
  absMaxV: number;
  typA: number;
  peakA: number;
  summary: string;
}

export const BOARD_CATALOG: BoardCatalogEntry[] = [
  {
    id: 'xiao-nrf52840',
    family: 'seeed-xiao-nrf52840',
    group: 'Wearable & Long Battery (BLE)',
    displayName: 'Seeed XIAO nRF52840 (BLE + Tiny)',
    kitName: 'Seeed Studio XIAO nRF52840 Dev Board (Pre-soldered or + 2.54mm Headers)',
    mpn: 'SEEED-XIAO-NRF52840',
    lcsc: 'C2913202',
    operatingV: { min: 3.0, max: 3.6 },
    absMaxV: 3.9,
    typA: 0.015,
    peakA: 0.08,
    summary: 'Best for battery-powered wearables, clips, and Bluetooth trackers.',
  },
  {
    id: 'xiao-esp32s3',
    family: 'esp32-s3',
    group: 'Wearable & Long Battery (BLE)',
    displayName: 'Seeed XIAO ESP32-S3 (Tiny + Wi-Fi + BLE)',
    kitName: 'Seeed Studio XIAO ESP32-S3 Dev Board (Wi-Fi + BLE + USB-C)',
    mpn: 'SEEED-XIAO-ESP32S3',
    lcsc: 'C2913202',
    operatingV: { min: 3.0, max: 3.6 },
    absMaxV: 3.6,
    typA: 0.06,
    peakA: 0.3,
    summary: 'Thumb-sized board when you need both compact size and Wi-Fi.',
  },
  {
    id: 'esp32-s3',
    family: 'esp32-s3',
    group: 'Wi-Fi & Connected Sensors',
    displayName: 'ESP32-S3 DevKit (Wi-Fi + BLE + USB-C)',
    kitName: 'ESP32-S3-DevKitC-1 Development Board (Breadboardable USB-C)',
    mpn: 'ESP32-S3-WROOM-1-N16R8',
    lcsc: 'C2913202',
    operatingV: { min: 3.0, max: 3.6 },
    absMaxV: 3.6,
    typA: 0.08,
    peakA: 0.35,
    summary: 'Best all-rounder for Wi-Fi sensors, web dashboards, and OLED displays.',
  },
  {
    id: 'esp32-c3',
    family: 'esp32-s3',
    group: 'Wi-Fi & Connected Sensors',
    displayName: 'ESP32-C3 SuperMini / XIAO (Low-Cost Wi-Fi)',
    kitName: 'ESP32-C3 SuperMini / XIAO Wi-Fi USB-C Dev Board',
    mpn: 'ESP32-C3',
    lcsc: 'C2838500',
    operatingV: { min: 3.0, max: 3.6 },
    absMaxV: 3.6,
    typA: 0.045,
    peakA: 0.28,
    summary: 'Compact, budget Wi-Fi + BLE board with simpler pinout than S3.',
  },
  {
    id: 'pico-w',
    family: 'rp2040',
    group: 'Wi-Fi & Connected Sensors',
    displayName: 'Raspberry Pi Pico W (RP2040 + Wi-Fi)',
    kitName: 'Raspberry Pi Pico W (RP2040 + Wi-Fi) Dev Board',
    mpn: 'RP2040-PICO-W',
    lcsc: 'C2040',
    operatingV: { min: 3.0, max: 3.6 },
    absMaxV: 3.63,
    typA: 0.04,
    peakA: 0.22,
    summary: 'Beginner-friendly drag-and-drop USB board with built-in Wi-Fi.',
  },
  {
    id: 'pico-rp2040',
    family: 'rp2040',
    group: 'Wired & Starter Boards',
    displayName: 'Raspberry Pi Pico (Simple Wired USB)',
    kitName: 'Raspberry Pi Pico / XIAO RP2040 Dev Board',
    mpn: 'RP2040',
    lcsc: 'C2040',
    operatingV: { min: 3.0, max: 3.6 },
    absMaxV: 3.63,
    typA: 0.025,
    peakA: 0.1,
    summary: 'Easiest wired 3.3 V starter board — zero wireless complexity, low cost.',
  },
  {
    id: 'arduino-nano-5v',
    family: 'generic-cdc',
    group: 'Wired & Starter Boards',
    displayName: 'Arduino Uno / Nano (5 V Logic — check sensors!)',
    kitName: 'Arduino Nano / Uno (5 V Logic) Development Board',
    mpn: 'ARDUINO-NANO-5V',
    lcsc: 'C2913202',
    operatingV: { min: 4.5, max: 5.5 },
    absMaxV: 5.5,
    typA: 0.03,
    peakA: 0.08,
    summary: 'Classic 5 V Arduino — BenchPass checks if 3.3 V sensors need a level shifter.',
  },
  {
    id: 'stm32-blackpill',
    family: 'stm32',
    group: 'Wired & Starter Boards',
    displayName: 'STM32 BlackPill (Advanced)',
    kitName: 'STM32F411 BlackPill Development Board',
    mpn: 'STM32F411CEU6',
    lcsc: 'C92489',
    operatingV: { min: 2.0, max: 3.6 },
    absMaxV: 4.0,
    typA: 0.03,
    peakA: 0.1,
    summary: 'Fast ARM microcontroller for deterministic timing or motor control.',
  },
  {
    id: 'generic-usb',
    family: 'generic-cdc',
    group: 'Other Board on Desk',
    displayName: 'Other USB-Serial Board (Generic 3.3 V)',
    kitName: 'Generic 3.3 V USB-Serial Development Board',
    mpn: 'GENERIC-3V3-DEVKIT',
    lcsc: 'C2913202',
    operatingV: { min: 3.0, max: 3.6 },
    absMaxV: 3.6,
    typA: 0.05,
    peakA: 0.15,
    summary: 'Use any breadboard-friendly 3.3 V USB-Serial dev board you already own.',
  },
];

export function findBoardCatalogEntry(idOrMpn: string): BoardCatalogEntry | undefined {
  const key = idOrMpn.trim().toLowerCase();
  return BOARD_CATALOG.find(
    (b) => b.id.toLowerCase() === key || b.mpn.toLowerCase() === key,
  );
}

export function inferMcuFamily(spec: ProjectSpecGraph): McuFamily {
  if (spec.metadata?.mcuFamily) return spec.metadata.mcuFamily;
  const mcu = spec.components.find((c) => c.status !== 'removed' && c.role === 'mcu');
  const mpn = mcu?.mpn.toUpperCase() ?? '';
  if (/XIAO.*NRF52|NRF52840/.test(mpn)) return 'seeed-xiao-nrf52840';
  if (/ESP32-?S3|ESP32/.test(mpn)) return 'esp32-s3';
  if (/RP2040/.test(mpn)) return 'rp2040';
  if (/STM32/.test(mpn)) return 'stm32';
  return 'generic-cdc';
}

/**
 * Generic Seeed XIAO nRF52840 + I2C IMU + Haptic Driver bench-validation preset.
 * Demonstrates multi-MCU support cleanly without any proprietary IP.
 */
export function createSeeedXiaoBenchPreset(): ProjectSpecGraph {
  const now = '2026-12-11T00:00:00.000Z';
  return {
    schemaVersion: 1,
    projectId: 'seeed-xiao-nrf52840-bench-v1',
    concept: {
      summary: 'Seeed XIAO nRF52840 bench validation kit with 6-axis IMU, I2C haptic driver, and protected LiPo',
      hypotheses: [
        'LSM6DSO IMU responds on I2C (0x6B/0x6A) and streams stable motion telemetry over USB Serial',
        'DRV2605L haptic driver passes auto-calibration (DIAG=0) on 3V3 rail without brownout resets',
      ],
    },
    components: [
      {
        id: 'U1',
        mpn: 'SEEED-XIAO-NRF52840',
        role: 'mcu',
        datasheetRef: {
          docId: 'DS-XIAO-NRF52840',
          url: 'https://wiki.seeedstudio.com/XIAO_BLE/',
        },
        distributor: {
          source: 'seeed-retail',
          partNo: '102010448',
          stock: 100,
          checkedAt: now,
          footprintVerified: true,
        },
        operatingV: { min: 3.0, max: 4.35 },
        absMaxV: 5.5,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'U2',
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
          checkedAt: now,
          footprintVerified: true,
        },
        operatingV: { min: 1.71, max: 3.6 },
        absMaxV: 4.8,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'U3',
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
          checkedAt: now,
          footprintVerified: true,
        },
        operatingV: { min: 2.0, max: 5.2 },
        absMaxV: 5.5,
        hasDecouplingCap: true,
        status: 'verified',
      },
      {
        id: 'BT1',
        mpn: 'PROTECTED-LIPO-1S-150MAH',
        role: 'lipo_battery',
        status: 'verified',
      },
    ],
    rails: [
      {
        id: 'V3P3',
        nominalV: 3.3,
        tolerancePct: 5,
        sourceComponentId: 'U1',
        maxCurrentA: 0.25,
        loads: [
          { componentId: 'U2', typicalA: 0.001, peakA: 0.002 },
          { componentId: 'U3', typicalA: 0.01, peakA: 0.12 },
        ],
      },
      {
        id: 'VBAT',
        nominalV: 3.7,
        tolerancePct: 15,
        sourceComponentId: 'BT1',
        maxCurrentA: 0.5,
        loads: [{ componentId: 'U1', typicalA: 0.015, peakA: 0.15 }],
      },
    ],
    buses: [
      {
        id: 'I2C0',
        type: 'I2C',
        voltageRailId: 'V3P3',
        members: [
          { componentId: 'U1', maxLogicV: 3.6, minLogicV: 3.0 },
          { componentId: 'U2', address: '0x6B', pullupOhms: 4700, maxLogicV: 3.6, minLogicV: 1.71 },
          { componentId: 'U3', address: '0x5A', pullupOhms: 4700, maxLogicV: 5.5, minLogicV: 2.0 },
        ],
      },
    ],
    pinMappings: [
      {
        mcuPin: 'D4',
        componentId: 'U2',
        componentPin: 'SDA',
        function: 'I2C_SDA',
        constraintFlags: ['none'],
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-XIAO-NRF52840', page: 1, excerptHash: 'xiao-d4-sda', parserSource: 'user_confirmed' },
          confirmedByUserAt: now,
        },
      },
      {
        mcuPin: 'D5',
        componentId: 'U2',
        componentPin: 'SCL',
        function: 'I2C_SCL',
        constraintFlags: ['none'],
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-XIAO-NRF52840', page: 1, excerptHash: 'xiao-d5-scl', parserSource: 'user_confirmed' },
          confirmedByUserAt: now,
        },
      },
      {
        mcuPin: '3V3',
        componentId: 'U3',
        componentPin: 'VIN & EN',
        function: 'POWER_3V3',
        constraintFlags: ['none'],
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C527464', page: 1, excerptHash: 'drv2605-3v3-en', parserSource: 'user_confirmed' },
          confirmedByUserAt: now,
        },
      },
    ],
    claims: [
      {
        id: 'CLM-XIAO-1',
        text: 'XIAO nRF52840 P0.13 kept floating for 50 mA safe charge on small LiPo packs',
        kind: 'pin',
        componentId: 'U1',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-XIAO-NRF52840', page: 2, excerptHash: 'xiao-p013-50ma', parserSource: 'user_confirmed' },
          confirmedByUserAt: now,
        },
      },
      {
        id: 'CLM-XIAO-2',
        text: 'DRV2605L I2C address 0x5A powered strictly from 3V3 rail (not VBAT)',
        kind: 'address',
        componentId: 'U3',
        verification: {
          status: 'verified',
          evidence: { docId: 'DS-C527464', page: 20, excerptHash: 'drv2605-0x5a', parserSource: 'user_confirmed' },
          confirmedByUserAt: now,
        },
      },
    ],
    metadata: {
      mcuFamily: 'seeed-xiao-nrf52840',
      benchKitMode: true,
      maxVoltageV: 5.0,
      isAcMains: false,
      maxContinuousCurrentA: 0.3,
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
