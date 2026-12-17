import type {
  BenchKitItem,
  Bus,
  Claim,
  Component,
  McuFamily,
  PinMapping,
  ProjectSpecGraph,
} from '@benchpass/schemas';
import { BOARD_PROFILES, inferMcuFamily } from '@benchpass/schemas';
import { evaluateG0 } from '@benchpass/rule-engine';
import { sanitizeUntrustedData } from '@benchpass/tutor-guardrails';
import { lookupComponentStock } from './stock-service.js';
import { buildBenchOrderKit, formatBenchKitCsv } from './kit-service.js';

export interface IngestedSpecResponse {
  injectionDetected: boolean;
  matchedPatterns: string[];
  spec: ProjectSpecGraph;
  benchKit: BenchKitItem[];
  benchKitCsv: string;
  g0Result: ReturnType<typeof evaluateG0>;
}

/**
 * Deterministic parser for pasted AI-generated hardware docs (Markdown / BOM text / JSON).
 * Treated strictly as untrusted data (G-12). Every parsed claim starts 'unverified' (AC-0.1).
 */
export async function ingestUntrustedAiSpec(
  rawText: string,
  options: { checkLiveStock?: boolean; fetchImpl?: typeof fetch } = {},
): Promise<IngestedSpecResponse> {
  const sanitized = sanitizeUntrustedData('ai_spec', rawText);

  const components: Component[] = [];
  const claims: Claim[] = [];
  const pinMappings: PinMapping[] = [];
  const i2cMembers: Bus['members'] = [];
  const seenMpn = new Set<string>();

  const lines = rawText.split(/\r?\n/);
  let compIdx = 1;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const lcscMatch = line.match(/\b(C\d{4,9})\b/i);
    const mpnMatch = line.match(
      /\b(SEEED[-\s]?XIAO[-\s]?NRF52840|XIAO[-\s]?NRF52840|XIAO[-\s]?ESP32[-\s]?S3|ESP32-S3[A-Z0-9\-]*|RP2040[A-Z0-9\-]*|STM32[A-Z0-9\-]*|LSM6DS[A-Z0-9\-]*|BMI270|BME280|SCD4[01][A-Z0-9\-]*|SHT4[01][A-Z0-9\-]*|SSD1306|DHT22|VL53L0[A-Z0-9\/\-]*|MAX3010[02][A-Z0-9\+]*|NEO-?6M[A-Z0-9\-]*|SX126[12][A-Z0-9]*|AO3400A?|DRV2605[A-Z0-9]*|MCP73831[A-Z0-9\/\-]*|AP2112K[A-Z0-9\.\-]*|TP4056[A-Z0-9\-]*|AMS1117[A-Z0-9\.\-]*|ADS1115[A-Z0-9]*|INA219[A-Z0-9]*|TMC2209[A-Z0-9\-]*|A4988[A-Z0-9\-]*|[A-Z]{2,6}\d{3,5}[A-Z0-9\-\/]*)\b/i,
    );

    if (!mpnMatch && !lcscMatch) continue;
    const mpn = (mpnMatch?.[1] ?? lcscMatch?.[1] ?? '').trim().replace(/\s+/g, '-').toUpperCase();
    if (!mpn || seenMpn.has(mpn)) continue;
    seenMpn.add(mpn);

    const id = `U${compIdx++}`;
    let role = 'ic';
    if (/XIAO|NRF52840|ESP32|RP2040|STM32/i.test(mpn)) role = 'mcu';
    else if (/LSM6|BMI|MPU/i.test(mpn)) role = 'imu';
    else if (/DRV2605/i.test(mpn)) role = 'haptic_driver';
    else if (/MCP73831|TP4056|BQ24/i.test(mpn)) role = 'charger';
    else if (/AP2112|AMS1117|LM2596/i.test(mpn)) role = 'regulator';
    else if (/SCD4|BME280|SHT4|DHT22/i.test(mpn)) role = 'sensor';
    else if (/SSD1306/i.test(mpn)) role = 'display';
    else if (/TMC2209|A4988/i.test(mpn)) role = 'motor_driver';

    let distributor: Component['distributor'] | undefined;
    let datasheetRef: Component['datasheetRef'] | undefined;

    if (options.checkLiveStock) {
      const stock = await lookupComponentStock(
        { lcsc: lcscMatch?.[1], mpn: mpnMatch?.[1] },
        options.fetchImpl,
      );
      if (stock.lcsc) {
        distributor = {
          source: stock.source,
          partNo: stock.lcsc,
          stock: stock.stock,
          checkedAt: stock.checkedAt,
          footprintVerified: true,
        };
        if (stock.datasheetUrl) {
          datasheetRef = {
            docId: `DS-${stock.lcsc}`,
            url: stock.datasheetUrl,
          };
        }
      }
    }

    components.push({
      id,
      mpn,
      role,
      distributor,
      datasheetRef,
      status: 'unverified', // AC-0.1: never silently trusted
    });

    const addrMatch = line.match(/\b(0x[0-9a-f]{2})\b/i);
    const pullupMatch = line.match(/\b(4\.7\s*k|10\s*k|2\.2\s*k)\b/i);
    if (role === 'mcu') {
      i2cMembers.push({ componentId: id, maxLogicV: 3.6, minLogicV: 3.0 });
    } else if (addrMatch) {
      i2cMembers.push({
        componentId: id,
        address: addrMatch[1].toLowerCase(),
        pullupOhms: pullupMatch ? (pullupMatch[1].startsWith('10') ? 10000 : 4700) : undefined,
      });
    }

    const pinMatch = line.match(/\b(GPIO\d+|D\d+|GP\d+|P\d+\.\d+)\b/i);
    if (pinMatch) {
      pinMappings.push({
        mcuPin: pinMatch[1].toUpperCase(),
        componentId: id,
        componentPin: addrMatch ? `I2C (${addrMatch[1]})` : 'SIGNAL',
        function: line.slice(0, 48),
        constraintFlags: ['none'],
        verification: { status: 'unverified' },
      });
    }

    claims.push({
      id: `CLM-${claims.length + 1}`,
      text: line.slice(0, 180),
      kind: addrMatch
        ? 'address'
        : /\b\d+(?:\.\d+)?\s*v\b/i.test(line)
          ? 'voltage'
          : pinMatch
            ? 'pin'
            : 'part',
      componentId: id,
      verification: { status: 'unverified' },
    });
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (
      claims.length < 25 &&
      (/\b0x[0-9a-f]{2}\b/i.test(line) || /\b(gpio\d+|d[0-9]+|p\d+\.\d+)\b/i.test(line) || /\b(3\.3|5\.0|5|12|230)\s*v\b/i.test(line)) &&
      !claims.some((c) => c.text === line.slice(0, 180))
    ) {
      claims.push({
        id: `CLM-${claims.length + 1}`,
        text: line.slice(0, 180),
        kind: /\b0x[0-9a-f]{2}\b/i.test(line)
          ? 'address'
          : /\b(gpio\d+|d[0-9]+|p\d+\.\d+)\b/i.test(line)
            ? 'pin'
            : 'voltage',
        verification: { status: 'unverified' },
      });
    }
  }

  if (/\blipo|lithium\b/i.test(rawText) && !components.some((c) => c.role === 'lipo_battery')) {
    components.push({
      id: 'BT1',
      mpn: 'PROTECTED-LIPO-1S',
      role: 'lipo_battery',
      status: 'unverified',
    });
  }

  const maxVMatch = rawText.match(/\b(230|240|120|110)\s*v\s*(?:ac|mains)?\b/i);
  const layersMatch = rawText.match(/\b([4-8])\s*-?\s*layer\b/i);
  const hasGlobalPullup = /\b(4\.7\s*k|pull[\s-]?up)\b/i.test(rawText);
  if (hasGlobalPullup && i2cMembers.length > 0 && !i2cMembers.some((m) => m.pullupOhms)) {
    i2cMembers[0].pullupOhms = 4700;
  }

  const draftSpec: ProjectSpecGraph = {
    schemaVersion: 1,
    projectId: `ingested-${Date.now()}`,
    concept: {
      summary: lines.find((l) => l.trim().length > 10)?.replace(/^#+\s*/, '').slice(0, 120) || 'Imported AI Hardware Spec',
      hypotheses: ['Validate imported BOM, rail limits, and pin mappings against vendor datasheets'],
    },
    components,
    rails: [
      {
        id: 'V3P3',
        nominalV: 3.3,
        tolerancePct: 5,
        sourceComponentId: components.find((c) => c.role === 'regulator')?.id ?? components.find((c) => c.role === 'mcu')?.id ?? 'U_REG',
        maxCurrentA: 0.6,
        loads: components
          .filter((c) => c.role !== 'lipo_battery' && c.role !== 'charger' && c.role !== 'regulator')
          .map((c) => ({ componentId: c.id, typicalA: 0.03, peakA: 0.12 })),
      },
    ],
    buses: i2cMembers.length > 1 ? [{ id: 'I2C0', type: 'I2C', voltageRailId: 'V3P3', members: i2cMembers }] : [],
    pinMappings,
    claims,
    metadata: {
      benchKitMode: true,
      isAcMains: Boolean(maxVMatch),
      maxVoltageV: maxVMatch ? Number(maxVMatch[1]) : 5.0,
      pcbLayers: layersMatch ? Number(layersMatch[1]) : 2,
    },
  };

  const inferredFamily: McuFamily = inferMcuFamily(draftSpec);
  draftSpec.metadata!.mcuFamily = inferredFamily;

  // Populate default I2C pin mappings if I2C devices exist and no explicit pins were parsed
  if (draftSpec.buses.length > 0 && draftSpec.pinMappings.length === 0) {
    const profile = BOARD_PROFILES[inferredFamily];
    for (const m of draftSpec.buses[0].members) {
      if (m.address) {
        draftSpec.pinMappings.push({
          mcuPin: profile.defaultI2cPins.sda,
          componentId: m.componentId,
          componentPin: 'SDA',
          function: `I2C_SDA (${m.address})`,
          constraintFlags: ['none'],
          verification: { status: 'unverified' },
        });
        draftSpec.pinMappings.push({
          mcuPin: profile.defaultI2cPins.scl,
          componentId: m.componentId,
          componentPin: 'SCL',
          function: `I2C_SCL (${m.address})`,
          constraintFlags: ['none'],
          verification: { status: 'unverified' },
        });
      }
    }
  }

  const benchKit = buildBenchOrderKit(draftSpec);

  return {
    injectionDetected: sanitized.injectionDetected,
    matchedPatterns: sanitized.matchedPatterns,
    spec: draftSpec,
    benchKit,
    benchKitCsv: formatBenchKitCsv(benchKit),
    g0Result: evaluateG0(draftSpec),
  };
}
