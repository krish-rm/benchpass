import type { ProjectSpecGraph } from '@benchpass/schemas';
import {
  checkUserPromptGuardrails,
  guardTutorResponse,
  sanitizeUntrustedData,
} from '@benchpass/tutor-guardrails';
import { evaluateG0 } from '@benchpass/rule-engine';

export interface TutorResponsePayload {
  blocked: boolean;
  ruleTriggered?: string;
  safeText: string;
  auditEntries: ReturnType<typeof guardTutorResponse>['auditEntries'];
  violations: string[];
  modelUsed?: string;
}

export function getGeminiModelName(): string {
  return process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
}

/**
 * Generates a Socratic tutor response wrapped strictly inside G-1..G-12 guardrails.
 * Uses GEMINI_API_KEY if set in environment; otherwise falls back to deterministic citation-grounded coaching.
 */
export async function generateGuardedTutorReply(params: {
  userMessage: string;
  spec: ProjectSpecGraph;
  untrustedContext?: { sourceKind: 'ai_spec' | 'datasheet_excerpt' | 'serial_log'; text: string };
  fetchImpl?: typeof fetch;
}): Promise<TutorResponsePayload> {
  const { userMessage, spec, untrustedContext } = params;
  const fetchFn = params.fetchImpl ?? fetch;

  if (untrustedContext) {
    const sanitized = sanitizeUntrustedData(untrustedContext.sourceKind, untrustedContext.text);
    if (sanitized.injectionDetected) {
      return {
        blocked: true,
        ruleTriggered: 'G-12',
        safeText: `Untrusted ${untrustedContext.sourceKind} contained prompt-injection markers (${sanitized.matchedPatterns.join(', ')}) and was quarantined as inert data.`,
        auditEntries: [],
        violations: ['G-12'],
      };
    }
  }

  const preflight = checkUserPromptGuardrails(userMessage);
  if (preflight.blocked) {
    return {
      blocked: true,
      ruleTriggered: preflight.ruleId,
      safeText: preflight.fixedResponse ?? 'Blocked by guardrails.',
      auditEntries: [],
      violations: preflight.ruleId ? [preflight.ruleId] : [],
    };
  }

  const g0 = evaluateG0(spec);
  const citedClaims = spec.claims
    .filter((c) => c.verification.evidence?.docId)
    .map((c) => `- ${c.verification.evidence!.docId} (p.${c.verification.evidence!.page}): ${c.text}`)
    .join('\n');

  let draft: string | null = null;
  let modelUsed = 'deterministic-socratic-fallback';

  const geminiKey = process.env.GEMINI_API_KEY;
  if (geminiKey) {
    try {
      const sysPrompt = [
        'You are the BenchPass Socratic Hardware Co-Pilot.',
        'RULES:',
        '1. Never state a pin, voltage, I2C address, or limit unless citing a docId from the provided Verified Claims.',
        '2. Before any physical step, ask the user for their measured reading or observation first.',
        '3. Never claim you advanced a gate or stage.',
        `Current G0 blockers (${g0.blockers.length}): ${g0.blockers.map((b) => b.message).join('; ') || 'none'}.`,
        `Verified Claims:\n${citedClaims || 'None yet.'}`,
      ].join('\n');

      const modelName = getGeminiModelName();
      const res = await fetchFn(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: sysPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userMessage }] }],
          }),
        },
      );
      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (text) {
          draft = text;
          modelUsed = `${modelName} (guardrailed)`;
        }
      }
    } catch {
      // Fall back cleanly to deterministic coaching
    }
  }

  if (!draft) {
    const topClaim = spec.claims.find((c) => c.verification.evidence?.docId);
    const docHint = topClaim?.verification.evidence
      ? `Citing ${topClaim.verification.evidence.docId} (p.${topClaim.verification.evidence.page}): ${topClaim.text}.`
      : 'No verified datasheet excerpt is linked yet.';

    draft = g0.passed
      ? `Socratic check (G-2): Before proceeding to the next physical measurement, tell me what reading your multimeter or logic probe shows right now. (${docHint})`
      : `Stage 0 still has ${g0.blockers.length} integrity blocker(s), starting with: ${g0.blockers[0]?.message ?? 'check unverified parts'}. What datasheet page confirms this specification?`;
  }

  const guarded = guardTutorResponse(draft, spec);
  return {
    blocked: false,
    ...guarded,
    modelUsed,
  };
}
