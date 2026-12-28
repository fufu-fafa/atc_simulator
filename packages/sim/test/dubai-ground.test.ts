import { describe, expect, it } from 'vitest';
import airlines from '../../../data/aircraft/airlines.json';
import { airport, crews, fleet, grounds, nearest, net, rules, shifts } from './dubai';
import { playGround } from './ground-bot';
import { watchGround } from './ground-watcher';
import { Ground, NM_M, norm360, RAD, turningNames, type Arrow, type CrewExtra, type Point, type TowerFlight, type TowerPlan } from '../src';

/** at: touchdown, or the time it asks for its pushback. */
const plan = (callsign: string, type: string, runway: string, at: number, gate = ''): TowerPlan => ({ callsign, type, runway, at, arriving: !gate, gate, spoken: callsign, terminal: callsign.startsWith('FDB') ? 'T2' : 'T3' });
const open = (plans: TowerPlan[], realistic = false) => new Ground(airport, net, rules, grounds[1], fleet, plans, 1, realistic);
const until = (s: Ground, done: () => unknown, limit = 1500) => { const end = s.time + limit; while (!done() && s.time < end && !s.over) s.step(); expect(done(), `at ${s.time} s: ${s.flights.map(f => `${f.a.callsign} ${f.stage} ${f.asks}`)}`).toBeTruthy(); };
/** Presses these taxiways in turn, as on the map. An entry such as Z W asks for one direction. */
const press = (s: Ground, f: TowerFlight, names: string[]) => names.reduce<number[]>((ways, name) => { const [n, way] = name.split(' '), next = s.turnings(f, ways), t = next.find(t => t.name === n && (!way || 'NESW'[Math.round(t.heading / 90) % 4] === way)); expect(t, `${name} among ${next.map(t => t.name)}`).toBeDefined(); return t!.ways; }, []);

describe('ground routes at Dubai', () => {
  it('lead from a gate to 30R round the end of the other runway, one taxiway after another', () => {
    const s = open([plan('UAE1', 'A359', '30R', 5, 'A6')]); until(s, () => s.find('UAE1')); const f = s.find('UAE1')!; expect(s.targets(f).map(t => t.name).sort()).toEqual(['M13', 'M13A', 'M14A']);
    const ways = press(s, f, ['Z W', 'W', 'Z', 'L4', 'M', 'M13A']), all = s.finished(f, ways); expect(all).not.toBeNull(); expect(s.command('UAE1', [{ push: all! }, { taxi: [] }])).toBeNull(); until(s, () => f.reached); expect(f.point).toBe('M13A'); expect(s.score.departed.count).toBe(1);
  });
  it('are never offered across the landing runway to a departure', () => { const s = open([plan('UAE1', 'A359', '30R', 5, 'F20')]); until(s, () => s.find('UAE1')); const f = s.find('UAE1')!; for (let ways: number[] = [], n = 0; n < 12 && !s.finished(f, ways); n++) { const next = s.turnings(f, ways); expect(next.length).toBeGreaterThan(0); for (const t of next) expect(t.name, 'only M leads on between the runways').not.toMatch(/^K(6|7|8|9)$/); ways = next[0].ways; } expect(s.route(f, ['M10B'])).toBeNull(); });
  it('take Terminal 2 arrivals over 30R where the player says, and name that crossing', () => { for (const by of ['M10A', 'M5A', 'M2']) { const s = open([plan('FDB1', 'B738', '30L', 100)]); until(s, () => s.find('FDB1')?.asks === 'taxi'); const f = s.find('FDB1')!, drawn = s.shortest(f, [by]); expect(drawn, by).not.toBeNull(); expect(s.command('FDB1', [{ taxi: drawn! }])).toBeNull(); until(s, () => !f.want && !f.told.size); expect(f.point).toBe(by); until(s, () => s.over === 'complete', 2400); expect(s.score.landed.count).toBe(1); } });
});

describe('the usual direction of traffic at Dubai', () => {
  const compass = (deg: number) => ['north', 'east', 'south', 'west'][Math.round(norm360(deg) / 90) % 4];
  /** The taxiway an arrow lies on. */
  const taxiway = (p: Point) => { let best = '', least = Infinity; for (const w of net.ways) if (!w.runway && !w.stand) for (let i = 1; i < w.pts.length; i++) { const a = w.pts[i - 1], b = w.pts[i], x = b.x - a.x, y = b.y - a.y, k = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y || 1))), d = Math.hypot(p.x - a.x - x * k, p.y - a.y - y * k); if (d < least) { least = d; best = w.name; } } expect(least).toBeLessThan(1); return best; };
  /** Which way the arrows on each taxiway point, for these runways. */
  const shown = (runways: string[]) => { const out: Record<string, string[]> = {}; for (const a of net.arrows(runways, [])) { const list = out[taxiway(a.at)] ??= [], way = compass(a.heading); if (!list.includes(way)) list.push(way); } return out; };
  const main = (o: Record<string, string[]>) => Object.fromEntries(Object.entries(o).map(([n, l]) => [n, l.filter(d => d === 'west' || d === 'east').join()]).sort());
  it('has arrows where everyone who uses the runways goes the same way, and those on M turn round with the wind', () => {
    const west = { J: 'west', K: 'west', U: 'west', Z: 'west' }; expect(main(shown(['30L', '30R']))).toEqual({ ...west, M: 'east' }); expect(main(shown(['30R']))).toEqual({ ...west, M: 'east', N: 'east', P: 'east' });
    expect(main(shown(['12L', '12R']))).toEqual({ ...west, M: 'west' }); expect(main(shown(['12L', '30R', '30L'])), 'around a change').toEqual(west); expect(net.arrows([], [])).toEqual([]);
  });
  it('has fewer arrows the further a map is zoomed out, with room between them and round the names', () => {
    const names = [{ x: 0, y: 1000 }, { x: 900, y: 420 }], all = net.arrows(['30L', '30R'], names), len = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y), at = (scale: number) => all.filter(a => a.from <= scale); expect(at(0.12).length).toBeGreaterThan(20); expect(at(0.5).length).toBeGreaterThan(at(0.12).length * 2);
    for (const scale of [0.05, 0.12, 0.3, 0.8]) { const seen = at(scale), by = new Map<string, Arrow[]>(); for (const a of seen) { const n = taxiway(a.at); by.set(n, [...by.get(n) ?? [], a]); for (const p of names) expect(len(a.at, p) * scale).toBeGreaterThan(17); } for (const list of by.values()) list.forEach((a, i) => list.slice(i + 1).forEach(b => expect(len(a.at, b.at) * scale).toBeGreaterThan(45))); }
  });
  it('marks the buttons that lead against it, for the runway of each aircraft, and still lets it go there', () => {
    const s = open([plan('KAC1', 'A320', '30R', 5, 'C61')]); until(s, () => s.find('KAC1')); const f = s.find('KAC1')!, next = s.turnings(f, []); expect(turningNames(next).map((n, i) => n + (next[i].against ? ' !' : '')).sort()).toEqual(['Z east !', 'Z west']);
    const ways = press(s, f, ['Z E']); expect(s.turnings(f, ways).length).toBeGreaterThan(0); expect(net.contraflow('30R', ways)).toBeGreaterThan(0); const heading = net.ways[ways.at(-1)!].in * RAD; expect(Math.sin(heading)).toBeGreaterThan(0.5);
    const t = open([plan('FDB1', 'B738', '30R', 5, 'E10L')]); until(t, () => t.find('FDB1')); const g = t.find('FDB1')!; for (const v of t.turnings(g, [])) if (v.name === 'P') expect(!!v.against, compass(v.heading)).toBe(compass(v.heading) === 'west');
  });
  it('is what the briefings say, in each direction of the runways', () => {
    const says = (text: string) => [...text.matchAll(/\b((?:[JKMNPUZ](?:, | and ))*[JKMNPUZ])\b(?: all| still| run side by side, both)?(?: runs?| turns)?(?: towards the)? (west|east)\b/g)].flatMap(([, names, way]) => names.split(/, | and /).map(n => [n, way] as const));
    const check = (id: string, text: string, runways: string[]) => { const told = says(text), map = shown(runways); expect(told.length, `${id}: ${text}`).toBeGreaterThan(1); for (const [n, way] of told) expect(map[n], `${id}: ${n} on ${runways}`).toContain(way); for (const [n, way] of told) expect(map[n], `${id}: ${n}`).not.toContain(way === 'west' ? 'east' : 'west'); };
    for (const g of grounds) check(g.id, g.brief.join(' '), [...new Set([...g.arrivals, ...g.departures].map(s => s.runway))]);
    for (const [id, extra] of Object.entries(crews as Record<string, CrewExtra>)) { const s = shifts.find(s => s.id === id)!, c = s.change; if (id !== '1') check(`crew ${id}`, extra.brief[2], c ? [...c.runways, c.departures] : [...s.runways, (s.departures ?? extra.departures)!.runway]); }
  });
});

describe('back over the runway it landed on, at Dubai', () => {
  /** Lands a flydubai flight that leaves 30L to the south, although its gate is in the north, with a stream of landings behind it. */
  const south = (gap: number, realistic = false) => { for (let seed = 1; seed < 40; seed++) { const s = new Ground(airport, net, rules, grounds[1], fleet, [plan('FDB1', 'B738', '30L', 100), ...Array.from({ length: 12 }, (_, i) => plan(`UAE${i + 2}`, 'B77W', '30L', 100 + gap * (i + 1)))], seed, realistic); until(s, () => s.find('FDB1')?.asks === 'taxi'); const f = s.find('FDB1')!; if (f.mover!.path.names[0].startsWith('K')) return { s, f }; } throw new Error('nobody left to the south'); };
  /** The route these taxiways lead to, with the rest of the way as the game would go on. */
  const onward = (s: Ground, f: TowerFlight, names: string[]) => { const ways = press(s, f, names), rest = net.onward(ways.at(-1)!, [net.stands.get(f.plan.gate)!.way], new Set(ways.map(w => w >> 1)))!.slice(1); return { ways: [...ways, ...rest] }; };
  const again = (s: Ground, f: TowerFlight, ways: number[]) => s.route(f, { ways })?.path.strips.filter(r => r.runway === '30L' && r.s0 > 0) ?? [];
  it('goes only with a clearance from Tower, and never in front of a landing', () => {
    for (const gap of [85, 100, 120, 150]) for (const wait of [0, 20, 40, 60]) {
      const { s, f } = south(gap), at = `landings every ${gap} s, answered after ${wait} s`, end = s.time + wait; while (s.time < end) s.step(); const drawn = onward(s, f, ['K', 'K11', 'M13B']); expect(again(s, f, drawn.ways).length, at).toBe(1); expect(s.command('FDB1', [{ taxi: drawn }]), at).toBeNull(); let on = 0;
      while (s.flights.includes(f) && s.time < end + 2400 && !s.over) { s.step(); for (const o of s.flights) if (o.asks === 'taxi' && o !== f) { const way = s.shortest(o, []); if (way) s.command(o.a.callsign, [{ taxi: way }]); } const m = f.mover!, r = m.path.strips.find(r => r.runway === '30L' && r.s0 > 0); if (r && m.s + m.half > r.s0 && m.s - m.half < r.s1) { on++; expect(f.stage, `${at}, on the runway`).toBe('crossing'); } }
      expect(on, at).toBeGreaterThan(0); expect(s.flights.includes(f), `${at}, at its gate`).toBe(false); expect(s.log.filter(l => /incursion|collided/i.test(l.text)), at).toEqual([]); expect(s.losses, at).toEqual([]); expect(s.score.goAround.count, at).toBe(0);
    }
  }, 60000);
  it('is offered straight across, and never along the runway', () => {
    const { s, f } = south(150); let over = 0, seen = 0; const look = (ways: number[], depth: number) => { for (const t of s.turnings(f, ways)) { seen++; const rest = net.onward(t.ways.at(-1)!, [net.stands.get(f.plan.gate)!.way], new Set(t.ways.map(w => w >> 1)))!.slice(1), strips = again(s, f, [...t.ways, ...rest]); over += strips.length; expect(strips.length).toBeLessThanOrEqual(1); for (const r of strips) expect(r.s1 - r.s0, `${t.name}: metres of runway`).toBeLessThanOrEqual(200); if (depth < 3) look(t.ways, depth + 1); } }; look([], 0); expect(seen).toBeGreaterThan(20); expect(over).toBeGreaterThan(0);
  });
});

describe('waiting beside a runway at Dubai', () => {
  it('leaves the taxiway in front free: a 777 passes an arrival that has no route yet', () => {
    const s = open([plan('UAE1', 'A388', '30L', 100), plan('UAE2', 'B77W', '30L', 260)], true); until(s, () => s.find('UAE1')?.asks === 'taxi' && s.find('UAE1')!.mover!.still > 5); const wait = s.find('UAE1')!, at = { ...wait.a.pos };
    until(s, () => s.find('UAE2')?.asks === 'taxi'); const f = s.find('UAE2')!; const past = s.shortest(f, ['K'])!; expect(s.command('UAE2', [{ taxi: past }])).toBeNull(); until(s, () => !s.flights.includes(f), 1200); expect(Math.hypot(wait.a.pos.x - at.x, wait.a.pos.y - at.y) * NM_M).toBeLessThan(1); expect(s.losses).toEqual([]);
  });
});

describe('Dubai’s ground shifts', () => {
  for (const data of grounds) it(`${data.id}, ${data.name}, can be finished in both modes with no jam, no go-around and nobody touching`, () => {
    for (const [seed, realistic] of [[data.seed, false], [11, false], [data.seed, true]] as const) {
      let near = Infinity; const watch = (s: Ground) => { near = Math.min(near, nearest(s.flights.filter(f => f.mover).map(f => f.a))); }, { s, stuck, stuckWho } = realistic ? watchGround(airport, net, rules, data, fleet, airlines, seed, watch) : playGround(airport, net, rules, data, fleet, airlines, seed, false, false, 2 * 3600, watch), at = `seed ${seed} ${realistic ? 'realistic' : 'relaxed'}`;
      expect(s.over, at).toBe('complete'); expect(s.losses, at).toEqual([]); expect(s.score.goAround.count, at).toBe(0); expect(s.score.landed.count, at).toBe(s.planned.arrivals); expect(s.score.departed.count, at).toBe(s.planned.departures); expect(stuck, `${at} ${stuckWho}`).toBeLessThan(900); expect(near, at).toBeGreaterThan(3);
    }
  }, 120000);
});
