import '@fontsource-variable/instrument-sans';
import '@fontsource/commit-mono/400.css';
import { createIssuer, evaluate, issuePassport, loadSite, verifySignature } from '../packages/validator/src/index.ts';
import './badge/agentseal-badge.ts';
import measured from '../bench/results.json' with { type: 'json' };
import { BASE, SAMPLES, Studio, TRUSTED, type SampleId } from './studio.ts';
import { startDesk } from './ui/desk.ts';
import { $, copy, h, ms } from './ui/dom.ts';
import { Evidence, renderHeadline, renderPipeline } from './ui/evidence.ts';
import { PassportView } from './ui/passport.ts';

const LIVE = 'https://apexweb-adam.github.io/agentseal-web/';
const studio = new Studio();
const evidence = new Evidence();
const passport = new PassportView(studio);
const input = $<HTMLInputElement>('site-input');

studio.subscribe((bench) => {
  renderPipeline(bench);
  renderHeadline(bench);
  evidence.render(bench);
  passport.render(bench);
  $('studio').setAttribute('aria-busy', String(bench.phase === 'busy'));
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-sample]')) button.setAttribute('aria-pressed', String(button.dataset.sample === bench.input));
});

/** Errors are already on the bench by the time they get here, so there is nothing left to report. */
const audit = (site: string): Promise<void> => studio.run(site).catch(() => {});

$('audit-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (input.value.trim()) void audit(input.value.trim());
  else input.focus();
});
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-sample]')) {
  button.addEventListener('click', () => {
    const id = button.dataset.sample as SampleId;
    input.value = `${BASE}samples/${id}/`;
    void audit(id);
  });
}

startDesk(studio);

// Our passport names the published address, so a copy running anywhere else has none of its own.
if (BASE === LIVE) $('own-badge').setAttribute('site', BASE);
else $('own-badge').parentElement!.replaceChildren(h('span', { class: 'muted' }, 'The live badge shows here on the published site. Its passport is not valid for a copy.'));
$('badge-snippet').textContent = `<script type="module" src="${LIVE}badge.js"></script>\n<agentseal-badge></agentseal-badge>`;
$('cli-snippet').textContent = `npx ${LIVE}agentseal-validator.tgz \\\n  check https://your-site.example/ --min 90`;
$('lib-snippet').textContent = `import { auditSite } from 'agentseal-validator';\n\nconst { report } = await auditSite('https://your-site.example/');\nconsole.log(report.level, report.score);`;
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) button.addEventListener('click', () => void copy(button, $(button.dataset.copy!).textContent ?? ''));

const row = (label: string, value: string, note: string) => h('tr', {}, h('th', { scope: 'row' }, label), h('td', { class: 'data' }, value), h('td', {}, note));
const { directory, faults, latency } = measured;
$('measured').replaceChildren(
  row('Sites in the official directory', `${directory.agree}/${directory.total}`, 'Same verdict as the official file check, on the same saved bytes. Nearly all of these sites pass, and mismatches found along the way were used to fix our rules.'),
  row('Seeded faults', `${faults.agree}/${faults.total}`, 'Official example sites, broken on purpose in 15 ways, plus unbroken controls.'),
  row('Validate and scan', `${latency.validate.p50} ms`, `Median. The 95th percentile is ${latency.validate.p95} ms.`),
  row('Handshake', `${latency.handshake.p50} ms`, `Median. The 95th percentile is ${latency.handshake.p95} ms.`),
  row('Sign and check a signature', `${latency.sign.p50} + ${latency.verify.p50} ms`, 'Median, P-256 through WebCrypto.'),
);

$<HTMLButtonElement>('bench').addEventListener('click', async (event) => {
  const button = event.currentTarget as HTMLButtonElement;
  button.disabled = true;
  $('bench-out').textContent = 'Running 100 rounds on the Meridian sample.';
  try {
    const bundle = await loadSite(`${BASE}samples/meridian/`, { trustedOrigins: TRUSTED });
    const issuer = await createIssuer();
    const runs: Record<'validate' | 'handshake' | 'sign' | 'verify', number[]> = { validate: [], handshake: [], sign: [], verify: [] };
    for (let i = 0; i < 100; i++) {
      const report = await evaluate(bundle, { trustedOrigins: TRUSTED });
      const signing = performance.now();
      const { jwt } = await issuePassport(report, issuer);
      const checking = performance.now();
      await verifySignature(jwt);
      runs.verify.push(performance.now() - checking);
      runs.sign.push(checking - signing);
      runs.validate.push(report.timings.validateMs);
      runs.handshake.push(report.timings.handshakeMs);
    }
    const median = (list: number[]) => ms(list.sort((a, b) => a - b)[list.length >> 1]!);
    $('bench-out').textContent = `Medians here: validate ${median(runs.validate)}, handshake ${median(runs.handshake)}, sign ${median(runs.sign)}, check signature ${median(runs.verify)}.`;
  } catch (error) {
    $('bench-out').textContent = (error as Error).message;
  } finally {
    button.disabled = false;
  }
});

const asked = new URLSearchParams(location.search).get('site')?.slice(0, 2048);
if (asked) input.value = asked;
void audit(asked && !Object.hasOwn(SAMPLES, asked) ? asked : (asked ?? 'meridian'));
