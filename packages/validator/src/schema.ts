import { Validator, type Schema } from '@cfworker/json-schema';
import { isObject, list, text, type Json, type JsonObject } from './types.ts';

const ORIGIN = 'https://apexweb-adam.github.io/agentseal-web/schema';
const name = { type: 'string', minLength: 1, pattern: '\\S' };

/** The fields spec §3.3 asks of agent-manifest.json, written as JSON Schema 2020-12. */
export const manifestSchema: JsonObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: `${ORIGIN}/agent-manifest.schema.json`,
  title: 'Open Agentic Web agent-manifest.json (MVP Profile 0.3)',
  type: 'object',
  required: ['networks'],
  properties: {
    brand: { type: 'string' },
    networks: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      items: {
        type: 'object',
        required: ['name', 'front_man', 'hocon'],
        properties: {
          name,
          front_man: name,
          hocon: name,
          description: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          sample_queries: { type: 'array', items: { type: 'string' } },
          parameters: { type: 'object', description: 'Optional copy of the front agent\'s input schema, so a caller can plan a call from the manifest alone.' },
        },
      },
    },
    llm_router: {
      type: 'object',
      properties: { base_url: { type: ['string', 'null'] }, byok_router: { type: ['string', 'null'] }, mock: { type: ['boolean', 'null'] }, publisher_funded: { type: ['boolean', 'null'] } },
    },
    allowed_peers: { type: 'array', items: { type: 'string' } },
    peer_policy: { type: 'object' },
    actions: { type: 'object', properties: { agentTools: { type: 'array' } } },
  },
};

/** The Neuro SAN agent-network shape spec §2.1 relies on, written as JSON Schema 2020-12. */
export const networkSchema: JsonObject = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: `${ORIGIN}/agent-network.schema.json`,
  title: 'Open Agentic Web resolved network definition (MVP Profile 0.3)',
  type: 'object',
  required: ['tools'],
  properties: {
    metadata: { type: 'object' },
    llm_config: { type: 'object' },
    max_steps: { type: 'number', exclusiveMinimum: 0 },
    tools: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['name'],
        properties: {
          name,
          function: { type: 'object', properties: { description: { type: 'string' }, parameters: { type: 'object' } } },
          instructions: { type: 'string' },
          tools: { type: 'array', items: { type: ['string', 'object'] } },
          allow: { type: 'object' },
        },
      },
    },
  },
};

export interface SchemaProblem {
  at: string;
  message: string;
}

/** Validate a value. cfworker interprets the schema, so no code is generated and a strict CSP holds. */
export const validateSchema = (value: Json, schema: JsonObject): SchemaProblem[] => {
  const result = new Validator(schema as Schema, '2020-12', false).validate(value);
  if (result.valid) return [];
  // Parent nodes repeat their child's failure, so keep only the deepest reports.
  const deep = result.errors.filter((e) => !['properties', 'items', 'prefixItems', '$ref'].includes(e.keyword));
  const seen = new Set<string>();
  const out: SchemaProblem[] = [];
  for (const error of deep) {
    const at = error.instanceLocation.replace(/^#\/?/, '').replace(/\//g, '.').replace(/\.(\d+)(?=\.|$)/g, '[$1]') || '(top)';
    const key = `${at}|${error.error}`;
    if (!seen.has(key)) out.push({ at, message: error.error });
    seen.add(key);
  }
  return out.slice(0, 12);
};

const MAX_DEPTH = 24;

/**
 * Copy a third-party schema without the parts that let its author run up our CPU or our network:
 * regular expressions and references.
 */
export const defuseSchema = (schema: Json, depth = 0): Json => {
  if (depth > MAX_DEPTH) return true;
  if (Array.isArray(schema)) return schema.map((s) => defuseSchema(s, depth + 1));
  if (!isObject(schema)) return schema;
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key.startsWith('$') || key === 'pattern' || key === 'patternProperties' || key === 'format') continue;
    // A property may legitimately be called "pattern", so names under `properties` are kept.
    out[key] = key === 'properties' && isObject(value) ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, defuseSchema(v, depth + 1)])) : defuseSchema(value, depth + 1);
  }
  return out;
};

const typeOf = (schema: JsonObject): string => {
  if (typeof schema.type === 'string') return schema.type;
  const first = list(schema.type).find((t) => typeof t === 'string' && t !== 'null');
  if (typeof first === 'string') return first;
  return isObject(schema.properties) ? 'object' : 'string';
};

/** Build the smallest value a schema should accept. The same schema always gives the same value. */
export const synthesize = (schema: Json, depth = 0): Json => {
  if (!isObject(schema) || depth > MAX_DEPTH) return 'agentseal';
  if ('const' in schema) return schema.const!;
  const choices = list(schema.enum);
  if (choices.length) return choices[0]!;
  if ('default' in schema) return schema.default!;
  const examples = list(schema.examples);
  if (examples.length) return examples[0]!;
  const branch = list(schema.anyOf)[0] ?? list(schema.oneOf)[0];
  if (branch !== undefined) return synthesize(branch, depth + 1);
  switch (typeOf(schema)) {
    case 'object': {
      const props = isObject(schema.properties) ? schema.properties : {};
      const out: JsonObject = {};
      for (const key of list(schema.required)) if (typeof key === 'string') out[key] = synthesize(props[key] ?? {}, depth + 1);
      return out;
    }
    case 'array':
      return Array.from({ length: Math.min(Number(schema.minItems) || 0, 8) }, () => synthesize(schema.items ?? {}, depth + 1));
    case 'integer':
    case 'number': {
      const low = typeof schema.minimum === 'number' ? schema.minimum : typeof schema.exclusiveMinimum === 'number' ? schema.exclusiveMinimum + 1 : 1;
      return typeof schema.maximum === 'number' ? Math.min(low, schema.maximum) : low;
    }
    case 'boolean':
      return false;
    case 'null':
      return null;
    default: {
      const min = Math.min(Number(schema.minLength) || 0, 256);
      const max = typeof schema.maxLength === 'number' ? schema.maxLength : 256;
      return 'agentseal'.padEnd(min, '.').slice(0, Math.max(max, min));
    }
  }
};

/** Compare two input schemas field by field and name each disagreement a caller would hit. */
export const schemaDrift = (declared: JsonObject, published: JsonObject): string[] => {
  const a = isObject(declared.properties) ? declared.properties : {};
  const b = isObject(published.properties) ? published.properties : {};
  const need = (s: JsonObject) => new Set(list(s.required).map((x) => text(x)));
  const [needA, needB] = [need(declared), need(published)];
  const out: string[] = [];
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!(key in b)) out.push(`"${key}" is in the manifest but the front agent does not accept it`);
    else if (!(key in a)) out.push(`"${key}" is ${needB.has(key) ? 'required' : 'accepted'} by the front agent but missing from the manifest`);
    else {
      const [ta, tb] = [typeOf(isObject(a[key]) ? a[key] : {}), typeOf(isObject(b[key]) ? b[key] : {})];
      if (ta !== tb) out.push(`"${key}" is ${ta} in the manifest and ${tb} at the front agent`);
      else if (needA.has(key) !== needB.has(key)) out.push(`"${key}" is ${needA.has(key) ? 'required' : 'optional'} in the manifest and ${needB.has(key) ? 'required' : 'optional'} at the front agent`);
    }
  }
  return out;
};
