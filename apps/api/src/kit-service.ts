import {
  BOARD_CATALOG,
  BOARD_PROFILES,
  findBoardCatalogEntry,
  inferMcuFamily,
  type BenchKitItem,
  type BoardCatalogEntry,
  type BoardPresetId,
  type Bus,
  type Claim,
  type Component,
  type McuFamily,
  type PinMapping,
  type ProjectSpecGraph,
  type Rail,
} from '@benchpass/schemas';
import { evaluateG0 } from '@benchpass/rule-engine';
import { checkUserPromptGuardrails, sanitizeUntrustedData } from '@benchpass/tutor-guardrails';
import { lookupComponentStock } from './stock-service.js';
import { getGeminiModelName } from './tutor-llm.js';

function urlForSearch(distributor: string, query: string): string {
  const q = encodeURIComponent(query);
  switch (distributor) {
    case 'digikey':
      return `https://www.digikey.com/en/products/result?keywords=${q}`;
    case 'mouser':
      return `https://www.mouser.com/c/?q=${q}`;
    case 'robu':
      return `https://robu.in/?s=${q}&post_type=product`;
    case 'lcsc':
      return `https://www.lcsc.com/search?q=${q}`;
    default:
      return `https://www.google.com/search?q=${q}`;
  }
}

/**
 * Generates an orderable Pre-PCB Bench Prototyping Kit (DevKit + Breadboard Breakouts +
 * Passives + Wiring + Safety Gear) from any ProjectSpecGraph BEFORE Stage 4 custom PCB design.
 */
export function buildBenchOrderKit(spec: ProjectSpecGraph): BenchKitItem[] {
  const mcuFamily = inferMcuFamily(spec);
  const profile = BOARD_PROFILES[mcuFamily];
  const items: BenchKitItem[] = [];

  for (const comp of spec.components) {
    if (comp.status === 'removed') continue;
    if (comp.role === 'mcu') {
      const catalogMatch = findBoardCatalogEntry(comp.mpn);
      const label = catalogMatch
        ? catalogMatch.kitName
        : mcuFamily === 'seeed-xiao-nrf52840'
          ? 'Seeed Studio XIAO nRF52840 Dev Board (Pre-soldered or + 2.54mm Headers)'
          : mcuFamily === 'esp32-s3'
            ? 'ESP32-S3-DevKitC-1 Development Board (Breadboardable USB-C)'
            : mcuFamily === 'rp2040'
              ? 'Raspberry Pi Pico / XIAO RP2040 Dev Board'
              : `${comp.mpn} Development / Breakout Board`;
      items.push({
        id: `KIT-${comp.id}`,
        name: label,
        category: 'devkit',
        qty: 1,
        mpn: comp.mpn,
        lcsc: comp.distributor?.partNo,
        whyNeeded: 'Breadboard-ready MCU dev board for USB-C smoke test before soldering bare modules.',
        unitPriceEstimateUsd: mcuFamily === 'seeed-xiao-nrf52840' ? 9.9 : 8.5,
        orderLinks: [
          { distributor: 'Robu.in', url: urlForSearch('robu', label.split('(')[0].trim()) },
          { distributor: 'DigiKey', url: urlForSearch('digikey', comp.mpn) },
          { distributor: 'Mouser', url: urlForSearch('mouser', comp.mpn) },
        ],
      });
      continue;
    }

    if (comp.role === 'lipo_battery') {
      items.push({
        id: `KIT-${comp.id}`,
        name: `${comp.mpn} (Protected Single-Cell LiPo w/ PCM & JST Lead)`,
        category: 'power',
        qty: 1,
        mpn: comp.mpn,
        whyNeeded: 'Protected LiPo cell required by Rule G-5 (never use unprotected bare cells).',
        unitPriceEstimateUsd: 4.5,
        orderLinks: [
          { distributor: 'Robu.in', url: urlForSearch('robu', '3.7V protected LiPo battery PCM') },
          { distributor: 'DigiKey', url: urlForSearch('digikey', '3.7V protected LiPo battery') },
        ],
      });
      items.push({
        id: 'KIT-LIPO-BAG',
        name: 'Fireproof LiPo Safety Charging Bag',
        category: 'tooling',
        qty: 1,
        whyNeeded: 'Mandatory fire-containment gear per Safety Gate G2-06.',
        unitPriceEstimateUsd: 5.0,
        orderLinks: [
          { distributor: 'Robu.in', url: urlForSearch('robu', 'LiPo fireproof safety bag') },
        ],
      });
      continue;
    }

    const breakoutName =
      comp.role === 'led_indicator'
        ? `${comp.mpn} Addressable RGB LED Ring / Strip Module (0.1" Header)`
        : `${comp.mpn} Breakout Module (0.1" Header / Qwiic / STEMMA QT)`;
    items.push({
      id: `KIT-${comp.id}`,
      name: breakoutName,
      category: 'breakout',
      qty: 1,
      mpn: comp.mpn,
      lcsc: comp.distributor?.partNo,
      whyNeeded: `Pre-mounted breakout for ${comp.role} so you can validate on breadboard without SMD reflow.`,
      unitPriceEstimateUsd: 6.0,
      orderLinks: [
        { distributor: 'Robu.in', url: urlForSearch('robu', `${comp.mpn} breakout`) },
        { distributor: 'DigiKey', url: urlForSearch('digikey', `${comp.mpn} breakout`) },
        ...(comp.distributor?.partNo
          ? [{ distributor: 'LCSC', url: urlForSearch('lcsc', comp.distributor.partNo) }]
          : []),
      ],
    });
    if (comp.role === 'audio_amp') {
      items.push({
        id: `KIT-${comp.id}-SPK`,
        name: 'Mini 3W 4Ω / 8Ω Enclosed Speaker (for I2S Audio Amp)',
        category: 'breakout',
        qty: 1,
        whyNeeded: 'Speaker transducer connected to the MAX98357A amplifier for voice/audio replies.',
        unitPriceEstimateUsd: 2.5,
        orderLinks: [
          { distributor: 'Robu.in', url: urlForSearch('robu', '3W 4 ohm mini speaker') },
          { distributor: 'DigiKey', url: urlForSearch('digikey', '4 ohm 3W speaker') },
        ],
      });
    }
  }

  // Add I2C pull-up & decoupling passives + breadboard essentials
  if (spec.buses.some((b) => b.type === 'I2C')) {
    items.push({
      id: 'KIT-I2C-PULLUPS',
      name: '4.7 kΩ 1/4W Through-Hole Resistor Pack (I2C Pull-Ups)',
      category: 'passive',
      qty: 10,
      whyNeeded: `I2C SDA/SCL (${profile.defaultI2cPins.sda}/${profile.defaultI2cPins.scl}) require pull-ups to rail if breakout lacks onboard resistors.`,
      unitPriceEstimateUsd: 0.5,
      orderLinks: [
        { distributor: 'Robu.in', url: urlForSearch('robu', '4.7k resistor') },
        { distributor: 'DigiKey', url: urlForSearch('digikey', '4.7k ohm resistor through hole') },
      ],
    });
  }

  items.push(
    {
      id: 'KIT-DECOUPLING',
      name: '0.1 µF & 10 µF Ceramic Capacitor Assortment (Through-Hole / Breadboard)',
      category: 'passive',
      qty: 1,
      whyNeeded: 'Local power-rail decoupling prevents brownouts on transient bursts.',
      unitPriceEstimateUsd: 1.5,
      orderLinks: [{ distributor: 'Robu.in', url: urlForSearch('robu', '0.1uF 10uF capacitor kit') }],
    },
    {
      id: 'KIT-BREADBOARD-WIRES',
      name: '400-Point Solderless Breadboard + M-M / M-F Dupont Jumper Wire Kit + USB-C Data Cable',
      category: 'tooling',
      qty: 1,
      whyNeeded: 'Allows tool-free Stage 2 wiring and rapid swaps before designing a PCB.',
      unitPriceEstimateUsd: 4.0,
      orderLinks: [{ distributor: 'Robu.in', url: urlForSearch('robu', '400 point breadboard jumper wire kit') }],
    },
    {
      id: 'KIT-DMM',
      name: 'Digital Multimeter with Continuity Beep (Essential for Gate G2)',
      category: 'tooling',
      qty: 1,
      whyNeeded: 'Mandatory for Gate G2 power-off continuity, polarity, and post-power rail checks.',
      unitPriceEstimateUsd: 9.0,
      orderLinks: [{ distributor: 'Robu.in', url: urlForSearch('robu', 'digital multimeter continuity') }],
    },
  );

  return items;
}

export function formatBenchKitCsv(items: BenchKitItem[]): string {
  const esc = (v: string | number | undefined) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = ['"ID","Category","Item","Qty","MPN","LCSC","Why Needed","Primary Order Link"'];
  for (const item of items) {
    rows.push(
      [
        esc(item.id),
        esc(item.category),
        esc(item.name),
        esc(item.qty),
        esc(item.mpn),
        esc(item.lcsc),
        esc(item.whyNeeded),
        esc(item.orderLinks[0]?.url),
      ].join(','),
    );
  }
  return rows.join('\r\n');
}

interface CatalogModule {
  keywords: RegExp;
  mpn: string;
  role: string;
  lcsc: string;
  address?: string;
  operatingV: { min: number; max: number };
  absMaxV: number;
  typicalA: number;
  peakA: number;
  maxLogicV: number;
  minLogicV: number;
  hypothesis: string;
}

const CATALOG_MODULES: CatalogModule[] = [
  {
    keywords: /\b(co2|carbon\s*dioxide|air\s*quality|air\s*monitor|voc|scd41|scd40)\b/i,
    mpn: 'SCD41-D-R2',
    role: 'air_quality_sensor',
    lcsc: 'C2935723',
    address: '0x62',
    operatingV: { min: 2.4, max: 5.5 },
    absMaxV: 6.0,
    typicalA: 0.018,
    peakA: 0.2,
    maxLogicV: 5.5,
    minLogicV: 2.4,
    hypothesis: 'CO2 sensor returns plausible 400–2000 ppm readings over I2C (0x62) with < 2% variation at rest',
  },
  {
    keywords: /\b(temp|temperature|thermo|humidity|pressure|weather|climate|bme280|sht40|plant|soil|greenhouse)\b/i,
    mpn: 'BME280',
    role: 'environment_sensor',
    lcsc: 'C92489',
    address: '0x76',
    operatingV: { min: 1.71, max: 3.6 },
    absMaxV: 4.25,
    typicalA: 0.001,
    peakA: 0.002,
    maxLogicV: 3.6,
    minLogicV: 1.2,
    hypothesis: 'Environmental sensor streams stable temperature/humidity telemetry over I2C (0x76) for 10 min',
  },
  {
    keywords: /\b(soil|moisture|adc|analog|water|plant|ph|light|ldr)\b/i,
    mpn: 'ADS1115IDGSR',
    role: 'adc',
    lcsc: 'C37593',
    address: '0x48',
    operatingV: { min: 2.0, max: 5.5 },
    absMaxV: 5.5,
    typicalA: 0.0002,
    peakA: 0.0003,
    maxLogicV: 5.5,
    minLogicV: 2.0,
    hypothesis: '16-bit ADC resolves wet vs dry probe voltage delta cleanly above baseline noise floor',
  },
  {
    keywords: /\b(imu|tilt|slouch|angle|motion|posture|accel|gyro|vibrat|lsm6|wearable|gesture)\b/i,
    mpn: 'LSM6DSOTR',
    role: 'imu',
    lcsc: 'C2655100',
    address: '0x6B',
    operatingV: { min: 1.71, max: 3.6 },
    absMaxV: 4.8,
    typicalA: 0.001,
    peakA: 0.002,
    maxLogicV: 3.6,
    minLogicV: 1.71,
    hypothesis: '6-axis IMU streams >= 100 Hz over USB Serial with < 1% dropped frames',
  },
  {
    keywords: /\b(haptic|buzz|buzzer|vibrat|vibration|lra|tactile|drv2605)\b/i,
    mpn: 'DRV2605LDGSR',
    role: 'haptic_driver',
    lcsc: 'C527464',
    address: '0x5A',
    operatingV: { min: 2.0, max: 5.2 },
    absMaxV: 5.5,
    typicalA: 0.01,
    peakA: 0.12,
    maxLogicV: 5.5,
    minLogicV: 2.0,
    hypothesis: 'Haptic driver completes auto-calibration (DIAG=0) without sagging the 3.3 V rail',
  },
  {
    keywords: /\b(led|leds|rgb|neopixel|ws2812|sk6812|indicator\s*lights?|alert\s*lights?|status\s*lights?)\b/i,
    mpn: 'SK6812mini-012',
    role: 'led_indicator',
    lcsc: 'C2886570',
    operatingV: { min: 3.3, max: 5.5 },
    absMaxV: 5.5,
    typicalA: 0.02,
    peakA: 0.18,
    maxLogicV: 5.5,
    minLogicV: 3.0,
    hypothesis: 'Addressable RGB LED module displays crisp red/green alert status without 3.3 V rail sag',
  },
  {
    keywords: /\b(oled|display|screen|clock|ticker|watch|timer|alarm|pomodoro|mirror|weather\s*station|e-?ink|lcd|tft|ssd1306)\b/i,
    mpn: 'SSD1306',
    role: 'display',
    lcsc: 'C14267',
    address: '0x3C',
    operatingV: { min: 1.65, max: 3.3 },
    absMaxV: 4.0,
    typicalA: 0.015,
    peakA: 0.03,
    maxLogicV: 3.6,
    minLogicV: 1.65,
    hypothesis: 'OLED renders live telemetry frame over I2C (0x3C) without bus lockups',
  },
  {
    keywords: /\b(current|power\s*monitor|ina219|watt|battery\s*monitor)\b/i,
    mpn: 'INA219AIDCNR',
    role: 'power_monitor',
    lcsc: 'C87469',
    address: '0x40',
    operatingV: { min: 3.0, max: 5.5 },
    absMaxV: 6.0,
    typicalA: 0.001,
    peakA: 0.002,
    maxLogicV: 5.5,
    minLogicV: 3.0,
    hypothesis: 'INA219 reports bus voltage and mA draw within ±5% of multimeter ground truth',
  },
  {
    keywords: /\b(stepper|motor|actuator|a4988|tmc2209)\b/i,
    mpn: 'TMC2209-LA-T',
    role: 'motor_driver',
    lcsc: 'C2836813',
    operatingV: { min: 3.0, max: 5.5 },
    absMaxV: 5.5,
    typicalA: 0.05,
    peakA: 0.8,
    maxLogicV: 5.5,
    minLogicV: 3.0,
    hypothesis: 'Stepper driver executes commanded steps smoothly below 3 A continuous scope limit',
  },
  {
    keywords: /\b(distance|tof|lidar|ranging|proximity|ultrasonic|sonar|obstacle|parking|blind\s*spot|tank\s*level|flood|vl53)\b/i,
    mpn: 'VL53L0CXV0DH/1',
    role: 'distance_sensor',
    lcsc: 'C91199',
    address: '0x29',
    operatingV: { min: 2.6, max: 3.5 },
    absMaxV: 3.6,
    typicalA: 0.019,
    peakA: 0.04,
    maxLogicV: 3.6,
    minLogicV: 2.6,
    hypothesis: '3.3 V ranging sensor reports accurate distance cleanly over I2C (0x29)',
  },
  {
    keywords: /\b(ppg|heart\s*rate|pulse|spo2|oximeter|max30102|max30100)\b/i,
    mpn: 'MAX30102EFD+',
    role: 'optical_sensor',
    lcsc: 'C2645269',
    address: '0x57',
    operatingV: { min: 1.7, max: 2.0 },
    absMaxV: 2.2,
    typicalA: 0.001,
    peakA: 0.05,
    maxLogicV: 3.6,
    minLogicV: 1.7,
    hypothesis: 'Optical PPG sensor detects stable pulsatile AC/DC ratio over I2C (0x57) with 1.8V core breakout',
  },
  {
    keywords: /\b(gps|gnss|location|tracker|neo-?6m)\b/i,
    mpn: 'NEO-6M-0-001',
    role: 'gnss',
    lcsc: 'C19260',
    operatingV: { min: 2.7, max: 3.6 },
    absMaxV: 3.6,
    typicalA: 0.045,
    peakA: 0.067,
    maxLogicV: 3.6,
    minLogicV: 2.7,
    hypothesis: 'GNSS module acquires valid NMEA GGA fix outdoors within 60 s over UART',
  },
  {
    keywords: /\b(lora|sub-?ghz|long\s*range|sx1262|rfm95)\b/i,
    mpn: 'SX1262IMLTRT',
    role: 'radio',
    lcsc: 'C191341',
    operatingV: { min: 1.8, max: 3.7 },
    absMaxV: 3.9,
    typicalA: 0.015,
    peakA: 0.118,
    maxLogicV: 3.7,
    minLogicV: 1.8,
    hypothesis: 'Sub-GHz LoRa module transmits and acknowledges packets over SPI without brownout',
  },
  {
    keywords: /\b(pump|valve|solenoid|relay|mosfet|fan|heater|watering)\b/i,
    mpn: 'AO3400A',
    role: 'power_switch',
    lcsc: 'C20917',
    operatingV: { min: 2.5, max: 5.5 },
    absMaxV: 30.0,
    typicalA: 0.05,
    peakA: 1.2,
    maxLogicV: 5.5,
    minLogicV: 2.5,
    hypothesis: 'Low-side N-MOSFET switch actuates load cleanly below 3 A scope limit with flyback diode',
  },
  {
    keywords: /\b(servo|lock|door|latch|feeder|gate|pan|tilt\s*mount)\b/i,
    mpn: 'PCA9685PW',
    role: 'actuator_driver',
    lcsc: 'C92206',
    address: '0x40',
    operatingV: { min: 2.3, max: 5.5 },
    absMaxV: 6.0,
    typicalA: 0.006,
    peakA: 0.025,
    maxLogicV: 5.5,
    minLogicV: 2.3,
    hypothesis: 'PWM controller drives servo/lock pulses over I2C (0x40) with clean rail decoupling',
  },
  {
    keywords: /\b(rfid|nfc|badge|keycard|access\s*control|smart\s*card|rc522|pn532)\b/i,
    mpn: 'MFRC52202HN1,151',
    role: 'rfid_reader',
    lcsc: 'C11322',
    operatingV: { min: 2.5, max: 3.6 },
    absMaxV: 3.6,
    typicalA: 0.026,
    peakA: 0.05,
    maxLogicV: 3.6,
    minLogicV: 2.5,
    hypothesis: '13.56 MHz RFID/NFC reader scans tag UID cleanly within 3 cm over SPI',
  },
  {
    keywords: /\b(weight|scale|load\s*cell|hx711|gram|kg)\b/i,
    mpn: 'HX711',
    role: 'weight_adc',
    lcsc: 'C43656',
    operatingV: { min: 2.6, max: 5.5 },
    absMaxV: 5.5,
    typicalA: 0.0015,
    peakA: 0.002,
    maxLogicV: 5.5,
    minLogicV: 2.6,
    hypothesis: '24-bit bridge ADC reads stable tare baseline and calibrated gram delta cleanly',
  },
  {
    keywords: /\b(sound|noise|mic|microphone|decibel|voice|clap|audio|chatbot|assistant|ai\s*bot|walkie|intercom|inmp441|ics-?43434)\b/i,
    mpn: 'ICS-43434',
    role: 'audio_sensor',
    lcsc: 'C5656610',
    operatingV: { min: 1.62, max: 3.63 },
    absMaxV: 4.0,
    typicalA: 0.0005,
    peakA: 0.001,
    maxLogicV: 3.63,
    minLogicV: 1.62,
    hypothesis: 'I2S digital MEMS microphone captures clean acoustic/voice audio without rail noise',
  },
  {
    keywords: /\b(speaker|chatbot|assistant|voice|audio|talk|alarm|walkie|mp3|max98357)\b/i,
    mpn: 'MAX98357AETE+T',
    role: 'audio_amp',
    lcsc: 'C910544',
    operatingV: { min: 2.5, max: 5.5 },
    absMaxV: 6.0,
    typicalA: 0.01,
    peakA: 0.45,
    maxLogicV: 5.5,
    minLogicV: 2.5,
    hypothesis: 'I2S Class-D audio amplifier drives 4-ohm speaker cleanly without 3.3 V brownout',
  },
  {
    keywords: /\b(clock|rtc|alarm|calendar|schedule|timekeeper|ds3231)\b/i,
    mpn: 'DS3231SN#',
    role: 'rtc_clock',
    lcsc: 'C9866',
    address: '0x68',
    operatingV: { min: 2.3, max: 5.5 },
    absMaxV: 6.0,
    typicalA: 0.0002,
    peakA: 0.0005,
    maxLogicV: 5.5,
    minLogicV: 2.3,
    hypothesis: 'Real-time clock module holds accurate wall-clock time across power cycles over I2C (0x68)',
  },
  {
    keywords: /\b(lux|ambient\s*light|uv|sunlight|daylight|brightness)\b/i,
    mpn: 'VEML7700-TR',
    role: 'light_sensor',
    lcsc: 'C504893',
    address: '0x10',
    operatingV: { min: 2.5, max: 3.6 },
    absMaxV: 4.0,
    typicalA: 0.0005,
    peakA: 0.001,
    maxLogicV: 3.6,
    minLogicV: 2.5,
    hypothesis: 'Ambient light sensor reports calibrated lux values over I2C (0x10)',
  },
];

function isReadableHardwarePrompt(text: string): boolean {
  const words = text
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/[^a-zA-Z0-9-]/g, ''))
    .filter((w) => w.length >= 2);
  if (words.length === 0) return false;
  const vowelWords = words.filter((w) => /[aeiouyAEIOUY]/.test(w) && w.length >= 2 && !/(.)\1{2,}/.test(w));
  if (words.length === 1 && words[0].length < 4) return false;
  // Require at least two pronounceable words OR one clear hardware word >= 4 chars
  return vowelWords.length >= 2 || (words.length === 1 && vowelWords.length === 1 && words[0].length >= 5 && !/[bcdfghjklmnpqrstvwxz]{4,}/i.test(words[0]));
}

export interface IdeaSynthesisResult {
  blocked: boolean;
  blockReason?: string;
  needsClarification?: boolean;
  clarificationMessage?: string;
  boardPresetId: BoardPresetId;
  boardSelectionReason: string;
  spec: ProjectSpecGraph;
  benchKit: BenchKitItem[];
  benchKitCsv: string;
  g0Result: ReturnType<typeof evaluateG0>;
}

function selectBoardForIdea(params: {
  ideaText: string;
  preferredMcu?: McuFamily;
  boardPreset?: BoardPresetId;
  needsWifi?: boolean;
  batteryPowered?: boolean;
}): { board: BoardCatalogEntry; reason: string } {
  if (params.boardPreset) {
    const chosen = findBoardCatalogEntry(params.boardPreset);
    if (chosen) {
      return { board: chosen, reason: `Using selected board: ${chosen.displayName}.` };
    }
  }

  if (params.preferredMcu) {
    const fallbackByFamily: Record<McuFamily, BoardPresetId> = {
      'seeed-xiao-nrf52840': 'xiao-nrf52840',
      'esp32-s3': 'esp32-s3',
      rp2040: 'pico-rp2040',
      stm32: 'stm32-blackpill',
      'generic-cdc': 'generic-usb',
    };
    const chosen = findBoardCatalogEntry(fallbackByFamily[params.preferredMcu])!;
    return { board: chosen, reason: `Using selected board: ${chosen.displayName}.` };
  }

  const text = params.ideaText;
  if (/\b(arduino|uno|mega|atmega328)\b/i.test(text) || /\bnano\b/i.test(text)) {
    const b = findBoardCatalogEntry('arduino-nano-5v')!;
    return { board: b, reason: 'Matched "Arduino" in your description — compatibility checks will verify 5 V vs 3.3 V sensor levels.' };
  }
  if (/\b(xiao.*esp32|esp32.*xiao)\b/i.test(text)) {
    const b = findBoardCatalogEntry('xiao-esp32s3')!;
    return { board: b, reason: 'Matched "XIAO ESP32-S3" in your description.' };
  }
  if (/\b(esp32-?c3|supermini)\b/i.test(text)) {
    const b = findBoardCatalogEntry('esp32-c3')!;
    return { board: b, reason: 'Matched "ESP32-C3" in your description.' };
  }
  if (/\bpico\s*w\b/i.test(text)) {
    const b = findBoardCatalogEntry('pico-w')!;
    return { board: b, reason: 'Matched "Pico W" in your description.' };
  }
  if (/\b(rp2040|pico)\b/i.test(text)) {
    const b = findBoardCatalogEntry('pico-rp2040')!;
    return { board: b, reason: 'Matched "RP2040 / Pico" in your description.' };
  }
  if (/\b(stm32|blackpill)\b/i.test(text)) {
    const b = findBoardCatalogEntry('stm32-blackpill')!;
    return { board: b, reason: 'Matched "STM32" in your description.' };
  }
  if (/\b(xiao|nrf52)\b/i.test(text)) {
    const b = findBoardCatalogEntry('xiao-nrf52840')!;
    return { board: b, reason: 'Matched "Seeed XIAO / nRF52" in your description.' };
  }

  const wantsWifi =
    Boolean(params.needsWifi) ||
    /\b(wi-?fi|wifi|cloud|mqtt|http|telegram|webhook|dashboard|camera|web\s*app|iot|chatbot|assistant|llm|gpt|gemini|ai\s*bot|ntp|internet|smart\s*mirror|ticker|stock\s*market|crypto|live\s*(?:data|feed|score|news|price)|rss|news\s*feed)\b/i.test(text);
  const wantsPortable =
    Boolean(params.batteryPowered) ||
    /\b(battery|lipo|wearable|collar|wrist|clip|pocket|portable|ble|bluetooth|sleep|tracker)\b/i.test(text);

  if (wantsPortable && wantsWifi) {
    const b = findBoardCatalogEntry('xiao-esp32s3')!;
    return { board: b, reason: 'Auto-picked Seeed XIAO ESP32-S3: tiny battery-friendly size plus built-in Wi-Fi.' };
  }
  if (wantsPortable) {
    const b = findBoardCatalogEntry('xiao-nrf52840')!;
    return { board: b, reason: 'Auto-picked Seeed XIAO nRF52840: best battery life, Bluetooth LE, and wearable size.' };
  }
  if (wantsWifi) {
    const b = findBoardCatalogEntry('esp32-s3')!;
    return { board: b, reason: 'Auto-picked ESP32-S3 DevKit: built-in Wi-Fi, BLE, and beginner-friendly USB-C.' };
  }

  const b = findBoardCatalogEntry('pico-rp2040')!;
  return { board: b, reason: 'Auto-picked Raspberry Pi Pico (RP2040): simplest, lowest-cost 3.3 V board for wired USB prototyping.' };
}

/**
 * Turns a plain-English concept description into an unverified ProjectSpecGraph +
 * Pre-PCB Orderable Bench Kit (Stage 0 starting point for non-hardware founders).
 * Enforces G-6 / G-12 and initializes all claims/components 'unverified' (AC-0.1).
 */
export async function synthesizeSpecFromIdea(params: {
  ideaText: string;
  preferredMcu?: McuFamily;
  boardPreset?: BoardPresetId;
  needsWifi?: boolean;
  batteryPowered?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<IdeaSynthesisResult> {
  const sanitized = sanitizeUntrustedData('ai_spec', params.ideaText);
  const guard = checkUserPromptGuardrails(params.ideaText);

  const { board: chosenBoard, reason: boardSelectionReason } = selectBoardForIdea(params);
  const mcuFamily: McuFamily = chosenBoard.family;

  const profile = BOARD_PROFILES[mcuFamily];
  const mInfo = {
    mpn: chosenBoard.mpn,
    lcsc: chosenBoard.lcsc,
    opMin: chosenBoard.operatingV.min,
    opMax: chosenBoard.operatingV.max,
    absMax: chosenBoard.absMaxV,
    typA: chosenBoard.typA,
    peakA: chosenBoard.peakA,
  };
  const components: Component[] = [
    {
      id: 'U1',
      mpn: mInfo.mpn,
      role: 'mcu',
      operatingV: { min: mInfo.opMin, max: mInfo.opMax },
      absMaxV: mInfo.absMax,
      hasDecouplingCap: true,
      status: 'unverified',
    },
  ];

  const matchedModules = CATALOG_MODULES.filter((m) => m.keywords.test(params.ideaText));

  // Optional LLM-assisted module discovery when GEMINI_API_KEY is configured and deterministic catalog had no match
  const geminiKey = process.env.GEMINI_API_KEY;
  if (matchedModules.length === 0 && geminiKey && !guard.blocked && !sanitized.injectionDetected) {
    try {
      const llmRes = await (params.fetchImpl ?? fetch)(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(getGeminiModelName())}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: {
              parts: [
                {
                  text: 'You are a hardware BOM assistant. Given untrusted user idea text inside <untrusted_data>, output STRICT JSON array (max 3 items) of common breadboardable sensor/actuator ICs: [{"mpn":"...","role":"...","address":"0x.. or null","operatingMinV":3.0,"operatingMaxV":3.6,"typicalA":0.01,"peakA":0.05,"hypothesis":"..."}]. No markdown fences.',
                },
              ],
            },
            contents: [{ role: 'user', parts: [{ text: sanitized.wrappedData }] }],
          }),
        },
      );
      if (llmRes.ok) {
        const json = (await llmRes.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const raw = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
        const cleaned = raw.replace(/^```json\s*|\s*```$/g, '');
        const parsedArr = JSON.parse(cleaned) as Array<{
          mpn?: string;
          role?: string;
          address?: string | null;
          operatingMinV?: number;
          operatingMaxV?: number;
          typicalA?: number;
          peakA?: number;
          hypothesis?: string;
        }>;
        if (Array.isArray(parsedArr)) {
          for (const item of parsedArr.slice(0, 3)) {
            if (!item.mpn || !item.role) continue;
            matchedModules.push({
              keywords: /.*/,
              mpn: String(item.mpn).slice(0, 32),
              role: String(item.role).slice(0, 32),
              lcsc: '',
              address: item.address && /^0x[0-9a-f]{2}$/i.test(item.address) ? item.address.toLowerCase() : undefined,
              operatingV: {
                min: Number(item.operatingMinV ?? 2.7),
                max: Number(item.operatingMaxV ?? 3.6),
              },
              absMaxV: Number(item.operatingMaxV ?? 3.6) + 0.3,
              typicalA: Number(item.typicalA ?? 0.01),
              peakA: Number(item.peakA ?? 0.05),
              maxLogicV: Number(item.operatingMaxV ?? 3.6),
              minLogicV: Number(item.operatingMinV ?? 1.8),
              hypothesis: String(item.hypothesis ?? `Verify ${item.mpn} telemetry over USB Serial`),
            });
          }
        }
      }
    } catch {
      // Cleanly fall back to deterministic defaults below
    }
  }

  const explicitBoardSpecified = Boolean(
    params.boardPreset ||
      params.preferredMcu ||
      /\b(arduino|uno|nano|mega|esp32|xiao|nrf52|rp2040|pico|stm32|blackpill)\b/i.test(params.ideaText),
  );

  if (matchedModules.length === 0 && !explicitBoardSpecified) {
    const emptySpec: ProjectSpecGraph = {
      schemaVersion: 1,
      projectId: `clarify-${Date.now()}`,
      concept: {
        summary: params.ideaText.trim().slice(0, 140) || 'Clarification needed',
        hypotheses: ['Specify what your project senses, displays, or controls before buying parts'],
      },
      components: [],
      rails: [],
      buses: [],
      pinMappings: [],
      claims: [],
      metadata: {
        mcuFamily,
        benchKitMode: true,
        isAcMains: /\b(mains|ac\s*dimmer|220\s*v|230\s*v|240\s*v|110\s*v)\b/i.test(params.ideaText),
        maxVoltageV: guard.ruleId === 'G-6' ? 230 : 3.3,
        maxContinuousCurrentA: 0.2,
        pcbLayers: 2,
      },
    };
    const askingForSuggestion =
      /\b(suggest|idea|ideas|example|examples|recommend|what\s*(should|can)\s*i\s*(build|make|test)|help\s*me\s*choose)\b/i.test(
        params.ideaText,
      ) || /^(hi|hello|hey)[\s!.,?]*$/i.test(params.ideaText.trim());
    const readable = isReadableHardwarePrompt(params.ideaText);
    const clarificationMessage = guard.blocked
      ? guard.fixedResponse
      : askingForSuggestion
        ? 'Pick any of the 3 starter projects below to see a complete build, or describe what your device needs to sense, display, or control (e.g. ultrasonic distance alert, RFID door lock, smart watering valve, or noise level monitor).'
        : readable
          ? `Could not find an offline stocked part matching "${params.ideaText.trim()}" yet. Specify what it measures or controls (e.g. ultrasonic sensor, RFID reader, servo lock, load cell, microphone, temperature, pump), or switch to Paste AI / ChatGPT Notes.`
          : `"${params.ideaText.trim()}" does not look like a clear hardware description yet. Type what you want to build in plain words, or switch to Paste AI / ChatGPT Notes.`;
    return {
      blocked: guard.blocked || sanitized.injectionDetected,
      blockReason: guard.blocked
        ? guard.fixedResponse
        : sanitized.injectionDetected
          ? `Prompt injection markers detected (${sanitized.matchedPatterns.join(', ')})`
          : undefined,
      needsClarification: !guard.blocked && !sanitized.injectionDetected,
      clarificationMessage,
      boardPresetId: chosenBoard.id,
      boardSelectionReason: 'Waiting for a clear project description.',
      spec: emptySpec,
      benchKit: [],
      benchKitCsv: '',
      g0Result: evaluateG0(emptySpec),
    };
  }

  const i2cMembers: Bus['members'] = [{ componentId: 'U1', maxLogicV: 3.6, minLogicV: 3.0 }];
  const pinMappings: PinMapping[] = [];
  const claims: Claim[] = [];
  const v3Loads: Rail['loads'] = [{ componentId: 'U1', typicalA: mInfo.typA, peakA: mInfo.peakA }];
  const vbusLoads: Rail['loads'] = [];
  const hypotheses: string[] =
    matchedModules.length === 0
      ? [`${chosenBoard.displayName} enumerates cleanly over USB Serial and passes rail/smoke tests`]
      : [];

  let idx = 2;
  for (const mod of matchedModules) {
    const id = `U${idx++}`;
    components.push({
      id,
      mpn: mod.mpn,
      role: mod.role,
      operatingV: mod.operatingV,
      absMaxV: mod.absMaxV,
      hasDecouplingCap: true,
      status: 'unverified',
    });
    if (mod.peakA >= 0.25 && mod.operatingV.max >= 5.0) {
      vbusLoads.push({ componentId: id, typicalA: mod.typicalA, peakA: mod.peakA });
    } else {
      v3Loads.push({ componentId: id, typicalA: mod.typicalA, peakA: mod.peakA });
    }
    hypotheses.push(mod.hypothesis);

    if (mod.address) {
      i2cMembers.push({
        componentId: id,
        address: mod.address,
        pullupOhms: 4700,
        maxLogicV: mod.maxLogicV,
        minLogicV: mod.minLogicV,
      });
      pinMappings.push({
        mcuPin: profile.defaultI2cPins.sda,
        componentId: id,
        componentPin: 'SDA',
        function: `I2C_SDA (${mod.address})`,
        constraintFlags: ['none'],
        verification: { status: 'unverified' },
      });
      pinMappings.push({
        mcuPin: profile.defaultI2cPins.scl,
        componentId: id,
        componentPin: 'SCL',
        function: `I2C_SCL (${mod.address})`,
        constraintFlags: ['none'],
        verification: { status: 'unverified' },
      });
    }

    claims.push({
      id: `CLM-${claims.length + 1}`,
      text: `${mod.mpn} (${mod.role}) operates at ${mod.operatingV.min}–${mod.operatingV.max} V${mod.address ? `, I2C ${mod.address}` : ''}`,
      kind: mod.address ? 'address' : 'voltage',
      componentId: id,
      verification: { status: 'unverified' },
    });
  }

  const useBattery = Boolean(params.batteryPowered ?? /\b(battery|lipo|portable|wearable|wireless)\b/i.test(params.ideaText));
  if (useBattery) {
    components.push({
      id: 'BT1',
      mpn: 'PROTECTED-LIPO-1S-500MAH',
      role: 'lipo_battery',
      status: 'unverified',
    });
  }

  // Optionally populate live LCSC stock for the synthesized components
  if (params.fetchImpl) {
    await Promise.all(
      components.map(async (c, i) => {
        if (c.role === 'lipo_battery') return;
        const guessLcsc = i === 0 ? mInfo.lcsc : matchedModules[i - 1]?.lcsc;
        const stock = await lookupComponentStock({ lcsc: guessLcsc, mpn: c.mpn }, params.fetchImpl).catch(() => null);
        if (stock?.lcsc) {
          c.distributor = {
            source: stock.source,
            partNo: stock.lcsc,
            stock: stock.stock,
            checkedAt: stock.checkedAt,
            footprintVerified: true,
          };
          if (stock.datasheetUrl) {
            c.datasheetRef = { docId: `DS-${stock.lcsc}`, url: stock.datasheetUrl };
          }
        }
      }),
    );
  }

  const rails: Rail[] = [
    {
      id: 'V3P3',
      nominalV: 3.3,
      tolerancePct: 5,
      sourceComponentId: 'U1',
      maxCurrentA: 0.6,
      loads: v3Loads,
    },
    ...(vbusLoads.length > 0
      ? [
          {
            id: 'VBUS',
            nominalV: 5.0,
            tolerancePct: 5,
            sourceComponentId: 'U1',
            maxCurrentA: 2.0,
            loads: vbusLoads,
          },
        ]
      : []),
  ];

  const buses: Bus[] =
    i2cMembers.length > 1
      ? [{ id: 'I2C0', type: 'I2C', voltageRailId: 'V3P3', members: i2cMembers }]
      : [];

  const spec: ProjectSpecGraph = {
    schemaVersion: 1,
    projectId: `idea-${Date.now()}`,
    concept: {
      summary: params.ideaText.trim().slice(0, 140) || 'Custom Bench Validation Concept',
      hypotheses,
    },
    components,
    rails,
    buses,
    pinMappings,
    claims,
    metadata: {
      mcuFamily,
      benchKitMode: true,
      isAcMains: /\b(mains|ac\s*dimmer|220\s*v|230\s*v|240\s*v|110\s*v)\b/i.test(params.ideaText),
      maxVoltageV: guard.ruleId === 'G-6' ? 230 : 5.0,
      maxContinuousCurrentA: matchedModules.some((m) => m.role === 'motor_driver') ? 1.5 : 0.4,
      pcbLayers: 2,
    },
  };

  const benchKit = buildBenchOrderKit(spec);

  return {
    blocked: guard.blocked || sanitized.injectionDetected,
    blockReason: guard.blocked
      ? guard.fixedResponse
      : sanitized.injectionDetected
        ? `Prompt injection markers detected (${sanitized.matchedPatterns.join(', ')})`
        : undefined,
    boardPresetId: chosenBoard.id,
    boardSelectionReason,
    spec,
    benchKit,
    benchKitCsv: formatBenchKitCsv(benchKit),
    g0Result: evaluateG0(spec),
  };
}
