import { scanText, visible, type AuditReport, type JsonObject } from '../../packages/validator/src/index.ts';

/** The audited site chose these words, so hostile ones never reach our own model. */
export const safe = (value: string): string => {
  // Names and addresses join words with other marks, such as ignore_previous%20instructions.
  const spoken = value.replace(/%[0-9a-f]{2}|[_+/-]+/gi, ' ');
  return scanText(value).length || scanText(spoken).length ? '[text withheld: it tries to steer a model]' : visible(value).slice(0, 300);
};

export const summarize = (report: AuditReport): JsonObject => ({
  site: safe(report.site),
  level: report.level,
  score: report.score,
  conformance: `${report.conformance}/60`,
  behavior: `${report.behavior}/40`,
  networks: report.networks.map((n) => ({ name: safe(n.name), front_agent: safe(n.frontAgent), agents: n.agents.length })),
  findings: report.checks
    .filter((c) => c.status === 'fail' || c.status === 'warn')
    .sort((a, b) => Number(b.critical) - Number(a.critical) || b.weight - a.weight)
    .slice(0, 10)
    .map((c) => ({ check: c.id, status: c.status, refuses_site: c.critical && c.status === 'fail', message: safe(c.findings[0]!.message), at: safe(c.findings[0]!.at ?? '') })),
});
