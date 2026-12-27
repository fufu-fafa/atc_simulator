// Routes are looked for in a hurry: what is known is kept, and what cannot matter is left out. Here every shortcut is compared with the long way round.
import { describe, expect, it } from 'vitest';
import { Ground, random, Tower, type Mover, type Path, type TowerFlight, type TowerPlan } from '../src';
import { airport, fleet, grounds, net, rules, towers } from './dubai';

/** What is private in the network and in the traffic on it, for a look behind the scenes. */
type Costs = (w: { id: number }) => number; interface Start { way: number; cost: number }
const inner = net as unknown as { search(from: Start[], goal: (w: { id: number }) => boolean, price: Costs): number[] | null; costsIn(runway: string, likes: undefined, crossing?: string): Costs; costsOut(runway: string, goals: number[]): Costs; lanes(stand: string): Start[]; wayOut(runway: string, stand: string, entry: number): number[] | null; canReach(runway: string, stand: string, entry: number): boolean };
/** The ground a route goes over. Some pieces of taxiway are in the data twice, and either will do. */
const over = (ways: number[] | null) => ways?.map(id => `${net.ways[id].from}>${net.ways[id].to} ${net.ways[id].length.toFixed(2)}`) ?? null;
const stands = [...net.stands.keys()], plan = (callsign: string, runway: string, at: number, gate = ''): TowerPlan => ({ callsign, type: 'B738', runway, at, arriving: !gate, gate, spoken: callsign, terminal: 'T2' });

describe('one search back from the goal', () => {
  it('finds the same way in from every exit as a search of its own', () => {
    let n = 0; for (const stand of stands.filter((_, i) => i % 17 === 0)) for (const by of rules.crossings['30L']) for (const x of net.exits('30L')) { const goal = net.stands.get(stand)!.way, one = inner.search([{ way: x.way, cost: 0 }], w => w.id === goal, inner.costsIn('30L', undefined, by)); expect(over(net.wayIn('30L', x.way, stand, by)), `${stand} by ${by}`).toEqual(over(one)); if (one) n++; } expect(n).toBeGreaterThan(300);
  });
  it('and the same way out to every holding point', () => {
    let n = 0; for (const stand of stands.filter((_, i) => i % 7 === 0)) for (const runway of ['30R', '12L']) for (const { way } of net.entries(runway)) { if (!inner.canReach(runway, stand, way)) continue; const one = inner.search(inner.lanes(stand), w => w.id === way, inner.costsOut(runway, [way])); expect(over(inner.wayOut(runway, stand, way)), `${stand} to ${runway}`).toEqual(over(one)); n++; } expect(n).toBeGreaterThan(50);
  });
});

describe('a landing', () => {
  it('looks at a few of the ways off the runway, takes the best one, and would find all the others in their order', () => {
    for (const seed of [1, 2, 3]) {
      const s = new Tower(airport, net, rules, towers[0], fleet, [plan('FDB1', '30L', 100)], seed, false); while (!s.find('FDB1')) s.step(); s.command('FDB1', [{ land: true }]); const f = s.find('FDB1')!, { arrive } = net; let built = 0;
      net.arrive = function (this: typeof net, ...a: Parameters<typeof arrive>) { built++; return arrive.apply(this, a); }; let first: Path;
      try { while (f.stage !== 'landing') s.step(); expect(built).toBeGreaterThan(0); expect(built, 'ways worked out in full').toBeLessThan(15); first = f.mover!.path; } finally { net.arrive = arrive; }
      const ways = (s as unknown as { waysFrom(f: TowerFlight): { best(tried?: Set<unknown>): { path: Path; cost: number } | null } }).waysFrom(f), tried = new Set<unknown>(), costs: number[] = []; expect(ways.best()!.path.ways).toEqual(first.ways); for (let o = ways.best(tried); o; o = ways.best(tried)) { costs.push(o.cost); tried.add(o); }
      expect(costs.length, 'all of them').toBeGreaterThan(15); expect(costs).toEqual([...costs].sort((a, b) => a - b));
    }
  });
});

describe('two that could meet nose to nose', () => {
  interface Lock { i: number; j: number; i1: number; j1: number }
  const s = new Ground(airport, net, rules, grounds[1], fleet, [plan('FDB1', '30R', 5, 'E5')], 1, true), quick = s.traffic as unknown as { locks(a: Mover, b: Mover, first: boolean): Lock[] };
  /** The long way round: every piece of one compared with every piece of the other. */
  function slow(a: Mover, b: Mover, first: boolean): Lock[] {
    const ca = a.path.cells, cb = b.path.cells, apart = (a.span + b.span) / 2 + 4, ja = Math.max(0, a.next - a.held.length), jb = Math.max(0, b.next - b.held.length), out: Lock[] = [], hits: number[][] = ca.map(() => []), back: number[][] = cb.map(() => []), at = new Map<number, number[]>(); cb.forEach((c, j) => at.set(c.id, [...at.get(c.id) ?? [], j]));
    for (let i = ja; i < ca.length; i++) { const near = net.near[ca[i].id], gaps = net.gaps[ca[i].id]; for (let k = 0; k < near.length && gaps[k] < apart; k++) for (const j of at.get(near[k]) ?? []) if (j >= jb) { hits[i].push(j); back[j].push(i); } }
    const tails = (c: Path['cells'], half: number, from: number) => { let t = from; return c.map((v, i) => { while (t < i && c[t].s1 < v.s0 - 2 * half) t++; return Math.min(t, i); }); }, ta = tails(ca, a.half, ja), tb = tails(cb, b.half, jb), end = (h: number[][], i: number) => { while (h[i + 1]?.length) i++; return i; };
    next: for (let i = ja; i < ca.length - 1; i++) for (const under of hits[i + 1]) for (let j = under; j < cb.length - 1 && tb[j] <= under; j++) {
      if (!back[j + 1].some(v => v <= i && v >= ta[i])) continue; let free = true; for (let v = ta[i]; free && v <= i; v++) if (hits[v].some(h => h <= j && h >= tb[j])) free = false; if (!free) continue;
      const i1 = end(hits, i + 1), j1 = end(back, j + 1); out.push({ i: i + 1, j: j + 1, i1, j1 }); if (first) return out; i = i1; continue next; } return out;
  }
  it('are found at the same places as by comparing every piece with every other, wherever the two are on their way', () => {
    const rnd = random(3), any = (n: number) => Math.floor(rnd() * n), paths: Path[] = []; while (paths.length < 24) { const stand = stands[any(stands.length)], e = airport.ends['30L'], out = net.entries('30R'), off = net.exits('30L'), p = rnd() < 0.5 ? net.depart('30R', stand, out[any(out.length)].way, 19.7) : net.arrive('30L', { x: e.threshold.x * 1852, y: e.threshold.y * 1852 }, off[any(off.length)].way, stand, 60, 2, 19.7, 'M10A'); if (p) paths.push(p); }
    const mover = (k: number, next: number): Mover => { const at = Math.max(0, Math.min(paths[k].cells.length, next)); return { id: `F${k}`, path: paths[k], next: at, held: Array.from({ length: Math.min(at, any(any(8) + 1)) }, () => 0), half: 19.7, span: 36 } as unknown as Mover; };
    let found = 0; for (let n = 0; n < 300; n++) {
      // First from the start, and then mostly where it gets tight: both right in front of a place where they would be stuck, or just past it.
      const x = any(paths.length), y = (x + 1 + any(paths.length - 1)) % paths.length, places = slow(mover(x, 0), mover(y, 0), false), at = places[any(places.length)], close = at && n % 4 > 0;
      for (let k = 0; k < (close ? 40 : 1); k++) { const a = mover(x, close ? at.i + any(8) - 1 : any(paths[x].cells.length)), b = mover(y, close ? at.j + any(8) - 1 : any(paths[y].cells.length)), first = k % 3 === 2; for (const [p, q] of [[a, b], [b, a]]) { const all = quick.locks(p, q, first); expect(all).toEqual(slow(p, q, first)); found += all.length; } }
    } expect(found).toBeGreaterThan(500);
  });
});
