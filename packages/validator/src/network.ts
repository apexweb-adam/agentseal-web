import { expandNetwork, type Expanded } from './json.ts';
import { isObject, list, text, type Json, type JsonObject } from './types.ts';

export type Effect = 'read' | 'write' | 'irreversible' | 'unlabelled';

export interface ActionContract {
  name: string;
  effect: Effect;
  description: string;
  inputSchema: JsonObject | null;
}

/** What one entry of an agent's `tools` list points at (spec §2.1, §3.2, §3.3). */
export type Ref =
  | { kind: 'agent' | 'coded' | 'toolbox'; name: string }
  | { kind: 'action'; name: string }
  | { kind: 'mcp'; name: string; url: string; allow: string[] | null }
  | { kind: 'peer'; name: string; url: string }
  | { kind: 'slot'; name: string }
  | { kind: 'missing'; name: string; reason: string };

export interface AgentSpec {
  name: string;
  description: string;
  instructions: string;
  parameters: JsonObject | null;
  refs: Ref[];
  spec: JsonObject;
  isTool: boolean;
}

export interface Network {
  name: string;
  front: string;
  agents: Map<string, AgentSpec>;
  duplicates: string[];
  maxSteps: number | null;
  model: string;
  slots: string[];
}

const ACTION_PREFIX = /^(?:website_|action:|site_action:|site_action_)(?=.)/;
export const actionName = (ref: string): string => ref.replace(ACTION_PREFIX, '');

const EFFECTS = new Set(['read', 'write', 'irreversible']);

/** Read the site actions a manifest offers: names from `actions.agentTools`, contracts from named action objects. */
export const readActions = (manifest: JsonObject): Map<string, ActionContract> => {
  const out = new Map<string, ActionContract>();
  const block = isObject(manifest.actions) ? manifest.actions : {};
  const put = (item: Json) => {
    const source = isObject(item) ? item : {};
    const name = actionName(text(typeof item === 'string' ? item : source.name));
    if (!name) return;
    const known = out.get(name);
    const effect = text(source.effect).toLowerCase();
    const schema = source.input_schema ?? source.inputSchema ?? source.parameters;
    out.set(name, {
      name,
      effect: source.irreversible === true ? 'irreversible' : EFFECTS.has(effect) ? (effect as Effect) : (known?.effect ?? 'unlabelled'),
      description: text(source.description) || known?.description || '',
      inputSchema: isObject(schema) ? schema : (known?.inputSchema ?? null),
    });
  };
  for (const source of [manifest.agentTools, manifest.agent_tools, ...(Array.isArray(manifest.actions) ? [manifest.actions] : Object.values(block))]) list(source).forEach(put);
  return out;
};

/** The reference runtime runs the first test. The second is its older one, which also knows hosts that end in "mcp". */
export const isMcpUrl = (address: string): boolean => {
  if (/\/mcp(?:\/|$)|(?:\/\/|\.)mcp\./i.test(address)) return true;
  const url = address.startsWith('//') ? `https:${address}` : address;
  if (!URL.canParse(url)) return false;
  const { hostname, pathname } = new URL(url);
  return hostname.split('.').includes('mcp') || pathname.toLowerCase().split('/').includes('mcp');
};

const classify = (ref: Json, names: Map<string, JsonObject>, actions: Map<string, ActionContract>, links: JsonObject, slots: Set<string>): Ref => {
  if (isObject(ref)) {
    const url = text(ref.url);
    if (!url) return { kind: 'missing', name: JSON.stringify(ref).slice(0, 80), reason: 'an object in tools is an MCP descriptor and needs a url' };
    const allow = Array.isArray(ref.tools) ? ref.tools.map(text).filter(Boolean) : null;
    return { kind: 'mcp', name: url, url, allow };
  }
  const name = text(ref);
  if (!name) return { kind: 'missing', name: '(empty)', reason: 'the entry is empty' };
  const local = names.get(name);
  if (local) {
    const toolbox = text(local.toolbox);
    if (ACTION_PREFIX.test(toolbox)) return { kind: 'action', name: actionName(toolbox) };
    return { kind: local.class ? 'coded' : local.toolbox ? 'toolbox' : 'agent', name };
  }
  if (/^https?:\/\//i.test(name)) return isMcpUrl(name) ? { kind: 'mcp', name, url: name, allow: null } : { kind: 'peer', name, url: name };
  if (/^\/(?!\/)./.test(name)) return { kind: 'peer', name, url: name };
  const bound = text(links[name]);
  if (bound) return { kind: 'peer', name, url: bound };
  if (slots.has(name)) return { kind: 'slot', name };
  if (ACTION_PREFIX.test(name) || actions.has(name)) return { kind: 'action', name: actionName(name) };
  return { kind: 'missing', name, reason: 'no agent, tool, link or action has this name' };
};

/** The name links.json knows a network by: as the manifest writes it, spaces included, or its file when it has no name. */
export const linkKey = (entry: JsonObject): string => String(entry.name || entry.hocon);

/** The links a site's own links.json gives one of its networks. */
export const publishedLinks = (links: JsonObject | null | undefined, entry: JsonObject): JsonObject => {
  const networks = Object(links?.networks ?? {}) as JsonObject;
  // Spread like the reference runtime does it, so a list counts as links named 0, 1 and so on.
  return Object.hasOwn(networks, linkKey(entry)) ? { ...(networks[linkKey(entry)] as JsonObject) } : {};
};

/** A network as the reference runtime runs it: its links with those of links.json on top, then its shared definitions filled in. */
export const networkAsRun = (source: JsonObject, entry: JsonObject, links: JsonObject | null | undefined): Expanded => {
  const merged = { ...(source.links as JsonObject | undefined), ...publishedLinks(links, entry) };
  return expandNetwork(Object.keys(merged).length ? { ...source, links: merged } : source);
};

/** Turn a network, as `networkAsRun` gives it, into a graph. Shape errors are the schema check's job, so this skips what it cannot read. */
export const readNetwork = (json: JsonObject, entry: { name: string; frontMan: string }, manifest: JsonObject): Network => {
  const actions = readActions(manifest);
  const raw = new Map<string, JsonObject>();
  const duplicates: string[] = [];
  for (const item of list(json.tools)) {
    if (!isObject(item) || !text(item.name)) continue;
    const name = text(item.name);
    if (raw.has(name)) duplicates.push(name);
    else raw.set(name, item);
  }
  const bindings = isObject(json.links) ? json.links : {};
  const slots = new Set(isObject(json.link_slots) ? Object.keys(json.link_slots) : []);
  const agents = new Map<string, AgentSpec>();
  for (const [name, spec] of raw) {
    const fn = isObject(spec.function) ? spec.function : {};
    agents.set(name, {
      name,
      description: text(fn.description) || text(spec.description),
      instructions: text(spec.instructions),
      parameters: isObject(fn.parameters) ? fn.parameters : null,
      refs: list(spec.tools).map((ref) => classify(ref, raw, actions, bindings, slots)),
      spec,
      isTool: Boolean(spec.class) || Boolean(spec.toolbox),
    });
  }
  // The reference runtime offers the front agent every action the manifest lists, even when no agent names it.
  const named = new Set([...agents.values()].flatMap((a) => a.refs.filter((r) => r.kind === 'action').map((r) => r.name)));
  const front = agents.get(entry.frontMan);
  if (front && !named.size) for (const name of actions.keys()) front.refs.push({ kind: 'action', name });
  const config = isObject(json.llm_config) ? json.llm_config : {};
  return {
    name: entry.name,
    front: entry.frontMan,
    agents,
    duplicates,
    maxSteps: typeof json.max_steps === 'number' && json.max_steps > 0 ? json.max_steps : null,
    model: text(config.model_name),
    slots: [...slots],
  };
};

/** Agents the front agent can reach by delegation, itself included. */
export const reachable = (network: Network): Set<string> => {
  const seen = new Set<string>();
  const queue = [network.front];
  while (queue.length) {
    const name = queue.pop()!;
    const agent = network.agents.get(name);
    if (!agent || seen.has(name)) continue;
    seen.add(name);
    for (const ref of agent.refs) if (ref.kind === 'agent' || ref.kind === 'coded' || ref.kind === 'toolbox') queue.push(ref.name);
  }
  return seen;
};

/** The `sly_data` an allow block lets through. `true` and `"*"` name no field, so they pass nothing here and are reported (spec §2.1, §5). */
export const allowedSly = (rule: Json | undefined, sly: JsonObject): JsonObject => {
  const out: JsonObject = {};
  if (Array.isArray(rule)) {
    for (const key of rule) if (typeof key === 'string' && Object.hasOwn(sly, key)) out[key] = sly[key]!;
  } else if (isObject(rule)) {
    for (const [key, to] of Object.entries(rule)) if (to && Object.hasOwn(sly, key)) out[typeof to === 'string' ? to : key] = sly[key]!;
  }
  return out;
};

/** Every sly_data rule an agent declares, with its path inside the agent. */
export const slyRules = (agent: AgentSpec): { path: string; rule: Json }[] => {
  const allow = isObject(agent.spec.allow) ? agent.spec.allow : {};
  const out: { path: string; rule: Json }[] = [];
  if (allow.sly_data !== undefined) out.push({ path: 'allow.sly_data', rule: allow.sly_data });
  for (const direction of ['to_downstream', 'to_upstream', 'from_downstream']) {
    const block = allow[direction];
    if (isObject(block) && block.sly_data !== undefined) out.push({ path: `allow.${direction}.sly_data`, rule: block.sly_data });
  }
  return out;
};
