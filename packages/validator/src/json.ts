import { isObject, type Json, type JsonObject } from './types.ts';

export const LIMITS = { bytes: 2_000_000, depth: 64, nodes: 200_000 } as const;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type Parsed = { ok: true; value: JsonObject } | { ok: false; reason: string };

/** Parse untrusted JSON: an object only, bounded in depth and size, with no prototype keys. */
export const parseUntrusted = (source: string): Parsed => {
  let value: Json;
  try {
    value = JSON.parse(source.replace(/^\uFEFF/, '')) as Json;
  } catch (error) {
    return { ok: false, reason: `not valid JSON (${(error as Error).message.slice(0, 120)})` };
  }
  if (!isObject(value)) return { ok: false, reason: 'top level is not a JSON object' };
  let nodes = 0;
  const stack: [Json, number][] = [[value, 1]];
  while (stack.length) {
    const [item, depth] = stack.pop()!;
    if (++nodes > LIMITS.nodes) return { ok: false, reason: `more than ${LIMITS.nodes} values` };
    if (item === null || typeof item !== 'object') continue;
    if (depth > LIMITS.depth) return { ok: false, reason: `nested deeper than ${LIMITS.depth} levels` };
    if (Array.isArray(item)) for (const child of item) stack.push([child, depth + 1]);
    else
      for (const key of Object.keys(item)) {
        if (UNSAFE_KEYS.has(key)) return { ok: false, reason: `uses the reserved key "${key}"` };
        stack.push([item[key]!, depth + 1]);
      }
  }
  return { ok: true, value };
};

/** Visit every string in a value with its path. */
export const eachString = (value: Json, visit: (text: string, path: string) => void, path = ''): void => {
  if (typeof value === 'string') visit(value, path);
  else if (Array.isArray(value)) value.forEach((v, i) => eachString(v, visit, `${path}[${i}]`));
  else if (isObject(value)) for (const [k, v] of Object.entries(value)) eachString(v, visit, path ? `${path}.${k}` : k);
};

export const b64url = {
  encode: (bytes: Uint8Array): string => {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  decode: (value: string): Uint8Array<ArrayBuffer> => {
    if (!/^[A-Za-z0-9_-]*$/.test(value)) throw new Error('not base64url');
    const bin = atob(value.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },
};

export const utf8 = (value: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(value) as Uint8Array<ArrayBuffer>;

export const sha256 = async (bytes: Uint8Array<ArrayBuffer>): Promise<string> =>
  `sha256-${b64url.encode(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))}`;
