/** URL admission: decides whether AgentSeal may contact an address, before any request is sent. */

export type UrlVerdict = { ok: true; url: URL } | { ok: false; reason: string };

export interface GuardOptions {
  /** Origins that are allowed whatever their address, such as the page's own origin in development. */
  trustedOrigins?: readonly string[];
}

const V4_BLOCKS: readonly [string, number, string][] = [
  ['0.0.0.0', 8, 'unspecified'],
  ['10.0.0.0', 8, 'private'],
  ['100.64.0.0', 10, 'carrier-grade NAT'],
  ['127.0.0.0', 8, 'loopback'],
  ['169.254.0.0', 16, 'link-local (cloud metadata)'],
  ['172.16.0.0', 12, 'private'],
  ['192.0.0.0', 24, 'reserved'],
  ['192.0.2.0', 24, 'documentation'],
  ['192.88.99.0', 24, '6to4 relay'],
  ['192.168.0.0', 16, 'private'],
  ['198.18.0.0', 15, 'benchmarking'],
  ['198.51.100.0', 24, 'documentation'],
  ['203.0.113.0', 24, 'documentation'],
  ['224.0.0.0', 4, 'multicast'],
  ['240.0.0.0', 4, 'reserved'],
];

const LOCAL_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home.arpa', '.intranet', '.corp'];

const v4ToInt = (ip: string): number | null => {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let out = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part) || Number(part) > 255) return null;
    out = out * 256 + Number(part);
  }
  return out;
};

const v4Problem = (value: number): string | null => {
  for (const [net, bits, label] of V4_BLOCKS) {
    const size = 2 ** (32 - bits);
    const start = v4ToInt(net)!;
    if (value >= start && value < start + size) return label;
  }
  return null;
};

/** Expand an IPv6 literal (no brackets) into eight 16-bit groups. */
const v6Groups = (ip: string): number[] | null => {
  let source = ip.toLowerCase().split('%')[0]!;
  const dotted = source.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const v4 = v4ToInt(dotted[2]!);
    if (v4 === null) return null;
    source = `${dotted[1]}${Math.floor(v4 / 65536).toString(16)}:${(v4 % 65536).toString(16)}`;
  }
  const halves = source.split('::');
  if (halves.length > 2) return null;
  const parse = (half: string) => (half ? half.split(':').map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN)) : []);
  const head = parse(halves[0]!);
  const tail = halves.length === 2 ? parse(halves[1]!) : [];
  const gap = 8 - head.length - tail.length;
  if (halves.length === 2 ? gap < 1 : gap !== 0) return null;
  const groups = [...head, ...Array<number>(Math.max(gap, 0)).fill(0), ...tail];
  return groups.some(Number.isNaN) ? null : groups;
};

const v6Problem = (ip: string): string | null => {
  const g = v6Groups(ip);
  if (!g) return 'malformed IPv6';
  const embedded = (hi: number, lo: number) => v4Problem(hi * 65536 + lo);
  if (g.slice(0, 7).every((x) => x === 0)) return g[7] === 1 ? 'loopback' : g[7] === 0 ? 'unspecified' : 'reserved';
  if (g.slice(0, 4).every((x) => x === 0)) return embedded(g[6]!, g[7]!) ?? 'IPv4-mapped';
  if (g[0] === 0x64 && g[1] === 0xff9b) return embedded(g[6]!, g[7]!) ?? 'NAT64';
  if (g[0] === 0x2002) return embedded(g[1]!, g[2]!) ?? '6to4';
  if ((g[0]! & 0xfe00) === 0xfc00) return 'private';
  if ((g[0]! & 0xffc0) === 0xfe80) return 'link-local';
  if ((g[0]! & 0xff00) === 0xff00) return 'multicast';
  if (g[0] === 0x2001 && g[1]! < 0x200) return 'reserved (Teredo and other special uses)';
  if ((g[0] === 0x2001 && g[1] === 0xdb8) || (g[0] === 0x3fff && g[1]! < 0x1000)) return 'documentation';
  // Only 2000::/3 is handed out for the public internet, so anything else is refused without a rule of its own.
  return (g[0]! & 0xe000) === 0x2000 ? null : 'reserved';
};

/** Say why an IP address is not on the public internet, or null when it is. */
export const addressProblem = (ip: string): string | null => {
  const v4 = v4ToInt(ip);
  return v4 !== null ? v4Problem(v4) : v6Problem(ip);
};

const hostProblem = (host: string): string | null => {
  if (host.includes('..')) return 'malformed host name';
  if (host.startsWith('[')) {
    const problem = v6Problem(host.slice(1, -1));
    return problem && `${problem} address`;
  }
  const v4 = v4ToInt(host);
  if (v4 !== null) {
    const problem = v4Problem(v4);
    return problem && `${problem} address`;
  }
  return host === 'localhost' || !host.includes('.') || LOCAL_SUFFIXES.some((s) => host.endsWith(s)) ? 'local network name' : null;
};

/** Read an address as a browser's URL parser does: it trims, drops tabs and line breaks, and takes a backslash for a slash. */
export const flatAddress = (value: string): string => value.replace(/[\t\n\r]/g, '').replace(/^[\0-\x20]+/, '').replace(/[\0-\x20]+$/, '').replaceAll('\\', '/');

/** Admit only public https URLs. The URL parser has already folded forms such as 0x7f.1 and 2130706433 to dotted IPv4. */
export const checkUrl = (raw: string, options: GuardOptions = {}): UrlVerdict => {
  if (raw.length > 2048) return { ok: false, reason: 'URL is longer than 2,048 characters' };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, reason: 'not a full URL' };
  }
  if (url.username || url.password) return { ok: false, reason: 'URL carries a user name or password' };
  if (options.trustedOrigins?.includes(url.origin)) return { ok: true, url };
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, reason: `${url.protocol} is not https` };
  // The address comes first: "cloud metadata" tells a reader more than "not https".
  const problem = hostProblem(url.hostname.toLowerCase().replace(/\.+$/, ''));
  if (problem) return { ok: false, reason: problem };
  return url.protocol === 'https:' ? { ok: true, url } : { ok: false, reason: 'http: is not https' };
};
