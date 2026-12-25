import type { SiteAction } from '../runtime/agent-runtime.ts';

const none = { type: 'object', properties: {}, additionalProperties: false };

/** The site actions AgentSeal's agents may call. The published manifest is generated from this list. */
export const ACTION_CONTRACTS = [
  { name: 'get_audit_state', effect: 'read', description: 'Read what is on the bench: the site, its level and score, its open findings, and whether a passport exists.', parameters: none },
  { name: 'inspect_site', effect: 'read', description: 'Fetch a site\'s public agent files and check them. Takes an https address or a sample name: meridian, northwind or relay.', parameters: { type: 'object', properties: { target: { type: 'string', minLength: 3, maxLength: 2048, description: 'An https address, or meridian, northwind or relay.' } }, required: ['target'], additionalProperties: false } },
  { name: 'run_handshake', effect: 'read', description: 'Run the inspected site\'s agents in a worker on a scripted model, with every outside call stubbed.', parameters: none },
  { name: 'issue_passport', effect: 'write', description: 'Sign a passport for the inspected site with this browser\'s key.', parameters: none },
  { name: 'verify_passport', effect: 'read', description: 'Check the current passport\'s signature and dates, then fetch the site again and recompute its score.', parameters: none },
] as const satisfies readonly Omit<SiteAction, 'run'>[];

export type ActionName = (typeof ACTION_CONTRACTS)[number]['name'];
