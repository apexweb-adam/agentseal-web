import type { EngineEvent } from '../../packages/validator/src/index.ts';
import { AgentRuntime, openAiModel, type Router } from '../runtime/agent-runtime.ts';
import { siteActions } from '../desk/actions.ts';
import { offlinePlanner } from '../desk/planner.ts';
import { auditInWorker, BASE, TRUSTED, type Studio } from '../studio.ts';
import { visitor } from './dialogs.ts';
import { $, h } from './dom.ts';

const ROUTERS: Record<string, { baseUrl: string; model: string }> = {
  otari: { baseUrl: 'https://api.otari.ai/api/v1', model: 'alibaba/qwen3.8-flash' },
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1-mini' },
};

/** Writes a turn's trace. Each call gets one line, and its outcome joins that line when it arrives. */
const tracer = (trace: HTMLElement) => {
  const open: (HTMLElement | null)[] = [];
  const line = (kind: string, depth: number, ...parts: (string | Node)[]) => {
    const item = h('li', { class: kind, '--depth': Math.min(depth - 1, 5) }, ...parts);
    trace.append(item);
    return item;
  };
  return (event: EngineEvent): void => {
    if (event.type === 'agent') line('agent', event.depth, event.agent);
    // An agent call is followed at once by the agent's own line, so it needs none here.
    if (event.type === 'call') open.push(event.kind === 'agent' ? null : line('call', event.depth, h('b', {}, event.tool), ' '));
    if (event.type !== 'result') return;
    const call = open.pop();
    if (event.status !== 'succeeded') (call ?? line('bad', event.depth)).append(h('i', { class: 'bad' }, `${event.status}: ${event.detail.slice(0, 160)}`));
    else call?.append(h('i', {}, 'succeeded'));
  };
};

/** The chat where AgentSeal's own published agents run, offline by default or on the visitor's model. */
export const startDesk = (studio: Studio): void => {
  let router: Router | null = null;
  let busy = false;
  const input = $<HTMLTextAreaElement>('desk-input');
  const send = $<HTMLButtonElement>('desk-send');
  const log = $('desk-log');
  const provider = $<HTMLSelectElement>('router');
  const [key, model, base] = [$<HTMLInputElement>('router-key'), $<HTMLInputElement>('router-model'), $<HTMLInputElement>('router-base')];

  const runtime = AgentRuntime.load({
    base: BASE, network: 'agentseal', actions: siteActions(studio, visitor), visitor, trustedOrigins: TRUSTED,
    link: () => {
      const report = studio.bench.report;
      return report?.networks[0] ? new URL(encodeURIComponent(report.networks[0].name), report.site).href : null;
    },
    audit: async (bundle) => (await auditInWorker({ bundle, trustedOrigins: TRUSTED, repair: false }, AbortSignal.timeout(10_000))).report,
  });
  runtime.catch((error: Error) => {
    $('desk-mode').textContent = `The agents did not load: ${error.message}`;
  });

  const showMode = () => {
    $('desk-mode').textContent = router ? `Running on ${router.model} through ${new URL(router.baseUrl).host}, with your key.` : 'Running on the offline planner, a fixed policy with no language model. Add a key for open questions.';
    $('router-forget').hidden = !router;
  };

  const ask = async (request: string): Promise<void> => {
    if (busy || !request.trim()) return;
    busy = true;
    send.disabled = true;
    input.value = '';
    const trace = h('ol', { class: 'trace', 'aria-label': 'Agent trace' });
    const write = tracer(trace);
    const answer = h('p', { class: 'answer' }, 'Working');
    log.append(h('article', { class: 'turn' }, h('p', { class: 'asked' }, request), trace, answer));
    log.scrollTop = log.scrollHeight;
    let streamed = '';
    try {
      const reply = await (await runtime).send(request, router ? openAiModel(router) : offlinePlanner, {
        signal: AbortSignal.timeout(180_000),
        onEvent: (event) => {
          write(event);
          if (event.type === 'text' && event.depth === 1) answer.textContent = streamed += event.delta;
          if (event.type === 'call' && event.depth === 1) streamed = '';
          log.scrollTop = log.scrollHeight;
        },
      });
      answer.textContent = reply || 'The agents finished without an answer.';
    } catch (error) {
      answer.classList.add('bad');
      answer.textContent = (error as Error).message;
    } finally {
      busy = false;
      send.disabled = false;
      log.scrollTop = log.scrollHeight;
    }
  };

  $('desk-form').addEventListener('submit', (event) => {
    event.preventDefault();
    void ask(input.value);
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    void ask(input.value);
  });
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-ask]')) button.addEventListener('click', () => void ask(button.dataset.ask!));

  const choose = () => {
    const preset = ROUTERS[provider.value];
    $('router-base-row').hidden = Boolean(preset);
    if (preset) [base.value, model.value] = [preset.baseUrl, preset.model];
  };
  provider.addEventListener('change', choose);
  choose();
  $('router-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const problem = $('router-problem');
    const url = URL.parse(base.value.trim());
    problem.textContent = !key.value.trim() ? 'Enter a key first.' : url?.protocol !== 'https:' ? 'The router address must be a full https address.' : '';
    if (problem.textContent) return;
    router = { baseUrl: base.value.trim().replace(/\/+$/, ''), key: key.value.trim(), model: model.value.trim() };
    // The key lives in this closure only. Clearing the field keeps it out of the page.
    key.value = '';
    key.placeholder = 'Key held for this tab';
    showMode();
  });
  $('router-forget').addEventListener('click', () => {
    router = null;
    key.placeholder = '';
    showMode();
  });
  showMode();
};
