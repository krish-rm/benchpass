import type { FabLabHandoffPacket } from '@benchpass/schemas';

/**
 * Formats a FabLabHandoffPacket into a clean, 1-page human-readable Markdown brief
 * suitable for Fab Lab mentors / technicians (PRD §2.4 S5 & E3).
 */
export function formatHandoffBriefMarkdown(packet: FabLabHandoffPacket): string {
  const lines: string[] = [
    `# Fab Lab Job Brief — ${packet.projectId}`,
    '',
    `Generated: ${packet.generatedAt}`,
    '',
    '## 1. What This Part Is & Exact Ask',
    `- **Project Summary:** ${packet.brief.summary}`,
    `- **What I Need From the Lab:** ${packet.brief.explicitAsk}`,
    '',
    '## 2. Already Validated on Bench',
    ...packet.brief.whatIsValidated.map((v) => `- ${v}`),
    '',
    '## 3. Machine Jobs & Files',
    ...packet.jobs.map(
      (j) =>
        `- **${j.machine.toUpperCase()}** | Material: ${j.material} | Qty: ${j.quantity} | Units: ${j.units}${
          j.estimatedMachineHours ? ` | Est. ${j.estimatedMachineHours}h` : ''
        } | Files: ${j.files.map((f) => f.path).join(', ')}`,
    ),
    '',
    '## 4. Critical Tolerances & Fasteners',
    ...packet.toleranceTable.map(
      (t) => `- ${t.feature}: ${t.nominalMm} mm (±${t.toleranceMm} mm, ${t.fit} fit, source: ${t.source})`,
    ),
    ...packet.fasteners.map((f) => `- Fastener: ${f.qty}x ${f.type} (${f.size})`),
    '',
    '## 5. Assembly Order',
    ...packet.assemblyOrder.map((a) => `${a.step}. ${a.instruction}`),
    '',
    '## 6. Open Risks / Overrides',
    ...(packet.openRisks.length > 0 ? packet.openRisks.map((r) => `- ${r}`) : ['- None recorded.']),
  ];

  return lines.join('\n');
}
