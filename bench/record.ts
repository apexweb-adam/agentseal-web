import { readFileSync, writeFileSync } from 'node:fs';

const FILE = new URL('results.json', import.meta.url);

/** Merge one measurement into bench/results.json, which the page and BENCHMARKS.md read. */
export const record = (part: Record<string, unknown>): void => {
  const now = JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, unknown>;
  writeFileSync(FILE, `${JSON.stringify({ ...now, ...part }, null, 2)}\n`);
};
