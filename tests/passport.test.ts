import { describe, expect, it } from 'vitest';
import { auditSite, b64url, createIssuer, decodePassport, issuePassport, verifyPassport, verifySignature, type JsonObject } from '../packages/validator/src/index.ts';
import { BASE, sample, serveFiles } from './helpers.ts';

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

  it('keeps its private key out of reach', async () => {
    const { privateKey } = await createIssuer();
    await expect(crypto.subtle.exportKey('jwk', privateKey)).rejects.toThrow();
  });
});
