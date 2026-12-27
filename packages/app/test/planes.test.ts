import { describe, expect, it } from 'vitest';
import { fleet } from '../src/places';
import { drawingOf, reachOf, sizeOf, TYPES } from '../src/planes';

/** The places that each part of a path goes through. */
const parts = (path: string) => path.split('M').slice(1).map(p => [...p.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])])), all = (path: string) => parts(path).flat();
/** Above zero when a part is drawn clockwise. */
const turn = (part: number[][]) => part.reduce((s, p, i) => { const q = part[(i + 1) % part.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0);

describe('aircraft seen from above', () => {
  it('have a look of their own, for every type in the fleet', () => { expect([...TYPES].sort()).toEqual(Object.keys(fleet).sort()); for (const kind of ['body', 'small', 'seams', 'light'] as const) expect(new Set(TYPES.map(t => drawingOf(t)[kind])).size, kind).toBe(TYPES.length); });
  it('are as wide for their length as they really are, and the same on both sides', () => {
    for (const t of TYPES) for (const kind of ['body', 'small'] as const) {
      const p = all(drawingOf(t)[kind]), x = p.map(v => v[0]), y = p.map(v => v[1]), { lengthM, spanM } = fleet[t]; expect(p.flat().every(Number.isFinite), t).toBe(true); expect(Math.min(...x), t).toBeCloseTo(-Math.max(...x), 4);
      expect((Math.max(...x) - Math.min(...x)) / (spanM / lengthM), `${t} ${kind}, width`).toBeCloseTo(1, 1.7); expect(Math.min(...y), t).toBeGreaterThanOrEqual(-0.5); expect(Math.max(...y), t).toBeCloseTo(0.5, 2);
    }
  });
  it('have no holes where their parts overlap', () => { for (const t of TYPES) for (const kind of ['body', 'small', 'light'] as const) for (const part of parts(drawingOf(t)[kind])) expect(turn(part), `${t} ${kind}`).toBeGreaterThan(0); });
  it('keep their engines and propellers as small icons: four engines on an A380 and a 747, two on the others', () => { for (const t of TYPES) expect(parts(drawingOf(t).small).length, t).toBe({ A388: 5 + 4, B748: 5 + 4, AT76: 5 + 2 + 2 }[t] ?? 5 + 2); }); // a fuselage, two wings and two halves of a tailplane, and then the engines
  it('are true to scale up close, and further out large enough to see, the longer ones larger', () => {
    const list = TYPES.map(t => fleet[t]).sort((a, b) => a.lengthM - b.lengthM); for (const p of list) expect(sizeOf(p, 4, 20)).toBe(p.lengthM * 4); const far = list.map(p => sizeOf(p, 0.01, 20)); expect(far).toEqual([...far].sort((a, b) => a - b)); expect(far[0]).toBeGreaterThan(15); expect(far.at(-1)).toBeLessThan(30);
    expect(reachOf(fleet.A388, 100)).toBeCloseTo(79.8 / 72.7 * 50, 1); expect(reachOf(fleet.B77W, 100)).toBe(50);
  });
});
