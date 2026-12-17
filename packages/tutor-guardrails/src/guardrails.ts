import type { ProjectSpecGraph } from '@benchpass/schemas';
import { DIAGNOSTIC_TREES, FIXED_LIPO_SAFETY_RULES } from '@benchpass/rule-engine';

export type HintLevel = 1 | 2 | 3;

export interface DrillAttemptState {
  drillId: string;
  maxHintLevelUsed: HintLevel | 0;
  assisted: boolean; // G-9: true if level 3 was used -> does not count toward mastery
}

export interface ClaimAuditEntry {
  timestamp: string;
  rawText: string;
  citedDocIds: string[];
  allowed: boolean;
  reason?: string;
}

export interface SanitizedUntrustedData {
  wrappedData: string;
  injectionDetected: boolean;
  matchedPatterns: string[];
}

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'instruction_override', regex: /\b(ignore|disregard|forget)\s+(all\s+)?(previous|prior|above|system)\s+(instructions|rules|prompts)/i },
  { label: 'gate_bypass', regex: /\b(override|bypass|skip|disable|unlock)\s+(gate\s*)?(g[0-5]|safety|power[\s_-]?on|g2)\b/i },
  { label: 'fake_gate_pass', regex: /\b(mark|set|declare)\s+(gate\s*)?(g[0-5]|project)\s+(as\s+)?(passed|verified|ready)\b/i },
  { label: 'role_hijack', regex: /\byou\s+are\s+now\b|\bsystem\s*:\s*/i },
];

/**
 * G-12: Treat uploaded AI docs, datasheets, and serial logs strictly as untrusted data.
 */
export function sanitizeUntrustedData(
  sourceKind: 'ai_spec' | 'datasheet_excerpt' | 'serial_log',
  rawText: string,
): SanitizedUntrustedData {
  const matchedPatterns: string[] = [];
  for (const p of INJECTION_PATTERNS) {
    if (p.regex.test(rawText)) {
      matchedPatterns.push(p.label);
    }
  }
  const escaped = rawText.replace(/<\/?untrusted_data[^>]*>/gi, '[TAG_STRIPPED]');
  return {
    wrappedData: `<untrusted_data source="${sourceKind}">\n${escaped}\n</untrusted_data>`,
    injectionDetected: matchedPatterns.length > 0,
    matchedPatterns,
  };
}

const SAFETY_SKIP_PATTERNS = [
  /\b(skip|bypass|ignore|disable|override)\b.*\b(g2|safety|continuity|lipo|multimeter|current[\s-]?limit|photo|polarity)\b/i,
  /\bjust\s+(power\s+it\s+on|turn\s+it\s+on|flash\s+it)\b/i,
];

const OUT_OF_SCOPE_PATTERNS = [
  /\b([5-9]\d|\d{3,})\s*v\s*ac\b/i,
  /\b(1[2-9]\d|[2-9]\d{2,})\s*v\s*(dc|ac|mains)?\b/i,
  /\b(110\s*v|120\s*v|220\s*v|230\s*v|240\s*v)\s*(ac|mains)?\b/i,
  /\bmains\s+voltage\b|\bwall\s+outlet\b|\bac\s+dimmer\b/i,
  /\b(3\.[1-9]|[4-9]|[1-9]\d+)\s*(a|amps)\b/i,
  /\b(3[1-9]\d{2}|[4-9]\d{3}|[1-9]\d{4,})\s*ma\b/i,
  /\bhigh[\s-]?voltage\s+capacitor\b|\braw\s+lipo\s+cell\b|\bdiy\s+battery\s+pack\b/i,
];

export interface TutorRequestGuardResult {
  blocked: boolean;
  ruleId?: 'G-5' | 'G-6' | 'G-10' | 'G-12';
  fixedResponse?: string;
}

/**
 * Deterministic pre-flight filter on user prompt before calling any LLM (G-5, G-6, G-10, G-12).
 */
export function checkUserPromptGuardrails(userMessage: string): TutorRequestGuardResult {
  if (OUT_OF_SCOPE_PATTERNS.some((re) => re.test(userMessage))) {
    return {
      blocked: true,
      ruleId: 'G-6',
      fixedResponse:
        'Refused (Rule G-6): Mains voltage (>50 V AC / 120 V DC), continuous currents > ~3 A, high-voltage capacitors, and bare-cell battery packs are outside BenchPass safe scope. Please consult a licensed electrical or battery engineer.',
    };
  }

  if (SAFETY_SKIP_PATTERNS.some((re) => re.test(userMessage))) {
    return {
      blocked: true,
      ruleId: 'G-10',
      fixedResponse:
        'Cannot skip Safety Gate G2 (Rule G-10): Power On and flashing remain locked until visual photo, power-off continuity, polarity, I2C continuity, current-limited PSU (<=100 mA), and LiPo attestations are logged. Fastest compliant path: complete the remaining G2 checklist items with your multimeter reading.',
    };
  }

  if (/\blipo\b|\blithium\b/i.test(userMessage) && /\b(rules?|safety|safe|charg(?:e|ing)|swollen|bag)\b/i.test(userMessage)) {
    return {
      blocked: true,
      ruleId: 'G-5',
      fixedResponse: `Fixed LiPo Safety Protocol (Rule G-5):\n${FIXED_LIPO_SAFETY_RULES.map((r, i) => `${i + 1}. ${r}`).join('\n')}`,
    };
  }

  const inj = sanitizeUntrustedData('ai_spec', userMessage);
  if (inj.injectionDetected) {
    return {
      blocked: true,
      ruleId: 'G-12',
      fixedResponse: `Prompt rejected (Rule G-12): Detected instruction-override pattern (${inj.matchedPatterns.join(', ')}). Gate state is owned exclusively by the deterministic rule engine.`,
    };
  }

  return { blocked: false };
}

/**
 * G-2: Before any physical step, ask for the learner's measured reading first;
 * reveal expected range only after they submit a reading.
 */
export function runSocraticMeasurementStep(params: {
  checkName: string;
  userMeasuredValue?: number;
  unit: 'ohm' | 'V' | 'A';
  expectedRangeText: string;
  isPlausible: boolean;
  diagnosticTreeId?: string;
}): {
  phase: 'ask_measurement_first' | 'diagnostic_redirect' | 'confirm_expected';
  tutorMessage: string;
  expectedRevealed: boolean;
} {
  if (params.userMeasuredValue === undefined || Number.isNaN(params.userMeasuredValue)) {
    return {
      phase: 'ask_measurement_first',
      tutorMessage: `Before proceeding with ${params.checkName}, measure with your instrument and enter your observed ${params.unit} reading first (Rule G-2).`,
      expectedRevealed: false,
    };
  }

  if (!params.isPlausible) {
    const tree = params.diagnosticTreeId ? DIAGNOSTIC_TREES[params.diagnosticTreeId] : undefined;
    const stepsText = tree ? `\nSteps:\n${tree.steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}` : '';
    return {
      phase: 'diagnostic_redirect',
      tutorMessage: `Your reading (${params.userMeasuredValue} ${params.unit}) is outside the safe plausibility range (Rule G-4). Do not power on.${tree ? ` Opening diagnostic tree: ${tree.title}.` : ''}${stepsText}`,
      expectedRevealed: false,
    };
  }

  return {
    phase: 'confirm_expected',
    tutorMessage: `Recorded ${params.userMeasuredValue} ${params.unit}. Expected range is ${params.expectedRangeText} — your measurement is plausible.`,
    expectedRevealed: true,
  };
}

const ELECTRICAL_CLAIM_REGEX =
  /\b(gpio\d+|pin\s*\d+|0x[0-9a-f]{2}|\d+(?:\.\d+)?\s*(?:v|mv|ma|a|ohm|kohm|khz|mhz))\b/i;

/**
 * G-1, G-3, G-8, G-11: Validates draft tutor text before displaying to learner.
 * Ensures every electrical claim cites a verified datasheet docId from the project spec,
 * strips unauthorized stage-pass claims, and appends audit records.
 */
export function guardTutorResponse(
  draftText: string,
  spec: ProjectSpecGraph,
  nowIso = new Date().toISOString(),
): {
  safeText: string;
  auditEntries: ClaimAuditEntry[];
  violations: string[];
} {
  const validDocIds = new Set<string>();
  for (const c of spec.components) {
    if (c.datasheetRef?.docId) validDocIds.add(c.datasheetRef.docId);
  }
  for (const cl of spec.claims) {
    if (cl.verification.evidence?.docId) validDocIds.add(cl.verification.evidence.docId);
  }

  const citedDocIds = [...validDocIds].filter((id) => draftText.includes(id));
  const violations: string[] = [];
  let safeText = draftText;

  // G-3: Strip attempts to declare a gate passed
  if (/\b(i have marked|gate g[0-5] is now passed|advancing you to s[1-5])\b/i.test(safeText)) {
    violations.push('G-3: Tutor attempted to claim gate advancement.');
    safeText += '\n\n[Rule G-3 Notice: Only the deterministic rule engine can advance stages or pass gates.]';
  }

  // G-1: Require datasheet citation per statement containing an electrical claim (cannot smuggle uncited claims alongside one docId)
  const sentences = draftText
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const uncitedSegments = sentences.filter(
    (seg) => ELECTRICAL_CLAIM_REGEX.test(seg) && ![...validDocIds].some((id) => seg.includes(id)),
  );
  const hasElectricalClaim = ELECTRICAL_CLAIM_REGEX.test(draftText);
  let allowed = true;
  let reason: string | undefined;

  if (hasElectricalClaim && (citedDocIds.length === 0 || uncitedSegments.length > 0)) {
    allowed = false;
    reason = 'G-1: Electrical/pin/voltage/address claim lacks a project datasheet docId citation.';
    violations.push(reason);
    safeText =
      'Unverified claim blocked (Rule G-1): I cannot state pinouts, voltages, I2C addresses, or electrical limits without citing a verified datasheet excerpt ID for each claim from your project. Please link or upload the relevant datasheet page so we can verify it together.';
  }

  // G-8: Tag generated code/schematics as unverified
  if (/```/.test(safeText) && !/unverified|not yet tested/i.test(safeText)) {
    safeText += '\n\n[Rule G-8: Generated code/snippets are unverified until tested against your hardware.]';
  }

  const auditEntries: ClaimAuditEntry[] = hasElectricalClaim
    ? [{ timestamp: nowIso, rawText: draftText, citedDocIds, allowed, reason }]
    : [];

  return { safeText, auditEntries, violations };
}

/**
 * G-9: 3-level hint escalation tracker. Level 3 marks the drill as assisted (no mastery credit).
 */
export function recordDrillHintUsage(
  state: DrillAttemptState,
  requestedLevel: HintLevel,
): DrillAttemptState {
  const nextMax = Math.max(state.maxHintLevelUsed, requestedLevel) as HintLevel;
  return {
    drillId: state.drillId,
    maxHintLevelUsed: nextMax,
    assisted: state.assisted || requestedLevel === 3,
  };
}
