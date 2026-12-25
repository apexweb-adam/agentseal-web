/**
 * The offline planner: a fixed policy that stands in for a language model, so the desk works with no key
 * and no network. It drives the same published agents through the same engine. It understands requests to
 * audit, explain, issue and verify, and says so when asked for anything else.
 */
import type { Json, JsonObject, Message, Model, ToolCall } from '../../packages/validator/src/index.ts';
import { SAMPLES } from '../studio.ts';

const TARGET = /https?:\/\/[^\s"'<>]+|\b(?:[a-z0-9-]+\.)+(?:com|org|net|dev|app|io|ai|hu|eu)(?:\/[^\s"'<>]*)?/i;
const SAMPLE = new RegExp(`\\b(${Object.keys(SAMPLES).join('|')}|agentseal)\\b`, 'i');
const wants = {
  verify: /\bverif|\bstill valid|\bgenuine|\bcheck (?:the|this|my) passport/i,
  issue: /\bpassport|\bissue|\bsign\b|\bseal (?:it|this|the)/i,
  peer: /\b(?:ask|talk to|call|run) (?:the |this |that |your )?(?:site|shop|peer|partner|audited)/i,
  audit: /\baudit|\bcheck|\binspect|\bscan|\btest|\bsafe|\btrust|\bhelp|\buse (?:one|your)|\bwhy|\brefus|\bscore|\bexplain|\bresult/i,
};

type Outcome = { status: string; result?: Json; reason?: string };
const results = (messages: Message[]): Map<string, Outcome> => new Map(messages.flatMap((m) => (m.role === 'tool' ? [[m.name, JSON.parse(m.content) as Outcome]] : [])));
const asked = (messages: Message[]): string => [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
const targetOf = (text: string): string | null => text.match(TARGET)?.[0].replace(/[.,;:!?)]+$/, '') ?? text.match(SAMPLE)?.[1]?.toLowerCase() ?? null;
const said = (outcome: Outcome | undefined): string => (outcome?.status === 'succeeded' ? (typeof outcome.result === 'string' ? outcome.result : JSON.stringify(outcome.result)) : (outcome?.reason ?? ''));

const describe = (state: JsonObject): string => {
  if (!state.site) return 'No site is on the bench yet. Give me an address, or name a sample: meridian, northwind or relay.';
  const findings = (state.findings ?? []) as { status: string; message: string; at: string; refuses_site: boolean }[];
  const worst = findings[0];
  const head = `${String(state.site)} is ${String(state.level)} at ${String(state.score)}/100 (conformance ${String(state.conformance)}, behavior ${String(state.behavior)}).`;
  if (!worst) return `${head} Every check passed.`;
  const more = findings.length - 1;
  return `${head} ${worst.refuses_site ? 'It was refused because of this' : 'Fix this first'}: ${worst.message}${worst.at ? ` (${worst.at})` : ''}${more ? ` ${more} more ${more === 1 ? 'check needs' : 'checks need'} attention.` : ''}`;
};

export const offlinePlanner: Model = async ({ agent, messages, tools }) => {
  // Only this turn's results count, not what earlier turns left in the history.
  const start = messages.findLastIndex((m) => m.role === 'user');
  const done = results(messages.slice(start));
  const request = asked(messages);
  const call = (name: string, args: JsonObject = {}): { text: string; calls: ToolCall[] } => ({ text: '', calls: [{ id: `${agent}-${done.size}`, name, args }] });
  const say = (text: string) => ({ text, calls: [] });
  const offered = (name: string) => tools.some((t) => t.name === name) && !done.has(name);

  switch (agent) {
    case 'agentseal_desk': {
      const target = targetOf(request);
      if (wants.peer.test(request) && !target) return offered('audited_site') ? call('audited_site', { request }) : say(done.get('audited_site')?.status === 'succeeded' ? `The audited site's agent answered: ${said(done.get('audited_site'))}` : said(done.get('audited_site')));
      const issue = wants.issue.test(request);
      const verify = wants.verify.test(request);
      if (!target && !issue && !verify && !wants.audit.test(request)) return say('Without a model I follow a fixed plan: I can audit a site, explain its result, issue a passport, or verify one. Add a model key in Model settings for open questions.');
      if ((target || (!issue && !verify)) && offered('manifest_inspector')) return call('manifest_inspector', { request });
      const inspected = done.get('manifest_inspector');
      if (inspected && target && !inspected.result?.toString().includes('/100')) return say(said(inspected));
      if (target && offered('capability_handshake')) return call('capability_handshake', { request: 'Run the handshake.' });
      if ((issue || verify) && offered('passport_issuer')) return call('passport_issuer', { request: issue && !(verify && !target) ? 'Issue a passport, then verify it.' : 'Verify the passport.' });
      return say([inspected, done.get('capability_handshake'), done.get('passport_issuer')].filter(Boolean).map(said).join(' '));
    }
    case 'manifest_inspector': {
      const target = targetOf(request);
      const tool = target ? 'website_inspect_site' : 'website_get_audit_state';
      if (offered(tool)) return call(tool, target ? { target } : {});
      const outcome = done.get(tool);
      return say(outcome?.status === 'succeeded' ? describe(outcome.result as JsonObject) : said(outcome));
    }
    case 'capability_handshake': {
      if (offered('website_run_handshake')) return call('website_run_handshake');
      const outcome = done.get('website_run_handshake');
      if (outcome?.status !== 'succeeded') return say(said(outcome));
      const run = outcome.result as { settled: boolean; agents_run: string[]; tools_called: string[] };
      return say(run.settled ? `The handshake settled after ${run.agents_run.length} agents and ${run.tools_called.length} tools.` : 'The handshake did not settle.');
    }
    case 'passport_issuer': {
      if (/issue/i.test(request) && offered('website_issue_passport')) return call('website_issue_passport');
      const issued = done.get('website_issue_passport');
      if (issued && issued.status !== 'succeeded') return say(said(issued));
      if (offered('website_verify_passport')) return call('website_verify_passport');
      const outcome = done.get('website_verify_passport');
      if (outcome?.status !== 'succeeded') return say(said(outcome));
      const check = outcome.result as { verdict: string; steps: { ok: boolean; detail: string }[] };
      return say(`${issued ? 'I signed the passport and verified it' : 'I verified the passport'}: ${check.verdict}. ${check.steps.find((s) => !s.ok)?.detail ?? check.steps.at(-1)!.detail}.`);
    }
    default:
      // A peer's agents have no fixed plan here. Saying so beats inventing an answer.
      return say(`${agent} is linked and passed its audit, but the offline planner cannot speak for it. Add a model key to run it.`);
  }
};
