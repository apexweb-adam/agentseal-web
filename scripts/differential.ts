/**
 * Compare AgentSeal with the official Stage 1 checker on the same bytes.
 *
 *   node conformance/check_site.mjs --batch sites.txt --files-only --out results/     (in the official repository)
 *   node scripts/differential.ts results/ [--detail]
 *
 * The official batch saves every response it read. This replays them, so a site that changes or goes down
 * between two runs cannot look like a disagreement. Output is aggregate unless --detail is given.
 */
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { record } from '../bench/record.ts';
import { auditSite, type AuditReport } from '../packages/validator/src/index.ts';

interface Saved { url: string; requested: string; status: number; access_control_allow_origin: string | null; text: string | null }
interface Official { url: string; result: string; checks: { id: string; status: string; findings: { message: string }[] }[] }

const PAIRS: Record<string, string[]> = {
  'manifest.schema': ['manifest.read', 'manifest.networks'],
  'manifest.cors': ['manifest.cors', 'network.cors'],
  'network.schema': ['network.read', 'network.parse'],
  'network.agents': ['network.agents', 'network.model'],
  'network.front_agent': ['network.front_agent'],
  'network.references': ['network.references'],
  'network.data_only': ['network.data_only'],
  'private_context': ['network.private_context'],
  'files.secrets': ['files.secrets'],
};

const [dir, flag] = process.argv.slice(2);
if (!dir) throw new Error('usage: node scripts/differential.ts <official results folder> [--detail]');
const sites = join(dir, 'sites');
const rows = (await readdir(sites)).filter((f) => /^row-\d+\.json$/.test(f)).sort();
const tally = Object.fromEntries(Object.keys(PAIRS).map((id) => [id, { bothOk: 0, bothFail: 0, onlyOfficial: 0, onlyAgentSeal: 0 }]));
const levels = { sealed: 0, provisional: 0, refused: 0, unreadable: 0 };
const scores: number[] = [];
const times: number[] = [];
const extra = new Map<string, number>();
let compared = 0;
let agree = 0;

for (const row of rows) {
  const official = JSON.parse(await readFile(join(sites, row), 'utf8')) as Official;
  const saved = JSON.parse(await readFile(join(sites, row.replace('.json', '.files.json')), 'utf8').catch(() => '[]')) as Saved[];
  const answers = new Map(saved.map((f) => [f.requested, f]));
  const replay = async (url: string): Promise<Response> => {
    const hit = answers.get(url);
    if (!hit?.status) throw new Error(hit ? 'no answer was saved' : 'the official run did not read this file');
    const response = new Response(hit.text ?? '', { status: hit.status, headers: hit.access_control_allow_origin ? { 'access-control-allow-origin': hit.access_control_allow_origin } : {} });
    Object.defineProperty(response, 'url', { value: hit.url });
    return response;
  };
  const manifestUrl = saved.find((f) => f.requested.endsWith('agent-manifest.json') && f.status === 200)?.requested ?? official.url;
  let report: AuditReport;
  try {
    ({ report } = await auditSite(manifestUrl, { fetch: replay }));
  } catch (error) {
    levels.unreadable++;
    const same = official.result === 'FAIL';
    compared++;
    if (same) agree++;
    if (flag) console.log(`${row} unreadable (official ${official.result}): ${(error as Error).message.slice(0, 160)}`);
    continue;
  }
  levels[report.level]++;
  scores.push(report.score);
  times.push(report.timings.validateMs + report.timings.handshakeMs);
  let same = true;
  for (const [mine, theirs] of Object.entries(PAIRS)) {
    const a = official.checks.filter((c) => theirs.includes(c.id));
    if (!a.length) continue;
    const b = report.checks.find((c) => c.id === mine)!;
    const [failA, failB] = [a.some((c) => c.status === 'fail'), b.status === 'fail'];
    const cell = tally[mine]!;
    if (failA && failB) cell.bothFail++;
    else if (failA) cell.onlyOfficial++;
    else if (failB) cell.onlyAgentSeal++;
    else cell.bothOk++;
    if (failA !== failB) {
      same = false;
      if (flag) console.log(`${row} ${official.url} ${mine}: official ${failA ? 'FAIL' : 'ok'}, AgentSeal ${b.status}: ${(failB ? b.findings[0]?.message : a.find((c) => c.status === 'fail')?.findings[0]?.message)?.slice(0, 220)}`);
    }
  }
  compared++;
  if (same) agree++;
  for (const c of report.checks) if (!(c.id in PAIRS) && (c.status === 'fail' || c.status === 'warn')) {
    extra.set(`${c.id}:${c.status}`, (extra.get(`${c.id}:${c.status}`) ?? 0) + 1);
    if (flag && c.status === 'fail') console.log(`${row} ${official.url} [${c.id}] ${c.findings.slice(0, 2).map((f) => `${f.at}: ${f.message} ${f.evidence ?? ''}`).join(' || ').slice(0, 420)}`);
  }
}

scores.sort((a, b) => a - b);
times.sort((a, b) => a - b);
const at = (list: number[], q: number) => list[Math.min(list.length - 1, Math.floor(list.length * q))] ?? 0;
console.log(JSON.stringify({ sites: compared, sitesInFullAgreement: agree, checks: tally, levels, medianScore: at(scores, 0.5), auditMs: { p50: +at(times, 0.5).toFixed(2), p95: +at(times, 0.95).toFixed(2) }, onlyAgentSealChecks: Object.fromEntries([...extra].sort()) }, null, 2));
record({ directory: { agree, total: compared, date: new Date().toISOString().slice(0, 10) } });
