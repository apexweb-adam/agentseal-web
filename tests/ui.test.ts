import { describe, expect, it } from 'vitest';
import { diffLines } from '../src/ui/diff.ts';
import { rosettePaths } from '../src/ui/rosette.ts';

describe('diff', () => {
  it('shows changed lines with two lines of context', () => {
    const before = Array.from({ length: 20 }, (_, i) => `line ${i}`);
    const after = before.with(10, 'changed');
    expect(diffLines(before.join('\n'), after.join('\n')).map((l) => l.kind)).toEqual(['gap', 'same', 'same', 'cut', 'add', 'same', 'same', 'gap']);
  });

  it('can be replayed into the new text', () => {
    const [a, b] = ['a\nb\nc\nd\ne', 'a\nx\nc\ne\nf'];
    const lines = diffLines(a, b);
    expect(lines.filter((l) => l.kind !== 'cut').map((l) => l.text).join('\n')).toBe(b);
    expect(lines.filter((l) => l.kind !== 'add').map((l) => l.text).join('\n')).toBe(a);
  });

  it('is empty of changes for equal text', () => {
    expect(diffLines('a\nb', 'a\nb')).toEqual([{ kind: 'gap', text: '2 unchanged lines' }]);
  });
});

describe('rosette', () => {
  it('depends on every run of bytes it is drawn from', () => {
    const seed = Uint8Array.from({ length: 32 }, (_, i) => i * 7);
    expect(rosettePaths(seed)).toEqual(rosettePaths(seed));
    expect(rosettePaths(seed)).toHaveLength(24);
    expect(rosettePaths(seed.with(0, 255))).not.toEqual(rosettePaths(seed));
  });
});
