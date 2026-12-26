import { checkUrl, type GuardOptions } from './guard.ts';
import { LIMITS, parseUntrusted, sha256 } from './json.ts';
import { isObject, list, text, type JsonObject, type LoadedFile, type NetworkEntry, type SiteBundle } from './types.ts';

export type Fetcher = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

export interface LoadOptions extends GuardOptions {
  fetch?: Fetcher;
  timeoutMs?: number;
}

/** The official checker stops at the same number. */
export const MAX_NETWORKS = 20;
const SITE_BYTES = 2 * LIMITS.bytes;

export class SiteError extends Error {
  override name = 'SiteError';
}

/** Outside a browser we name an origin of our own, because many servers send the CORS header only when asked by one. */
export const CALLER = 'https://caller.example';
const inBrowser = typeof location !== 'undefined';

/** A browser fetch that sends no cookies, no referrer and no custom header, so it needs no preflight. */
const publicFetch: Fetcher = (url, { signal }) => fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', ...(inBrowser ? {} : { headers: { origin: CALLER } }) });

export const readBounded = async (response: Response, limit: number = LIMITS.bytes): Promise<Uint8Array<ArrayBuffer>> => {
  const tooLarge = `larger than ${limit / 1e6} MB`;
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error(tooLarge);
  }
  if (!response.body) return new Uint8Array(await response.arrayBuffer());
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read().catch((error?: Error) => {
      // Node reports a file that does not unpack without saying so.
      throw error?.message ? error : new Error('its contents could not be read');
    });
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error(tooLarge);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
};

const corsOf = (response: Response, url: string): LoadedFile['cors'] => {
  const header = response.headers.get('access-control-allow-origin');
  if (header === '*') return 'open';
  if (!inBrowser) return header === CALLER ? 'reader' : 'closed';
  // A browser hides this header on a cross-origin answer, but only hands the answer over when it was allowed.
  return new URL(url).origin === location.origin ? 'unseen' : 'reader';
};

/** Errors that say nothing about the file, only that it did not arrive this time. */
const LOST = { late: 'timed out', broken: 'the connection failed' };

interface Download {
  file: LoadedFile;
  bytes: Uint8Array<ArrayBuffer> | null;
}

const download = async (role: LoadedFile['role'], address: string, options: LoadOptions): Promise<Download> => {
  const started = performance.now();
  const file: LoadedFile = { role, url: address, status: 0, bytes: 0, text: '', json: null, digest: '', ms: 0, cors: 'unknown' };
  const done = (bytes: Download['bytes'], error?: string, unjudged = false): Download => ({ bytes, file: { ...file, ms: performance.now() - started, ...(error ? { error } : {}), ...(unjudged ? { unjudged } : {}) } });
  const verdict = checkUrl(address, options);
  if (!verdict.ok) return done(null, `not requested: ${verdict.reason}`);
  try {
    const response = await (options.fetch ?? publicFetch)(verdict.url.href, { signal: AbortSignal.timeout(options.timeoutMs ?? 10_000) });
    file.status = response.status;
    file.url = response.url || verdict.url.href;
    // A redirect is a new destination, so it passes the same guard (spec §5).
    const landed = checkUrl(file.url, options);
    if (!landed.ok) return done(null, `redirected to a refused address: ${landed.reason}`, true);
    if (!response.ok) return done(null, `answered ${response.status}`);
    file.cors = corsOf(response, file.url);
    const bytes = await readBounded(response);
    file.bytes = bytes.byteLength;
    return done(bytes);
  } catch (error) {
    const e = (error ?? {}) as Partial<NodeJS.ErrnoException>;
    // Node's fetch wraps the reason. A browser gives none.
    const cause = e.cause as Partial<NodeJS.ErrnoException> | undefined;
    // Node's own requests report a passed deadline as an abort.
    if (/^(?:Timeout|Abort)Error$/.test(e.name ?? '')) return done(null, LOST.late, true);
    if (/^(?:ECONN|ENOTFOUND|EAI_|EPIPE|ETIMEDOUT|EHOST|ENET|UND_ERR_(?:SOCKET|\w*TIMEOUT))/.test(e.code ?? cause?.code ?? '')) return done(null, LOST.broken, true);
    // A browser reports a missing file, a dead host and a file it may not share all in this one way.
    const unreachable = error instanceof TypeError && !file.status && !cause;
    return done(null, unreachable ? 'no readable answer: the host is unreachable or does not allow cross-origin reads' : (cause?.message || e.message || 'unknown error'), !unreachable);
  }
};

const parse = async ({ file, bytes }: Download): Promise<LoadedFile> => {
  if (!bytes) return file;
  const read = { ...file, digest: await sha256(bytes), text: new TextDecoder().decode(bytes) };
  const parsed = parseUntrusted(read.text);
  // The reference runtime reads network files with a parser of its own, which turns these two escapes into the letters b and f.
  if (parsed.ok && file.role === 'network' && /(?<!\\)(?:\\\\)*\\[bf]/.test(read.text)) return { ...read, error: 'uses the escape \\b or \\f, which callers read as a letter', unjudged: true };
  return parsed.ok ? { ...read, json: parsed.value } : { ...read, error: parsed.reason, ...(parsed.limit ? { unjudged: true } : {}) };
};

export const loadFile = async (role: LoadedFile['role'], address: string, options: LoadOptions): Promise<LoadedFile> => parse(await download(role, address, options));

const FILE = /\.(?:html?|json|jwt|php|aspx?|jsp)$/i;

/** The folder an address names: `/shop`, `/shop/` and `/shop/index.html` are the same site. */
export const siteFolder = (address: string, base?: string): string => {
  const url = new URL(address, base);
  const cut = url.pathname.lastIndexOf('/') + 1;
  const last = url.pathname.slice(cut);
  url.pathname = !last || FILE.test(last) ? url.pathname.slice(0, cut) : `${url.pathname}/`;
  url.search = url.hash = '';
  return url.href;
};

/** Folders that may hold the manifest for a typed address, and the network it names, if any (spec §3.2). */
const candidates = (url: URL): { base: string; network: string | null }[] => {
  const path = url.pathname;
  const folder = `${url.origin}${path.slice(0, path.lastIndexOf('/') + 1)}`;
  const last = path.slice(path.lastIndexOf('/') + 1);
  if (!last || FILE.test(last)) return [{ base: folder, network: null }];
  return [
    { base: folder, network: decodeURIComponent(last) },
    { base: `${folder}${last}/`, network: null },
  ];
};

export const normalizeInput = (raw: string): string => {
  const value = raw.trim();
  // "example.com:8443" is a host with its port, not a scheme.
  return /^[a-z][a-z0-9+.-]*:(?!\d{1,5}(?:[/?#]|$))/i.test(value) ? value : `https://${value}`;
};

/** Fetch a site's manifest, link map and every network file it lists. */
export const loadSite = async (input: string, options: LoadOptions = {}): Promise<SiteBundle> => {
  if (!input.trim() || /\s/.test(input.trim())) throw new SiteError('This is not a web address. Enter one such as https://shop.example/.');
  const verdict = checkUrl(normalizeInput(input), options);
  if (!verdict.ok) throw new SiteError(`AgentSeal will not contact this address: ${verdict.reason}.`);
  const tried: string[] = [];
  for (const { base, network } of candidates(verdict.url)) {
    const manifest = await loadFile('manifest', `${base}agent-manifest.json`, options);
    const entries = list(manifest.json?.networks).filter(isObject);
    if (!manifest.json) {
      tried.push(`${base}agent-manifest.json ${manifest.error}`);
      continue;
    }
    if (network !== null && !entries.some((e) => e.name === network)) {
      tried.push(`${base}agent-manifest.json lists no network named "${network}"`);
      continue;
    }
    // Files live beside the manifest that answered, which a redirect may have moved.
    const home = manifest.url.slice(0, manifest.url.lastIndexOf('/') + 1);
    // Even when the address names one network, the whole site is judged, because a passport stands for the site.
    const usable = entries.filter((e) => text(e.hocon)).slice(0, MAX_NETWORKS);
    // A manifest can list one file twenty times, so each address is fetched and read once.
    const addresses = usable.map((entry) => resolveFile(text(entry.hocon), home));
    const [links, ...downloads] = await Promise.all([
      loadFile('links', `${home}links.json`, options),
      ...[...new Set(addresses)].map(async (address) => ({ address, ...(await download('network', address, options)) })),
    ]);
    // A caller may get through where we did not, so this is neither a missing file nor a fault of the site.
    if (Object.values(LOST).includes(links.error ?? '')) throw new SiteError(`${home}links.json did not arrive (${links.error}), so there is no score. Try again.`);
    // Reading costs time, so the whole site shares an allowance, and what exceeds it is never parsed.
    let total = manifest.bytes + links.bytes;
    const files = new Map<string, LoadedFile>();
    for (const { address, file, bytes } of downloads) {
      total += file.bytes;
      files.set(address, total > SITE_BYTES && bytes ? { ...file, error: `was skipped: the site's agent files add up to more than ${SITE_BYTES / 1e6} MB`, unjudged: true } : await parse({ file, bytes }));
    }
    const networks: NetworkEntry[] = usable.map((entry, i) => ({ name: text(entry.name), frontMan: text(entry.front_man), file: files.get(addresses[i]!)!, entry }));
    return { base: home, manifest, links: links.status === 404 ? null : links, networks };
  }
  throw new SiteError(`No agent-manifest.json found. Tried: ${tried.join('; ')}.`);
};

const resolveFile = (value: string, base: string): string => {
  try {
    // Like the reference runtime, a path is relative to the site folder even when it starts with "/".
    return /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : new URL(base + value.replace(/^\/+/, '')).href;
  } catch {
    return value;
  }
};

export const asObject = (value: unknown): JsonObject => (isObject(value) ? value : {});
