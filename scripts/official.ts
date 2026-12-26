/** Runs the official conformance checker, file check and page check, against dist/ on 127.0.0.1. */
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { serve } from './serve.ts';

const [repo, ...flags] = process.argv.slice(2);
if (!repo) throw new Error('usage: node scripts/official.ts <agentic-web checkout> [checker flags]');
const server = await serve(join(import.meta.dirname, '../dist'), 0, '/agentseal-web/');
const checker = spawn('node', [join(resolve(repo), 'conformance/check_site.mjs'), server.url, ...(flags.includes('--files-only') ? [] : ['--local-site', '--scripted-only']), ...flags], { stdio: 'inherit' });
checker.on('exit', (code) => {
  server.close();
  process.exitCode = code ?? 1;
});
