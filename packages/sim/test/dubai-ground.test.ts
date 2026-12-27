import { describe, expect, it } from 'vitest';
import airlines from '../../../data/aircraft/airlines.json';
import { airport, fleet, grounds, nearest, net, rules } from './dubai';
import { playGround } from './ground-bot';
import { watchGround } from './ground-watcher';
import { Ground, NM_M, type TowerFlight, type TowerPlan } from '../src';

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
