/**
 * The agent loop. One engine runs every network: AgentSeal's own agents on a real model, a peer's
 * agents after consent, and the audit handshake on a scripted model.
 */
import { allowedSly, type AgentSpec, type Network, type Ref } from './network.ts';
import { defuseSchema, validateSchema } from './schema.ts';
import { isObject, text, type Json, type JsonObject } from './types.ts';

export interface ToolCall {
  id: string;
  name: string;
  args: Json;
}

export type Message =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string; calls: ToolCall[] }
  | { role: 'tool'; id: string; name: string; content: string };

export interface OfferedTool {
  name: string;
  description: string;
  parameters: JsonObject;
}

export interface ModelRequest {
  agent: string;
  messages: Message[];
  tools: OfferedTool[];
  model: string;
  signal: AbortSignal;
  onText?: (delta: string) => void;
}

export interface ModelReply {
  text: string;
  calls: ToolCall[];
}

export type Model = (request: ModelRequest) => Promise<ModelReply>;

/** `unknown` means a write began and its result never came back. The engine never repeats one (spec §3.1). */
export type Outcome =
  | { status: 'succeeded'; result: Json }
  | { status: 'cancelled' | 'failed' | 'unknown'; reason: string };

export interface CallContext {
  agent: string;
  depth: number;
  signal: AbortSignal;
  budget: Budget;
}

/** What the page lends the engine. Anything left out is unavailable, and calls to it fail closed. */
export interface Host {
  offerAction?: (name: string) => OfferedTool | null;
  action?: (name: string, args: Json, context: CallContext) => Promise<Outcome>;
  offerMcp?: (ref: Extract<Ref, { kind: 'mcp' }>, context: CallContext) => Promise<OfferedTool[]>;
  mcp?: (ref: Extract<Ref, { kind: 'mcp' }>, tool: string, args: Json, context: CallContext) => Promise<Outcome>;
  peer?: (ref: Extract<Ref, { kind: 'peer' | 'slot' }>, request: string, sly: JsonObject, context: CallContext) => Promise<Outcome>;
}

export interface Limits {
  depth: number;
  agentRuns: number;
  toolCalls: number;
  remoteCalls: number;
  steps: number;
  history: number;
  elapsedMs: number;
}

export const DEFAULT_LIMITS: Limits = { depth: 6, agentRuns: 24, toolCalls: 48, remoteCalls: 8, steps: 12, history: 40, elapsedMs: 120_000 };

export class BudgetError extends Error {
  override name = 'BudgetError';
}

/** Shared by every agent and peer in one turn, so composition cannot multiply the allowance. */
export class Budget {
  private used = { agentRuns: 0, toolCalls: 0, remoteCalls: 0 };
  private readonly started: number;
  readonly limits: Limits;

  /** Pass an earlier `started` to make several runs share one time limit. */
  constructor(limits: Limits = DEFAULT_LIMITS, started = performance.now()) {
    this.limits = limits;
    this.started = started;
  }

  tick(): void {
    if (performance.now() - this.started > this.limits.elapsedMs) throw new BudgetError(`stopped after ${this.limits.elapsedMs / 1000} s`);
  }

  spend(kind: 'agentRuns' | 'toolCalls' | 'remoteCalls'): void {
    this.tick();
    if (++this.used[kind] > this.limits[kind]) throw new BudgetError(`stopped: more than ${this.limits[kind]} ${{ agentRuns: 'agent runs', toolCalls: 'tool calls', remoteCalls: 'remote calls' }[kind]}`);
  }

  depth(value: number): void {
    if (value > this.limits.depth) throw new BudgetError(`stopped: agents nested deeper than ${this.limits.depth}`);
  }

  get spent() {
    return { ...this.used };
  }
}

export type EngineEvent =
  | { type: 'agent'; agent: string; depth: number; request: string }
  | { type: 'call'; agent: string; depth: number; kind: Ref['kind']; tool: string; args: Json }
  | { type: 'result'; agent: string; depth: number; tool: string; status: Outcome['status']; detail: string }
  | { type: 'text'; agent: string; depth: number; delta: string }
  | { type: 'answer'; agent: string; depth: number; text: string };

const REQUEST_SCHEMA: JsonObject = { type: 'object', properties: { request: { type: 'string', description: 'The request in plain language.' } }, required: ['request'] };

const toolId = (name: string): string => name.replace(/^https?:\/\//, '').replace(/[^A-Za-z0-9_-]+/g, '_').slice(-60) || 'tool';

interface Bound extends OfferedTool {
  ref: Ref;
  /** The MCP server's own name for the tool. */
  remote?: string;
}

export interface RunOptions {
  network: Network;
  model: Model;
  host: Host;
  signal?: AbortSignal;
  budget?: Budget;
  sly?: JsonObject;
  onEvent?: (event: EngineEvent) => void;
  history?: Message[];
  depth?: number;
}

/** Run the network's front agent on one request and return its answer. */
export const runNetwork = async (request: string, options: RunOptions): Promise<string> => {
  const { network, model, host, onEvent = () => {} } = options;
  const signal = options.signal ?? new AbortController().signal;
  const budget = options.budget ?? new Budget();
  const sly = options.sly ?? {};

  const bind = async (agent: AgentSpec, context: CallContext): Promise<Bound[]> => {
    const out: Bound[] = [];
    const taken = new Set<string>();
    const repeats = new Map<string, number>();
    // Names that shorten to the same text share one counter, or thousands of them would each search from the start.
    const add = (ref: Ref, name: string, description: string, parameters: JsonObject | null, remote?: string) => {
      budget.tick();
      let id = toolId(name);
      const stem = id.slice(0, 54);
      for (let n = repeats.get(stem) ?? 2; taken.has(id); n++) {
        id = `${stem}_${n}`;
        repeats.set(stem, n + 1);
      }
      taken.add(id);
      out.push({ name: id, description, parameters: parameters ?? REQUEST_SCHEMA, ref, ...(remote ? { remote } : {}) });
    };
    for (const ref of agent.refs) {
      if (ref.kind === 'agent') {
        const target = network.agents.get(ref.name)!;
        add(ref, ref.name, target.description, target.parameters);
      } else if (ref.kind === 'action') {
        const offer = host.offerAction?.(ref.name);
        if (offer) add(ref, `website_${ref.name}`, offer.description, offer.parameters);
      } else if (ref.kind === 'peer' || ref.kind === 'slot') {
        if (host.peer) add(ref, ref.name, `Ask the agent network published at ${ref.kind === 'peer' ? ref.url : `the site linked as "${ref.name}"`}. The visitor approves each contact.`, null);
      } else if (ref.kind === 'mcp' && host.offerMcp) {
        const allow = ref.allow && new Set(ref.allow);
        for (const tool of await host.offerMcp(ref, context)) if (!allow || allow.has(tool.name)) add(ref, tool.name, tool.description, tool.parameters, tool.name);
      }
    }
    return out;
  };

  const dispatch = async (agent: AgentSpec, tool: Bound | undefined, call: ToolCall, context: CallContext): Promise<Outcome> => {
    if (!tool) return { status: 'failed', reason: `no tool named "${call.name}" is offered to ${agent.name}` };
    // Agents, peers and MCP servers all write their own schemas, so this is the one place they are made safe to run.
    const problems = validateSchema(call.args, defuseSchema(tool.parameters));
    if (problems.length) return { status: 'failed', reason: `arguments rejected: ${problems.map((p) => `${p.at}: ${p.message}`).join('; ')}` };
    const { ref } = tool;
    const asked = isObject(call.args) ? text(call.args.request) || JSON.stringify(call.args) : '';
    switch (ref.kind) {
      case 'agent':
        return { status: 'succeeded', result: await runAgent(network.agents.get(ref.name)!, asked, context.depth + 1, []) };
      case 'action':
        return host.action!(ref.name, call.args, context);
      case 'mcp':
        budget.spend('remoteCalls');
        return host.mcp ? host.mcp(ref, tool.remote!, call.args, context) : { status: 'failed', reason: 'MCP is unavailable here' };
      case 'peer':
      case 'slot': {
        budget.spend('remoteCalls');
        const allow = isObject(agent.spec.allow) ? agent.spec.allow : {};
        const rule = isObject(allow.to_downstream) ? allow.to_downstream.sly_data : allow.sly_data;
        return host.peer!(ref, asked, allowedSly(rule, sly), context);
      }
      default:
        return { status: 'failed', reason: `${ref.kind} tools do not run in this browser runtime` };
    }
  };

  const runAgent = async (agent: AgentSpec, ask: string, depth: number, history: Message[]): Promise<string> => {
    budget.depth(depth);
    budget.spend('agentRuns');
    signal.throwIfAborted();
    onEvent({ type: 'agent', agent: agent.name, depth, request: ask });
    const context: CallContext = { agent: agent.name, depth, signal, budget };
    const tools = await bind(agent, context);
    const byName = new Map(tools.map((t) => [t.name, t]));
    const offered = tools.map(({ name, description, parameters }) => ({ name, description, parameters }));
    const turn: Message[] = [{ role: 'user', content: ask }];
    const steps = Math.min(network.maxSteps ?? budget.limits.steps, budget.limits.steps);
    for (let step = 0; step < steps; step++) {
      signal.throwIfAborted();
      const reply = await model({
        agent: agent.name,
        model: network.model,
        messages: [{ role: 'system', content: agent.instructions }, ...history.slice(-budget.limits.history), ...turn],
        tools: offered,
        signal,
        onText: (delta) => onEvent({ type: 'text', agent: agent.name, depth, delta }),
      });
      if (!reply.calls.length) {
        onEvent({ type: 'answer', agent: agent.name, depth, text: reply.text });
        return reply.text;
      }
      turn.push({ role: 'assistant', content: reply.text, calls: reply.calls });
      // One call at a time: concurrency is fixed at one, so confirmations never overlap.
      for (const call of reply.calls) {
        budget.spend('toolCalls');
        const tool = byName.get(call.name);
        onEvent({ type: 'call', agent: agent.name, depth, kind: tool?.ref.kind ?? 'missing', tool: call.name, args: call.args });
        let outcome: Outcome;
        try {
          outcome = await dispatch(agent, tool, call, context);
        } catch (error) {
          if (error instanceof BudgetError || signal.aborted) throw error;
          outcome = { status: 'failed', reason: (error as Error).message };
        }
        const detail = outcome.status === 'succeeded' ? (typeof outcome.result === 'string' ? outcome.result : JSON.stringify(outcome.result)) : outcome.reason;
        onEvent({ type: 'result', agent: agent.name, depth, tool: call.name, status: outcome.status, detail });
        turn.push({ role: 'tool', id: call.id, name: call.name, content: JSON.stringify(outcome) });
      }
    }
    throw new BudgetError(`stopped: ${agent.name} used all ${steps} steps without answering`);
  };

  const front = network.agents.get(network.front);
  if (!front || front.isTool) throw new Error(`front agent "${network.front}" is not an agent in ${network.name}`);
  return runAgent(front, request, options.depth ?? 1, options.history ?? []);
};
