import { describe, expect, it } from 'vitest';
import { auditSite, b64url, createIssuer, decodePassport, evaluate, issuePassport, subjectOf, verifyPassport, verifySignature, type JsonObject } from '../packages/validator/src/index.ts';
import { auditWith, BASE, sample, serveFiles, statusOf, type Any } from './helpers.ts';

const issue = async (name: 'meridian' | 'northwind' = 'meridian', now?: Date) => {
  const site = serveFiles(sample(name).files);
  const { report } = await auditSite(BASE, site);
  return { site, report, ...(await issuePassport(report, await createIssuer(), now)) };
};
const encode = (value: unknown) => b64url.encode(new TextEncoder().encode(JSON.stringify(value)));

describe('Agent Passport', () => {
  it('is a W3C credential signed with ES256 under a did:jwk', async () => {
    const { jwt } = await issue();
    const { header, claims } = decodePassport(jwt);
    expect(header).toMatchObject({ alg: 'ES256', typ: 'vc+jwt', kid: `${String(claims.issuer)}#0` });
    expect(claims.type).toEqual(['VerifiableCredential', 'AgentPassport']);
    expect(claims.credentialSubject).toMatchObject({ id: BASE, level: 'sealed', score: 100 });
  });

  it('verifies in full against the live files', async () => {
    const { jwt, site } = await issue();
    const result = await verifyPassport(jwt, site);
    expect(result.verdict).toBe('valid');
    expect(result.steps.map((s) => [s.id, s.ok])).toEqual([['format', true], ['signature', true], ['validity', true], ['files', true], ['score', true]]);
  });

  it('breaks when any character of the claims or signature changes', async () => {
    const { jwt } = await issue();
    const [header, body, signature] = jwt.split('.') as [string, string, string];
    const { claims } = decodePassport(jwt);
    const edited = `${header}.${encode({ ...claims, credentialSubject: { ...(claims.credentialSubject as JsonObject), id: 'https://impostor.example/' } })}.${signature}`;
    const flip = (s: string) => (s[10] === 'A' ? 'B' : 'A');
    const nicked = `${header}.${body}.${signature.slice(0, 10)}${flip(signature)}${signature.slice(11)}`;
    for (const bad of [edited, nicked]) expect((await verifySignature(bad)).verdict).toBe('invalid');
  });

  it('rejects a perfect score signed by someone else, although the signature is genuine', async () => {
    const { report, site } = await issue('northwind');
    const { jwt } = await issuePassport({ ...report, level: 'sealed', score: 100, conformance: 60, behavior: 40 }, await createIssuer());
    expect((await verifySignature(jwt)).verdict).toBe('valid');
    const result = await verifyPassport(jwt, site);
    expect(result.verdict).toBe('invalid');
    expect(result.steps.at(-1)).toMatchObject({ id: 'score', ok: false });
  });

  it('goes stale when the site changes', async () => {
    const { jwt } = await issue();
    const changed = sample('meridian');
    changed.network.tools[0].instructions += ' Be brief.';
    expect((await verifyPassport(jwt, serveFiles(changed.files))).verdict).toBe('stale');
    expect((await verifyPassport(jwt, serveFiles({}))).verdict).toBe('stale');
  });

  it('does not stand for another site', async () => {
    const { jwt, site } = await issue();
    expect((await verifyPassport(jwt, { ...site, site: 'https://other.example/' })).verdict).toBe('invalid');
  });

  it('expires', async () => {
    const { jwt } = await issue('meridian', new Date('2026-01-01'));
    expect((await verifySignature(jwt, new Date('2026-03-01'))).verdict).toBe('valid');
    expect((await verifySignature(jwt, new Date('2026-06-01'))).verdict).toBe('expired');
  });

  it.each([['none', { alg: 'none' }], ['HS256', { alg: 'HS256' }], ['another type', { typ: 'JWT' }], ['another key id', { kid: 'did:jwk:x#0' }]])('refuses a header that asks for %s', async (_, change) => {
    const { jwt } = await issue();
    const [, body, signature] = jwt.split('.');
    expect((await verifySignature(`${encode({ ...decodePassport(jwt).header, ...change })}.${body}.${signature}`)).steps[0]).toMatchObject({ id: 'format', ok: false });
  });

  it.each(['', 'a.b', 'a.b.c', '..', `${'x'.repeat(100_001)}.y.z`])('refuses text that is not a passport', async (text) => {
    expect((await verifySignature(text)).verdict).toBe('invalid');
  });

  it('is never issued to a refused site', async () => {
    const { report } = await auditSite(BASE, serveFiles(sample('relay').files));
    await expect(issuePassport(report, await createIssuer())).rejects.toThrow(/refused/);
  });

  /** Sign any claims with a genuine key, as a stranger's tool would. */
  const signRaw = async (claims: JsonObject, header: JsonObject = {}) => {
    const { did, privateKey } = await createIssuer();
    const body = `${encode({ alg: 'ES256', typ: 'vc+jwt', cty: 'vc', kid: `${did}#0`, ...header })}.${encode({ ...claims, issuer: did })}`;
    return `${body}.${b64url.encode(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(body))))}`;
  };

  it('never holds for a refused site, even when it reports the refusal honestly', async () => {
    const { claims } = await issue();
    const site = serveFiles(sample('relay').files);
    const { report } = await auditSite(BASE, site);
    const jwt = await signRaw({ ...claims, credentialSubject: subjectOf(report) });
    for (const result of [await verifyPassport(jwt, site), await verifySignature(jwt)]) expect(result.verdict).toBe('invalid');
  });

  it('refuses a signed token that is not an Agent Passport credential', async () => {
    const { claims } = await issue();
    expect((await verifySignature(await signRaw(claims))).verdict).toBe('valid');
    for (const change of [{ '@context': ['https://example.com/x'] }, { type: ['VerifiableCredential'] }]) expect((await verifySignature(await signRaw({ ...claims, ...change }))).verdict).toBe('invalid');
    expect((await verifySignature(await signRaw(claims, { cty: 'JWT' }))).verdict).toBe('invalid');
    expect((await verifySignature(await signRaw(claims, { crit: ['b64'], b64: true }))).verdict).toBe('invalid');
  });

  it('does not outlast its 90 days or end before it starts, whatever its signer writes', async () => {
    const { claims } = await issue();
    const now = Date.now();
    for (const [from, until] of [[now, now + 91 * 86_400_000], [now + 30_000, now + 10_000]] as const) expect((await verifySignature(await signRaw({ ...claims, validFrom: new Date(from).toISOString(), validUntil: new Date(until).toISOString() }))).verdict).toBe('expired');
  });

  it('refuses claims nested too deep to read, without crashing', async () => {
    const { claims } = await issue();
    const subject = JSON.stringify(claims.credentialSubject).replace(/}$/, `,"x":${'['.repeat(3000)}${']'.repeat(3000)}}`);
    const { did, privateKey } = await createIssuer();
    const { credentialSubject: _, ...rest } = claims;
    const text = JSON.stringify({ ...rest, issuer: did }).replace(/}$/, `,"credentialSubject":${subject}}`);
    const body = `${encode({ alg: 'ES256', typ: 'vc+jwt', cty: 'vc', kid: `${did}#0` })}.${b64url.encode(new TextEncoder().encode(text))}`;
    const jwt = `${body}.${b64url.encode(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, new TextEncoder().encode(body))))}`;
    expect((await verifyPassport(jwt, serveFiles(sample('meridian').files))).verdict).toBe('invalid');
  });

  it('holds whatever order another tool writes its properties in', async () => {
    const { claims, site } = await issue();
    const reversed = (v: unknown): unknown => (Array.isArray(v) ? v.map(reversed) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reversed(x)])) : v);
    expect((await verifyPassport(await signRaw(reversed(claims) as JsonObject), site)).verdict).toBe('valid');
  });

  it('goes stale when links.json changes, appears or disappears', async () => {
    const { jwt } = await issue();
    const { files } = sample('meridian');
    const { [`${BASE}links.json`]: _, ...without } = files;
    expect((await verifyPassport(jwt, serveFiles({ ...files, [`${BASE}links.json`]: { networks: { other: { x: 'https://other.example/net' } } } }))).verdict).toBe('stale');
    expect((await verifyPassport(jwt, serveFiles(without))).verdict).toBe('stale');
  });

  it('is stale, not invalid, when links.json does not arrive this time', async () => {
    const { [`${BASE}links.json`]: _, ...files } = sample('meridian').files;
    const site = serveFiles(files);
    const { jwt } = await issuePassport((await auditSite(BASE, site)).report, await createIssuer());
    const late = { ...site, fetch: async (url: string, init: { signal: AbortSignal }) => { if (url.endsWith('links.json')) throw new DOMException('late', 'TimeoutError'); return site.fetch(url, init); } };
    expect((await verifyPassport(jwt, late)).verdict).toBe('stale');
  });

  it('is never issued at a size that verifiers do not read', async () => {
    const { report } = await issue();
    const sized = (count: number) => ({ ...report, networks: [{ ...report.networks[0]!, capabilities: Array.from({ length: count }, (_, i) => `capability_number_${i}`) }] });
    const { jwt } = await issuePassport(sized(2000), await createIssuer());
    expect((await verifySignature(jwt)).verdict).toBe('valid');
    await expect(issuePassport(sized(4000), await createIssuer())).rejects.toThrow('too many agents');
  });

  it('pins each file when two networks share a name', async () => {
    const site = sample('meridian');
    site.manifest.networks.push({ ...site.manifest.networks[0], hocon: './second.json' });
    site.files[`${BASE}second.json`] = structuredClone(site.network);
    const { report } = await auditSite(BASE, serveFiles(site.files));
    const { jwt } = await issuePassport(report, await createIssuer());
    (site.files[`${BASE}second.json`] as Any).max_steps = 3;
    expect((await verifyPassport(jwt, serveFiles(site.files))).verdict).toBe('stale');
  });

  it('holds on the site\'s own page, where a browser hides the cross-origin header', async () => {
    const unseen = async (headers: Record<string, string>) => {
      const site = serveFiles(sample('meridian').files, headers);
      const { report, bundle } = await auditSite(BASE, site);
      const { jwt } = await issuePassport(report, await createIssuer());
      for (const file of [bundle.manifest, ...bundle.networks.map((n) => n.file)]) file.cors = 'unseen';
      return { report, own: await evaluate(bundle), jwt, site };
    };
    for (const headers of [{ 'access-control-allow-origin': '*' }, {}] as Record<string, string>[]) {
      const { jwt, own, report } = await unseen(headers);
      expect((await verifyPassport(jwt, { audit: async () => own })).verdict).toBe('valid');
      const { jwt: inflated } = await issuePassport({ ...report, score: report.score - 1 }, await createIssuer());
      expect((await verifyPassport(inflated, { audit: async () => own })).verdict).toBe('invalid');
    }
  });

  it('counts a cross-origin header only when it admits the caller', async () => {
    for (const [value, status] of [['*', 'pass'], ['https://caller.example', 'pass'], ['https://someone-else.example', 'fail']] as const)
      expect(statusOf(await auditWith(() => {}, { 'access-control-allow-origin': value }), 'manifest.cors')).toBe(status);
  });

  it('keeps its private key out of reach', async () => {
    const { privateKey } = await createIssuer();
    await expect(crypto.subtle.exportKey('jwk', privateKey)).rejects.toThrow();
  });
});
