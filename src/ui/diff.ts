export interface DiffLine {
  kind: 'same' | 'cut' | 'add' | 'gap';
  text: string;
}

const MAX_CELLS = 4_000_000;

/** Line diff with two lines of context. Long unchanged runs collapse to a gap. */
export const diffLines = (before: string, after: string): DiffLine[] => {
  const a = before.split('\n');
  const b = after.split('\n');
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a.at(-1 - tail) === b.at(-1 - tail)) tail++;
  const [x, y] = [a.slice(head, a.length - tail), b.slice(head, b.length - tail)];
  const all: DiffLine[] = a.slice(0, head).map((text) => ({ kind: 'same', text }));
  if (x.length * y.length > MAX_CELLS) all.push(...x.map((text) => ({ kind: 'cut' as const, text })), ...y.map((text) => ({ kind: 'add' as const, text })));
  else {
    const width = y.length + 1;
    const table = new Uint32Array((x.length + 1) * width);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) table[i * width + j] = x[i] === y[j] ? table[(i + 1) * width + j + 1]! + 1 : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
    let [i, j] = [0, 0];
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) (all.push({ kind: 'same', text: x[i]! }), i++, j++);
      else if (i < x.length && (j === y.length || table[(i + 1) * width + j]! >= table[i * width + j + 1]!)) all.push({ kind: 'cut', text: x[i++]! });
      else all.push({ kind: 'add', text: y[j++]! });
    }
  }
  all.push(...a.slice(a.length - tail).map((text) => ({ kind: 'same' as const, text })));

  const near = all.map((_, i) => all.slice(Math.max(0, i - 2), i + 3).some((line) => line.kind !== 'same'));
  const out: DiffLine[] = [];
  for (let i = 0; i < all.length; i++) {
    if (near[i]) out.push(all[i]!);
    else if (out.at(-1)?.kind !== 'gap') {
      let end = i;
      while (end < all.length && !near[end]) end++;
      out.push({ kind: 'gap', text: `${end - i} unchanged ${end - i === 1 ? 'line' : 'lines'}` });
      i = end - 1;
    }
  }
  return out;
};
