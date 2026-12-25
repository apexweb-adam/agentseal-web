type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | ((event: Event) => void)>;

const fill = (el: Element, attrs: Attrs, children: Child[]): void => {
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key.startsWith('--')) (el as HTMLElement).style.setProperty(key, String(value));
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children) if (child !== null && child !== undefined && child !== false) el.append(child instanceof Node ? child : String(child));
};

/** Build an element. Text always becomes a text node, so nothing an audited site wrote is parsed as HTML. */
export const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag);
  fill(el, attrs, children);
  return el;
};

export const svg = (tag: string, attrs: Attrs = {}, ...children: Child[]): SVGElement => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  fill(el, attrs, children);
  return el;
};

export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

export const ms = (value: number): string => (value < 10 ? value.toFixed(1) : String(Math.round(value))) + ' ms';
export const bytes = (value: number): string => (value < 1024 ? `${value} B` : `${(value / 1024).toFixed(1)} KB`);
export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

const GLYPHS: Record<string, string> = { pass: 'M3 8.5l3.2 3L13 4.5', info: 'M8 7v5M8 4v.5', warn: 'M8 3.5v5.5M8 12v.5', fail: 'M4 4l8 8M12 4l-8 8', skip: 'M4 8h8' };
export const glyph = (status: string): SVGElement => svg('svg', { class: `glyph ${status}`, viewBox: '0 0 16 16', role: 'img', 'aria-label': { pass: 'Passed', info: 'Note', warn: 'Warning', fail: 'Failed', skip: 'Not reached' }[status] ?? status }, svg('path', { d: GLYPHS[status] ?? GLYPHS.skip! }));

export const copy = async (button: HTMLButtonElement, value: string): Promise<void> => {
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(value);
    button.textContent = 'Copied';
  } catch {
    button.textContent = 'Copy blocked';
  }
  setTimeout(() => (button.textContent = label), 1600);
};
