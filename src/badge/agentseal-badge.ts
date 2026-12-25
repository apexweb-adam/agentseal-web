/**
 * <agentseal-badge>: shows a site's Agent Passport and verifies it in the visitor's browser.
 *
 * Attributes: `site` is the folder that holds agent-manifest.json. Without it the badge looks for a passport
 * in this page's folder and then in each folder above. `passport` is the passport or its address, by default
 * `<site>/.well-known/agent-passport.jwt`.
 */
import { b64url, readBounded, sha256, text, verifyPassport, type JsonObject, type Verification } from '../../packages/validator/src/index.ts';
import { h, svg } from '../ui/dom.ts';
import { rosettePaths } from '../ui/rosette.ts';

const STUDIO = 'https://apexweb-adam.github.io/agentseal-web/';
const CSS = `
:host { display: inline-block; font: 500 13px/1.25 "Instrument Sans Variable", "Instrument Sans", ui-sans-serif, system-ui, sans-serif; vertical-align: middle; }
:host([hidden]) { display: none; }
a { --tone: #0b6b57; display: inline-grid; grid-template-columns: 34px auto; align-items: center; gap: 9px; padding: 6px 14px 6px 7px; border: 1px solid #c9d2dc; border-radius: 6px; background: #fff; color: #101b2d; text-decoration: none; }
a:hover { border-color: var(--tone); }
a:focus-visible { outline: 2px solid var(--tone); outline-offset: 2px; }
a[data-state=stale], a[data-state=expired], a[data-state=none] { --tone: #8a5a00; }
a[data-state=invalid] { --tone: #b3261e; }
a[data-state=checking] { --tone: #5b6878; }
svg { width: 34px; height: 34px; fill: none; stroke: var(--tone); stroke-width: 2; }
b, span { display: block; }
b { font-weight: 600; }
span { color: var(--tone); font-size: 12px; font-variant-numeric: tabular-nums; }`;

const LEVELS: Record<string, string> = { sealed: 'Sealed', provisional: 'Provisional' };

/** The folder an address names: `/shop` and `/shop/index.html` both have their files beside a trailing slash. */
const folder = (address: string): URL => {
  const url = new URL(address, document.baseURI);
  const last = url.pathname.split('/').pop()!;
  url.pathname = last && !last.includes('.') ? `${url.pathname}/` : url.pathname.slice(0, url.pathname.length - last.length);
  url.search = url.hash = '';
  return url;
};

const above = (start: URL): URL[] => {
  const out = [start];
  while (out.at(-1)!.pathname !== '/') out.push(new URL('..', out.at(-1)));
  return out;
};

type State = Verification['verdict'] | 'checking' | 'none';

export class AgentSealBadge extends HTMLElement {
  static readonly observedAttributes = ['site', 'passport'];
  private readonly root = this.attachShadow({ mode: 'open' });
  private turn = 0;

  connectedCallback(): void {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    this.root.adoptedStyleSheets = [sheet];
    void this.check();
  }

  attributeChangedCallback(): void {
    if (this.isConnected) void this.check();
  }

  private show(state: State, line: string, site: string, seed?: Uint8Array): void {
    const mark = seed ? rosettePaths(seed, 2).map((d) => svg('path', { d })) : [svg('circle', { cx: 100, cy: 100, r: 80, 'stroke-width': 6 })];
    const tick = state === 'valid' ? 'M72 102l20 19 38-42' : state === 'invalid' ? 'M78 78l44 44M122 78l-44 44' : 'M76 100h48';
    this.root.replaceChildren(
      h('a', { href: `${STUDIO}?site=${encodeURIComponent(site)}`, target: '_blank', rel: 'noopener', 'data-state': state }, svg('svg', { viewBox: '0 0 200 200', 'aria-hidden': 'true' }, ...mark, svg('path', { d: tick, 'stroke-width': 13 })), h('div', {}, h('b', {}, 'AgentSeal'), h('span', {}, line))),
    );
    this.dataset.state = state;
    this.dispatchEvent(new CustomEvent('agentseal', { bubbles: true, detail: { state, site } }));
  }

  private async check(): Promise<void> {
    const turn = ++this.turn;
    const named = this.getAttribute('site');
    const given = this.getAttribute('passport');
    const start = named ? folder(named) : new URL('./', document.baseURI);
    let site = start.href;
    this.show('checking', 'Checking the passport', site);
    try {
      let jwt = given ?? '';
      if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(jwt)) {
        jwt = '';
        for (const place of named || given ? [start] : above(start)) {
          const response = await fetch(new URL(given || '.well-known/agent-passport.jwt', place), { credentials: 'omit' });
          if (!response.ok) continue;
          [site, jwt] = [place.href, new TextDecoder().decode(await readBounded(response, 100_000)).trim()];
          break;
        }
        if (!jwt) throw new Error('No passport published');
      }
      const { verdict, claims } = await verifyPassport(jwt, { site, trustedOrigins: [location.origin] });
      const subject = (claims?.credentialSubject ?? {}) as JsonObject;
      const seed = b64url.decode((await sha256(new TextEncoder().encode(jwt))).slice('sha256-'.length));
      const line = { valid: `${LEVELS[text(subject.level)]}, ${String(subject.score)}/100`, stale: 'Site changed since the audit', expired: 'Passport expired', invalid: 'Passport not valid' }[verdict];
      if (turn === this.turn) this.show(verdict, line, site, seed);
    } catch {
      if (turn === this.turn) this.show('none', 'No passport published', site);
    }
  }
}

if (!customElements.get('agentseal-badge')) customElements.define('agentseal-badge', AgentSealBadge);
