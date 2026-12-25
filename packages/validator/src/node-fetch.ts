import { lookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { pipeline, Readable, type Transform } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import { addressProblem, checkUrl } from './guard.ts';
import { CALLER, type Fetcher } from './load.ts';

// The number a browser follows. With fewer, a file could hide behind redirects that every caller follows.
const MAX_REDIRECTS = 20;

/** Every caller unpacks these unasked, so we do too. The reader's size limit applies to what comes out. */
const UNPACK: Record<string, () => Transform> = { gzip: createGunzip, 'x-gzip': createGunzip, deflate: createInflate, br: createBrotliDecompress };

/**
 * A fetch for servers and CI. It checks every redirect, and it checks the address a name resolves to at
 * the moment it connects, so a name cannot pass the check and then point somewhere private.
 */
export const guardedFetch = (trustedOrigins: readonly string[] = []): Fetcher => async (address, { signal }) => {
  let current = address;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const verdict = checkUrl(current, { trustedOrigins });
    if (!verdict.ok) throw new Error(`redirected to a refused address: ${verdict.reason}`);
    const { url } = verdict;
    const trusted = trustedOrigins.includes(url.origin);
    const response = await new Promise<Response>((resolve, reject) => {
      const send = url.protocol === 'http:' ? httpRequest : httpsRequest;
      const req = send(url, {
        signal,
        headers: { accept: 'application/json', origin: CALLER, 'user-agent': 'agentseal-validator/1.0' },
        lookup: (host, options, callback) =>
          lookup(host, { ...options, all: true }, (error, found) => {
            if (error) return callback(error, '', 0);
            const bad = trusted ? undefined : found.map((a) => addressProblem(a.address)).find(Boolean);
            if (bad) return callback(new Error(`${host} resolves to a ${bad} address`), '', 0);
            if (options.all) return (callback as unknown as (e: null, a: typeof found) => void)(null, found);
            callback(null, found[0]!.address, found[0]!.family);
          }),
      }, (res) => {
        const headers = new Headers();
        for (const [key, value] of Object.entries(res.headers)) if (typeof value === 'string') headers.set(key, value);
        const status = res.statusCode ?? 502;
        // Only a file that was found has contents worth reading. Any other body is dropped, however it is packed.
        if (status < 200 || status > 299 || status === 204 || status === 205) {
          res.destroy();
          const answer = new Response(null, { status: status >= 200 && status <= 599 ? status : 502, headers });
          return resolve(Object.defineProperty(answer, 'status', { value: status }));
        }
        const encoding = (headers.get('content-encoding') ?? '').trim().toLowerCase();
        let body: Readable = res;
        if (encoding && encoding !== 'identity') {
          const unpack = Object.hasOwn(UNPACK, encoding) ? UNPACK[encoding]!() : null;
          if (!unpack) {
            res.destroy();
            return reject(new Error('packed in a format AgentSeal cannot unpack'));
          }
          // A failure ends the unpacked stream too, and its reader reports it.
          body = pipeline(res, unpack, () => {});
          headers.delete('content-length');
        }
        resolve(new Response(Readable.toWeb(body) as ReadableStream<Uint8Array>, { status, headers }));
      });
      req.on('error', reject);
      // An offer to speak another protocol arrives here and not as a response, and it holds no file.
      req.on('upgrade', (res, socket) => {
        socket.destroy();
        reject(new Error(`answered ${res.statusCode}`));
      });
      // Whatever else a server does, the promise settles. After an answer this changes nothing.
      req.on('close', () => reject(new Error('the connection closed without an answer')));
      req.end();
    });
    const next = response.headers.get('location');
    if (![301, 302, 303, 307, 308].includes(response.status) || !next) {
      Object.defineProperty(response, 'url', { value: url.href });
      return response;
    }
    if (!URL.canParse(next, url)) throw new Error('redirected to something that is not an address');
    current = new URL(next, url).href;
  }
  throw new Error(`more than ${MAX_REDIRECTS} redirects`);
};
