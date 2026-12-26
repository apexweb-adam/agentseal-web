/**
 * Agent Passports: a W3C Verifiable Credential as a compact JWS (ES256, `vc+jwt`), issued under a did:jwk.
 *
 * Anyone can sign anything, so a signature alone proves only that the text was not edited. The audit is
 * deterministic and the passport pins every file by SHA-256, so a verifier fetches the site and works the
 * score out again. A passport that claims more than the site earns fails, whoever signed it.
 */
import { assumeClosed, auditSite, ENGINE } from './audit.ts';
import { b64url, canonical, parseUntrusted, utf8 } from './json.ts';
import type { LoadOptions } from './load.ts';
import { isObject, list, text, type AuditReport, type JsonObject } from './types.ts';

const CONTEXT = 'https://www.w3.org/ns/credentials/v2';
const TYPES = ['VerifiableCredential', 'AgentPassport'];
const ALG = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGN = { name: 'ECDSA', hash: 'SHA-256' } as const;
export const VALID_DAYS = 90;
/** Verifiers read tokens up to `read`. We sign less, so that a copy with an edited claim is still readable and shown as forged. */
const TOKEN = { sign: 90_000, read: 100_000 };

export interface Issuer {
  did: string;
  privateKey: CryptoKey;
}

const didOf = (jwk: JsonWebKey): string => `did:jwk:${b64url.encode(utf8(JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y })))}`;

/** Make a signing identity. By default its private key can never be read back, not even by this page. */
export const createIssuer = async (extractable = false): Promise<Issuer> => {
  const pair = await crypto.subtle.generateKey(ALG, extractable, ['sign', 'verify']);
  return { did: didOf(await crypto.subtle.exportKey('jwk', pair.publicKey)), privateKey: pair.privateKey };
};

export const importIssuer = async (jwk: JsonWebKey): Promise<Issuer> => ({ did: didOf(jwk), privateKey: await crypto.subtle.importKey('jwk', jwk, ALG, false, ['sign']) });

const issuerKey = async (did: string): Promise<CryptoKey> => {
  if (!did.startsWith('did:jwk:')) throw new Error('issuer is not a did:jwk');
  const jwk: unknown = JSON.parse(new TextDecoder().decode(b64url.decode(did.slice(8))));
  if (!isObject(jwk) || jwk.kty !== 'EC' || jwk.crv !== 'P-256') throw new Error('issuer key is not P-256');
  if ('d' in jwk) throw new Error('issuer published a private key');
  return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: text(jwk.x), y: text(jwk.y) }, ALG, false, ['verify']);
};

/** Everything a passport claims about a site. Rebuilding it from a fresh audit must give the same values. */
export const subjectOf = (report: AuditReport): JsonObject => ({
  id: report.site,
  type: 'AgenticWebsite',
  level: report.level,
  score: report.score,
  conformance: report.conformance,
  behavior: report.behavior,
  engine: report.engine,
  manifestDigest: report.manifestDigest,
  linksDigest: report.linksDigest,
  networks: report.networks.map((n) => ({ name: n.name, frontAgent: n.frontAgent, digest: n.digest, capabilities: n.capabilities })),
  openFindings: report.checks.filter((c) => c.status !== 'pass' && c.status !== 'info').map((c) => `${c.id}:${c.status}`),
});

export interface Issued {
  jwt: string;
  claims: JsonObject;
}

export const issuePassport = async (report: AuditReport, issuer: Issuer, now = new Date()): Promise<Issued> => {
  if (report.level === 'refused') throw new Error('AgentSeal does not issue a passport to a refused site');
  const claims: JsonObject = {
    '@context': [CONTEXT],
    id: `urn:uuid:${crypto.randomUUID()}`,
    type: [...TYPES],
    issuer: issuer.did,
    validFrom: now.toISOString(),
    validUntil: new Date(now.getTime() + VALID_DAYS * 86_400_000).toISOString(),
    credentialSubject: subjectOf(report),
  };
  const header = { alg: 'ES256', typ: 'vc+jwt', cty: 'vc', kid: `${issuer.did}#0` };
  const body = `${b64url.encode(utf8(JSON.stringify(header)))}.${b64url.encode(utf8(JSON.stringify(claims)))}`;
  if (body.length > TOKEN.sign) throw new Error('This site lists too many agents and tools to fit in one passport.');
  const signature = new Uint8Array(await crypto.subtle.sign(SIGN, issuer.privateKey, utf8(body)));
  return { jwt: `${body}.${b64url.encode(signature)}`, claims };
};

export const decodePassport = (jwt: string): { header: JsonObject; claims: JsonObject } => {
  const parts = jwt.trim().split('.');
  if (parts.length !== 3 || jwt.length > TOKEN.read) throw new Error('not a compact JWS');
  const [header, claims] = parts.slice(0, 2).map((p) => {
    const parsed = parseUntrusted(new TextDecoder('utf-8', { fatal: true }).decode(b64url.decode(p)));
    if (!parsed.ok) throw new Error(`the header or claims are not usable: ${parsed.reason}`);
    return parsed.value;
  }) as [JsonObject, JsonObject];
  return { header, claims };
};

export interface VerifyStep {
  id: 'format' | 'signature' | 'validity' | 'files' | 'score';
  label: string;
  ok: boolean;
  detail: string;
}

export interface Verification {
  /** `valid`: every step held. `stale`: signed correctly, but the site changed. `invalid`: do not trust it. */
  verdict: 'valid' | 'stale' | 'expired' | 'invalid';
  steps: VerifyStep[];
  claims: JsonObject | null;
  report: AuditReport | null;
}

/** Check signature and dates only, with no network. This proves integrity, not merit. */
export const verifySignature = async (jwt: string, now = new Date()): Promise<Verification> => {
  const steps: VerifyStep[] = [];
  const step = (id: VerifyStep['id'], label: string, ok: boolean, detail: string) => {
    steps.push({ id, label, ok, detail });
    return ok;
  };
  let decoded: ReturnType<typeof decodePassport>;
  try {
    decoded = decodePassport(jwt);
  } catch (error) {
    step('format', 'Format', false, (error as Error).message);
    return { verdict: 'invalid', steps, claims: null, report: null };
  }
  const { header, claims } = decoded;
  const did = text(claims.issuer);
  // The algorithm is fixed here and never taken from the token. An extension marked critical must be understood, and we know none.
  const headed = header.alg === 'ES256' && header.typ === 'vc+jwt' && header.cty === 'vc' && header.kid === `${did}#0` && header.crit === undefined;
  const shaped = headed && list(claims['@context'])[0] === CONTEXT && TYPES.every((t) => list(claims.type).includes(t)) && isObject(claims.credentialSubject);
  // Nobody can hold a passport for a refused site, however honestly it reports the refusal.
  const level = isObject(claims.credentialSubject) ? claims.credentialSubject.level : null;
  const granted = level === 'sealed' || level === 'provisional';
  if (!step('format', 'Format', shaped && granted, !shaped ? 'This is not a W3C credential of type AgentPassport, signed with ES256 under a did:jwk.' : granted ? 'vc+jwt, ES256, did:jwk issuer' : 'It claims no passing level, and a refused site gets no passport.')) return { verdict: 'invalid', steps, claims, report: null };
  let genuine = false;
  try {
    const cut = jwt.trim().lastIndexOf('.');
    genuine = await crypto.subtle.verify(SIGN, await issuerKey(did), b64url.decode(jwt.trim().slice(cut + 1)), utf8(jwt.trim().slice(0, cut)));
  } catch {
    genuine = false;
  }
  if (!step('signature', 'Signature', genuine, genuine ? `P-256 signature by ${did.slice(0, 22)}…` : 'The signature does not match the contents. They were changed after signing.')) return { verdict: 'invalid', steps, claims, report: null };
  const [from, until] = [Date.parse(text(claims.validFrom)), Date.parse(text(claims.validUntil))];
  const inTime = now.getTime() >= from - 60_000 && now.getTime() < until && from < until && until - from <= VALID_DAYS * 86_400_000;
  step('validity', 'Dates', inTime, Number.isNaN(from) || Number.isNaN(until) ? 'no validity dates' : `${text(claims.validFrom).slice(0, 10)} to ${text(claims.validUntil).slice(0, 10)}`);
  return { verdict: inTime ? 'valid' : 'expired', steps, claims, report: null };
};

/** Verify a passport in full: signature, dates, then fetch the site and recompute what it claims. */
export const verifyPassport = async (jwt: string, options: LoadOptions & { site?: string; now?: Date; audit?: (site: string) => Promise<AuditReport> } = {}): Promise<Verification> => {
  const base = await verifySignature(jwt, options.now);
  if (base.verdict !== 'valid') return base;
  const subject = base.claims!.credentialSubject as JsonObject;
  const fail = (id: VerifyStep['id'], label: string, detail: string, verdict: Verification['verdict'], report: AuditReport | null = null): Verification => ({ ...base, verdict, report, steps: [...base.steps, { id, label, ok: false, detail }] });
  // The page that shows a passport says which site it stands for. A genuine passport for another site proves nothing here.
  if (options.site && text(subject.id) !== options.site) return fail('files', 'Files', `This passport was issued to ${text(subject.id)}, not ${options.site}.`, 'invalid');
  if (subject.engine !== ENGINE) return fail('score', 'Score', `Issued by ${text(subject.engine)}. This verifier runs ${ENGINE} and cannot recompute it.`, 'stale');
  let report: AuditReport;
  try {
    report = options.audit ? await options.audit(text(subject.id)) : (await auditSite(text(subject.id), options)).report;
  } catch (error) {
    return fail('files', 'Files', (error as Error).message, 'stale');
  }
  const fresh = subjectOf(report);
  const pins = (s: JsonObject) => canonical([s.manifestDigest ?? null, s.linksDigest ?? null, (Array.isArray(s.networks) ? s.networks : []).map((n) => (isObject(n) ? [n.name ?? null, n.digest ?? null] : n))]);
  if (pins(fresh) !== pins(subject)) return fail('files', 'Files', 'The site\'s agent files changed after this passport was issued.', 'stale', report);
  const files: VerifyStep = { id: 'files', label: 'Files', ok: true, detail: `${report.networks.length + 1 + (report.linksDigest ? 1 : 0)} files match their SHA-256 digests` };
  // On the site's own page a browser cannot see the cross-origin header, so either answer to that one check is consistent.
  const honest = [fresh, ...(report.corsUnseen ? [subjectOf(assumeClosed(report))] : [])].some((s) => canonical(s) === canonical(subject));
  return {
    ...base,
    report,
    verdict: honest ? 'valid' : 'invalid',
    steps: [...base.steps, files, { id: 'score', label: 'Score', ok: honest, detail: honest ? `Recomputed ${String(subject.score)}/100 from the live files${report.corsUnseen ? ', except the cross-origin header, which a browser hides on the site\'s own page' : ''}` : subject.score === report.score ? 'The passport lists results these files do not give.' : `The passport claims ${String(subject.score).slice(0, 12)}/100, but these files earn ${report.score}/100.` }],
  };
};
