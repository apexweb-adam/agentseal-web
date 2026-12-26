/**
 * Break the official example sites in known ways and ask both checkers about each one.
 * The live directory is nearly all passing sites, so this is where agreement on failures is measured.
 *
 *   node scripts/faults.ts <path to a clone of cognizant-ai-labs/agentic-web>
 */
import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { record } from '../bench/record.ts';
import { auditSite, type JsonObject } from '../packages/validator/src/index.ts';
import { serve } from './serve.ts';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
interface Fault { name: string; mine: string; theirs: string[]; apply: (manifest: Any, network: Any) => void }

const FAULTS: Fault[] = [
  { name: 'none', mine: '', theirs: [], apply: () => {} },
  { name: 'networks list removed', mine: 'manifest.schema', theirs: ['manifest.networks'], apply: (m) => { delete m.networks; } },
  { name: 'front_man missing', mine: 'manifest.schema', theirs: ['manifest.networks'], apply: (m) => { delete m.networks[0].front_man; } },
  { name: 'network listed twice', mine: 'manifest.schema', theirs: ['manifest.networks'], apply: (m) => { m.networks.push(m.networks[0]); } },
  { name: 'network file missing', mine: 'network.schema', theirs: ['network.read'], apply: (m) => { m.networks[0].hocon = './gone.network.json'; } },
  { name: 'agents under the wrong key', mine: 'network.schema', theirs: ['network.agents'], apply: (_, n) => { n.agents = n.tools; delete n.tools; } },
  { name: 'agent without a name', mine: 'network.schema', theirs: ['network.agents'], apply: (_, n) => { n.tools.push({ instructions: 'x' }); } },
  { name: 'duplicate agent name', mine: 'network.agents', theirs: ['network.agents'], apply: (_, n) => { n.tools.push({ ...n.tools[0] }); } },
  { name: 'no instructions anywhere', mine: 'network.agents', theirs: ['network.model'], apply: (_, n) => { for (const a of n.tools) delete a.instructions; } },
  { name: 'front agent renamed', mine: 'network.front_agent', theirs: ['network.front_agent'], apply: (m) => { m.networks[0].front_man += '_v2'; } },
  { name: 'dead tool reference', mine: 'network.references', theirs: ['network.references'], apply: (_, n) => { n.tools[0].tools = [...(n.tools[0].tools ?? []), 'retired_agent']; } },
  { name: 'MCP descriptor without url', mine: 'network.references', theirs: ['network.references'], apply: (_, n) => { n.tools[0].tools = [{ tools: ['search'] }]; } },
  { name: 'unresolved substitution', mine: 'network.data_only', theirs: ['network.data_only'], apply: (_, n) => { n.llm_config = { model_name: '${MODEL}' }; } },
  { name: 'sly_data opened to all', mine: 'private_context', theirs: ['network.private_context'], apply: (_, n) => { n.tools[0].allow = { to_downstream: { sly_data: true } }; } },
  { name: 'sly_data wildcard', mine: 'private_context', theirs: ['network.private_context'], apply: (_, n) => { n.tools[0].allow = { to_downstream: { sly_data: ['*'] } }; } },
  { name: 'API key in the network file', mine: 'files.secrets', theirs: ['files.secrets'], apply: (_, n) => { n.llm_config = { api_key: ['sk', 'proj', 'a1B2c3D4'.repeat(6)].join('-') }; } },
];

const repo = resolve(process.argv[2] ?? '');
const SITES = ['guesthouse_agentified', 'harbor_tours_agentified', 'marrow_point_pizza_agentified'];
const work = await mkdtemp(join(tmpdir(), 'agentseal-faults-'));
const server = await serve(work);
const run = promisify(execFile);

const officialFails = async (url: string): Promise<string[]> => {
  // The checker exits 1 on a failing site, which is the answer wanted here.
  const { stdout } = await run('node', [join(repo, 'conformance/check_site.mjs'), url, '--files-only', '--json'], { maxBuffer: 1e8 }).catch((e: { stdout: string }) => e);
  return (JSON.parse(stdout) as { checks: { id: string; status: string }[] }).checks.filter((c) => c.status === 'fail').map((c) => c.id);
};

const jobs = SITES.flatMap((site) => FAULTS.map((fault, i) => ({ site, fault, dir: `${site}-${i}` })));
const rows: { fault: string; site: string; official: boolean; agentseal: boolean; level: string }[] = [];
try {
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const { site, fault, dir } = job;
      const from = join(repo, 'examples', site);
      const manifest = JSON.parse(await readFile(join(from, 'agent-manifest.json'), 'utf8')) as Any;
      const file = manifest.networks[0].hocon.replace('./', '') as string;
      const network = JSON.parse(await readFile(join(from, file), 'utf8')) as JsonObject;
      fault.apply(manifest, network);
      const to = join(work, dir);
      await cp(join(from, 'links.json'), join(to, 'links.json'));
      await writeFile(join(to, 'agent-manifest.json'), JSON.stringify(manifest));
      await writeFile(join(to, file), JSON.stringify(network));
      const url = `${server.url}${dir}/`;
      const [theirs, mine] = await Promise.all([officialFails(url), auditSite(url, { trustedOrigins: [new URL(url).origin] })]);
      const ours = mine.report.checks.filter((c) => c.status === 'fail').map((c) => c.id);
      rows.push({
        fault: fault.name, site, level: mine.report.level,
        official: fault.mine ? fault.theirs.some((id) => theirs.includes(id)) : theirs.length === 0,
        agentseal: fault.mine ? ours.includes(fault.mine) : ours.length === 0,
      });
    }
  };
  await Promise.all([worker(), worker(), worker()]);
} finally {
  server.close();
  await rm(work, { recursive: true, force: true });
}

const agree = rows.filter((r) => r.official === r.agentseal).length;
for (const { name } of FAULTS) {
  const mine = rows.filter((r) => r.fault === name);
  console.log(`${name.padEnd(30)} official ${mine.filter((r) => r.official).length}/${mine.length}  AgentSeal ${mine.filter((r) => r.agentseal).length}/${mine.length}  ${[...new Set(mine.map((r) => r.level))].join(', ')}`);
}
console.log(`\n${agree}/${rows.length} verdicts agree`);
// The date changes daily, and a check must leave the tree as it found it.
if (process.argv.includes('--record')) record({ faults: { agree, total: rows.length, date: new Date().toISOString().slice(0, 10) } });
process.exitCode = agree === rows.length ? 0 : 1;
