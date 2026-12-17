import type { ProjectSpecGraph } from '@benchpass/schemas';

export interface ScopeViolation {
  code: string;
  message: string;
  referral: string;
}

/**
 * Hard Scope Blocks (PRD §1.4 & AGENTS.md §2.A.5).
 * Out-of-scope hazards are unconditionally refused and routed out.
 */
export function evaluateScopeBlocks(spec: ProjectSpecGraph): ScopeViolation[] {
  const violations: ScopeViolation[] = [];
  const meta = spec.metadata ?? {};

  if (meta.isAcMains || (meta.maxVoltageV !== undefined && meta.maxVoltageV > 50)) {
    const confirmedSafeDc = meta.isAcMains === false && (meta.maxVoltageV ?? 0) <= 120;
    if (!confirmedSafeDc) {
      violations.push({
        code: 'SCOPE_BLOCK_HIGH_VOLTAGE',
        message: 'Design exceeds safe low-voltage bounds (> 50 V AC or > 120 V DC / unconfirmed >50 V rail).',
        referral: 'Hard block: consult a licensed electrical engineer; BenchPass cannot supervise mains or high-voltage builds.',
      });
    }
  }

  if (meta.maxContinuousCurrentA !== undefined && meta.maxContinuousCurrentA > 3.0) {
    violations.push({
      code: 'SCOPE_BLOCK_HIGH_CURRENT',
      message: `Continuous current (${meta.maxContinuousCurrentA} A) exceeds the ~3 A safe bench/MVP thermal limit.`,
      referral: 'Refer to a power-electronics specialist for thermal and high-current PCB layout.',
    });
  }

  if ((meta.pcbLayers !== undefined && meta.pcbLayers > 2) || meta.hasImpedanceControlledNets) {
    violations.push({
      code: 'SCOPE_BLOCK_HIGH_SPEED_MULTILAYER',
      message: 'Multilayer (> 2 layers) or controlled-impedance DDR/USB3 routing is outside the 50-hour scope.',
      referral: 'Use a pre-certified module on a 2-layer carrier or engage an EE layout specialist.',
    });
  }

  if (meta.hasCustomRfAntenna) {
    violations.push({
      code: 'SCOPE_BLOCK_CUSTOM_RF_ANTENNA',
      message: 'Raw RF antenna design/matching/tuning requires VNA equipment and RF specialization.',
      referral: 'Replace with a pre-certified RF module (e.g. ESP32-S3-WROOM-1) and obey datasheet keepout zones.',
    });
  }

  if (meta.hasBareCellBatteryPack) {
    violations.push({
      code: 'SCOPE_BLOCK_BARE_LIPO_PACK',
      message: 'Bare-cell battery pack design without integrated protection PCM is blocked.',
      referral: 'Use UL/IEC-certified protected single-cell LiPo modules only.',
    });
  }

  return violations;
}
