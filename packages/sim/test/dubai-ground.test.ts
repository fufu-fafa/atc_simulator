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
