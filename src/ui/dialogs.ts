import type { Visitor } from '../runtime/agent-runtime.ts';
import { h } from './dom.ts';

const ask = (title: string, lines: [string, string][], yes: string): Promise<boolean> =>
  new Promise((resolve) => {
    const dialog = h(
      'dialog',
      { class: 'ask', 'aria-label': title },
      h('form', { method: 'dialog' },
        h('h2', {}, title),
        h('dl', {}, ...lines.flatMap(([term, detail]) => [h('dt', {}, term), h('dd', {}, detail)])),
        h('div', { class: 'actions' }, h('button', { value: 'no', class: 'quiet' }, 'Cancel'), h('button', { value: 'yes', class: 'primary' }, yes)),
      ),
    );
    dialog.addEventListener('close', () => {
      resolve(dialog.returnValue === 'yes');
      dialog.remove();
    });
    document.body.append(dialog);
    dialog.showModal();
  });

/** Nothing leaves the page and nothing is written until the visitor says so here. */
export const visitor: Visitor = {
  consent: ({ origin, purpose, detail }) => ask(`Contact ${new URL(origin).host}?`, [['Why', purpose], ['Sends', detail.slice(0, 600)]], 'Allow this once'),
  confirm: ({ action, description, args }) => ask('Let the agents do this?', [['Action', action], ['Effect', description], ['With', JSON.stringify(args) === '{}' ? 'No inputs' : JSON.stringify(args, null, 1).slice(0, 600)]], 'Go ahead'),
};
