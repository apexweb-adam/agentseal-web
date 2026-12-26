/**
 * Runs every check, then publishes dist/ as one commit on the gh-pages branch, which GitHub Pages serves.
 *
 *   node scripts/publish.ts <agentic-web checkout> [--check]     --check stops before publishing
 *
 * To roll back, push an earlier commit of gh-pages: git push --force-with-lease origin <commit>:gh-pages
 */
import { execFile, execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const [official, flag] = process.argv.slice(2);
if (!official) throw new Error('usage: node scripts/publish.ts <agentic-web checkout> [--check]');
const git = (args: string[], env: NodeJS.ProcessEnv = {}) => execFileSync('git', args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } }).trim();

const source = git(['rev-parse', 'HEAD']);
const settled = () => {
  if (git(['status', '--porcelain'])) throw new Error('commit your changes first: what is published must match a commit');
};
settled();
git(['fetch', '-q', 'origin']);
if (source !== git(['rev-parse', 'origin/main'])) throw new Error('push main first: what is published must match the public source');

const check = (name: string, command: string, args: string[], proof?: string) => new Promise<void>((done, fail) => {
  execFile(command, args, { cwd: root, maxBuffer: 64e6 }, (error, stdout, stderr) => {
    const bad = proof ? !stdout.includes(proof) : error;
    console.log(`${bad ? 'FAIL' : 'pass'}  ${name}`);
    if (bad) fail(new Error(`${name} failed\n${(stdout + stderr).slice(-4000)}`));
    else done();
  });
});
await Promise.all([
  check('types', 'npm', ['run', 'typecheck']),
  check('tests', 'npm', ['test']),
  check('secrets in files', 'gitleaks', ['dir', '.', '--no-banner', '-c', '.gitleaks.toml']),
  check('secrets in history', 'gitleaks', ['git', '.', '--no-banner', '-c', '.gitleaks.toml', '--log-opts=--remotes']),
]);
await check('build', 'npm', ['run', 'build']);
await Promise.all([
  check('browser at 1280 and 375 px', 'npm', ['run', 'e2e']),
  // Without its page check, which needs a sandboxed Chrome, the official tool exits with 1 even when every file passes.
  check('official file check', 'node', ['scripts/official.ts', official, '--files-only'], 'The files meet the Stage 1 criteria'),
  check('seeded faults', 'node', ['scripts/faults.ts', official]),
]);
// A build that rewrites a tracked file means the commit was stale.
settled();

if (flag === '--check') process.exit();
const index = { GIT_INDEX_FILE: join(root, '.git/publish-index') };
rmSync(index.GIT_INDEX_FILE, { force: true });
git(['--work-tree=dist', 'add', '--all', '--force', '.'], index);
const tree = git(['write-tree'], index);
rmSync(index.GIT_INDEX_FILE, { force: true });
const parent = git(['ls-remote', 'origin', 'refs/heads/gh-pages']).split('\t')[0];
if (parent) git(['fetch', '-q', 'origin', 'gh-pages']);
const commit = git(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', `Publish ${source}`]);
git(['push', '-q', 'origin', `${commit}:refs/heads/gh-pages`]);
console.log(`Published ${source.slice(0, 7)} as ${commit}${parent ? `, before it ${parent}` : ''}`);
