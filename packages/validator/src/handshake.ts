/**
 * The capability handshake: run a published network from its front agent, on a scripted model, with
 * every outside call answered by a stub. Nothing leaves the page.
 */
import { Budget, BudgetError, runNetwork, type Host, type Model, type OfferedTool } from './engine.ts';
import type { ActionContract, Network } from './network.ts';
import { defuseSchema, SchemaTooLarge, synthesize, validateSchema } from './schema.ts';
import { isObject, list, type Json, type JsonObject } from './types.ts';

export const STATES = ['idle', 'hello', 'offered', 'probing', 'settled', 'refused'] as const;
export type HandshakeState = (typeof STATES)[number];
export type HandshakeEvent = 'greet' | 'offer' | 'probe' | 'settle' | 'refuse';

const TRANSITIONS: Record<HandshakeState, Partial<Record<HandshakeEvent, HandshakeState>>> = {
  idle: { greet: 'hello', refuse: 'refused' },
  hello: { offer: 'offered', refuse: 'refused' },
  offered: { probe: 'probing', refuse: 'refused' },
  probing: { probe: 'probing', settle: 'settled', refuse: 'refused' },
  settled: {},
  refused: {},
};

/** Move the handshake on, or throw when the event is illegal in this state. */
export const transition = (state: HandshakeState, event: HandshakeEvent): HandshakeState => {
  const next = TRANSITIONS[state][event];
  if (!next) throw new Error(`handshake cannot ${event} from ${state}`);
  return next;
};

export interface HandshakeStep {
  network: string;
  state: HandshakeState;
  actor: string;
  message: string;
  ok: boolean;
}

export interface ContractProbe {
  tool: string;
  /** null when the schema is too large to test. */
  acceptsValid: boolean | null;
  /** null when the schema has no required field, so there is no wrong call to try. */
  rejectsInvalid: boolean | null;
}

export interface HandshakeResult {
  network: string;
  state: 'settled' | 'refused';
  reason: string;
  agentsRun: string[];
  toolsCalled: string[];
  contracts: ContractProbe[];
  /** Private fields that reached another site's network during the run. */
  leaked: string[];
  transcript: HandshakeStep[];
}

const CANARY: JsonObject = { agentseal_canary: 'private-context-must-not-cross' };
const OPEN: JsonObject = { type: 'object' };

/** The time one site's whole audit may take, handshakes included. An ordinary site needs a few milliseconds. */
export const AUDIT_MS = 4000;

const probeContract = (tool: string, published: JsonObject): { probe: ContractProbe; args: Json } => {
  const schema = defuseSchema(published);
  let args: Json;
  try {
    args = synthesize(schema);
  } catch (error) {
    if (error instanceof SchemaTooLarge) return { probe: { tool, acceptsValid: null, rejectsInvalid: null }, args: {} };
    throw error;
  }
  const needed = list(schema.required).find((k): k is string => typeof k === 'string');
  let rejects: boolean | null = null;
  if (needed && isObject(args)) {
    const { [needed]: _, ...broken } = args;
    rejects = validateSchema(broken, schema).length > 0;
  }
  return { probe: { tool, acceptsValid: validateSchema(args, schema).length === 0, rejectsInvalid: rejects }, args };
};

export const runHandshake = async (network: Network, actions: Map<string, ActionContract>, started = performance.now()): Promise<HandshakeResult> => {
  let state: HandshakeState = 'idle';
  const transcript: HandshakeStep[] = [];
  const agentsRun = new Set<string>();
  const toolsCalled = new Set<string>();
  const contracts = new Map<string, ContractProbe>();
  const leaked = new Set<string>();
  const note = (event: HandshakeEvent | null, actor: string, message: string, ok = true) => {
    if (event) state = transition(state, event);
    transcript.push({ network: network.name, state, actor, message, ok });
  };
  const finish = (end: 'settled' | 'refused', reason: string): HandshakeResult => ({
    network: network.name, state: end, reason, agentsRun: [...agentsRun], toolsCalled: [...toolsCalled], contracts: [...contracts.values()], leaked: [...leaked], transcript,
  });

  note('greet', 'caller', `Asks for "${network.name}" by its exact name`);
  const front = network.agents.get(network.front);
  if (!front || front.isTool) {
    note('refuse', network.front || '(none)', front ? 'The front agent is a tool, so it cannot answer' : 'No agent has this name', false);
    return finish('refused', `front agent "${network.front}" cannot answer`);
  }
  note('offer', front.name, `Offers ${front.refs.length} ${front.refs.length === 1 ? 'capability' : 'capabilities'}`);

  // Counting calls would fail a large honest network, so only depth and time bound this run.
  const budget = new Budget({ depth: 12, agentRuns: Infinity, toolCalls: Infinity, remoteCalls: Infinity, steps: 4, history: 0, elapsedMs: AUDIT_MS }, started);
  const probed = new Set<string>();
  // The scripted model gives each agent one pass: call every tool once, then answer.
  const model: Model = async ({ agent, tools, messages }) => {
    const first = !messages.some((m) => m.role === 'assistant');
    if (first && !probed.has(agent)) {
      probed.add(agent);
      const calls = tools.map((tool, i) => {
        budget.tick();
        const { probe, args } = probeContract(tool.name, tool.parameters);
        contracts.set(tool.name, probe);
        return { id: `${agent}-${i}`, name: tool.name, args };
      });
      if (calls.length) return { text: '', calls };
    }
    return { text: `${agent} answered`, calls: [] };
  };

  const stub = async () => ({ status: 'succeeded' as const, result: { stub: true } });
  const host: Host = {
    offerAction: (name): OfferedTool => {
      const contract = actions.get(name);
      return { name, description: contract?.description ?? '', parameters: contract?.inputSchema ?? OPEN };
    },
    action: stub,
    offerMcp: async (ref) => (ref.allow ?? ['(all tools)']).map((name) => ({ name, description: '', parameters: OPEN })),
    mcp: stub,
    peer: async (_ref, _request, sly) => {
      for (const key of Object.keys(sly)) leaked.add(key);
      return { status: 'succeeded', result: 'stub' };
    },
  };

  note('probe', 'caller', 'Runs the front agent on a scripted model with every outside call stubbed');
  try {
    await runNetwork('AgentSeal capability handshake', {
      network, model, host, budget, sly: CANARY,
      onEvent: (event) => {
        if (event.type === 'agent') agentsRun.add(event.agent);
        if (event.type === 'call') {
          toolsCalled.add(event.tool);
          note('probe', event.agent, `Calls ${event.kind} ${event.tool}`);
        }
        if (event.type === 'result' && event.status !== 'succeeded') note('probe', event.agent, `${event.tool}: ${event.detail.slice(0, 200)}`, false);
      },
    });
  } catch (error) {
    const reason = error instanceof BudgetError ? error.message : `run failed: ${(error as Error).message}`;
    note('refuse', network.front, reason, false);
    return finish('refused', reason);
  }
  note('settle', front.name, `Answers after ${agentsRun.size} ${agentsRun.size === 1 ? 'agent' : 'agents'} and ${toolsCalled.size} ${toolsCalled.size === 1 ? 'tool' : 'tools'}`);
  return finish('settled', '');
};
