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
  Budget, evaluate, loadSite, readActions, readNetwork, runNetwork,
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

export class AgentRuntime {
  private readonly history: Message[] = [];
  private readonly options: RuntimeOptions;
  readonly network: Network;

  private constructor(options: RuntimeOptions, network: Network) {
    this.options = options;
    this.network = network;
  }

  static async load(options: RuntimeOptions): Promise<AgentRuntime> {
    const bundle = await loadSite(options.base, { trustedOrigins: options.trustedOrigins ?? [] });
    return new AgentRuntime(options, AgentRuntime.graph(bundle, options.network));
  }

  /** Exact name or nothing: a caller never falls back to another network (spec §3.2). */
  private static graph(bundle: SiteBundle, name: string): Network {
    const entry = bundle.networks.find((n) => n.name === name);
    if (!entry) throw new Error(`${bundle.base} lists no network named "${name}"`);
    if (!entry.file.json) throw new Error(`${entry.file.url}: ${entry.file.error}`);
    return readNetwork(entry.file.json, entry, bundle.manifest.json!, bundle.links?.json ?? null);
  }

  async send(request: string, model: Model, turn: { signal?: AbortSignal; onEvent?: (event: EngineEvent) => void } = {}): Promise<string> {
    const answer = await runNetwork(request, { network: this.network, model, host: this.host(model, turn, [`${this.options.base}${this.network.name}`], true), history: this.history, budget: new Budget(), ...turn });
    this.history.push({ role: 'user', content: request }, { role: 'assistant', content: answer, calls: [] });
    this.history.splice(0, Math.max(0, this.history.length - 40));
    return answer;
  }

  /** What a network may reach. Site actions belong to this page's own network and are never lent to a peer. */
  private host(model: Model, turn: { signal?: AbortSignal; onEvent?: (event: EngineEvent) => void }, stack: string[], own: boolean): Host {
    const { visitor } = this.options;
    const servers = new Map<string, McpClient>();
    const allow = (url: string, purpose: string, detail: string) => visitor.consent({ origin: new URL(url).origin, purpose, detail });
    return {
      ...(own ? { offerAction: (name: string): OfferedTool | null => this.options.actions.find((a) => a.name === name) ?? null, action: (name: string, args: Json, context: CallContext) => this.act(name, args as JsonObject, context) } : {}),
      offerMcp: async (ref, context) => {
        if (!(await allow(ref.url, 'List the tools this MCP server offers', ref.url))) return [];
        const client = new McpClient(ref.url, context.signal);
        servers.set(ref.url, client);
        return client.list();
      },
      mcp: async (ref, tool, args) => {
        if (!(await allow(ref.url, `Call the MCP tool ${tool}`, JSON.stringify(args)))) return { status: 'cancelled', reason: 'The visitor declined.' };
        return servers.get(ref.url)!.call(tool, args);
      },
      peer: async (ref, request, sly, context) => {
        const link = ref.kind === 'slot' ? this.options.link?.(ref.name) : new URL(ref.url, this.options.base).href;
        if (!link) return { status: 'failed', reason: `nothing is linked as "${ref.name}" yet` };
        return this.callPeer(link, request, sly, model, turn, stack, context);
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
      return { status: known ? 'failed' : 'unknown', reason: (error as Error).message };
    }
  }

  /**
   * Load a peer's network and run it here, on this page's model (spec §3.2). The peer is audited first,
   * and a refused site is never run.
   */
  private async callPeer(link: string, request: string, sly: JsonObject, model: Model, turn: { signal?: AbortSignal; onEvent?: (event: EngineEvent) => void }, stack: string[], context: CallContext): Promise<Outcome> {
    if (stack.includes(link)) return { status: 'failed', reason: 'stopped a composition cycle: this network is already running' };
    if (!(await this.options.visitor.consent({ origin: new URL(link).origin, purpose: `Run the agent network "${link.split('/').pop()}" in this tab`, detail: request }))) return { status: 'cancelled', reason: 'The visitor declined. Nothing was sent.' };
    const guard = { trustedOrigins: this.options.trustedOrigins ?? [] };
    const bundle = await loadSite(link, guard);
    const report = await (this.options.audit?.(bundle) ?? evaluate(bundle, guard));
    if (report.level === 'refused') return { status: 'failed', reason: `the audit refused this site (${report.score}/100), so its agents were not run` };
    const network = AgentRuntime.graph(bundle, decodeURIComponent(link.split('/').pop()!));
    const offered = readActions(bundle.manifest.json!).size;
    const answer = await runNetwork(request, { network, model, sly, host: this.host(model, turn, [...stack, link], false), budget: context.budget, depth: context.depth + 1, ...turn });
    return { status: 'succeeded', result: { answer, ...(offered ? { note: 'The site\'s own actions stay on its page and were not available here.' } : {}) } };
  }
}
