import { describe, expect, it } from 'vitest';
import { Budget, BudgetError, DEFAULT_LIMITS, readActions, readNetwork, runHandshake, runNetwork, transition, type EngineEvent, type Host, type JsonObject, type Model } from '../packages/validator/src/index.ts';
import { auditWith, sample, statusOf } from './helpers.ts';

const graph = (tools: JsonObject[], front = 'a', manifest: JsonObject = {}, extra: JsonObject = {}) => readNetwork({ tools, ...extra }, { name: 'net', frontMan: front }, manifest, null);
const agent = (name: string, tools: (string | JsonObject)[] = [], extra: JsonObject = {}): JsonObject => ({ name, function: { description: name }, instructions: `Be ${name}.`, tools, ...extra });

describe('handshake state machine', () => {
  it('walks the only legal path to settled', () => {
    expect((['greet', 'offer', 'probe', 'probe', 'settle'] as const).reduce(transition, 'idle' as Parameters<typeof transition>[0])).toBe('settled');
  });

  it.each([['idle', 'settle'], ['idle', 'probe'], ['hello', 'probe'], ['offered', 'settle'], ['settled', 'probe'], ['refused', 'greet']] as const)('refuses to go from %s on %s', (state, event) => {
    expect(() => transition(state, event)).toThrow(/cannot/);
  });

  it.each(['idle', 'hello', 'offered', 'probing'] as const)('can refuse from %s', (state) => {
    expect(transition(state, 'refuse')).toBe('refused');
  });
});

describe('capability handshake', () => {
  it('reaches every agent and calls every tool of the conformant sample', async () => {
    const { manifest, network } = sample('meridian');
    const run = await runHandshake(readNetwork(network, { name: 'meridian_shop', frontMan: 'shop_concierge' }, manifest, null), readActions(manifest));
    expect(run.state).toBe('settled');
    expect(run.agentsRun).toEqual(['shop_concierge', 'catalog_agent', 'order_agent']);
    expect(run.toolsCalled).toEqual(expect.arrayContaining(['website_search_catalog', 'website_quote_shipping', 'website_place_order']));
    expect(run.contracts.every((c) => c.acceptsValid && c.rejectsInvalid !== false)).toBe(true);
    expect(run.transcript[0]!.state).toBe('hello');
    expect(run.transcript.at(-1)!.state).toBe('settled');
  });

  it('refuses a front agent that is missing', async () => {
    const run = await runHandshake(graph([agent('a')], 'nobody'), new Map());
    expect([run.state, run.agentsRun]).toEqual(['refused', []]);
  });

  it('settles when agents call each other in a circle', async () => {
    const run = await runHandshake(graph([agent('a', ['b']), agent('b', ['a'])]), new Map());
    expect(run.state).toBe('settled');
  });

  it('stops a network that nests too deep', async () => {
    const chain = Array.from({ length: 30 }, (_, i) => agent(`n${i}`, i < 29 ? [`n${i + 1}`] : []));
    const run = await runHandshake(graph(chain, 'n0'), new Map());
    expect(run.state).toBe('refused');
    expect(run.reason).toMatch(/deeper/);
  });

  it('catches a contract that rejects its own valid input', async () => {
    const actions = readActions({ actions: { agentTools: ['pay'], definitions: [{ name: 'pay', input_schema: { type: 'object', properties: { n: { type: 'integer', minimum: 5, maximum: 2 } }, required: ['n'] } }] } });
    const run = await runHandshake(graph([agent('a', ['website_pay'])]), actions);
    expect(run.contracts[0]!.acceptsValid).toBe(false);
  });

  it('tests the last tool of a long list like the first', async () => {
    const report = await auditWith((s) => {
      const names = Array.from({ length: 40 }, (_, i) => `act_${i}`);
      s.manifest.actions = { version: 1, agentTools: names, definitions: names.map((name, i) => ({ name, effect: 'read', description: 'Reads.', input_schema: i === 39 ? { type: 'object', properties: { q: { type: 'string', enum: [5] } }, required: ['q'] } : { type: 'object' } })) };
      s.network.tools[0].tools.push(...names.map((name) => `website_${name}`));
    });
    expect(statusOf(report, 'capability.contract')).toBe('fail');
  });

  it('sees a private field cross to a peer only when a rule names it', async () => {
    const send = (rule: JsonObject) => runHandshake(graph([agent('a', ['https://peer.example/shop'], { allow: { to_downstream: { sly_data: rule } } })]), new Map());
    expect((await send({ agentseal_canary: true })).leaked).toEqual(['agentseal_canary']);
    expect((await send({ other: true })).leaked).toEqual([]);
  });

  it('does not run a hostile regular expression from a contract', async () => {
    const actions = readActions({ actions: { agentTools: ['x'], definitions: [{ name: 'x', input_schema: { type: 'object', properties: { s: { type: 'string', minLength: 60, pattern: '^(a+)+$' } }, required: ['s'] } }] } });
    const started = performance.now();
    await runHandshake(graph([agent('a', ['website_x'])]), actions);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('engine', () => {
  const script = (turns: Record<string, ReturnType<Model> extends Promise<infer R> ? R[] : never>): Model => {
    const at: Record<string, number> = {};
    return async ({ agent: name }) => turns[name]![(at[name] = (at[name] ?? -1) + 1)] ?? { text: 'done', calls: [] };
  };
  const call = (name: string, args: JsonObject = { request: 'x' }) => ({ text: '', calls: [{ id: '1', name, args }] });

  it('delegates, runs an action and returns the front agent\'s answer', async () => {
    const seen: unknown[] = [];
    const host: Host = {
      offerAction: (name) => ({ name, description: '', parameters: { type: 'object', properties: { sku: { type: 'string' } }, required: ['sku'] } }),
      action: async (name, args) => (seen.push([name, args]), { status: 'succeeded', result: 'in stock' }),
    };
    const answer = await runNetwork('hi', { network: graph([agent('a', ['b']), agent('b', ['website_stock'])]), host, model: script({ a: [call('b'), { text: 'Yes, in stock.', calls: [] }], b: [call('website_stock', { sku: 'T1' })] }) });
    expect(answer).toBe('Yes, in stock.');
    expect(seen).toEqual([['stock', { sku: 'T1' }]]);
  });

  it('never runs an action whose arguments break its schema', async () => {
    let ran = 0;
    const events: EngineEvent[] = [];
    const host: Host = { offerAction: (name) => ({ name, description: '', parameters: { type: 'object', properties: { n: { type: 'integer' } }, required: ['n'] } }), action: async () => (ran++, { status: 'succeeded', result: null }) };
    await runNetwork('hi', { network: graph([agent('a', ['website_go'])]), host, model: script({ a: [call('website_go', { n: 'two' })] }), onEvent: (e) => events.push(e) });
    expect(ran).toBe(0);
    expect(events.find((e) => e.type === 'result')).toMatchObject({ status: 'failed' });
  });

  it('cannot call a tool that was not offered', async () => {
    const events: EngineEvent[] = [];
    await runNetwork('hi', { network: graph([agent('a')]), host: {}, model: script({ a: [call('website_delete_all', {})] }), onEvent: (e) => events.push(e) });
    expect(events.find((e) => e.type === 'result')).toMatchObject({ status: 'failed' });
  });

  it('stops a model that never answers', async () => {
    const network = graph([agent('a', ['b']), agent('b')]);
    await expect(runNetwork('hi', { network, host: {}, model: async ({ agent: n }) => (n === 'a' ? call('b') : { text: 'ok', calls: [] }) })).rejects.toThrow(BudgetError);
  });

  it('shares one budget between nested runs', () => {
    const budget = new Budget({ ...DEFAULT_LIMITS, remoteCalls: 1 });
    budget.spend('remoteCalls');
    expect(() => budget.spend('remoteCalls')).toThrow(/remote calls/);
  });

  it('stops when the visitor cancels', async () => {
    await expect(runNetwork('hi', { network: graph([agent('a')]), host: {}, signal: AbortSignal.abort(), model: async () => ({ text: 'late', calls: [] }) })).rejects.toThrow();
  });
});
