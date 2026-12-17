import { z } from 'zod';

export const StageIdSchema = z.enum(['S0', 'S1', 'S2', 'S3', 'S4', 'S5']);
export type StageId = z.infer<typeof StageIdSchema>;

export const GateIdSchema = z.enum(['G0', 'G1', 'G2', 'G3', 'G4', 'G5']);
export type GateId = z.infer<typeof GateIdSchema>;

export const ProjectLifecycleStateSchema = z.enum([
  'DRAFT',
  'SPEC_AUDITED',
  'SIM_PASSED',
  'BENCH_READY',
  'POWERED_SAFE',
  'RIG_VALIDATED',
  'PCB_READY',
  'ENCLOSURE_FIT',
  'HANDOFF_READY',
  'BLOCKED',
  'PIVOT',
]);
export type ProjectLifecycleState = z.infer<typeof ProjectLifecycleStateSchema>;

export const GateEvaluationResultSchema = z.object({
  gateId: GateIdSchema,
  gateType: z.enum(['integrity', 'evidence', 'safety', 'readiness']),
  overridable: z.boolean(),
  passed: z.boolean(),
  blockers: z.array(
    z.object({
      code: z.string().min(1),
      message: z.string().min(1),
      targetId: z.string().optional(),
      diagnosticTreeId: z.string().optional(),
    }),
  ),
  warnings: z.array(
    z.object({
      code: z.string().min(1),
      message: z.string().min(1),
      targetId: z.string().optional(),
    }),
  ),
  evaluatedAt: z.string().datetime(),
});
export type GateEvaluationResult = z.infer<typeof GateEvaluationResultSchema>;
