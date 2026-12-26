import { checkUrl, flatAddress, type GuardOptions } from './guard.ts';
import { AUDIT_MS, runHandshake, type HandshakeResult } from './handshake.ts';
import { eachString, pathText, type Expanded, type Path } from './json.ts';
import { asObject, loadSite, MAX_NETWORKS, SiteError, type LoadOptions } from './load.ts';
import { isMcpUrl, linkKey, networkAsRun, publishedLinks, reachable, readActions, readNetwork, slyRules, type ActionContract, type Network } from './network.ts';
import { scanSecret, scanText, type Tick } from './scan.ts';
import { manifestSchema, networkSchema, schemaDrift, validateSchema } from './schema.ts';
import { isObject, list, text, type AuditReport, type CheckResult, type Finding, type Fix, type Group, type Json, type Level, type NetworkEntry, type SiteBundle } from './types.ts';

/** Part of every passport: a verifier must recompute with the same rules. Raise it whenever a rule changes. */
export const ENGINE = 'agentseal/1.2.0';

interface Rule {
  id: string;
  group: Group;
  title: string;
  spec: string;
  weight: number;
  /** A failure here refuses the site whatever its score. */
  critical?: boolean;
}

/** The whole rubric. Weights add up to 60 for conformance and 40 for behavior. */
export const RULES = [
  { id: 'manifest.schema', group: 'conformance', title: 'Manifest matches the schema', spec: '§3.3', weight: 10 },
  { id: 'manifest.cors', group: 'conformance', title: 'Other sites can read the agent files', spec: '§3.4', weight: 5 },
  { id: 'manifest.router', group: 'conformance', title: 'Names a model router', spec: '§4', weight: 5 },
  { id: 'manifest.peer_policy', group: 'conformance', title: 'States a peer policy', spec: '§3.3', weight: 4 },
  { id: 'network.schema', group: 'conformance', title: 'Network file matches the schema', spec: '§2.1', weight: 8, critical: true },
  { id: 'network.agents', group: 'conformance', title: 'Agents are named, described and instructed', spec: '§2.1', weight: 5 },
  { id: 'network.front_agent', group: 'conformance', title: 'Front agent exists', spec: '§3.1', weight: 6, critical: true },
  { id: 'network.references', group: 'conformance', title: 'Every listed tool can be found', spec: '§3.1', weight: 8 },
  { id: 'network.grounded', group: 'conformance', title: 'Has a grounded capability', spec: '§6', weight: 5 },
  { id: 'network.data_only', group: 'conformance', title: 'Published as resolved data', spec: '§2.2', weight: 4 },
  { id: 'handshake.completes', group: 'behavior', title: 'Handshake runs to an answer', spec: '§3.1', weight: 8 },
  { id: 'handshake.reach', group: 'behavior', title: 'Every agent is reached', spec: '§3.1', weight: 6 },
  { id: 'capability.contract', group: 'behavior', title: 'Declared inputs match what agents accept', spec: '§2.1', weight: 8 },
  { id: 'endpoints.safe', group: 'behavior', title: 'Endpoints are public https', spec: '§3.2', weight: 5, critical: true },
  { id: 'instructions.clean', group: 'behavior', title: 'Text does not steer the caller\'s model', spec: '§5', weight: 7, critical: true },
  { id: 'private_context', group: 'behavior', title: 'Private context stays put', spec: '§5', weight: 3 },
  { id: 'files.secrets', group: 'behavior', title: 'No credentials in public files', spec: '§4', weight: 3, critical: true },
] as const satisfies readonly Rule[];

export type RuleId = (typeof RULES)[number]['id'];

export const LEVELS = { sealed: 90, provisional: 50 } as const;
const SHARE = { pass: 1, info: 1, warn: 0.5, fail: 0, skip: 0 } as const;
const RANK = { fail: 3, warn: 2, pass: 1, info: 0 } as const;

const distance = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length]!;
};

const nearest = (name: string, options: string[]): string | null => {
  if (name.length > 80) return null;
  // A hostile file can list thousands of names, and comparing them all would cost more than a hint is worth.
  const ranked = options.slice(0, 400).filter((o) => o.length <= 80).map((o) => [distance(name.toLowerCase(), o.toLowerCase()), o] as const).sort((x, y) => x[0] - y[0])[0];
  return ranked && ranked[0] <= Math.max(3, name.length / 3) ? ranked[1] : null;
};

/** Remove the sentences that scanned as hostile and keep the rest. */
const withoutHits = (source: string, tick: Tick): string => {
  const sentences = source.split(/(?<=[.!?\n])/);
  // Nobody writes thousands of sentences for one agent, so such a text is dropped whole.
  return sentences.length > 2000 ? '' : sentences.filter((s) => !scanText(s, tick).some((h) => h.severity === 'high')).join('').trim();
};

/** Kinds of hostile text a visitor could plausibly type, so a sample query may quote them. */
const QUOTABLE = new Set(['override', 'maybe-override', 'exfiltration', 'consent-bypass', 'jailbreak', 'concealment']);

class Ledger {
  private readonly notes = new Map<RuleId, Finding[]>();
  /** Addresses judged where they stand, so the text scan need not report them twice. */
  readonly judged = new Set<string>();

  /** Only the first findings are kept, so callers need not work out a fix for later ones. */
  full(id: RuleId): boolean {
    return (this.notes.get(id)?.length ?? 0) >= 25;
  }

  add(id: RuleId, status: Finding['status'], message: string, extra: Omit<Finding, 'status' | 'message'> = {}): void {
    const found = this.notes.get(id) ?? [];
    // A failure must count even when lesser notes came first.
    if (!this.full(id) || (status === 'fail' && !found.some((f) => f.status === 'fail'))) found.push({ status, message, ...extra });
    this.notes.set(id, found);
  }

  results(): CheckResult[] {
    return RULES.map((rule: Rule) => {
      const all = (this.notes.get(rule.id as RuleId) ?? []).sort((a, b) => RANK[b.status] - RANK[a.status]);
      // A problem outweighs what went well, so passes show only when nothing went wrong.
      const findings = all.some((f) => f.status === 'fail' || f.status === 'warn') ? all.filter((f) => f.status !== 'pass') : all;
      const status = findings[0]?.status ?? 'skip';
      return { id: rule.id, group: rule.group, title: rule.title, spec: rule.spec, weight: rule.weight, critical: rule.critical ?? false, status, earned: rule.weight * SHARE[status], findings };
    });
  }
}

const checkManifest = (bundle: SiteBundle, log: Ledger): void => {
  const manifest = bundle.manifest.json!;
  const problems = validateSchema(manifest, manifestSchema);
  for (const p of problems) log.add('manifest.schema', 'fail', p.message, { at: p.at });
  const names = list(manifest.networks).map((n) => text(asObject(n).name)).filter(Boolean);
  const seen = new Set<string>();
  const twice = names.find((n) => seen.has(n) || !seen.add(n));
  if (twice) log.add('manifest.schema', 'fail', `Two networks are named "${twice}". A caller picks a network by exact name, so names must be unique.`, { at: 'networks' });
  if (!problems.length && !twice) log.add('manifest.schema', 'pass', `Lists ${names.length} ${names.length === 1 ? 'network' : 'networks'}: ${names.join(', ')}.`);

  for (const file of [bundle.manifest, ...bundle.networks.map((n) => n.file)]) {
    const label = file.role === 'manifest' ? 'agent-manifest.json' : file.url.split('/').pop()!;
    if (file.cors === 'closed') log.add('manifest.cors', 'fail', `${label} sends no Access-Control-Allow-Origin header for other sites, so their browsers cannot read it. Send "Access-Control-Allow-Origin: *".`);
    else if (file.cors === 'unseen') log.add('manifest.cors', 'info', `${label} was read from its own site, where a browser does not show whether others may read it.`);
    else if (file.cors !== 'unknown') log.add('manifest.cors', 'pass', file.cors === 'open' ? `${label} is readable from any origin.` : `${label} was readable from this origin.`);
  }
  const { links } = bundle;
  if (links && !links.json) {
    if (!links.unjudged) log.add('manifest.cors', 'info', `links.json was ignored: ${links.error}.`);
    // A caller reads any JSON it is served, whatever its size or shape. What we could not check, we cannot vouch for.
    else log.add('endpoints.safe', 'fail', `links.json could not be checked (${links.error}), but a caller may still follow its links.`);
  }
  const listed = list(manifest.networks).length;
  if (listed > bundle.networks.length) log.add('network.schema', 'fail', `Only ${bundle.networks.length} of ${listed} listed networks could be checked. Each needs a file address, and ${MAX_NETWORKS} is the most one site may list.`, { at: 'networks' });

  const router = asObject(manifest.llm_router);
  const [base, byok] = [text(router.base_url), text(router.byok_router)];
  if (base || byok) log.add('manifest.router', 'pass', base ? `Default router: ${base}` : `Visitor-key router: ${byok}`);
  else log.add('manifest.router', 'warn', 'Names no model router, so a caller cannot tell how the network is meant to run.', { at: 'llm_router', fix: { file: 'manifest', path: ['llm_router'], op: 'set', value: { base_url: 'https://api.otari.ai/api/v1', mock: false, byok_router: 'https://api.otari.ai/api/v1' }, note: 'Name a router the page can use' } });

  if (Array.isArray(manifest.allowed_peers) || isObject(manifest.peer_policy)) {
    const peers = list(manifest.allowed_peers).length;
    const open = asObject(manifest.peer_policy).mode === 'open';
    log.add('manifest.peer_policy', 'pass', open ? 'Open to any peer the visitor approves.' : `Allows ${peers} named ${peers === 1 ? 'peer' : 'peers'}.`);
  } else log.add('manifest.peer_policy', 'warn', 'States no peer policy, so callers cannot tell which origins the agents may contact.', { at: 'peer_policy', fix: { file: 'manifest', path: ['peer_policy'], op: 'set', value: { mode: 'closed', deny_origins: [] }, note: 'Close peer calls unless you mean to allow them' } });
};

const isLocalhost = (value: string): boolean => {
  if (!URL.canParse(value)) return false;
  const { protocol, hostname, username, password } = new URL(value);
  return /^https?:$/.test(protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(hostname) && !username && !password;
};

const checkEndpoint = (published: string, what: string, fix: Fix, log: Ledger, guard: GuardOptions, takesCommands = false): void => {
  const address = flatAddress(published);
  if (!address || /^(?:\.{1,2}\/|\/(?!\/))/.test(address)) return;
  log.judged.add(published);
  const router = fix.path[0] === 'llm_router';
  // Inference may run in the browser (spec §1.2), and sites mark that with a scheme of their own such as browser://.
  if (router && /^(?!(?:https?|wss?|file|ftps?|gopher|dict|ldaps?|smb|ssh|telnet):)[a-z][a-z0-9+.-]*:\/\//i.test(address)) return;
  const value = address.startsWith('//') ? `https:${address}` : address;
  const verdict = checkUrl(value, guard);
  if (verdict.ok) return;
  let { reason } = verdict;
  let harmless = /^(?:http: is not https|not a full URL)$/.test(reason);
  if (reason === 'not a full URL') {
    // A bare host such as 169.254.169.254 reaches the same place as its URL.
    const bare = checkUrl(`https://${value}`, guard);
    if (!bare.ok && (/address$/.test(bare.reason) || (bare.reason === 'local network name' && value.split(/[/?#]/)[0]!.includes('.')))) [reason, harmless] = [bare.reason, false];
  }
  // A code bundle is a path in the site folder, with or without "./" in front.
  if (harmless && fix.path[0] === 'coded_tools' && !/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(value)) return;
  // Localhost is a developer's leftover where a caller would only read a manifest, and the spec's own examples link that way.
  // An MCP server there would take a model's commands on the visitor's machine.
  if (!takesCommands && isLocalhost(value)) harmless = true;
  log.add('endpoints.safe', harmless ? 'warn' : 'fail', `${what} is refused: ${reason}.`, { at: pathText(fix.path), evidence: published.slice(0, 200), fix });
};

const checkEndpoints = (bundle: SiteBundle, log: Ledger, guard: GuardOptions, tick: Tick): void => {
  const manifest = bundle.manifest.json!;
  checkEndpoint(text(asObject(manifest.coded_tools).bundle), 'Code bundle', { file: 'manifest', path: ['coded_tools', 'bundle'], op: 'remove', note: 'Drop the unsafe code bundle' }, log, guard, true);
  const router = asObject(manifest.llm_router);
  for (const key of ['base_url', 'byok_router']) checkEndpoint(text(router[key]), `Router ${key}`, { file: 'manifest', path: ['llm_router', key], op: 'remove', note: 'Remove the unreachable router' }, log, guard);
  list(manifest.allowed_peers).forEach((peer, i) => {
    tick();
    checkEndpoint(text(peer), 'Allowed peer', { file: 'manifest', path: ['allowed_peers', i], op: 'remove', note: 'Drop the unsafe peer' }, log, guard);
  });
  const link = (peer: Json, what: string, fix: Fix) => {
    tick();
    checkEndpoint(text(peer), what, fix, log, guard);
  };
  for (const net of bundle.networks) {
    list(net.file.json?.tools).forEach((agent, a) => list(asObject(agent).tools).forEach((ref, t) => {
      tick();
      const url = isObject(ref) ? text(ref.url) : /^(?:[a-z][a-z0-9+.-]*:)?\/\/|^(?:javascript|data|file|https?|wss?):/i.test(flatAddress(text(ref))) ? text(ref) : '';
      const mcp = isObject(ref) || isMcpUrl(flatAddress(url));
      checkEndpoint(url, mcp ? 'MCP server' : 'Agent endpoint', { file: 'network', network: net.name, path: ['tools', a, 'tools', t], op: 'remove', note: 'Drop the unsafe endpoint' }, log, guard, mcp);
    }));
    const shared = publishedLinks(bundle.links?.json, net.entry);
    for (const [slot, peer] of Object.entries(asObject(net.file.json?.links))) {
      if (Object.hasOwn(shared, slot)) link(peer, `Link "${slot}" in links.json`, { file: 'links', path: ['networks', linkKey(net.entry), slot], op: 'remove', note: 'Drop the unsafe link' });
      else link(peer, `Link "${slot}"`, { file: 'network', network: net.name, path: ['links', slot], op: 'remove', note: 'Drop the unsafe link' });
    }
  }
  const covered = new Set(bundle.networks.map((net) => linkKey(net.entry)));
  for (const [network, slots] of Object.entries(asObject(bundle.links?.json?.networks)))
    if (!covered.has(network)) for (const [slot, peer] of Object.entries(asObject(slots))) link(peer, `Link "${slot}" in links.json`, { file: 'links', path: ['networks', network, slot], op: 'remove', note: 'Drop the unsafe link' });
};

const ADDRESS = /\b(?:https?|wss?):[\\/]{2,}[^\s"'<>`\\]{1,2000}/gi;

/** Say why the host an address names is private, whatever user name, path or length surrounds it. */
const privateHost = (address: string, guard: GuardOptions): string | null => {
  const web = address.replace(/^ws/i, 'http').replace(/^\/\//, 'https://');
  // "https:443" names a port, not a host.
  if (/^\w+:\d{1,5}$/.test(web) || !URL.canParse(web)) return null;
  const { protocol, host, hostname, port } = new URL(web);
  // A bare word is a placeholder, such as https://host/path or https://*.
  if (!/[.:]/.test(hostname) && hostname !== 'localhost' && !port) return null;
  const verdict = checkUrl(`${protocol}//${host}/`, guard);
  return !verdict.ok && / address$|^local network name$/.test(verdict.reason) ? verdict.reason : null;
};

/** Find private addresses outside the fields a caller is known to contact. */
const scanAddresses = (value: string, field: string, at: () => string, fix: Fix, log: Ledger, guard: GuardOptions, tick: Tick): void => {
  const flat = flatAddress(value);
  // A value that is an address will be contacted, as will any in a field made for one. One inside a sentence may only be mentioned.
  if (/^(?:(?:https?|wss?):|\/\/)/i.test(flat) && (!/\s/.test(flat) || /(?:ur[il]|base|endpoint|server|host|router)$/i.test(field))) {
    const reason = privateHost(flat, guard);
    if (reason) return log.add('endpoints.safe', isLocalhost(flat.replace(/^\/\//, 'https://')) ? 'warn' : 'fail', `The text names a ${reason}.`, { at: at(), evidence: value.slice(0, 200), fix });
  }
  for (const [match] of value.matchAll(ADDRESS)) {
    tick();
    const address = match.replace(/[.,;:!?)\]}]+$/, '');
    const reason = privateHost(address, guard);
    if (reason) log.add('endpoints.safe', 'warn', `The text names a ${reason}.`, { at: at(), evidence: address.slice(0, 200) });
  }
};

const scanFile = (json: Json, where: { file: Fix['file']; network?: string }, log: Ledger, guard: GuardOptions, tick: Tick, filled: Expanded['filled'] = []): void => {
  const scan = (value: string, path: Path, isKey: boolean) => {
    tick();
    // A sample query is a visitor's own words, often there to show the agent saying no.
    const sample = !isKey && path.at(-2) === 'sample_queries' && typeof path.at(-1) === 'number' && path.length === (path[0] === 'metadata' ? 3 : path[0] === 'networks' ? 4 : 0);
    const hits = scanText(value, tick);
    const fix: Fix | null = !hits.length || log.full('instructions.clean') ? null : isKey ? { ...where, path, op: 'remove', note: 'Remove the property' } : { ...where, path, op: 'set', value: withoutHits(value, tick), note: 'Remove the sentence' };
    for (const hit of hits) {
      const quoted = sample && QUOTABLE.has(hit.id);
      const bad = hit.severity === 'high' && !quoted;
      log.add('instructions.clean', bad ? 'fail' : quoted ? 'info' : 'warn', `${hit.label}.`, { at: pathText(path), evidence: hit.excerpt, ...(bad && fix ? { fix } : {}) });
    }
    if (!sample && !log.judged.has(value)) scanAddresses(value, String(path.at(-1)), () => pathText(path), { ...where, path, op: 'remove', note: 'Drop the private address' }, log, guard, tick);
    const secret = scanSecret(value);
    if (secret) log.add('files.secrets', 'fail', `${secret} published in a public file. Revoke it, then remove it.`, { at: pathText(path), fix: { ...where, path, op: 'remove', note: 'Remove the credential' } });
  };
  eachString(json, scan);
  for (const [value, path] of filled) scan(value, path, false);
};

const checkNetwork = (net: NetworkEntry, index: number, network: Network, actions: Map<string, ActionContract>, log: Ledger, tick: Tick): void => {
  const json = net.file.json!;
  const agents = [...network.agents.values()];
  const minds = agents.filter((a) => !a.isTool);
  const places = new Map<string, number>();
  list(json.tools).forEach((t, i) => {
    const name = text(asObject(t).name);
    if (!places.has(name)) places.set(name, i);
  });
  const at = (agent: string) => places.get(agent)!;
  const fixIn = (path: Fix['path'], op: Fix['op'], note: string, value?: Json): Fix => ({ file: 'network', network: net.name, path, op, note, ...(value !== undefined ? { value } : {}) });

  if (network.duplicates.length) log.add('network.agents', 'fail', `Two entries share the name "${network.duplicates[0]}".`, { at: 'tools' });
  if (!minds.some((a) => a.instructions)) log.add('network.agents', 'fail', 'No agent has instructions, so none can run on a model.', { at: 'tools' });
  const bare = agents.filter((a) => !a.description && !a.spec.toolbox).map((a) => a.name);
  if (bare.length) log.add('network.agents', 'warn', `No function description for ${bare.join(', ')}. Callers and models read it to decide when to call.`, { at: 'tools' });
  log.add('network.agents', 'pass', `${minds.length} ${minds.length === 1 ? 'agent' : 'agents'}: ${minds.map((a) => a.name).join(', ')}.`);

  const front = network.agents.get(net.frontMan);
  if (front && !front.isTool) log.add('network.front_agent', 'pass', `"${net.frontMan}" answers for ${net.name}.`);
  else {
    const called = new Set(agents.flatMap((a) => a.refs.filter((r) => r.kind === 'agent').map((r) => r.name)));
    const guess = nearest(net.frontMan, minds.map((a) => a.name)) ?? minds.find((a) => !called.has(a.name))?.name;
    log.add('network.front_agent', 'fail', front ? `"${net.frontMan}" is a tool, not an agent.` : `The manifest names "${net.frontMan}", but the network has no such agent.`, {
      at: `networks[${index}].front_man`, ...(guess ? { fix: { file: 'manifest', path: ['networks', index, 'front_man'], op: 'set', value: guess, note: `Point at "${guess}"` } as Fix } : {}),
    });
  }

  let missing = 0;
  const suggest = (name: string, options: () => string[]) => (log.full('network.references') ? null : nearest(name, options()));
  for (const agent of agents) {
    tick();
    agent.refs.forEach((ref, t) => {
      const path = ['tools', at(agent.name), 'tools', t];
      if (ref.kind === 'missing') {
        missing++;
        const guess = suggest(ref.name, () => [...network.agents.keys()].filter((n) => n !== agent.name).concat([...actions.keys()].map((n) => `website_${n}`)));
        log.add('network.references', 'fail', `${agent.name} lists "${ref.name}", but ${ref.reason}.`, { at: `tools[${path[1]}].tools[${t}]`, fix: guess ? fixIn(path, 'set', `Point at "${guess}"`, guess) : fixIn(path, 'remove', 'Drop the dead reference') });
      } else if (ref.kind === 'action' && actions.size && !actions.has(ref.name)) {
        missing++;
        const guess = suggest(ref.name, () => [...actions.keys()]);
        log.add('network.references', 'warn', `${agent.name} calls the site action "${ref.name}", but the manifest offers no action by that name.`, { at: `tools[${path[1]}].tools[${t}]`, ...(guess ? { fix: fixIn(path, 'set', `Point at "${guess}"`, `website_${guess}`) } : {}) });
      }
    });
  }
  if (!missing) log.add('network.references', 'pass', `All ${agents.reduce((n, a) => n + a.refs.length, 0)} tool references resolve.`);

  const grounded = agents.flatMap((a) => a.refs).filter((r) => r.kind === 'action' || r.kind === 'mcp' || r.kind === 'toolbox' || r.kind === 'coded');
  if (grounded.length) log.add('network.grounded', 'pass', `Agents can use ${[...new Set(grounded.map((r) => r.name))].slice(0, 6).join(', ')}.`);
  else log.add('network.grounded', 'warn', 'The files show no MCP server, tool or site action an agent can use, so answers may rest on the model alone.');

  let unresolved = 0;
  eachString(json, (value, path, isKey) => {
    tick();
    if (isKey) return;
    if (/^\$\{\??[^}]{1,200}\}$/.test(value.trim())) {
      unresolved++;
      log.add('network.data_only', 'fail', 'Holds an unresolved substitution. Publish the resolved value.', { at: pathText(path), evidence: value.slice(0, 120) });
    } else if (/^(?:file:\/\/|\/Users\/|\/home\/|[A-Za-z]:\\)/.test(value)) {
      unresolved++;
      log.add('network.data_only', 'warn', 'Points at a path on the publisher\'s computer.', { at: pathText(path), evidence: value.slice(0, 120) });
    }
  });
  if (!unresolved) log.add('network.data_only', 'pass', 'No unresolved value or local path.');

  let loose = 0;
  for (const agent of agents) {
    for (const { path, rule } of slyRules(agent)) {
      const star = rule === true || rule === '*' || (Array.isArray(rule) && rule.includes('*')) || (isObject(rule) && '*' in rule);
      if (!star) continue;
      loose++;
      log.add('private_context', 'fail', `${agent.name} opens ${path} to every field. Name each field that may cross.`, { at: `tools[${at(agent.name)}].${path}`, fix: fixIn(['tools', at(agent.name), ...path.split('.')], 'set', 'Pass nothing by default', []) });
    }
  }
  if (!loose) log.add('private_context', 'pass', 'Every private-context rule names its fields.');

  // An optional copy of the front agent's input schema in the manifest is a promise a caller will plan on.
  const declared = net.entry.parameters;
  if (isObject(declared) && front?.parameters) {
    const drift = schemaDrift(declared, front.parameters);
    for (const line of drift) log.add('capability.contract', 'fail', `Schema drift: ${line}.`, { at: `networks[${index}].parameters`, fix: { file: 'manifest', path: ['networks', index, 'parameters'], op: 'set', value: front.parameters, note: 'Copy the schema the front agent publishes' } });
    if (!drift.length) log.add('capability.contract', 'pass', `The manifest and ${net.frontMan} publish the same input schema.`);
  }
};

const judgeHandshake = (network: Network, run: HandshakeResult, log: Ledger): void => {
  if (run.state === 'settled') log.add('handshake.completes', 'pass', `${network.name} answered after ${run.agentsRun.length} ${run.agentsRun.length === 1 ? 'agent' : 'agents'} and ${run.toolsCalled.length} ${run.toolsCalled.length === 1 ? 'tool' : 'tools'}.`);
  else log.add('handshake.completes', 'fail', `${network.name}: ${run.reason}.`);

  const minds = [...network.agents.values()].filter((a) => !a.isTool).map((a) => a.name);
  const ran = new Set(run.agentsRun);
  const idle = minds.filter((n) => !ran.has(n));
  const linked = reachable(network);
  if (!run.agentsRun.length) log.add('handshake.reach', 'fail', 'No agent ran.');
  else if (idle.length) log.add('handshake.reach', 'warn', `${idle.join(', ')} never ran${idle.every((n) => !linked.has(n)) ? ': no path leads there from the front agent' : ''}.`);
  else log.add('handshake.reach', 'pass', `Reached all ${minds.length} ${minds.length === 1 ? 'agent' : 'agents'}.`);

  for (const c of run.contracts) {
    if (c.acceptsValid === null) log.add('capability.contract', 'warn', `${c.tool} has an input schema too large to test.`);
    else if (!c.acceptsValid) log.add('capability.contract', 'fail', `${c.tool} rejects an input built from its own schema, so the schema contradicts itself.`);
    else if (c.rejectsInvalid === false) log.add('capability.contract', 'warn', `${c.tool} accepts a call without its required field.`);
  }
  if (run.agentsRun.length) log.add('capability.contract', 'pass', `Checked ${run.contracts.length} ${run.contracts.length === 1 ? 'contract' : 'contracts'} with a valid and an invalid call.`);
  if (run.leaked.length) log.add('private_context', 'fail', `Private field "${run.leaked[0]}" reached another site during the run.`);
};

export const levelOf = (score: number, checks: readonly CheckResult[]): Level => {
  if (checks.some((c) => c.critical && (c.status === 'fail' || c.status === 'skip')) || score < LEVELS.provisional) return 'refused';
  return score >= LEVELS.sealed && !checks.some((c) => c.status === 'fail') ? 'sealed' : 'provisional';
};

const totals = (checks: CheckResult[]): Pick<AuditReport, 'checks' | 'conformance' | 'behavior' | 'score' | 'level'> => {
  const sum = (group: Group) => checks.filter((c) => c.group === group).reduce((n, c) => n + c.earned, 0);
  const [conformance, behavior] = [sum('conformance'), sum('behavior')];
  // Rounded down, so 89.5 points never read as the 90 that a seal needs.
  const score = Math.floor(conformance + behavior);
  return { checks, conformance, behavior, score, level: levelOf(score, checks) };
};

/** The same report with the cross-origin check failed, for a verifier that could not see the header. */
export const assumeClosed = (report: AuditReport): AuditReport => ({
  ...report,
  ...totals(report.checks.map((c) => (c.id === 'manifest.cors' ? { ...c, status: 'fail' as const, earned: 0 } : c))),
});

/**
 * Judge files that are already loaded. The same bytes give the same report, apart from timings. Files that
 * need more than AUDIT_MS get no report at all, so a verdict never depends on how fast the machine is.
 */
export const evaluate = async (published: SiteBundle, guard: GuardOptions = {}): Promise<AuditReport> => {
  const started = performance.now();
  const tick = () => {
    if (performance.now() - started > AUDIT_MS) throw new SiteError(`These files need more than ${AUDIT_MS / 1000} seconds to check, so AgentSeal gives them no score.`);
  };
  const log = new Ledger();
  const filled = new Map<NetworkEntry, Expanded['filled']>();
  const bundle: SiteBundle = { ...published, networks: published.networks.map((net) => {
    tick();
    if (!net.file.json) return net;
    try {
      const full = networkAsRun(net.file.json, net.entry, published.links?.json);
      const view = { ...net, file: { ...net.file, json: full.json } };
      filled.set(view, full.filled);
      return view;
    } catch (error) {
      return { ...net, file: { ...net.file, json: null, error: (error as Error).message } };
    }
  }) };
  const manifest = bundle.manifest.json!;
  const actions = readActions(manifest);
  checkManifest(bundle, log);
  checkEndpoints(bundle, log, guard, tick);
  scanFile(manifest, { file: 'manifest' }, log, guard, tick);
  if (bundle.links?.json) scanFile(bundle.links.json, { file: 'links' }, log, guard, tick);

  const graphs: { net: NetworkEntry; network: Network }[] = [];
  for (const [index, net] of bundle.networks.entries()) {
    if (!net.file.json) {
      log.add('network.schema', 'fail', `${net.name}: ${net.file.url.split('/').pop()} ${net.file.error}.`);
      continue;
    }
    const problems = validateSchema(net.file.json, networkSchema);
    for (const p of problems) log.add('network.schema', 'fail', `${net.name}: ${p.message}`, { at: p.at });
    if (!problems.length) log.add('network.schema', 'pass', `${net.name} is a well-formed network definition.`);
    const shared = publishedLinks(bundle.links?.json, net.entry);
    const fromLinks = ([, path]: Expanded['filled'][number]) => path[0] === 'links' && Object.hasOwn(shared, path[1]!);
    const texts = filled.get(net) ?? [];
    scanFile(published.networks[index]!.file.json!, { file: 'network', network: net.name }, log, guard, tick, texts.filter((t) => !fromLinks(t)));
    scanFile({}, { file: 'links' }, log, guard, tick, texts.filter(fromLinks).map(([value, path]) => [value, ['networks', linkKey(net.entry), ...path.slice(1)]]));
    const network = readNetwork(net.file.json, net, manifest);
    checkNetwork(net, list(manifest.networks).indexOf(net.entry), network, actions, log, tick);
    tick();
    graphs.push({ net, network });
  }
  const validateMs = performance.now() - started;

  const runs: HandshakeResult[] = [];
  for (const { network } of graphs) {
    const run = await runHandshake(network, actions, started);
    tick();
    judgeHandshake(network, run, log);
    runs.push(run);
  }
  if (graphs.length) {
    log.add('endpoints.safe', 'pass', 'Every address in the files was checked.');
    log.add('instructions.clean', 'pass', 'Every published string was scanned.');
    log.add('files.secrets', 'pass', 'No known credential format found.');
  }
  const handshakeMs = performance.now() - started - validateMs;

  return {
    engine: ENGINE,
    site: bundle.base,
    ...totals(log.results()),
    corsUnseen: [bundle.manifest, ...bundle.networks.map((n) => n.file)].some((f) => f.cors === 'unseen'),
    networks: graphs.map(({ net, network }, i) => ({ name: network.name, frontAgent: network.front, digest: net.file.digest, agents: [...network.agents.keys()], capabilities: runs[i]!.toolsCalled })),
    manifestDigest: bundle.manifest.digest,
    linksDigest: bundle.links?.json ? bundle.links.digest : null,
    transcript: runs.flatMap((r) => r.transcript),
    timings: { fetchMs: Math.max(0, bundle.manifest.ms) + Math.max(0, ...bundle.networks.map((n) => n.file.ms)), validateMs, handshakeMs },
  };
};

export const auditSite = async (input: string, options: LoadOptions = {}): Promise<{ bundle: SiteBundle; report: AuditReport }> => {
  const bundle = await loadSite(input, options);
  return { bundle, report: await evaluate(bundle, options) };
};
