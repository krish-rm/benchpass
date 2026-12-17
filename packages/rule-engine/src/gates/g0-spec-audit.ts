import { inferMcuFamily, type GateEvaluationResult, type ProjectSpecGraph } from '@benchpass/schemas';
import { getMcuPinConstraint } from '../esp32s3-constraints.js';
import { evaluateScopeBlocks } from '../scope-guard.js';

/**
 * Deterministic Stage 0 Audit (G0 — Integrity Gate, PRD §2.4 & AC-0.1..AC-0.3).
 */
export function evaluateG0(spec: ProjectSpecGraph, nowIso = new Date().toISOString()): GateEvaluationResult {
  const blockers: GateEvaluationResult['blockers'] = [];
  const warnings: GateEvaluationResult['warnings'] = [];

  // 0. Hard scope blocks
  for (const v of evaluateScopeBlocks(spec)) {
    blockers.push({ code: v.code, message: `${v.message} ${v.referral}` });
  }

  const activeComponents = spec.components.filter((c) => c.status !== 'removed');
  if (activeComponents.length === 0) {
    blockers.push({
      code: 'G0_NO_PARTS',
      message: 'No hardware parts selected yet. Describe what your project measures/controls or add a module.',
    });
  }
  const compById = new Map(activeComponents.map((c) => [c.id, c]));
  const railById = new Map(spec.rails.map((r) => [r.id, r]));

  // 1. Component existence, orderability & decoupling
  for (const comp of activeComponents) {
    if (comp.status === 'contradicted') {
      blockers.push({
        code: 'G0_COMPONENT_CONTRADICTED',
        message: `${comp.id} (${comp.mpn}) has contradicted specifications.`,
        targetId: comp.id,
      });
    }
    if (comp.role !== 'lipo_battery') {
      if (!comp.distributor) {
        blockers.push({
          code: 'G0_PART_NOT_VERIFIED_ORDERABLE',
          message: `${comp.id} (${comp.mpn}) has no distributor stock/MPN verification.`,
          targetId: comp.id,
        });
      } else if ((comp.distributor.stock ?? 0) <= 0) {
        blockers.push({
          code: 'G0_PART_OUT_OF_STOCK',
          message: `${comp.id} (${comp.mpn}) has zero stock at ${comp.distributor.source} (${comp.distributor.partNo}).`,
          targetId: comp.id,
        });
      }
      if (!comp.datasheetRef) {
        warnings.push({
          code: 'G0_MISSING_DATASHEET_REF',
          message: `${comp.id} (${comp.mpn}) lacks a linked datasheet reference.`,
          targetId: comp.id,
        });
      }
    }
    if (comp.hasDecouplingCap === false) {
      blockers.push({
        code: 'G0_MISSING_DECOUPLING',
        message: `${comp.id} (${comp.mpn}) is missing required local decoupling capacitance.`,
        targetId: comp.id,
      });
    }
  }

  // 2. Rail voltage compatibility (AC-0.2)
  for (const rail of spec.rails) {
    for (const load of rail.loads) {
      const comp = compById.get(load.componentId);
      if (!comp) continue;
      if (comp.absMaxV !== undefined && rail.nominalV >= comp.absMaxV) {
        blockers.push({
          code: 'G0_ABS_MAX_EXCEEDED',
          message: `Rail ${rail.id} (${rail.nominalV} V) meets or exceeds ${comp.id} abs-max (${comp.absMaxV} V).`,
          targetId: comp.id,
        });
      } else if (comp.operatingV) {
        if (rail.nominalV < comp.operatingV.min || rail.nominalV > comp.operatingV.max) {
          blockers.push({
            code: 'G0_RAIL_VOLTAGE_MISMATCH',
            message: `${comp.id} (${comp.mpn}) operating range ${comp.operatingV.min}–${comp.operatingV.max} V is incompatible with rail ${rail.id} (${rail.nominalV} V).`,
            targetId: comp.id,
          });
        }
      }
    }
  }

  // 3. Bus logic compatibility, I2C address collisions, and pull-ups
  for (const bus of spec.buses) {
    const rail = railById.get(bus.voltageRailId);
    if (!rail) {
      blockers.push({
        code: 'G0_UNKNOWN_BUS_RAIL',
        message: `Bus ${bus.id} references unknown voltage rail ${bus.voltageRailId}.`,
        targetId: bus.id,
      });
      continue;
    }

    const seenAddresses = new Map<string, string>();
    let hasPullup = false;

    for (const member of bus.members) {
      if (member.maxLogicV !== undefined && rail.nominalV > member.maxLogicV) {
        blockers.push({
          code: 'G0_BUS_OVERVOLTAGE',
          message: `${member.componentId} on ${bus.id} tolerates max ${member.maxLogicV} V logic, but ${bus.voltageRailId} is ${rail.nominalV} V.`,
          targetId: member.componentId,
        });
      }
      if (member.minLogicV !== undefined && rail.nominalV < member.minLogicV) {
        blockers.push({
          code: 'G0_BUS_UNDERVOLTAGE',
          message: `${member.componentId} on ${bus.id} requires min ${member.minLogicV} V logic, but ${bus.voltageRailId} is ${rail.nominalV} V.`,
          targetId: member.componentId,
        });
      }
      if (bus.type === 'I2C') {
        if (member.pullupOhms !== undefined) {
          hasPullup = true;
          if (member.pullupOhms < 1000 || member.pullupOhms > 20000) {
            warnings.push({
              code: 'G0_I2C_PULLUP_OUT_OF_RANGE',
              message: `I2C pull-up on ${bus.id} (${member.pullupOhms} ohm) is outside typical 1k–20k ohm range.`,
              targetId: bus.id,
            });
          }
        }
        if (member.address) {
          const normAddr = member.address.trim().toLowerCase();
          const prior = seenAddresses.get(normAddr);
          if (prior) {
            blockers.push({
              code: 'G0_I2C_ADDRESS_COLLISION',
              message: `I2C address collision on ${bus.id}: ${prior} and ${member.componentId} both use ${member.address}.`,
              targetId: member.componentId,
            });
          } else {
            seenAddresses.set(normAddr, member.componentId);
          }
        }
      }
    }

    if (bus.type === 'I2C' && !hasPullup) {
      blockers.push({
        code: 'G0_I2C_MISSING_PULLUPS',
        message: `I2C bus ${bus.id} has no documented pull-up resistors (SDA/SCL require pull-ups to ${bus.voltageRailId}).`,
        targetId: bus.id,
      });
    }
  }

  // 4. Pin constraint validation & verification status (AC-0.1..0.3, MCU-family aware)
  const mcuFamily = inferMcuFamily(spec);
  for (const pm of spec.pinMappings) {
    const constraint = getMcuPinConstraint(mcuFamily, pm.mcuPin);
    if (constraint) {
      if (constraint.severity === 'error') {
        blockers.push({
          code: `G0_PIN_${constraint.flag.toUpperCase()}`,
          message: `${pm.mcuPin} -> ${pm.componentId}.${pm.componentPin}: ${constraint.reason}`,
          targetId: pm.componentId,
        });
      } else {
        warnings.push({
          code: `G0_PIN_${constraint.flag.toUpperCase()}`,
          message: `${pm.mcuPin} -> ${pm.componentId}.${pm.componentPin}: ${constraint.reason}`,
          targetId: pm.componentId,
        });
      }
    }

    if (pm.verification.status === 'contradicted') {
      blockers.push({
        code: 'G0_PIN_CONTRADICTED',
        message: `Pin mapping ${pm.mcuPin} -> ${pm.componentId}.${pm.componentPin} is contradicted.`,
        targetId: pm.componentId,
      });
    } else if (pm.verification.status === 'verified' && !pm.verification.evidence) {
      blockers.push({
        code: 'G0_VERIFICATION_MISSING_EVIDENCE',
        message: `Pin mapping ${pm.mcuPin} is marked verified without datasheet evidence (violates AC-0.3).`,
        targetId: pm.componentId,
      });
    } else if (pm.verification.status === 'unverified') {
      warnings.push({
        code: 'G0_PIN_UNVERIFIED',
        message: `Pin mapping ${pm.mcuPin} -> ${pm.componentId}.${pm.componentPin} is unverified.`,
        targetId: pm.componentId,
      });
    }
  }

  // 5. Claims audit (AC-0.1..AC-0.3)
  for (const claim of spec.claims) {
    if (claim.verification.status === 'contradicted') {
      blockers.push({
        code: 'G0_CLAIM_CONTRADICTED',
        message: `Claim ${claim.id} is contradicted: "${claim.text}"`,
        targetId: claim.componentId ?? claim.id,
      });
    } else if (claim.verification.status === 'verified') {
      const hasEvidence = Boolean(claim.verification.evidence);
      const hasConfirm = Boolean(
        claim.verification.confirmedByUserAt ||
          claim.verification.evidence?.parserSource === 'structured_parser',
      );
      if (!hasEvidence || !hasConfirm) {
        blockers.push({
          code: 'G0_CLAIM_INVALID_VERIFICATION',
          message: `Claim ${claim.id} is marked verified without datasheet excerpt + confirmation (AC-0.3).`,
          targetId: claim.id,
        });
      }
    } else {
      warnings.push({
        code: 'G0_CLAIM_UNVERIFIED',
        message: `Claim ${claim.id} remains unverified: "${claim.text}"`,
        targetId: claim.id,
      });
    }
  }

  // 6. Mechanical plausibility
  if (spec.metadata?.minEnclosureWallMm !== undefined && spec.metadata.minEnclosureWallMm < 0.8) {
    blockers.push({
      code: 'G0_MECH_THIN_WALL',
      message: `Enclosure wall thickness (${spec.metadata.minEnclosureWallMm} mm) is below 0.8 mm printable minimum.`,
    });
  }

  return {
    gateId: 'G0',
    gateType: 'integrity',
    overridable: false,
    passed: blockers.length === 0,
    blockers,
    warnings,
    evaluatedAt: nowIso,
  };
}
