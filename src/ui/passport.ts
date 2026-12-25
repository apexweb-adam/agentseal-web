import { b64url, decodePassport, sha256, text, type JsonObject } from '../../packages/validator/src/index.ts';
import type { Bench, Studio } from '../studio.ts';
import { $, copy, glyph, h, ms, svg } from './dom.ts';
import { rosettePaths } from './rosette.ts';

const mrzText = (value: string): string => value.toUpperCase().replace(/[^A-Z0-9]+/g, '<').replace(/^<|<$/g, '');
const pad = (value: string): string => value.slice(0, 36).padEnd(36, '<');

const VERDICTS = {
  valid: 'Valid. The signature holds and the live files earn this score.',
  stale: 'Stale. It was signed properly, but the site has changed since.',
  expired: 'Expired. Audit the site again for a new one.',
  invalid: 'Invalid. Do not trust it.',
} as const;

export class PassportView {
  private jwt: string | null = null;
  private draw = 0;

  constructor(studio: Studio) {
    const act = (id: string, work: () => Promise<unknown>) => $<HTMLButtonElement>(id).addEventListener('click', async (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      button.disabled = true;
      try {
        await work();
      } catch (error) {
        // The visitor has moved on to another site, whose verdict must stay on screen.
        if ((error as Error).name === 'AbortError') return;
        $('verdict').replaceChildren(h('p', { class: 'verdict invalid' }, (error as Error).message));
      } finally {
        button.disabled = false;
      }
    });
    act('verify', () => studio.verify());
    act('edit', () => studio.edit());
    act('forge', () => studio.forge());
    act('restore', () => studio.restore());
    $('copy-jwt').addEventListener('click', (event) => copy(event.currentTarget as HTMLButtonElement, studio.bench.passport!.jwt));
    $('download-jwt').addEventListener('click', () => {
      const url = URL.createObjectURL(new Blob([studio.bench.passport!.jwt], { type: 'application/vc+jwt' }));
      h('a', { href: url, download: 'agent-passport.jwt' }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  render(bench: Bench): void {
    const { passport, report, verification } = bench;
    const card = $('passport-card');
    const verdict = verification?.verdict;
    card.dataset.state = passport ? (verdict === 'invalid' ? 'void' : (verdict ?? 'issued')) : report?.level === 'refused' ? 'refused' : 'blank';
    $('passport-actions').hidden = !passport;
    $('restore').hidden = !passport?.altered;
    $('edit').hidden = $('forge').hidden = Boolean(passport?.altered);
    if (!passport) this.blank(bench);
    else if (passport.jwt !== this.jwt) void this.print(passport.jwt);
    this.jwt = passport?.jwt ?? null;
    this.steps(bench);
  }

  private steps({ verification, passport, report, error }: Bench): void {
    const box = $('verdict');
    if (!passport) {
      box.replaceChildren(h('p', { class: 'muted' }, report?.level === 'refused' ? 'AgentSeal signs nothing for a refused site. Open Repair to see what would change that.' : report && error ? error : 'A passport appears here when the audit passes.'));
      return;
    }
    if (!verification) {
      box.replaceChildren(h('p', { class: 'muted' }, 'Verifying: checking the signature, then working the score out again.'));
      return;
    }
    const claimed = decodePassport(passport.jwt).claims.credentialSubject as JsonObject;
    const preface = { edited: 'One claim was edited after signing.', forged: `A forger gave ${new URL(text(claimed.id)).pathname.split('/').filter(Boolean).at(-1) ?? 'this site'} a perfect score and signed it with a key of their own.` };
    box.replaceChildren(
      passport.altered ? h('p', { class: 'preface' }, preface[passport.altered]) : '',
      h('p', { class: `verdict ${verification.verdict}` }, VERDICTS[verification.verdict]),
      h('ol', { class: 'proof' }, ...verification.steps.map((s) => h('li', { class: s.ok ? 'pass' : 'fail' }, glyph(s.ok ? 'pass' : 'fail'), h('span', {}, h('strong', {}, s.label), ' ', s.detail)))),
      h('p', { class: 'muted timing' }, `Signed in ${ms(passport.signMs)}. Verified in ${ms(verification.ms)}.`),
    );
  }

  private blank({ report }: Bench): void {
    this.draw++;
    const refused = report?.level === 'refused';
    $('rosette').replaceChildren(svg('circle', { cx: 100, cy: 100, r: 91 }), svg('circle', { cx: 100, cy: 100, r: 50 }));
    $('seal-score').textContent = report ? String(report.score) : '';
    $('seal-level').textContent = report?.level ?? '';
    $('passport-fields').replaceChildren(h('dt', {}, 'Status'), h('dd', {}, refused ? 'Refused. No passport issued.' : 'Waiting for an audit'));
    $('mrz').textContent = `${pad('P<AGENTSEAL')}\n${pad(refused ? 'REFUSED' : '')}`;
  }

  private async print(jwt: string): Promise<void> {
    const turn = ++this.draw;
    const { claims } = decodePassport(jwt);
    const subject = claims.credentialSubject as JsonObject;
    const seed = b64url.decode((await sha256(new TextEncoder().encode(jwt))).slice('sha256-'.length));
    if (turn !== this.draw) return;
    $('rosette').replaceChildren(...rosettePaths(seed).map((d, i) => svg('path', { d, pathLength: 1, class: i < 12 ? 'inner' : 'outer', '--i': i })));
    $('seal-score').textContent = String(subject.score);
    $('seal-level').textContent = text(subject.level);
    const url = new URL(text(subject.id));
    $('passport-fields').replaceChildren(
      h('dt', {}, 'Site'), h('dd', {}, url.host + url.pathname.replace(/\/$/, '')),
      h('dt', {}, 'Issuer key'), h('dd', {}, `…${text(claims.issuer).slice(-10)}`),
      h('dt', {}, 'Valid until'), h('dd', {}, text(claims.validUntil).slice(0, 10)),
    );
    const day = text(claims.validUntil).slice(2, 10).replaceAll('-', '');
    $('mrz').textContent = `${pad(`P<AGENTSEAL<<${mrzText([...url.pathname.split('/').reverse(), url.host].join(' '))}`)}\n${pad(`${mrzText(text(claims.id).slice(9, 22))}<${day}<${subject.score}`)}`;
  }
}
