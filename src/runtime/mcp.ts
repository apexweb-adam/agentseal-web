import { isObject, LIMITS, list, parseUntrusted, readBounded, text, type Json, type OfferedTool, type Outcome } from '../../packages/validator/src/index.ts';
import { sse } from './openai-model.ts';

interface Reply {
  id?: number;
  result?: { tools?: { name: string; description?: string; inputSchema?: OfferedTool['parameters'] }[]; content?: Json; isError?: boolean };
  error?: { message?: string };
}

/** What a failed tool says. Plain text stays as it is, because JSON would turn its line breaks into letters. */
const spoken = (content: Json): string => {
  const parts = list(content).map((part) => (isObject(part) && part.type === 'text' && typeof part.text === 'string' && Object.keys(part).length === 2 ? part.text : null));
  return parts.length && !parts.includes(null) ? parts.join('\n') : JSON.stringify(content);
};

/** A minimal MCP client over Streamable HTTP. The caller has already asked the visitor. */
export class McpClient {
  private session: string | null = null;
  private next = 1;
  private readonly url: string;
  private readonly signal: AbortSignal;

  constructor(url: string, signal: AbortSignal) {
    this.url = url;
    this.signal = signal;
  }

  private async send(method: string, params: Json, notify = false): Promise<Reply> {
    const id = this.next++;
    const response = await fetch(this.url, {
      method: 'POST',
      signal: AbortSignal.any([this.signal, AbortSignal.timeout(20_000)]),
      credentials: 'omit',
      // The visitor agreed to this address, not to wherever it points next.
      redirect: 'error',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(this.session ? { 'mcp-session-id': this.session } : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', method, params, ...(notify ? {} : { id }) }),
    });
    this.session = response.headers.get('mcp-session-id') ?? this.session;
    if (!response.ok) throw new Error(`the MCP server answered ${response.status}`);
    if (notify) return {};
    if (response.headers.get('content-type')?.includes('event-stream') && response.body) {
      for await (const data of sse(response.body, LIMITS.bytes)) {
        const event = parseUntrusted(data);
        if (event.ok && event.value.id === id) return event.value as Reply;
      }
      throw new Error('the MCP server closed the stream without an answer');
    }
    const parsed = parseUntrusted(new TextDecoder().decode(await readBounded(response)));
    if (!parsed.ok) throw new Error(`the MCP server's answer is ${parsed.reason}`);
    return parsed.value as Reply;
  }

  async list(): Promise<OfferedTool[]> {
    await this.send('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'agentseal', version: '1.0.0' } });
    await this.send('notifications/initialized', {}, true);
    const { result, error } = await this.send('tools/list', {});
    if (error) throw new Error(error.message ?? 'tools/list failed');
    return list(result?.tools).filter(isObject).filter((t) => text(t.name)).map((t) => ({ name: text(t.name), description: text(t.description), parameters: isObject(t.inputSchema) ? t.inputSchema : { type: 'object' } }));
  }

  /** Once a call is on the wire, a lost answer means the outcome is unknown, never "failed" (spec §3.1). */
  async call(name: string, args: Json): Promise<Outcome> {
    let reply: Reply;
    try {
      reply = await this.send('tools/call', { name, arguments: args });
    } catch (error) {
      return { status: 'unknown', reason: `${(error as Error).message}. The call may have taken effect.` };
    }
    if (reply.error) return { status: 'failed', reason: reply.error.message ?? 'the tool returned an error' };
    return reply.result?.isError ? { status: 'failed', reason: spoken(reply.result.content ?? null) } : { status: 'succeeded', result: reply.result?.content ?? null };
  }
}
