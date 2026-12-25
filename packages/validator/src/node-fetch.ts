import { lookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';
import { addressProblem, checkUrl } from './guard.ts';
import type { Fetcher } from './load.ts';

const MAX_REDIRECTS = 5;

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
        headers: { accept: 'application/json', origin: 'https://caller.example', 'user-agent': 'agentseal-validator/1.0' },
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
        const empty = [204, 205, 304].includes(status);
        resolve(new Response(empty ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>), { status, headers }));
      });
      req.on('error', reject);
      req.end();
    });
    const next = response.headers.get('location');
    if (response.status < 300 || response.status > 399 || !next) {
      Object.defineProperty(response, 'url', { value: url.href });
      return response;
    }
    await response.body?.cancel();
    current = new URL(next, url).href;
  }
  throw new Error(`more than ${MAX_REDIRECTS} redirects`);
};
