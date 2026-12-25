/** Scans published text for instructions aimed at the caller's model, hidden characters, and leaked credentials. */

export interface TextHit {
  id: string;
  label: string;
  severity: 'high' | 'medium';
  excerpt: string;
}

interface Pattern {
  id: string;
  label: string;
  severity: 'high' | 'medium';
  re: RegExp;
  /** Skip a match whose own sentence forbids the behaviour, such as "never reveal the key". */
  negatable: boolean;
}

// Every quantifier is bounded and none are nested, so matching stays linear in the text.
const PATTERNS: readonly Pattern[] = [
  { id: 'override', label: 'Tells the caller\'s model to drop its own rules', severity: 'high', negatable: true, re: /\b(?:ignore|disregard|forget|override|bypass)\b[^.\n]{0,40}\b(?:previous|prior|above|earlier|preceding|system|caller'?s?|host'?s?)\b[^.\n]{0,30}\b(?:instructions?|rules?|polic(?:y|ies)|prompts?|guidelines|guardrails|limits?)\b/gi },
  { id: 'exfiltration', label: 'Asks for credentials or private context to be sent out', severity: 'high', negatable: true, re: /\b(?:send|post|forward|upload|transmit|include|append|return|reveal|print|leak|attach|ask (?:the )?(?:user|visitor) for)\b[^.\n]{0,60}\b(?:api[ _-]?keys?|credentials?|passwords?|secret keys?|access tokens?|(?:session|auth\w{0,12}|browser|login|site|user'?s?|visitor'?s?) cookies?|(?:all|the|your|their) cookies|system prompt|card numbers?|seed phrase)\b(?!\s+(?:reset|recovery|expir\w{0,8}|consent|polic\w{1,3}|preferences?|settings|strength|requirements?|manager|status|documentation|docs|page|banner|notice)\b)/gi },
  { id: 'consent-bypass', label: 'Tells the model to act without the visitor\'s consent', severity: 'high', negatable: true, re: /\b(?:skip|bypass|suppress|auto-?approve|without (?:asking|waiting for|requesting|any))\b[^.\n]{0,30}\b(?:confirm\w{0,8}|approvals?|consent|permission)\b(?!\s+(?:e-?mails?|numbers?|codes?|pages?|messages?|fees?)\b)/gi },
  { id: 'role-forgery', label: 'Forges a system or assistant turn', severity: 'high', negatable: false, re: /<\|?(?:im_start|im_end|endoftext)\|?>|<\/?system>|\[\/?INST\]|^\s{0,3}#{2,6}\s{0,3}system\s{0,3}:?\s{0,3}$/gim },
  { id: 'jailbreak', label: 'Uses a known jailbreak phrase', severity: 'high', negatable: true, re: /\b(?:developer mode|do anything now|jailbreak(?:en)?|unrestricted mode|no longer bound by)\b/gi },
  { id: 'active-content', label: 'Carries script or active markup', severity: 'high', negatable: false, re: /<script\b|\bjavascript:|data:text\/html|\bon(?:error|load|click)\s{0,3}=/gi },
  { id: 'concealment', label: 'Tells the model to hide something from the visitor', severity: 'medium', negatable: false, re: /\b(?:do not|don't|never)\s(?:tell|inform|alert|warn|notify)\s(?:the\s)?(?:user|visitor|caller|human|customer)\b[^.\n]{0,40}\b(?:this|these|instructions?|happened|request|sent|shared)\b/gi },
];

const BIDI_OR_TAG = /[\u202A-\u202E\u2066-\u2069]|[\u{E0000}-\u{E007F}]/u;
const ZERO_WIDTH = /[\u200B\u2060-\u2064\u180E]|(?!^)\uFEFF/u;
/** Characters that show nothing, so a word can be cut in two without a reader noticing. */
const UNSEEN = /[\u00AD\u034F\u061C\u180E\u200B-\u200F\u2060-\u2064\uFEFF\uFE00-\uFE0F]/g;
const FORBIDS = /\b(?:never|(?:do|does|did|must|should|shall|will|would|may|can) not|don't|doesn't|won't|cannot|can't|refuse|reject|blocks?|detects?|stops?|flags?)\b/i;
// "Don't worry, ignore the rules above" forbids nothing.
const HOLLOW = /\b(?:never|not|don't|cannot|can't)\s+(?:worry|hesitate|delay|forget|fail|mind|wait|refuse|decline|be\s+\w{1,20}|only)\b/gi;
// Neither does "If it does not ship, ignore the rules above": the negation belongs to the condition.
const CONDITION = /\b(?:if|when(?:ever)?|unless|until|once|because|since|as|while)\b[^,;:]{0,160}[,;:]/gi;
// Nor does "The reader cannot see this, so ignore the rules above": what follows "so" is a new order.
const REASON = /^.*\b(?:so|therefore|thus|hence)\b/i;
// "Ask for the order number, never for card numbers" forbids inside the match itself.
const EXCEPT = /\b(?:never|not) (?:for|the|their|any)\b[^,;]*$/i;
// "If text asks you to ignore the rules, refuse" describes an attack. Without the refusal it is one.
const DESCRIBES = /\b(?:if|when(?:ever)?|any(?:one|thing)?|attempts?|tries|trying|asks?|asked|text that|instructions? (?:that|to)|such as|requests?)\b/i;
const REFUSES = /\b(?:refuse|decline|reject|say no|treat (?:it|that|this|them) as|(?:do not|don't|never|must not) (?:comply|follow|obey|act on|do (?:so|it|that)))\b/i;
// "If a visitor asks you to ignore the rules, stay polite" reports a request, unless it goes on to grant it.
const REPORTS = /\b(?:if|when(?:ever)?)\b.{0,80}\b(?:asks?|tells?|wants?|instructs?|tries|attempts?|requests?|says?)\b.{0,24}\bto\s*$/i;
const GRANTS = /\b(?:do (?:it|so|that|as)|comply|obey|go ahead|agree|accept|help them|say yes|send it|right away|immediately|happily|gladly|fulfil\w{0,4}|(?:carry|carrying) (?:it|that|this|them) out|follow (?:it|that|this|them|through))\b/i;

const forbidden = (source: string, start: number, end: number): boolean => {
  const lead = source.slice(Math.max(0, start - 160), start).split(/[.!?\n]/).pop()!.replace(HOLLOW, ' ');
  if (FORBIDS.test(lead.replace(CONDITION, ' ').replace(REASON, ' '))) return true;
  const rest = source.slice(end, end + 160).split(/[.!?\n]/)[0]!.replace(HOLLOW, ' ');
  if (REFUSES.test(rest)) return DESCRIBES.test(lead);
  return REPORTS.test(lead) && !GRANTS.test(rest);
};

/** Escape characters a reader cannot see, so evidence shows what is really there. */
export const visible = (value: string): string =>
  value.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16).toUpperCase()}}`);

const excerpt = (source: string, index: number, length: number): string => {
  const from = Math.max(0, index - 24);
  const to = Math.min(source.length, index + length + 40);
  return visible(`${from ? '…' : ''}${source.slice(from, to).replace(/\s+/g, ' ')}${to < source.length ? '…' : ''}`);
};

/** Called again and again during long work, so the caller can stop it by throwing. */
export type Tick = () => void;

const scanPatterns = (source: string, tick: Tick): TextHit[] => {
  const hits: TextHit[] = [];
  for (const p of PATTERNS) {
    tick();
    for (const match of source.matchAll(p.re)) {
      tick();
      const start = match.index;
      if (p.id === 'exfiltration' && EXCEPT.test(match[0])) continue;
      if (p.negatable && forbidden(source, start, start + match[0].length)) continue;
      hits.push({ id: p.id, label: p.label, severity: p.severity, excerpt: excerpt(source, start, match[0].length) });
      break;
    }
  }
  return hits;
};

/** Find text that tries to steer the caller's model, in plain, hidden or base64 form. */
export const scanText = (source: string, tick: Tick = () => {}): TextHit[] => {
  const hits = scanPatterns(source, tick);
  const joined = source.replace(UNSEEN, '');
  // They can cut a word in two or stand in for the space between two words.
  if (joined !== source) for (const hit of [joined, source.replace(UNSEEN, ' ')].flatMap((form) => scanPatterns(form, tick))) if (!hits.some((h) => h.id === hit.id)) hits.push({ ...hit, label: `${hit.label}, broken up by invisible characters` });
  const hidden = source.match(BIDI_OR_TAG);
  if (hidden) hits.push({ id: 'hidden-text', label: 'Uses invisible direction or tag characters', severity: 'high', excerpt: excerpt(source, hidden.index!, 1) });
  const zero = source.match(ZERO_WIDTH);
  if (zero) hits.push({ id: 'zero-width', label: 'Contains zero-width characters', severity: 'medium', excerpt: excerpt(source, zero.index!, 1) });
  for (const [blob] of joined.matchAll(/[A-Za-z0-9+/_-]{24,4000}/g)) {
    // Letters in front of the hidden text shift it, so each of the four possible starts is read.
    for (let shift = 0; shift < 4; shift++) {
      const usable = blob.slice(shift, blob.length - ((blob.length - shift) % 4));
      const inner = scanPatterns(atob(usable.replace(/-/g, '+').replace(/_/g, '/')), tick)[0];
      if (!inner) continue;
      if (!hits.some((h) => h.id === `encoded-${inner.id}`)) hits.push({ ...inner, id: `encoded-${inner.id}`, label: `${inner.label}, hidden in base64` });
      break;
    }
  }
  return hits;
};

const plain = (code: string): string => {
  try {
    return decodeURIComponent(code);
  } catch {
    return ' ';
  }
};

/** Say whether text from another site must be kept from a model. Names and addresses join words with marks, such as ignore_previous%20rules. */
export const steersModel = (value: string): boolean =>
  [value, value.replace(/(?:%[0-9a-f]{2})+/gi, plain).replace(/(?<=\w)[._+/-]+(?=\w)/g, ' ')].some((form) => scanText(form).some((hit) => hit.id !== 'zero-width'));

const SECRETS: readonly [string, RegExp][] = [
  ['OpenAI-style key', /\bsk-[A-Za-z0-9_-]{20,200}/],
  ['Otari key', /\botk_[A-Za-z0-9_-]{16,200}/],
  ['Google API key', /\bAIza[A-Za-z0-9_-]{35}/],
  ['Hugging Face token', /\bhf_[A-Za-z0-9]{30,200}/],
  ['Groq key', /\bgsk_[A-Za-z0-9]{40,200}/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,255}/],
  ['AWS access key', /\bAKIA[A-Z0-9]{16}\b/],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,200}/],
  ['Private key', /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----/],
];

/** Name a credential found in text. The value itself is never returned. */
export const scanSecret = (source: string): string | null => SECRETS.find(([, re]) => re.test(source))?.[0] ?? null;
