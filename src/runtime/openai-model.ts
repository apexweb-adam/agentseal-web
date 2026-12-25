import type { Message, Model, ToolCall } from '../../packages/validator/src/index.ts';

/** Each streamed word arrives in some 200 bytes of wrapping, so a long answer needs more room than a site file. */
const ROUTER_BYTES = 16_000_000;

export interface Router {
  baseUrl: string;
  key: string;
  model: string;
}

const wire = (m: Message) => {
  switch (m.role) {
    case 'assistant':
      return { role: 'assistant', content: m.content || null, ...(m.calls.length ? { tool_calls: m.calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: JSON.stringify(c.args) } })) } : {}) };
    case 'tool':
      return { role: 'tool', tool_call_id: m.id, content: m.content };
    default:
      return m;
  }
};

interface Delta {
  content?: string | null;
  tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[];
}

/** Yield each `data:` payload of a server-sent event stream, which may hold `limit` bytes in all. */
export async function* sse(body: ReadableStream<Uint8Array>, limit: number): AsyncGenerator<string> {
  let bytes = 0;
  const counted = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > limit) controller.error(new Error(`The answer is larger than ${limit / 1e6} MB.`));
      else controller.enqueue(chunk);
    },
  });
  const reader = body.pipeThrough(counted).pipeThrough(new TextDecoderStream() as unknown as ReadableWritablePair<string, Uint8Array>).getReader();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    buffer += value ?? '';
    const lines = buffer.split(/\r?\n/);
    buffer = done ? '' : lines.pop()!;
    for (const line of lines) if (line.startsWith('data:')) yield line.slice(5).trim();
    if (done) return;
  }
}

const parseArgs = (raw: string) => {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    // The engine's schema check turns this into an error the model can read and correct.
    return null;
  }
};

/** An OpenAI-compatible chat model. The key goes in one header, to the router the visitor chose, and nowhere else. */
export const openAiModel = (router: Router): Model => async ({ messages, tools, model, signal, onText }) => {
  if (!router.key) throw new Error('Add a model key in Model settings, or use the offline planner.');
  let response: Response;
  try {
    response = await fetch(`${router.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${router.key}` },
      body: JSON.stringify({
        model: router.model || model,
        stream: true,
        messages: messages.map(wire),
        ...(tools.length ? { tools: tools.map((t) => ({ type: 'function', function: t })) } : {}),
      }),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(`${new URL(router.baseUrl).host} did not answer, or does not accept browser requests.`);
  }
  if (!response.ok) {
    const hint = { 401: 'The key was refused.', 402: 'The account is out of credit.', 404: 'Check the model name and router address.', 429: 'The provider is limiting requests. Try again shortly.' }[response.status];
    throw new Error(`The model router answered ${response.status}. ${hint ?? ''}`.trim());
  }
  let text = '';
  const calls: { id: string; name: string; args: string }[] = [];
  const take = (delta: Delta) => {
    if (delta.content) {
      text += delta.content;
      onText?.(delta.content);
    }
    for (const part of delta.tool_calls ?? []) {
      const call = (calls[part.index ?? calls.length] ??= { id: '', name: '', args: '' });
      call.id ||= part.id ?? '';
      call.name += part.function?.name ?? '';
      call.args += part.function?.arguments ?? '';
    }
  };
  if (response.headers.get('content-type')?.includes('json')) {
    const body = (await response.json()) as { choices?: { message?: Delta }[] };
    take(body.choices?.[0]?.message ?? {});
  } else if (response.body) {
    for await (const data of sse(response.body, ROUTER_BYTES)) {
      if (data === '[DONE]') break;
      const chunk = JSON.parse(data) as { choices?: { delta?: Delta }[]; error?: { message?: string } };
      if (chunk.error) throw new Error(`The model stopped: ${chunk.error.message ?? 'no reason given'}`);
      take(chunk.choices?.[0]?.delta ?? {});
    }
  }
  return { text, calls: calls.filter((c) => c?.name).map((c, i): ToolCall => ({ id: c.id || `call-${i}`, name: c.name, args: parseArgs(c.args) })) };
};
