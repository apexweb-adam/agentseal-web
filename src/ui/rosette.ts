/** A guilloche rosette, the engraved pattern on banknotes and passports, drawn from 32 bytes. */
const point = (radius: number, angle: number): string => `${(100 + radius * Math.cos(angle)).toFixed(1)} ${(100 + radius * Math.sin(angle)).toFixed(1)}`;

/** The same bytes always give the same curves, and one changed byte gives visibly different ones. */
export const rosettePaths = (seed: Uint8Array, lines = 12): string[] => {
  const byte = (i: number) => seed[i % seed.length]! / 255;
  const bands = [
    { middle: 61, lobes: 6 + Math.round(byte(0) * 5), swing: 8 + byte(1) * 3, turn: byte(2) },
    { middle: 82, lobes: 13 + Math.round(byte(3) * 8), swing: 9 + byte(4) * 3, turn: byte(5) },
  ];
  return bands.flatMap(({ middle, lobes, swing, turn }, b) =>
    Array.from({ length: lines }, (_, i) => {
      const phase = (i / lines) * Math.PI * 2 + turn * Math.PI;
      const second = 0.6 + byte(6 + b * 9 + i) * 1.8;
      const steps = 360;
      const curve = Array.from({ length: steps }, (_, s) => {
        const angle = (s / steps) * Math.PI * 2;
        return point(middle + swing * Math.sin(lobes * angle + phase) + second * Math.sin((lobes * 2 + 1) * angle - phase), angle);
      });
      return `M${curve.join('L')}Z`;
    }),
  );
};
