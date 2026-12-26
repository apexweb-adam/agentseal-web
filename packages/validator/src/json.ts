import { isObject, type Json, type JsonObject } from './types.ts';

export const LIMITS = { bytes: 2_000_000, depth: 64, nodes: 200_000 } as const;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type Parsed = { ok: true; value: JsonObject } | { ok: false; reason: string; /** Valid JSON that breaks our limits, so another reader could still use it. */ limit: boolean };

const over = (reason: string): Parsed => ({ ok: false, reason, limit: true });

/**
 * Find a property that valid JSON names twice in one object. `JSON.parse` keeps the last one, other readers keep
 * the first or merge both, so such a file says different things to different readers.
 */
const namedTwice = (source: string): string | null => {
  // One entry for every open bracket: the names seen so far in an object, or null in a list.
  const open: (Set<string> | null)[] = [];
  let names: Set<string> | null = null;
  let nameNext = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '"') {
      const start = i++;
      while (source[i] !== '"') i += source[i] === '\\' ? 2 : 1;
      if (!nameNext || !names) continue;
      const name = JSON.parse(source.slice(start, i + 1)) as string;
      if (names.has(name)) return name;
      names.add(name);
      nameNext = false;
    } else if (c === '{' || c === '[') {
      open.push(names);
      names = c === '{' ? new Set() : null;
      nameNext = true;
    } else if (c === '}' || c === ']') names = open.pop()!;
    else if (c === ',') nameNext = true;
  }
  return null;
};

/** Parse untrusted JSON: an object only, bounded in depth and size, with no prototype keys and no name used twice. */
export const parseUntrusted = (source: string): Parsed => {
  if (source.length > LIMITS.bytes || utf8(source).byteLength > LIMITS.bytes) return over(`larger than ${LIMITS.bytes / 1e6} MB`);
  let value: Json;
  try {
    value = JSON.parse(source.replace(/^\uFEFF/, '')) as Json;
  } catch (error) {
    return { ok: false, reason: `not valid JSON (${(error as Error).message.slice(0, 120)})`, limit: false };
  }
  if (!isObject(value)) return { ok: false, reason: 'top level is not a JSON object', limit: false };
  let nodes = 0;
  const stack: [Json, number][] = [[value, 1]];
  while (stack.length) {
    const [item, depth] = stack.pop()!;
    if (++nodes > LIMITS.nodes) return over(`more than ${LIMITS.nodes} values`);
    if (item === null || typeof item !== 'object') continue;
    if (depth > LIMITS.depth) return over(`nested deeper than ${LIMITS.depth} levels`);
    if (Array.isArray(item)) for (const child of item) stack.push([child, depth + 1]);
    else
      for (const key of Object.keys(item)) {
        if (UNSAFE_KEYS.has(key)) return over(`uses the reserved key "${key}"`);
        stack.push([item[key]!, depth + 1]);
      }
  }
  const twice = namedTwice(source);
  if (twice !== null) return over(`names "${twice.slice(0, 80)}" twice in one object, so two readers can see two different files`);
  return { ok: true, value };
};

export type Path = (string | number)[];

/** Write a path the way a reader expects it, such as `tools[1].instructions`. A hostile name can be megabytes long, so names are cut. */
export const pathText = (path: Path): string => path.map((p) => (typeof p === 'number' ? `[${p}]` : `.${p.length > 80 ? `${p.slice(0, 80)}…` : p}`)).join('').replace(/^\./, '');

/** Visit every string in a value, and every property name, with its path. */
export const eachString = (value: Json, visit: (text: string, path: Path, isKey: boolean) => void, path: Path = []): void => {
  if (typeof value === 'string') visit(value, path, false);
  else if (Array.isArray(value)) value.forEach((v, i) => eachString(v, visit, [...path, i]));
  else if (isObject(value))
    for (const [k, v] of Object.entries(value)) {
      const at = [...path, k];
      visit(k, at, true);
      eachString(v, visit, at);
    }
};

/** Serialize with sorted keys, so two equal values give the same text whatever wrote them. */
export const canonical = (value: Json): string =>
  JSON.stringify(value, (_, v: Json) => (isObject(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** Weigh a tree by its values and the length of its text, giving up past `limit`. */
export const weigh = (value: Json, limit: number): number => {
  let weight = 0;
  const stack: Json[] = [value];
  while (stack.length && weight <= limit) {
    const item = stack.pop()!;
    weight += typeof item === 'string' ? 1 + item.length / 64 : 1;
    if (item !== null && typeof item === 'object') for (const child of Object.values(item)) stack.push(child as Json);
  }
  return weight;
};

export interface Expanded {
  json: JsonObject;
  /** Every string that shared text was filled into. It appears nowhere in the published file. */
  filled: [string, Path][];
}

/**
 * Fill in a network's shared definitions (`commondefs`) exactly as the reference runtime does, in one pass: a
 * string that equals a key of `replacement_values` becomes that value, and every {token} becomes its text from
 * `replacement_strings`. Callers run the result, so the result is what gets judged.
 */
export const expandNetwork = (source: JsonObject): Expanded => {
  const defs = isObject(source.commondefs) ? source.commondefs : {};
  const [strings, values] = [defs.replacement_strings, defs.replacement_values].map((v) => Object(v || {}) as JsonObject) as [JsonObject, JsonObject];
  const filled: Expanded['filled'] = [];
  // A small file can repeat a large definition many times, so what comes out has the limits of a file that comes in.
  let [size, nodes] = [0, 0];
  const costs = new Map<string, [number, number]>();
  const spend = (chars: number, count: number) => {
    if ((size += chars) > LIMITS.bytes || (nodes += count) > LIMITS.nodes) throw new Error(`grows past ${LIMITS.bytes / 1e6} MB or ${LIMITS.nodes} values once its shared definitions are filled in`);
  };
  const walk = (value: Json, path: Path): Json => {
    if (typeof value === 'string') {
      if (Object.hasOwn(values, value)) {
        const cost = costs.get(value) ?? [(JSON.stringify(values[value]) ?? '').length, weigh(values[value]!, LIMITS.nodes)];
        costs.set(value, cost);
        spend(...cost);
        return values[value]!;
      }
      const text = value.replace(/\{([A-Za-z0-9_]+)\}/g, (token, key: string) => {
        if (!Object.hasOwn(strings, key)) return token;
        const part = String(strings[key]);
        spend(part.length, 0);
        return part;
      });
      if (text !== value) {
        spend(value.length, 0);
        filled.push([text, path]);
      }
      return text;
    }
    if (Array.isArray(value)) return value.map((v, i) => walk(v, [...path, i]));
    if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, [...path, k])]));
    return value;
  };
  return Object.keys(strings).length || Object.keys(values).length ? { json: walk(source, []) as JsonObject, filled } : { json: source, filled };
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
