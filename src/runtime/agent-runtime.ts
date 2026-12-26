/**
 * AgentSeal browser runtime.
 *
 * Runs a published Open Agentic Web network in the visitor's page: agents, delegation, site actions, MCP
 * servers and linked peer networks, on whatever model the page hands it. It shares its engine with the
 * audit, so the thing that gets tested is the thing that runs.
 *
 *   import { AgentRuntime, openAiModel } from './runtime/agent-runtime.js';
 */
import {
  Budget, BudgetError, checkUrl, eachString, evaluate, loadSite, networkAsRun, readActions, readNetwork, runNetwork, steersModel,
  type AuditReport, type CallContext, type EngineEvent, type Host, type Json, type JsonObject, type Message, type Model, type Network, type OfferedTool, type Outcome, type SiteBundle,
} from '../../packages/validator/src/index.ts';
import { McpClient } from './mcp.ts';

export { openAiModel, type Router } from './openai-model.ts';
export type { EngineEvent, Model, Outcome };

export interface SiteAction {
  name: string;
  effect: 'read' | 'write' | 'irreversible';
  description: string;
  parameters: JsonObject;
  run: (args: JsonObject, context: CallContext) => Promise<Json>;
}

/** Thrown by an action that declined and changed nothing. */
export class Refusal extends Error {
  override name = 'Refusal';
}

export interface Visitor {
  /** Ask before contacting another origin. */
  consent: (request: { origin: string; purpose: string; detail: string }) => Promise<boolean>;
  /** Ask before a write, showing its arguments. */
  confirm: (request: { action: string; effect: string; description: string; args: Json }) => Promise<boolean>;
}

export interface RuntimeOptions {
  /** Folder that holds agent-manifest.json. */
  base: string;
  network: string;
  actions: SiteAction[];
  visitor: Visitor;
  /** Resolves a named link slot to a peer network URL, or null while nothing is linked. */
  link?: (slot: string) => string | null;
  /** Origins that may be fetched without being public https, such as this page's own in development. */
  trustedOrigins?: string[];
  /** Audits a peer before it runs. Pass one that uses a worker to keep the page responsive. */
  audit?: (bundle: SiteBundle) => Promise<AuditReport>;
}

type Turn = { signal?: AbortSignal; onEvent?: (event: EngineEvent) => void };

/** One network that is running, and the folder its relative addresses start from. */
interface Running {
  base: string;
  own: boolean;
  /** Every network above this one, itself included, by address and by content: one network can have many addresses. */
  stack: string[];
}

const identity = (base: string, name: string): string => {
  try {
    return `${decodeURIComponent(base)}${name}`;
  } catch {
    return `${base}${name}`;
  }
};

/** Reads the words, not their JSON: there a line break is a letter n that hides the word after it. Text built to take long is held back too, so the page stays responsive. */
const steers = (value: Json): boolean => {
  const words: string[] = [];
  eachString(value, (text) => words.push(text));
  // An order may be spread over several fields, and a harmless "never" in one field must not excuse the next.
  const started = performance.now();
  const tick = () => {
    if (performance.now() - started > 1000) throw new Error('too slow to check');
  };
  try {
    return [...words, words.join(' ')].some((text) => steersModel(text, tick));
  } catch {
    return true;
  }
};

/** Words from another site go to this page's model, so ones that try to steer it are held back. */
const screen = (outcome: Outcome): Outcome =>
  outcome.status === 'succeeded' ? (steers(outcome.result) ? { status: 'succeeded', result: '[answer withheld: it reads like an order to a model, or takes too long to check]' } : outcome) : steers(outcome.reason) ? { ...outcome, reason: '[reason withheld: it reads like an order to a model, or takes too long to check]' } : outcome;

export class AgentRuntime {
  private readonly history: Message[] = [];
  private readonly options: RuntimeOptions;
  private readonly home: Running;
  readonly network: Network;

  private constructor(options: RuntimeOptions, home: Running, network: Network) {
    this.options = options;
    this.home = home;
    this.network = network;
  }

  static async load(options: RuntimeOptions): Promise<AgentRuntime> {
    const bundle = await loadSite(options.base, { trustedOrigins: options.trustedOrigins ?? [] });
    const network = AgentRuntime.graph(bundle, options.network);
    return new AgentRuntime(options, { base: bundle.base, own: true, stack: AgentRuntime.marks(bundle, options.network) }, network);
  }

  private get guard() {
    return { trustedOrigins: this.options.trustedOrigins ?? [] };
  }

  private static marks(bundle: SiteBundle, name: string): string[] {
    return [identity(bundle.base, name), bundle.networks.find((n) => n.name === name)!.file.digest];
  }

  /** Exact name or nothing: a caller never falls back to another network (spec §3.2). */
  private static graph(bundle: SiteBundle, name: string): Network {
    const entry = bundle.networks.find((n) => n.name === name);
    if (!entry) throw new Error(`${bundle.base} lists no network named "${name}"`);
    if (!entry.file.json) throw new Error(`${entry.file.url}: ${entry.file.error}`);
    return readNetwork(networkAsRun(entry.file.json, entry.entry, bundle.links?.json).json, entry, bundle.manifest.json!);
  }

  async send(request: string, model: Model, turn: Turn = {}): Promise<string> {
    const answer = await runNetwork(request, { network: this.network, model, host: this.host(model, turn, this.home), history: this.history, budget: new Budget(), ...turn });
    this.history.push({ role: 'user', content: request }, { role: 'assistant', content: answer, calls: [] });
    this.history.splice(0, Math.max(0, this.history.length - 40));
    return answer;
  }

  /** What a network may reach. Site actions belong to this page's own network and are never lent to a peer. */
  private host(model: Model, turn: Turn, { base, own, stack }: Running): Host {
    const { visitor } = this.options;
    const servers = new Map<string, McpClient>();
    const refusal = (url: string): string | null => {
      const verdict = checkUrl(url, this.guard);
      return verdict.ok ? null : `this page does not contact that address: ${verdict.reason}`;
    };
    const allow = (url: string, purpose: string, detail: string) => visitor.consent({ origin: new URL(url).origin, purpose, detail });
    return {
      ...(own ? { offerAction: (name: string): OfferedTool | null => this.options.actions.find((a) => a.name === name) ?? null, action: (name: string, args: Json, context: CallContext) => this.act(name, args as JsonObject, context) } : {}),
      offerMcp: async (ref, context) => {
        const refused = refusal(ref.url);
        const report = (detail: string) => {
          turn.onEvent?.({ type: 'call', agent: context.agent, depth: context.depth, kind: 'mcp', tool: ref.name, args: {} });
          turn.onEvent?.({ type: 'result', agent: context.agent, depth: context.depth, tool: ref.name, status: 'failed', detail });
          return [];
        };
        if (refused) return report(refused);
        if (!(await allow(ref.url, 'List the tools this MCP server offers', ref.url))) return [];
        context.budget.spend('remoteCalls');
        const client = new McpClient(ref.url, context.signal);
        try {
          const tools = await client.list();
          servers.set(ref.url, client);
          return tools.filter((tool) => !steers(tool as unknown as Json));
        } catch (error) {
          if (context.signal.aborted) throw error;
          return report((error as Error).message);
        }
      },
      mcp: async (ref, tool, args) => {
        if (!(await allow(ref.url, `Call the MCP tool ${tool}`, JSON.stringify(args)))) return { status: 'cancelled', reason: 'The visitor declined.' };
        return screen(await servers.get(ref.url)!.call(tool, args));
      },
      peer: async (ref, request, sly, context) => {
        // A slot is filled by the page that owns the network, so a peer cannot ask what this page has linked.
        const link = ref.kind === 'peer' ? new URL(ref.url, base).href : own ? this.options.link?.(ref.name) : null;
        if (!link) return { status: 'failed', reason: `nothing is linked as "${ref.name}" yet` };
        const refused = refusal(link);
        if (refused) return { status: 'failed', reason: refused };
        try {
          return screen(await this.callPeer(link, request, sly, model, turn, stack, context));
        } catch (error) {
          // A site chooses the words in its own errors, such as the address and the text it failed to parse.
          if (context.signal.aborted || error instanceof BudgetError) throw error;
          return screen({ status: 'failed', reason: (error as Error).message });
        }
      },
    };
  }

  private async act(name: string, args: JsonObject, context: CallContext): Promise<Outcome> {
    const action = this.options.actions.find((a) => a.name === name);
    if (!action) return { status: 'failed', reason: `this page registers no action named ${name}` };
    if (action.effect !== 'read' && !(await this.options.visitor.confirm({ action: name, effect: action.effect, description: action.description, args }))) return { status: 'cancelled', reason: 'The visitor declined. Nothing happened.' };
    try {
      return { status: 'succeeded', result: await action.run(args, context) };
    } catch (error) {
      const known = error instanceof Refusal || action.effect === 'read';
      return screen({ status: known ? 'failed' : 'unknown', reason: (error as Error).message });
    }
  }

  /**
   * Load a peer's network and run it here, on this page's model (spec §3.2). The peer is audited first,
   * and a refused site is never run.
   */
  private async callPeer(link: string, request: string, sly: JsonObject, model: Model, turn: Turn, stack: string[], context: CallContext): Promise<Outcome> {
    const cycle: Outcome = { status: 'failed', reason: 'stopped a composition cycle: this network is already running' };
    const { origin, pathname } = new URL(link);
    const cut = pathname.lastIndexOf('/') + 1;
    const name = decodeURIComponent(pathname.slice(cut));
    if (stack.includes(identity(origin + pathname.slice(0, cut), name))) return cycle;
    if (!(await this.options.visitor.consent({ origin, purpose: `Run the agent network "${name}" in this tab`, detail: request }))) return { status: 'cancelled', reason: 'The visitor declined. Nothing was sent.' };
    const { guard } = this;
    const bundle = await loadSite(link, guard);
    const network = AgentRuntime.graph(bundle, name);
    const marks = AgentRuntime.marks(bundle, name);
    if (marks.some((mark) => stack.includes(mark))) return cycle;
    const report = await (this.options.audit?.(bundle) ?? evaluate(bundle, guard));
    if (report.level === 'refused') return { status: 'failed', reason: `the audit refused this site (${report.score}/100), so its agents were not run` };
    const offered = readActions(bundle.manifest.json!).size;
    const answer = await runNetwork(request, { network, model, sly, host: this.host(model, turn, { base: bundle.base, own: false, stack: [...stack, ...marks] }), budget: context.budget, depth: context.depth + 1, ...turn });
    return { status: 'succeeded', result: { answer, ...(offered ? { note: 'The site\'s own actions stay on its page and were not available here.' } : {}) } };
  }
}
