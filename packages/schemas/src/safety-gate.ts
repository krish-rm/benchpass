import { z } from 'zod';

export const SafetyCheckIdSchema = z.enum([
  'G2-01-visual-inspection',
  'G2-02-supply-gnd-continuity',
  'G2-03-supply-polarity',
  'G2-04-i2c-3v3-continuity',
  'G2-05-current-limit-psu',
  'G2-06-lipo-safety-attestation',
  'G2-07-post-power-rail-voltage',
]);
export type SafetyCheckId = z.infer<typeof SafetyCheckIdSchema>;

export const SafetyEntrySchema = z.object({
  checkId: z.string().min(1),
  kind: z.enum(['measurement', 'attestation', 'photo']),
  expected: z.string().min(1),
  measured: z
    .object({
      value: z.number(),
      unit: z.enum(['ohm', 'V', 'A']),
      instrument: z.string().min(1),
    })
    .optional(),
  photoRef: z.string().min(1).optional(),
  attestationText: z.string().min(1).optional(),
  plausibility: z.enum(['ok', 'suspect', 'rejected']),
  diagnosticHint: z.string().optional(),
  timestamp: z.string().datetime(),
  userId: z.string().min(1),
});
export type SafetyEntry = z.infer<typeof SafetyEntrySchema>;

export const SafetyGateLogSchema = z.object({
  schemaVersion: z.literal(1),
  projectId: z.string().min(1),
  gateId: z.literal('G2'),
  boardRevision: z.string().min(1),
  entries: z.array(SafetyEntrySchema),
  result: z.enum(['blocked', 'passed']),
  passedAt: z.string().datetime().optional(),
});
export type SafetyGateLog = z.infer<typeof SafetyGateLogSchema>;
