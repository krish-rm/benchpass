import { z } from 'zod';

export const VerificationStatusSchema = z.enum(['unverified', 'verified', 'contradicted']);
export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const VerificationEvidenceSchema = z.object({
  docId: z.string().min(1),
  page: z.number().int().positive(),
  excerptHash: z.string().min(8),
  excerpt: z.string().max(500).optional(),
  parserSource: z.enum(['user_confirmed', 'structured_parser']).optional(),
  secondSourceRef: z.string().optional(),
});
export type VerificationEvidence = z.infer<typeof VerificationEvidenceSchema>;

export const VerificationSchema = z.object({
  status: VerificationStatusSchema,
  evidence: VerificationEvidenceSchema.optional(),
  confirmedByUserAt: z.string().datetime().optional(),
  note: z.string().optional(),
});
export type Verification = z.infer<typeof VerificationSchema>;

export const ComponentStatusSchema = z.enum([
  'unverified',
  'verified',
  'contradicted',
  'substituted',
  'removed',
]);
export type ComponentStatus = z.infer<typeof ComponentStatusSchema>;

export const ComponentSchema = z.object({
  id: z.string().min(1),
  mpn: z.string().min(1),
  role: z.string().min(1),
  datasheetRef: z
    .object({
      docId: z.string().min(1),
      url: z.string().url(),
      revision: z.string().optional(),
    })
    .optional(),
  distributor: z
    .object({
      source: z.string().min(1),
      partNo: z.string().min(1),
      stock: z.number().int().nonnegative().optional(),
      checkedAt: z.string().datetime(),
      footprintVerified: z.boolean().optional(),
    })
    .optional(),
  operatingV: z
    .object({
      min: z.number(),
      max: z.number(),
    })
    .optional(),
  absMaxV: z.number().optional(),
  hasDecouplingCap: z.boolean().optional(),
  status: ComponentStatusSchema,
});
export type Component = z.infer<typeof ComponentSchema>;

export const RailLoadSchema = z.object({
  componentId: z.string().min(1),
  typicalA: z.number().nonnegative(),
  peakA: z.number().nonnegative(),
});
export type RailLoad = z.infer<typeof RailLoadSchema>;

export const RailSchema = z.object({
  id: z.string().min(1),
  nominalV: z.number().positive(),
  tolerancePct: z.number().positive(),
  sourceComponentId: z.string().min(1),
  maxCurrentA: z.number().positive(),
  loads: z.array(RailLoadSchema),
});
export type Rail = z.infer<typeof RailSchema>;

export const BusMemberSchema = z.object({
  componentId: z.string().min(1),
  address: z.string().optional(),
  pullupOhms: z.number().positive().optional(),
  maxLogicV: z.number().positive().optional(),
  minLogicV: z.number().positive().optional(),
});
export type BusMember = z.infer<typeof BusMemberSchema>;

export const BusSchema = z.object({
  id: z.string().min(1),
  type: z.enum(['I2C', 'SPI', 'UART', 'GPIO']),
  voltageRailId: z.string().min(1),
  members: z.array(BusMemberSchema),
});
export type Bus = z.infer<typeof BusSchema>;

export const ConstraintFlagSchema = z.enum([
  'strapping',
  'flash_psram_reserved',
  'usb',
  'input_only',
  'none',
]);
export type ConstraintFlag = z.infer<typeof ConstraintFlagSchema>;

export const PinMappingSchema = z.object({
  mcuPin: z.string().min(1),
  componentId: z.string().min(1),
  componentPin: z.string().min(1),
  function: z.string().min(1),
  constraintFlags: z.array(ConstraintFlagSchema),
  verification: VerificationSchema,
});
export type PinMapping = z.infer<typeof PinMappingSchema>;

export const ClaimSchema = z.object({
  id: z.string().min(1),
  text: z.string().min(1),
  kind: z.enum(['pin', 'voltage', 'address', 'part', 'mechanical', 'timing']),
  componentId: z.string().optional(),
  verification: VerificationSchema,
});
export type Claim = z.infer<typeof ClaimSchema>;

export const McuFamilySchema = z.enum([
  'esp32-s3',
  'seeed-xiao-nrf52840',
  'rp2040',
  'stm32',
  'generic-cdc',
]);
export type McuFamily = z.infer<typeof McuFamilySchema>;

export const BenchKitItemSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(['devkit', 'breakout', 'passive', 'power', 'tooling']),
  qty: z.number().int().positive(),
  mpn: z.string().optional(),
  lcsc: z.string().optional(),
  whyNeeded: z.string().min(1),
  unitPriceEstimateUsd: z.number().nonnegative().optional(),
  orderLinks: z.array(
    z.object({
      distributor: z.string().min(1),
      url: z.string().url(),
    }),
  ),
});
export type BenchKitItem = z.infer<typeof BenchKitItemSchema>;

export const DesignMetadataSchema = z.object({
  mcuFamily: McuFamilySchema.optional(),
  benchKitMode: z.boolean().optional(),
  maxVoltageV: z.number().nonnegative().optional(),
  isAcMains: z.boolean().optional(),
  maxContinuousCurrentA: z.number().nonnegative().optional(),
  pcbLayers: z.number().int().positive().optional(),
  hasImpedanceControlledNets: z.boolean().optional(),
  hasCustomRfAntenna: z.boolean().optional(),
  hasBareCellBatteryPack: z.boolean().optional(),
  minEnclosureWallMm: z.number().positive().optional(),
  hasAntennaKeepoutViolation: z.boolean().optional(),
  drcErrors: z.number().int().nonnegative().optional(),
  ercErrors: z.number().int().nonnegative().optional(),
  unacknowledgedDfmWarnings: z.number().int().nonnegative().optional(),
});
export type DesignMetadata = z.infer<typeof DesignMetadataSchema>;

export const ProjectSpecGraphSchema = z.object({
  schemaVersion: z.literal(1),
  projectId: z.string().min(1),
  concept: z.object({
    summary: z.string().min(1),
    hypotheses: z.array(z.string().min(1)).min(1),
  }),
  components: z.array(ComponentSchema),
  rails: z.array(RailSchema),
  buses: z.array(BusSchema),
  pinMappings: z.array(PinMappingSchema),
  claims: z.array(ClaimSchema),
  metadata: DesignMetadataSchema.optional(),
});
export type ProjectSpecGraph = z.infer<typeof ProjectSpecGraphSchema>;
