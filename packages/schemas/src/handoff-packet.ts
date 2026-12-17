import { z } from 'zod';

export const FabLabJobFileSchema = z.object({
  kind: z.enum(['stl', 'step', 'dxf', 'svg', 'gerber_zip', 'bom', 'cpl']),
  path: z.string().min(1),
  sha256: z.string().min(8),
});
export type FabLabJobFile = z.infer<typeof FabLabJobFileSchema>;

export const FabLabJobSchema = z.object({
  machine: z.enum(['fdm', 'sla', 'laser', 'cnc_router', 'other']),
  material: z.string().min(1),
  quantity: z.number().int().positive(),
  files: z.array(FabLabJobFileSchema).min(1),
  units: z.literal('mm'),
  orientation: z.string().optional(),
  estimatedMachineHours: z.number().positive().optional(),
});
export type FabLabJob = z.infer<typeof FabLabJobSchema>;

export const ToleranceRowSchema = z.object({
  feature: z.string().min(1),
  nominalMm: z.number(),
  toleranceMm: z.number().positive(),
  fit: z.enum(['press', 'slip', 'snap', 'clearance']),
  source: z.enum(['pcb_outline', 'datasheet', 'measured']),
  testedOnPrint: z.boolean().optional(),
});
export type ToleranceRow = z.infer<typeof ToleranceRowSchema>;

export const FabLabHandoffPacketSchema = z.object({
  schemaVersion: z.literal(1),
  projectId: z.string().min(1),
  generatedAt: z.string().datetime(),
  brief: z.object({
    summary: z.string().min(1),
    whatIsValidated: z.array(z.string().min(1)),
    explicitAsk: z.string().min(1),
    deadline: z.string().optional(),
  }),
  jobs: z.array(FabLabJobSchema),
  toleranceTable: z.array(ToleranceRowSchema),
  fasteners: z.array(
    z.object({
      type: z.string().min(1),
      size: z.string().min(1),
      qty: z.number().int().positive(),
      insert: z.string().optional(),
    }),
  ),
  assemblyOrder: z.array(
    z.object({
      step: z.number().int().positive(),
      instruction: z.string().min(1),
      photoRef: z.string().optional(),
    }),
  ),
  evidence: z.object({
    safetyGateLogId: z.string().min(1),
    metricGateIds: z.array(z.string().min(1)),
    videoRefs: z.array(z.string()),
  }),
  openRisks: z.array(z.string()),
});
export type FabLabHandoffPacket = z.infer<typeof FabLabHandoffPacketSchema>;
