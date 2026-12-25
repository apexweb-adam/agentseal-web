/** A guilloche rosette, the engraved pattern on banknotes and passports, drawn from 32 bytes. */
const point = (radius: number, angle: number): string => `${(100 + radius * Math.cos(angle)).toFixed(1)} ${(100 + radius * Math.sin(angle)).toFixed(1)}`;

/** The same bytes always give the same curves, and one changed byte gives visibly different ones. */
export const rosettePaths = (seed: Uint8Array, lines = 9): string[] => {
  const byte = (i: number) => seed[i % seed.length]! / 255;
  const bands = [
    { from: 50, to: 66, lobes: 7 + Math.round(byte(0) * 6), swing: 5 + byte(1) * 5, turn: byte(2) },
    { from: 70, to: 92, lobes: 11 + Math.round(byte(3) * 9), swing: 4 + byte(4) * 4, turn: byte(5) },
  ];
  return bands.flatMap(({ from, to, lobes, swing, turn }, b) =>
    Array.from({ length: lines }, (_, i) => {
      const middle = (from + to) / 2;
      const phase = (i / lines) * Math.PI * 2 + turn * Math.PI;
      const second = 1 + byte(6 + b * 9 + i) * 2.5;
      const steps = 240;
      const curve = Array.from({ length: steps }, (_, s) => {
        const angle = (s / steps) * Math.PI * 2;
        return point(middle + swing * Math.sin(lobes * angle + phase) + second * Math.sin((lobes * 2 + 1) * angle - phase), angle);
      });
      return `M${curve.join('L')}Z`;
    }),
  );
};
