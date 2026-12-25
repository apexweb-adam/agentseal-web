import { evaluate } from './audit.ts';
import type { GuardOptions } from './guard.ts';
import { SiteError } from './load.ts';
import { isObject, type AuditReport, type Fix, type Json, type JsonObject, type SiteBundle } from './types.ts';

const locate = (root: Json, path: Fix['path']): { parent: Json[] | JsonObject; key: string | number } | null => {
  let node: Json = root;
  for (const key of path.slice(0, -1)) {
    const next: Json | undefined = Array.isArray(node) ? node[Number(key)] : isObject(node) ? node[String(key)] : undefined;
    if (next === undefined || next === null || typeof next !== 'object') return null;
    node = next;
  }
  const key = path.at(-1);
  return key === undefined || node === null || typeof node !== 'object' ? null : { parent: node, key };
};

/** Apply fixes to a copy. Removals run last, from the end, so earlier paths stay valid. */
export const applyFixes = (json: JsonObject, fixes: readonly Fix[]): JsonObject => {
  const copy = structuredClone(json);
  const unique = [...new Map(fixes.map((f) => [JSON.stringify(f.path), f])).values()];
  for (const fix of unique.filter((f) => f.op === 'set')) {
    const spot = locate(copy, fix.path);
    if (spot) (spot.parent as JsonObject)[String(spot.key)] = structuredClone(fix.value ?? null);
  }
  const order = (f: Fix) => Number(f.path.at(-1)) || 0;
  for (const fix of unique.filter((f) => f.op === 'remove').sort((a, b) => order(b) - order(a))) {
    const spot = locate(copy, fix.path);
    if (!spot) continue;
    if (Array.isArray(spot.parent)) spot.parent.splice(Number(spot.key), 1);
    else delete spot.parent[String(spot.key)];
  }
  return copy;
};

export interface Repair {
  file: string;
  before: JsonObject;
  after: JsonObject;
  notes: string[];
}

/** Draft the edits that would clear the findings, and score the drafted files. Nothing is published or sealed from a draft. */
export const draftRepair = async (bundle: SiteBundle, report: AuditReport, guard: GuardOptions = {}): Promise<{ repairs: Repair[]; report: AuditReport } | null> => {
  const fixes = report.checks.flatMap((c) => c.findings.flatMap((f) => (f.fix ? [f.fix] : [])));
  if (!fixes.length || !bundle.manifest.json) return null;
  const repairs: Repair[] = [];
  const patch = (file: string, json: JsonObject, mine: Fix[]): JsonObject => {
    if (!mine.length) return json;
    const after = applyFixes(json, mine);
    repairs.push({ file, before: json, after, notes: [...new Set(mine.map((f) => f.note))] });
    return after;
  };
  const manifest = patch('agent-manifest.json', bundle.manifest.json, fixes.filter((f) => f.file === 'manifest'));
  const before = bundle.manifest.json.networks;
  const entries = Array.isArray(manifest.networks) ? manifest.networks : [];
  const links = bundle.links?.json ? { ...bundle.links, json: patch('links.json', bundle.links.json, fixes.filter((f) => f.file === 'links')) } : bundle.links;
  const networks = bundle.networks.map((net) => {
    const json = net.file.json && patch(net.file.url.split('/').pop()!, net.file.json, fixes.filter((f) => f.file === 'network' && f.network === net.name));
    const drafted = entries[Array.isArray(before) ? before.indexOf(net.entry) : -1];
    const entry = isObject(drafted) ? drafted : net.entry;
    return { ...net, entry, frontMan: String(entry.front_man ?? ''), file: { ...net.file, json } };
  });
  try {
    return { repairs, report: await evaluate({ ...bundle, manifest: { ...bundle.manifest, json: manifest }, links, networks }, guard) };
  } catch (error) {
    // Files at the edge of the time limit can pass it on the second look. The audit itself still stands.
    if (error instanceof SiteError) return null;
    throw error;
  }
};
