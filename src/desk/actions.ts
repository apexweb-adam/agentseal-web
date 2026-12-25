import type { AuditReport, Json, JsonObject } from '../../packages/validator/src/index.ts';
import { Refusal, type SiteAction, type Visitor } from '../runtime/agent-runtime.ts';
import { SAMPLES, Studio } from '../studio.ts';
import { ACTION_CONTRACTS, type ActionName } from './contracts.ts';
import { safe, summarize } from './summary.ts';

const needReport = (studio: Studio): AuditReport => {
  if (!studio.bench.report) throw new Refusal('No site is on the bench. Inspect one first.');
  return studio.bench.report;
};

export const siteActions = (studio: Studio, visitor: Visitor): SiteAction[] => {
  const run: Record<ActionName, (args: JsonObject) => Promise<Json>> = {
    get_audit_state: async () => {
      const { report, passport, verification } = studio.bench;
      return report ? { ...summarize(report), passport: passport ? (verification?.verdict ?? 'issued, not verified yet') : 'none' } : { site: null, note: 'No site is on the bench.' };
    },
    inspect_site: async ({ target }) => {
      const address = Studio.address(String(target));
      const sample = address !== target;
      if (!sample) {
        let origin: string;
        try {
          ({ origin } = new URL(/^[a-z][a-z0-9+.-]*:/i.test(address) ? address : `https://${address}`));
        } catch {
          throw new Refusal(`"${String(target).slice(0, 80)}" is not an address. The samples are ${Object.keys(SAMPLES).join(', ')}.`);
        }
        if (origin !== location.origin && !(await visitor.consent({ origin, purpose: 'Read this site\'s public agent files', detail: address }))) throw new Refusal('The visitor declined. Nothing was requested.');
      }
      return summarize(await studio.inspect(String(target)));
    },
    run_handshake: async () => {
      const report = needReport(studio);
      const steps = report.transcript;
      return { settled: steps.at(-1)?.state === 'settled', agents_run: [...new Set(steps.filter((s) => s.actor !== 'caller').map((s) => safe(s.actor)))], tools_called: report.networks.flatMap((n) => n.capabilities.map(safe)), failed_steps: steps.filter((s) => !s.ok).map((s) => safe(s.message)), ms: Number(report.timings.handshakeMs.toFixed(1)) };
    },
    issue_passport: async () => {
      const report = needReport(studio);
      if (report.level === 'refused') throw new Refusal(`Refused at ${report.score}/100. A refused site gets no passport.`);
      const { claims, signMs } = await studio.issue();
      return { id: claims.id!, level: report.level, score: report.score, valid_until: claims.validUntil!, sign_ms: Number(signMs.toFixed(2)) };
    },
    verify_passport: async () => {
      if (!studio.bench.passport) throw new Refusal('No passport has been issued for the site on the bench.');
      const { verdict, steps, ms } = await studio.verify();
      return { verdict, steps: steps.map((s) => ({ step: s.label, ok: s.ok, detail: safe(s.detail) })), ms: Number(ms.toFixed(1)) };
    },
  };
  return ACTION_CONTRACTS.map((contract) => ({ ...contract, parameters: contract.parameters as unknown as JsonObject, run: run[contract.name] }));
};
