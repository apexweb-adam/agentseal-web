import { createIssuer, issuePassport, loadSite, verifyPassport, type AuditReport, type Issuer, type JsonObject, type Repair, type SiteBundle, type Verification } from '../packages/validator/src/index.ts';
import type { AuditDone, AuditJob } from './audit.worker.ts';
import workerUrl from './audit.worker.ts?worker&url';

export const BASE = new URL('./', document.baseURI).href;
export const TRUSTED = [location.origin];
export const SAMPLES = {
  meridian: { title: 'Meridian Outfitters', note: 'A shop that conforms' },
  northwind: { title: 'Northwind Courier', note: 'Schema drift, missing agent' },
  relay: { title: 'Relay Rewards', note: 'Injection, private endpoints' },
} as const;
export type SampleId = keyof typeof SAMPLES;

export const STAGES = ['fetch', 'validate', 'handshake', 'score', 'passport'] as const;
export type Stage = (typeof STAGES)[number];
export type StageState = { status: 'waiting' | 'running' | 'done' | 'stopped'; ms?: number; note?: string };

export interface Passport {
  jwt: string;
  /** The passport as issued, kept so a tampered copy can be restored. */
  original: string;
  claims: JsonObject;
  signMs: number;
}

export interface Bench {
  input: string;
  phase: 'empty' | 'busy' | 'ready' | 'error';
  stages: Record<Stage, StageState>;
  error: string | null;
  bundle: SiteBundle | null;
  report: AuditReport | null;
  repair: { repairs: Repair[]; report: AuditReport } | null;
  passport: Passport | null;
  verification: (Verification & { ms: number }) | null;
}

const waiting = (): Record<Stage, StageState> => ({ fetch: { status: 'waiting' }, validate: { status: 'waiting' }, handshake: { status: 'waiting' }, score: { status: 'waiting' }, passport: { status: 'waiting' } });
const empty = (): Bench => ({ input: '', phase: 'empty', stages: waiting(), error: null, bundle: null, report: null, repair: null, passport: null, verification: null });

const policy = globalThis.trustedTypes?.createPolicy('agentseal', {
  createScriptURL: (url: string) => {
    if (new URL(url, location.href).origin !== location.origin) throw new TypeError('refused script URL');
    return url;
  },
});

const WORKER_LIMIT_MS = 10_000;

/** Run one audit in a fresh worker, and kill it if the site's files keep it busy too long. */
const auditInWorker = (job: AuditJob, signal: AbortSignal): Promise<Extract<AuditDone, { ok: true }>> =>
  new Promise((resolve, reject) => {
    const worker = new Worker((policy?.createScriptURL(workerUrl) ?? workerUrl) as string, { type: 'module' });
    const end = (finish: () => void) => {
      clearTimeout(timer);
      worker.terminate();
      signal.removeEventListener('abort', cancel);
      finish();
    };
    const cancel = () => end(() => reject(signal.reason));
    const timer = setTimeout(() => end(() => reject(new Error(`The audit was stopped after ${WORKER_LIMIT_MS / 1000} seconds.`))), WORKER_LIMIT_MS);
    signal.addEventListener('abort', cancel);
    worker.onmessage = ({ data }: MessageEvent<AuditDone>) => end(() => (data.ok ? resolve(data) : reject(new Error(data.error))));
    worker.onerror = (event) => end(() => reject(new Error(event.message || 'The audit worker did not start.')));
    worker.postMessage(job);
  });

const timed = async <T>(work: () => Promise<T>): Promise<[T, number]> => {
  const started = performance.now();
  return [await work(), performance.now() - started];
};

type Listener = (bench: Bench) => void;

export class Studio {
  bench: Bench = empty();
  private readonly listeners = new Set<Listener>();
  private running = new AbortController();
  private issuer: Issuer | null = null;

  subscribe(listener: Listener): void {
    this.listeners.add(listener);
    listener(this.bench);
  }

  private set(patch: Partial<Bench>): void {
    this.bench = { ...this.bench, ...patch };
    for (const listener of this.listeners) listener(this.bench);
  }

  private stage(name: Stage, state: StageState): void {
    this.set({ stages: { ...this.bench.stages, [name]: state } });
  }

  static address(input: string): string {
    const id = input.trim().toLowerCase();
    if (Object.hasOwn(SAMPLES, id)) return `${BASE}samples/${id}/`;
    return id === 'agentseal' || id === 'self' ? BASE : input;
  }

  /** Fetch, validate, shake hands and score. A newer audit replaces one still running. */
  async inspect(input: string): Promise<AuditReport> {
    this.running.abort(new DOMException('replaced by a newer audit', 'AbortError'));
    const { signal } = (this.running = new AbortController());
    this.set({ ...empty(), input, phase: 'busy', stages: { ...waiting(), fetch: { status: 'running' } } });
    let at: Stage = 'fetch';
    try {
      const [bundle, fetchMs] = await timed(() => loadSite(Studio.address(input), { trustedOrigins: TRUSTED }));
      signal.throwIfAborted();
      const files = 1 + bundle.networks.length + (bundle.links ? 1 : 0);
      this.set({ bundle });
      this.stage('fetch', { status: 'done', ms: fetchMs, note: `${files} files` });
      at = 'validate';
      this.stage('validate', { status: 'running' });
      const { report, repair } = await auditInWorker({ bundle, trustedOrigins: TRUSTED }, signal);
      const failed = report.checks.filter((c) => c.status === 'fail').length;
      const settled = report.checks.find((c) => c.id === 'handshake.completes')?.status === 'pass';
      this.set({
        report, repair, phase: 'ready',
        stages: {
          ...this.bench.stages,
          validate: { status: 'done', ms: report.timings.validateMs, note: failed ? `${failed} failed` : 'no failures' },
          handshake: { status: settled ? 'done' : 'stopped', ms: report.timings.handshakeMs, note: settled ? 'settled' : 'refused' },
          score: { status: 'done', note: `${report.score}/100` },
          passport: report.level === 'refused' ? { status: 'stopped', note: 'withheld' } : { status: 'waiting' },
        },
      });
      return report;
    } catch (error) {
      if (!signal.aborted) {
        this.stage(at, { status: 'stopped', note: 'stopped' });
        this.set({ phase: 'error', error: (error as Error).message });
      }
      throw error;
    }
  }

  async issue(): Promise<Passport> {
    const { report } = this.bench;
    if (!report) throw new Error('Audit a site first.');
    if (report.level === 'refused') throw new Error('This site was refused, so it gets no passport.');
    this.issuer ??= await createIssuer();
    const [issued, signMs] = await timed(() => issuePassport(report, this.issuer!));
    if (this.bench.report !== report) throw new Error('Another audit replaced this one before the passport was signed.');
    const passport = { ...issued, original: issued.jwt, signMs };
    this.set({ passport, verification: null });
    this.stage('passport', { status: 'done', ms: signMs, note: 'signed' });
    return passport;
  }

  async verify(): Promise<Verification & { ms: number }> {
    const { passport } = this.bench;
    if (!passport) throw new Error('There is no passport to verify yet.');
    const [result, ms] = await timed(() => verifyPassport(passport.jwt, { trustedOrigins: TRUSTED }));
    const verification = { ...result, ms };
    if (this.bench.passport?.jwt === passport.jwt) this.set({ verification });
    return verification;
  }

  /** Swap in an edited passport. The signature is left as it was, so verification must catch it. */
  replacePassport(jwt: string): void {
    if (this.bench.passport) this.set({ passport: { ...this.bench.passport, jwt }, verification: null });
  }

  /** The one-click path: everything from fetch to a verified passport. */
  async run(input: string): Promise<void> {
    const report = await this.inspect(input);
    if (report.level === 'refused' || this.bench.report !== report) return;
    await this.issue();
    await this.verify();
  }
}
