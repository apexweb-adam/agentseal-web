#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { auditSite, createIssuer, importIssuer, issuePassport, verifyPassport, verifySignature, visible, type AuditReport } from './index.ts';
import { normalizeInput, readBounded, siteFolder } from './load.ts';
import { guardedFetch } from './node-fetch.ts';

const USAGE = `agentseal <command>

  check <url> [--json] [--min <score>]     Audit an agentic website. Exits 1 when it is refused or under --min.
  seal <url> --key <file> [--out <file>]   Audit, then sign a passport.
  verify <file|url> [--site <url>] [--offline]
                                           Check a passport and recompute its score from the live site.
                                           It must be for --site, or, when downloaded from a .well-known
                                           folder, for the site that folder belongs to.
  keygen <file>                            Make an ES256 signing key, readable only by you.

  --local   Allow http and private addresses for the site you name. Use it on your own machine.
`;

const paint = (code: number, value: string) => (process.stdout.isTTY && !process.env.NO_COLOR ? `\x1b[${code}m${value}\x1b[0m` : value);
const MARK = { pass: paint(32, 'pass'), info: paint(36, 'info'), warn: paint(33, 'warn'), fail: paint(31, 'FAIL'), skip: paint(90, 'skip') };

const print = (report: AuditReport): void => {
  console.log(`\n${visible(report.site)}\n${report.score}/100 ${report.level}  (conformance ${report.conformance}/60, behavior ${report.behavior}/40)\n`);
  for (const check of report.checks) {
    console.log(`${MARK[check.status]}  ${check.id.padEnd(21)} ${String(check.earned).padStart(4)}/${check.weight}  ${check.spec}  ${check.title}`);
    for (const f of check.findings) if (f.status !== 'pass') console.log(`      ${f.at ? `${visible(f.at)}: ` : ''}${visible(f.message)}${f.evidence ? `\n        "${visible(f.evidence)}"` : ''}`);
  }
  const { fetchMs, validateMs, handshakeMs } = report.timings;
  console.log(`\nfetch ${fetchMs.toFixed(0)} ms, validate ${validateMs.toFixed(1)} ms, handshake ${handshakeMs.toFixed(1)} ms`);
};

const download = async (url: string, fetch: ReturnType<typeof guardedFetch>): Promise<string> => {
  const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return new TextDecoder().decode(await readBounded(response, 100_000));
};

/** The path up to a .well-known folder, in whichever way its letters and slashes are escaped: a server sees the same folder. */
const escapable = (word: string): string => [...word].map((c) => `(?:[${c}]|%${c.charCodeAt(0).toString(16)}|%${c.toUpperCase().charCodeAt(0).toString(16)})`).join('');
const PUBLISHED = new RegExp(`^(.*(?:/|%2f|%5c))${escapable('.well-known')}(?:/|%2f|%5c)`, 'i');

/** Another folder on the origin of an address. Setting the path keeps the origin even when the path starts with "//". */
const folderOn = (address: string, path: string): string => {
  const url = new URL(address);
  url.pathname = path;
  url.search = url.hash = '';
  return url.href;
};

const main = async (): Promise<number> => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { json: { type: 'boolean' }, local: { type: 'boolean' }, offline: { type: 'boolean' }, min: { type: 'string' }, key: { type: 'string' }, out: { type: 'string' }, site: { type: 'string' }, help: { type: 'boolean', short: 'h' } },
  });
  const [command, target] = positionals;
  if (values.help || !command || !target) {
    console.log(USAGE);
    return values.help ? 0 : 2;
  }
  const optionsFor = (site: string) => {
    const trustedOrigins = values.local ? [new URL(normalizeInput(site)).origin] : [];
    return { trustedOrigins, fetch: guardedFetch(trustedOrigins) };
  };
  switch (command) {
    case 'check': {
      const min = values.min === undefined ? 0 : Number(values.min);
      if (Number.isNaN(min)) throw new Error('--min needs a number');
      const { report } = await auditSite(target, optionsFor(target));
      if (values.json) console.log(JSON.stringify(report, null, 2));
      else print(report);
      return report.level === 'refused' || report.score < min ? 1 : 0;
    }
    case 'seal': {
      if (!values.key) throw new Error('seal needs --key <file>. Make one with: agentseal keygen <file>');
      const { report } = await auditSite(target, optionsFor(target));
      if (report.level === 'refused') {
        print(report);
        return 1;
      }
      const { jwt } = await issuePassport(report, await importIssuer(JSON.parse(await readFile(values.key, 'utf8')) as JsonWebKey));
      if (values.out) await writeFile(values.out, `${jwt}\n`);
      else console.log(jwt);
      return 0;
    }
    case 'verify': {
      const remote = /^https?:/i.test(target);
      // Whatever follows the path, a passport in a site's .well-known folder is that site's claim about itself.
      const published = remote && PUBLISHED.exec(new URL(target).pathname)?.[1];
      const site = values.site ? siteFolder(normalizeInput(values.site)) : published ? folderOn(target, published) : undefined;
      const jwt = remote ? await download(target, optionsFor(target).fetch) : await readFile(target, 'utf8');
      const signed = await verifySignature(jwt);
      if (values.local && !site && !values.offline) throw new Error('verify --local needs --site <url>, so a passport cannot pick a private address for you');
      // Private addresses open up only for the site you named, never for one the passport names.
      const guard = site ? optionsFor(site) : { trustedOrigins: [], fetch: guardedFetch() };
      const result = values.offline || signed.verdict !== 'valid' ? signed : await verifyPassport(jwt, { ...guard, ...(site ? { site } : {}) });
      const subject = signed.claims?.credentialSubject as { id?: unknown } | undefined;
      if (typeof subject?.id === 'string') console.log(`Passport for ${visible(subject.id)}\n`);
      if (values.offline && result.verdict === 'valid' && site && subject?.id !== site) {
        result.verdict = 'invalid';
        result.steps.push({ id: 'files', label: 'Site', ok: false, detail: `This passport was not issued to ${site}.` });
      }
      for (const step of result.steps) console.log(`${step.ok ? MARK.pass : MARK.fail}  ${step.label.padEnd(10)} ${visible(step.detail)}`);
      console.log(`\n${result.verdict}${values.offline ? ' (signature and dates only; the score was not recomputed)' : ''}`);
      return result.verdict === 'valid' ? 0 : 1;
    }
    case 'keygen': {
      const issuer = await createIssuer(true);
      const jwk = await crypto.subtle.exportKey('jwk', issuer.privateKey);
      await writeFile(target, JSON.stringify(jwk), { mode: 0o600, flag: 'wx' });
      console.log(issuer.did);
      return 0;
    }
    default:
      console.log(USAGE);
      return 2;
  }
};

// Until a command has finished, this run has proved nothing, so it must not look like a pass.
process.exitCode = 2;
main().then(
  (code) => { process.exitCode = code; },
  (error: Error) => {
    console.error(`agentseal: ${visible(error.message)}`);
    process.exitCode = 2;
  },
);
