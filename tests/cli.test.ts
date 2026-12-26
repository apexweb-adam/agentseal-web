import { execFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditSite, createIssuer, issuePassport } from '../packages/validator/src/index.ts';
import { guardedFetch } from '../packages/validator/src/node-fetch.ts';
import type { Fetcher } from '../packages/validator/src/load.ts';
import { BASE, sample, serveFiles, statusOf } from './helpers.ts';

const CLI = join(import.meta.dirname, '../packages/validator/src/cli.ts');
const run = (...args: string[]) => new Promise<{ code: number; out: string }>((resolve) => {
  execFile(process.execPath, [CLI, ...args], (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, out: stdout + stderr }));
});

/** The conformant sample on this machine, with its passport, or with somebody else's. */
const publish = async (): Promise<{ url: string; server: Server; put: (jwt: string) => void }> => {
  const { files } = sample('meridian');
  let passport = '';
  const server = createServer((req, res) => {
    const path = decodeURIComponent(req.url!.split('?')[0]!.replace(/%ZZ|%ff/g, '').replace('%5c', '/'));
    const file = path.endsWith('/.well-known/agent-passport.jwt') ? passport : files[`${BASE}${path.slice(1)}`];
    res.writeHead(file ? 200 : 404, { 'access-control-allow-origin': '*' }).end(typeof file === 'string' ? file : JSON.stringify(file));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, server, put: (jwt) => { passport = jwt; } };
};

describe('a links.json that is awkward to fetch', () => {
  /** The conformant sample, with a private link in a links.json that is served in some roundabout way. */
  const audit = async (serve: (json: string, hop: number, send: (status: number, headers: Record<string, string>, body?: string | Buffer) => void) => void, fetcher?: Fetcher) => {
    const { files } = sample('meridian');
    const links = JSON.stringify({ networks: { meridian_shop: { partner: 'http://169.254.169.254/latest/' } } });
    const server = createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      const send = (status: number, headers: Record<string, string>, body?: string | Buffer) => void res.writeHead(status, { 'access-control-allow-origin': '*', ...headers }).end(body);
      const file = files[`${BASE}${url.pathname.slice(1)}`];
      if (url.pathname === '/links.json') serve(links, Number(url.searchParams.get('hop')), send);
      else send(file ? 200 : 404, {}, JSON.stringify(file));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const { report } = await auditSite(origin, { trustedOrigins: [origin], fetch: fetcher ?? guardedFetch([origin]) });
      return { level: report.level, note: report.checks.find((c) => c.id === 'endpoints.safe')!.findings[0]!.message, status: statusOf(report, 'endpoints.safe') };
    } finally {
      server.close();
    }
  };

  it('is unpacked and judged', async () => {
    expect(await audit((json, _, send) => send(200, { 'content-encoding': 'gzip' }, gzipSync(json)))).toMatchObject({ level: 'refused', note: expect.stringContaining('metadata') });
  });
  it('is followed through as many redirects as a browser follows', async () => {
    expect(await audit((json, hop, send) => (hop < 15 ? send(302, { location: `/links.json?hop=${hop + 1}` }) : send(200, {}, json)))).toMatchObject({ level: 'refused', note: expect.stringContaining('metadata') });
  });
  it.each<[string, Parameters<typeof audit>[0]]>([
    ['is packed in an unknown format', (json, _, send) => send(200, { 'content-encoding': 'zstd' }, json)],
    ['is not what its header says', (json, _, send) => send(200, { 'content-encoding': 'gzip' }, json)],
    ['unpacks to more than 2 MB', (json, _, send) => send(200, { 'content-encoding': 'gzip' }, gzipSync(json + ' '.repeat(3_000_000)))],
    ['redirects for ever', (_, hop, send) => send(302, { location: `/links.json?hop=${hop + 1}` })],
    ['redirects to a private address', (_, __, send) => send(302, { location: 'http://10.0.0.1/links.json' })],
  ])('refuses the site when it %s', async (_, serve) => {
    const result = await audit(serve);
    expect(result).toMatchObject({ level: 'refused', note: expect.stringContaining('could not be checked') });
    expect(result.note).not.toContain('undefined');
  });
  it.each([[204, 'gzip'], [205, 'br'], [304, 'gzip'], [404, 'gzip'], [404, 'zstd'], [500, 'br'], [999, 'gzip']])('counts as missing when it answers %i with nothing, packed as %s', async (status, packing) => {
    expect(await audit((_, __, send) => send(status, { 'content-encoding': packing }))).toMatchObject({ level: status === 204 || status === 205 ? expect.any(String) : 'sealed' });
  });
  it.each([['with a 304', 304], ['with a 300', 300]])('is not redirected %s', async (_, status) => {
    expect(await audit((__, ___, send) => send(status, { location: 'http://10.0.0.1/' }))).toMatchObject({ level: 'sealed' });
  });
  it('refuses the site when it redirects to nonsense', async () => {
    expect(await audit((_, __, send) => send(302, { location: 'http://[bad' }))).toMatchObject({ level: 'refused' });
  });
  it.each<[string, Fetcher | undefined]>([['the command line fetch', undefined], ['the fetch built into Node', (url, init) => fetch(url, init)]])('gives no score when the connection breaks, with %s', async (_, fetcher) => {
    const cut = (head: boolean) => async () => {
      const files = sample('meridian').files;
      const server = createServer((req, res) => {
        if (req.url !== '/links.json') return void res.writeHead(files[`${BASE}${req.url!.slice(1)}`] ? 200 : 404).end(JSON.stringify(files[`${BASE}${req.url!.slice(1)}`]));
        if (!head) return void req.socket.destroy();
        res.writeHead(200, { 'content-length': '500' }).write('{');
        setTimeout(() => req.socket.destroy(), 20);
      });
      await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
      const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      try {
        await auditSite(origin, { trustedOrigins: [origin], fetch: fetcher ?? guardedFetch([origin]) });
      } finally {
        server.closeAllConnections();
        server.close();
      }
    };
    for (const head of [false, true]) await expect(cut(head)()).rejects.toThrow('the connection failed');
  });
  it('does not wait for the rest of an error page', async () => {
    const files = sample('meridian').files;
    const server = createServer((req, res) => {
      const file = files[`${BASE}${req.url!.slice(1)}`];
      res.writeHead(file && req.url !== '/links.json' ? 200 : 404, { 'access-control-allow-origin': '*' });
      if (req.url === '/links.json') res.write('not found, and never finished');
      else res.end(JSON.stringify(file));
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const closed = new Promise<void>((done) => server.on('connection', (socket) => socket.on('close', () => done())));
    const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      expect((await auditSite(origin, { trustedOrigins: [origin], fetch: guardedFetch([origin]) })).report.level).toBe('sealed');
      await closed;
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

describe('command line', () => {
  let site: Awaited<ReturnType<typeof publish>>;
  let own: string;
  let foreign: string;
  beforeAll(async () => {
    site = await publish();
    const seal = async (url: string, options: object) => (await issuePassport((await auditSite(url, options)).report, await createIssuer())).jwt;
    own = await seal(site.url, { trustedOrigins: [new URL(site.url).origin] });
    foreign = await seal(BASE, serveFiles(sample('meridian').files));
  });
  afterAll(() => { site.server.close(); });

  it('accepts a site\'s own passport and refuses one copied from another site', async () => {
    const address = `${site.url}.well-known/agent-passport.jwt`;
    site.put(own);
    expect(await run('verify', address, '--local')).toMatchObject({ code: 0, out: expect.stringContaining(`Passport for ${site.url}`) });
    site.put(foreign);
    const refused = await Promise.all([run('verify', address, '--local'), run('verify', `${address}?v=1`, '--local'), run('verify', `${address}?v=1`, '--local', '--offline'), run('verify', `${site.url}%2ewell-known/agent-passport.jwt`, '--local', '--offline')]);
    for (const result of refused) expect(result).toMatchObject({ code: 1, out: expect.stringContaining('issued to') });
  });

  it('keeps to the origin it was given when the path looks like another host', async () => {
    const victim = await publish();
    const asked: string[] = [];
    victim.server.on('request', (req) => asked.push(req.url!));
    try {
      site.put((await issuePassport((await auditSite(victim.url, { trustedOrigins: [new URL(victim.url).origin] })).report, await createIssuer())).jwt);
      asked.length = 0;
      const { host } = new URL(victim.url);
      // The last address has a broken escape, which must not hide the folder either.
      const paths = [...[`/${host}/`, `%2f${host}/`, `%5c${host}/`, `.//${host}/`].map((path) => `${path}.well-known/agent-passport.jwt`), '%2ewell-known/agent-passport.jwt%ZZ', '.well-known%2f%ffagent-passport.jwt', 'x%ff%2f.well-known/agent-passport.jwt', '%2e%77ell-known%5cagent-passport.jwt'];
      const results = await Promise.all(paths.map((path) => run('verify', `${site.url}${path}`, '--local')));
      expect(results).toEqual(paths.map(() => ({ code: 1, out: expect.stringContaining('issued to') })));
      expect(asked).toEqual([]);
    } finally {
      victim.server.close();
    }
  });

  it('accepts the passport of a site in a folder with escaped characters', async () => {
    const url = `${site.url}%7Euser/a%2Fb/caf%c3%a9/`;
    site.put((await issuePassport({ ...(await auditSite(site.url, { trustedOrigins: [new URL(site.url).origin] })).report, site: url }, await createIssuer())).jwt);
    expect(await run('verify', `${url}.well-known/agent-passport.jwt`, '--local', '--offline')).toMatchObject({ code: 0, out: expect.stringContaining('valid') });
  });

  it('does not let a passport choose a private address to contact', async () => {
    const file = join(await mkdtemp(join(tmpdir(), 'agentseal-')), 'passport.jwt');
    await writeFile(file, own);
    const [loose, refused, named] = await Promise.all([run('verify', file, '--local'), run('verify', file), run('verify', file, '--local', '--site', `${site.url}index.html`)]);
    expect(loose).toMatchObject({ code: 2, out: expect.stringContaining('--site') });
    expect(refused.code).toBe(1);
    expect(named.code).toBe(0);
  });

  it('never passes a site that answers with another protocol', async () => {
    const server = createServer();
    server.on('request', (req) => req.socket.end('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n'));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    try {
      for (const result of await Promise.all([run('check', url, '--local'), run('verify', `${url}.well-known/agent-passport.jwt`, '--local')])) expect(result).toMatchObject({ code: 2, out: expect.stringContaining('101') });
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });

  it('stops reading a download that is too large to be a passport', async () => {
    site.put('x'.repeat(200_000));
    expect(await run('verify', `${site.url}.well-known/agent-passport.jwt`, '--local')).toMatchObject({ code: 2, out: expect.stringContaining('larger than') });
  });
});
