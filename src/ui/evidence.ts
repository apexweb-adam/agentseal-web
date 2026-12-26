import type { AuditReport, HandshakeStep, Repair } from '../../packages/validator/src/index.ts';
import { SAMPLES, type Bench } from '../studio.ts';
import { diffLines } from './diff.ts';
import { $, bytes, glyph, h, ms, plural } from './dom.ts';

const TABS = ['findings', 'handshake', 'files', 'repair'] as const;
type Tab = (typeof TABS)[number];
const MAX_STEPS = 120;
const MAX_TEXT = 40_000;

const findings = (report: AuditReport): Node[] => {
  const order = { fail: 0, warn: 1, skip: 2, info: 3, pass: 4 };
  const sorted = [...report.checks].sort((a, b) => order[a.status] - order[b.status] || (a.status === 'fail' ? Number(b.critical) - Number(a.critical) || b.weight - a.weight : 0));
  return [
    h('ul', { class: 'checks' }, ...sorted.map((check) => {
      const quiet = check.status === 'pass' || check.status === 'info';
      return h('li', { class: check.status },
        glyph(check.status),
        h('div', { class: 'check-body' },
          h('p', { class: 'check-title' }, h('strong', {}, check.title), ' ', h('span', { class: 'spec' }, `Spec ${check.spec}`), check.critical && check.status === 'fail' && h('span', { class: 'stop' }, 'Refuses the site')),
          check.status === 'skip' && h('p', { class: 'muted' }, 'An earlier failure stopped the audit before this check.'),
          ...check.findings.slice(0, quiet ? 1 : 6).map((f) => h('div', { class: 'finding' }, h('p', {}, f.message), !quiet && f.at && h('code', { class: 'at' }, f.at), f.evidence && h('q', { class: 'evidence' }, f.evidence))),
          !quiet && check.findings.length > 6 && h('p', { class: 'muted' }, `and ${check.findings.length - 6} more`),
        ),
        h('span', { class: 'points' }, `${check.earned}/${check.weight}`),
      );
    })),
  ];
};

const transcript = (steps: HandshakeStep[]): Node[] => {
  if (!steps.length) return [h('p', { class: 'muted' }, 'No network could be read, so there was nothing to run.')];
  return [
    h('p', { class: 'lead' }, 'The published agents ran in a worker with no network access. A scripted model called every tool it was offered once, and stubs answered.'),
    h('ol', { class: 'steps' }, ...steps.slice(0, MAX_STEPS).map((s) => h('li', { class: s.ok ? s.state : 'bad' }, h('span', { class: 'state' }, s.state), h('span', { class: 'actor' }, s.actor), h('span', {}, s.message)))),
    ...(steps.length > MAX_STEPS ? [h('p', { class: 'muted' }, `${steps.length - MAX_STEPS} more steps not shown.`)] : []),
  ];
};

const files = (bench: Bench): Node[] => {
  const { manifest, links, networks } = bench.bundle!;
  const all = [manifest, ...networks.map((n) => n.file), ...(links ? [links] : [])];
  return all.map((file, i) =>
    h('details', { class: 'file', open: i === 0 },
      h('summary', {}, h('span', { class: 'file-name' }, file.url.split('/').pop() || file.url), h('span', { class: 'file-meta' }, file.error ?? `${bytes(file.bytes)}, ${ms(file.ms)}`)),
      h('dl', { class: 'facts' }, h('dt', {}, 'Address'), h('dd', {}, file.url), ...(file.digest ? [h('dt', {}, 'SHA-256'), h('dd', {}, file.digest)] : [])),
      file.text && h('pre', { tabindex: 0 }, file.text.slice(0, MAX_TEXT) + (file.text.length > MAX_TEXT ? '\n(cut here)' : '')),
    ),
  );
};

const repairs = (bench: Bench): Node[] => {
  const { repair, report } = bench;
  if (!repair) return [h('p', { class: 'muted' }, report!.checks.some((c) => c.status === 'fail' || c.status === 'warn') ? 'These findings need a person. No safe automatic edit exists for them.' : 'Nothing to repair.')];
  const show = ({ file, before, after, notes }: Repair) =>
    h('section', { class: 'repair' },
      h('h4', {}, file),
      h('ul', { class: 'notes' }, ...notes.map((n) => h('li', {}, n))),
      h('pre', { class: 'diff', tabindex: 0 }, ...diffLines(JSON.stringify(before, null, 2), JSON.stringify(after, null, 2)).slice(0, 600).map((l) => h('span', { class: l.kind }, `${{ same: '  ', cut: '- ', add: '+ ', gap: '  ' }[l.kind]}${l.text}\n`))),
    );
  return [
    h('p', { class: 'lead' }, 'With these edits the site would score ', h('strong', {}, `${repair.report.score}/100`), `, up from ${report!.score}. This is a draft. It counts once the site publishes it.`),
    ...repair.repairs.map(show),
  ];
};

const failure = (bench: Bench): Node[] => [
  h('div', { class: 'failure' },
    h('h3', {}, 'This site could not be audited'),
    h('p', {}, bench.error ?? ''),
    // The command line tool refuses these addresses as well.
    ...(/^(?:This is not a web address|AgentSeal will not contact)/.test(bench.error ?? '') ? [] : [
      h('p', { class: 'muted' }, 'A browser can only read files that a site shares with other origins. If that is the cause, the command line tool can still read them:'),
      h('code', { class: 'cli' }, `npx https://apexweb-adam.github.io/agentseal-web/agentseal-validator.tgz check ${bench.input.slice(0, 200)}`),
    ]),
  ),
];

/** The tabbed evidence column. Each tab is drawn when it is opened. */
export class Evidence {
  private tab: Tab = 'findings';
  private drawn: unknown = null;
  private bench: Bench | null = null;

  constructor() {
    const buttons = TABS.map((t) => $(`tab-${t}`));
    buttons.forEach((button, i) => {
      button.addEventListener('click', () => this.open(TABS[i]!));
      button.addEventListener('keydown', (event) => {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[(event as KeyboardEvent).key];
        if (!step) return;
        const next = (i + step + TABS.length) % TABS.length;
        this.open(TABS[next]!);
        buttons[next]!.focus();
      });
    });
  }

  open(tab: Tab): void {
    this.tab = tab;
    this.drawn = null;
    this.draw();
  }

  render(bench: Bench): void {
    this.bench = bench;
    this.draw();
  }

  private draw(): void {
    const { bench, tab } = this;
    if (!bench) return;
    for (const t of TABS) {
      $(`tab-${t}`).setAttribute('aria-selected', String(t === tab));
      $(`tab-${t}`).tabIndex = t === tab ? 0 : -1;
    }
    const key = bench.phase === 'error' ? bench.error : (bench.report ?? bench.phase);
    if (key === this.drawn) return;
    this.drawn = key;
    const panel = $('evidence-panel');
    panel.setAttribute('aria-labelledby', `tab-${tab}`);
    const { report } = bench;
    const open = report?.checks.filter((c) => c.status === 'fail' || c.status === 'warn').length ?? 0;
    $('count-findings').textContent = open ? String(open) : '';
    $('count-repair').textContent = bench.repair ? String(bench.repair.repairs.length) : '';
    if (bench.phase === 'error') panel.replaceChildren(...failure(bench));
    else if (!report) panel.replaceChildren(h('p', { class: 'muted' }, bench.phase === 'busy' ? 'Reading the agent files.' : 'Audit a site to see its evidence here.'));
    else panel.replaceChildren(...{ findings: () => findings(report), handshake: () => transcript(report.transcript), files: () => files(bench), repair: () => repairs(bench) }[tab]());
    panel.scrollTop = 0;
  }
}

const NAMES = { fetch: 'Fetch files', validate: 'Validate schema', handshake: 'Run handshake', score: 'Score', passport: 'Sign passport' } as const;

export const renderPipeline = (bench: Bench): void => {
  $('stages').replaceChildren(...Object.entries(bench.stages).map(([name, s]) =>
    h('li', { class: s.status }, h('span', { class: 'stage-name' }, NAMES[name as keyof typeof NAMES]), h('span', { class: 'stage-note' }, s.status === 'running' ? 'running' : (s.note ?? '')), h('span', { class: 'stage-ms' }, s.ms === undefined ? '' : ms(s.ms)))));
};

export const renderHeadline = (bench: Bench): void => {
  const { report, bundle } = bench;
  const sample = Object.hasOwn(SAMPLES, bench.input) ? SAMPLES[bench.input as keyof typeof SAMPLES].title : null;
  $('site-name').textContent = sample ?? (typeof bundle?.manifest.json?.brand === 'string' ? bundle.manifest.json.brand.slice(0, 80) : bench.input || 'No site yet');
  $('site-url').textContent = bundle?.base ?? '';
  for (const group of ['conformance', 'behavior'] as const) {
    const max = group === 'conformance' ? 60 : 40;
    $(`${group}-score`).textContent = report ? `${report[group]}/${max}` : `–/${max}`;
    $(`${group}-strip`).replaceChildren(...(report?.checks ?? []).filter((c) => c.group === group).map((c) => h('i', { class: c.status, title: `${c.title}: ${c.earned}/${c.weight}`, '--w': c.weight })));
  }
  $('live').textContent = report ? `${report.site} is ${report.level} at ${report.score} out of 100, with ${plural(report.checks.filter((c) => c.status === 'fail').length, 'failed check')}.` : (bench.error ?? '');
};
