export type Json = null | boolean | number | string | Json[] | JsonObject;
export type JsonObject = { [key: string]: Json };

export type Status = 'pass' | 'warn' | 'fail' | 'info' | 'skip';
export type Group = 'conformance' | 'behavior';
export type Level = 'sealed' | 'provisional' | 'refused';

/** A concrete edit that would clear a finding, addressed by JSON path segments. */
export interface Fix {
  file: 'manifest' | 'network' | 'links';
  network?: string;
  path: (string | number)[];
  op: 'set' | 'remove';
  value?: Json;
  note: string;
}

export interface Finding {
  status: Exclude<Status, 'skip'>;
  message: string;
  /** Where in the published file, e.g. `tools[1].instructions`. */
  at?: string;
  /** Untrusted text quoted from the site. Render as text only. */
  evidence?: string;
  fix?: Fix;
}

export interface CheckResult {
  id: string;
  group: Group;
  title: string;
  spec: string;
  weight: number;
  earned: number;
  status: Status;
  critical: boolean;
  findings: Finding[];
}

export interface LoadedFile {
  role: 'manifest' | 'links' | 'network';
  url: string;
  status: number;
  bytes: number;
  text: string;
  json: JsonObject | null;
  digest: string;
  ms: number;
  /**
   * `open`: any origin may read it. `reader`: this origin could. `closed`: other sites cannot.
   * `unseen`: read from the site's own page, where a browser asks for no permission. `unknown`: not read.
   */
  cors: 'open' | 'reader' | 'closed' | 'unseen' | 'unknown';
  error?: string;
  /** The file was served, or may have been, but we could not judge it. A caller with other limits might still read it. */
  unjudged?: boolean;
}

export interface NetworkEntry {
  name: string;
  frontMan: string;
  file: LoadedFile;
  /** The manifest entry exactly as published. */
  entry: JsonObject;
}

export interface SiteBundle {
  base: string;
  manifest: LoadedFile;
  links: LoadedFile | null;
  networks: NetworkEntry[];
}

export interface Timings {
  fetchMs: number;
  validateMs: number;
  handshakeMs: number;
}

export interface AuditReport {
  engine: string;
  site: string;
  level: Level;
  score: number;
  conformance: number;
  behavior: number;
  checks: CheckResult[];
  networks: { name: string; frontAgent: string; digest: string; agents: string[]; capabilities: string[] }[];
  manifestDigest: string;
  /** null when the site publishes no usable links.json. */
  linksDigest: string | null;
  /** True when the audit ran on the site's own page, so the cross-origin header could not be judged. */
  corsUnseen: boolean;
  transcript: import('./handshake.ts').HandshakeStep[];
  timings: Timings;
}

export const isObject = (v: unknown): v is JsonObject => v !== null && typeof v === 'object' && !Array.isArray(v);
export const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
export const list = (v: unknown): Json[] => (Array.isArray(v) ? (v as Json[]) : []);
