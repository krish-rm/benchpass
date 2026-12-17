import { z } from 'zod';

export const MetricEvidenceSchema = z.object({
  source: z.enum(['web_serial', 'web_bluetooth', 'manual_upload']),
  captureRef: z.string().min(1),
  sha256: z.string().min(8),
  startedAt: z.string().datetime(),
  durationS: z.number().nonnegative(),
  deviceFirmwareHash: z.string().optional(),
});
export type MetricEvidence = z.infer<typeof MetricEvidenceSchema>;

export const ValidationMetricGateSchema = z.object({
  schemaVersion: z.literal(1),
  gateId: z.string().min(1),
  version: z.number().int().positive(),
  hypothesis: z.string().min(1),
  metric: z.object({
    name: z.string().min(1),
    unit: z.string().min(1),
    method: z.string().min(1),
  }),
  threshold: z.object({
    op: z.enum(['>=', '<=', 'between']),
    value: z.number(),
    upper: z.number().optional(),
  }),
  trialsRequired: z.number().int().positive(),
  lockedAt: z.string().datetime().optional(),
  evidence: z.array(MetricEvidenceSchema),
  computed: z.object({
    value: z.number(),
    perTrial: z.array(z.number()).optional(),
  }),
  verdict: z.enum(['pass', 'fail', 'inconclusive']),
  override: z
    .object({
      acceptedRisk: z.literal(true),
      note: z.string().min(5),
      at: z.string().datetime(),
    })
    .optional(),
});
export type ValidationMetricGate = z.infer<typeof ValidationMetricGateSchema>;
