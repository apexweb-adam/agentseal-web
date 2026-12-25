/** Build everything the site publishes: the page, the runtime, the badge, the CLI tarball and AgentSeal's own passport. */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { auditSite, createIssuer, issuePassport, type Fetcher } from '../packages/validator/src/index.ts';

const root = resolve(import.meta.dirname, '..');
const dist = join(root, 'dist');
const validator = join(root, 'packages/validator');
const SITE = 'https://apexweb-adam.github.io/agentseal-web/';
const run = (command: string, args: string[], cwd = root) => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });

for (const script of ['samples', 'own-site']) run('node', [`scripts/${script}.ts`]);
await build({ root, logLevel: 'warn' });

// Stable addresses that other sites can import.
const library = (entry: string, outDir: string, fileName: string) =>
  build({ root, configFile: false, publicDir: false, logLevel: 'warn', build: { outDir: join(dist, outDir), emptyOutDir: false, target: 'es2023', lib: { entry: join(root, entry), formats: ['es'], fileName: () => fileName } } });
await library('src/runtime/agent-runtime.ts', 'runtime', 'agent-runtime.js');
await library('src/badge/agentseal-badge.ts', '.', 'badge.js');

rmSync(join(validator, 'dist'), { recursive: true, force: true });
run('npx', ['tsc', '-p', 'tsconfig.build.json'], validator);
const [packed] = JSON.parse(run('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', dist], validator)) as { filename: string }[];
renameSync(join(dist, packed!.filename), join(dist, 'agentseal-validator.tgz'));

// AgentSeal's own passport. Its key exists only for this build: the score is what a verifier recomputes.
const fromDist: Fetcher = async (url) => {
  try {
    return new Response(readFileSync(join(dist, decodeURIComponent(url.slice(SITE.length)))), { headers: { 'access-control-allow-origin': '*' } });
  } catch {
    return new Response('', { status: 404 });
  }
};
const { report } = await auditSite(SITE, { fetch: fromDist });
if (report.level !== 'sealed') throw new Error(`AgentSeal's own site scored ${report.score}`);
const { jwt } = await issuePassport(report, await createIssuer());
mkdirSync(join(dist, '.well-known'), { recursive: true });
writeFileSync(join(dist, '.well-known/agent-passport.jwt'), jwt);
writeFileSync(join(dist, '.nojekyll'), '');
cpSync(join(root, 'LICENSE'), join(dist, 'LICENSE.txt'));
console.log(`Built ${dist}: own site ${report.level} at ${report.score}/100`);
