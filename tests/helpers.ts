import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { auditSite, type Fetcher, type Json, type JsonObject } from '../packages/validator/src/index.ts';

export const BASE = 'https://shop.example.com/';
export const PUBLIC = join(import.meta.dirname, '../public');

/** A fetcher over in-memory files that also records what was asked for. */
export const serveFiles = (files: Record<string, Json | string>, headers: Record<string, string> = { 'access-control-allow-origin': '*' }) => {
  const asked: string[] = [];
  const fetch: Fetcher = async (url) => {
    asked.push(url);
    const file = files[url];
    return file === undefined ? new Response('missing', { status: 404 }) : new Response(typeof file === 'string' ? file : JSON.stringify(file), { headers });
  };
  return { fetch, asked };
};

export const readJson = (path: string): JsonObject => JSON.parse(readFileSync(join(PUBLIC, path), 'utf8')) as JsonObject;

export type Any = any;
export interface Site { manifest: Any; network: Any }

export const sample = (name: 'meridian' | 'northwind' | 'relay'): Site & { files: Record<string, Json> } => {
  const manifest = readJson(`samples/${name}/agent-manifest.json`) as Any;
  const file = manifest.networks[0].hocon.slice(2) as string;
  const network = readJson(`samples/${name}/${file}`);
  return { manifest, network, files: { [`${BASE}agent-manifest.json`]: manifest, [`${BASE}links.json`]: readJson(`samples/${name}/links.json`), [`${BASE}${file}`]: network } };
};

/** Audit the conformant sample after breaking it. */
export const auditWith = async (change: (site: Site) => void, headers?: Record<string, string>) => {
  const site = sample('meridian');
  change(site);
  return (await auditSite(BASE, serveFiles(site.files, headers))).report;
};

export const statusOf = (report: { checks: { id: string; status: string }[] }, id: string) => report.checks.find((c) => c.id === id)?.status;
