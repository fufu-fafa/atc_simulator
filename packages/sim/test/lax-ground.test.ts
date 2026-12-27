import { describe, expect, it } from 'vitest';
import airlines from '../../../data/aircraft/airlines.json';
import { airport, fleet, grounds, nearest, net, rules } from './lax';
import { playGround } from './ground-bot';
import { watchGround } from './ground-watcher';
import { Ground, type TowerFlight, type TowerPlan } from '../src';

/** at: touchdown, or the time it asks for its pushback. */
const plan = (callsign: string, type: string, runway: string, at: number, gate = ''): TowerPlan => ({ callsign, type, runway, at, arriving: !gate, gate, spoken: callsign, terminal: /^(SWA|JBU)/.test(callsign) ? 'T1' : callsign.startsWith('DAL') ? 'T3' : callsign.startsWith('AAL') ? 'T4' : 'T7' });
const open = (plans: TowerPlan[], realistic = false) => new Ground(airport, net, rules, grounds[3], fleet, plans, 1, realistic);
const until = (s: Ground, done: () => unknown, limit = 1500) => { const end = s.time + limit; while (!done() && s.time < end && !s.over) s.step(); expect(done(), `at ${s.time} s: ${s.flights.map(f => `${f.a.callsign} ${f.stage} ${f.asks}`)}`).toBeTruthy(); };
/** Presses these taxiways in turn, as on the map. An entry such as D E asks for one direction. */
const press = (s: Ground, f: TowerFlight, names: string[]) => names.reduce<number[]>((ways, name) => { const [n, way] = name.split(' '), next = s.turnings(f, ways), t = next.find(t => t.name === n && (!way || 'NESW'[Math.round(t.heading / 90) % 4] === way)); expect(t, `${name} among ${next.map(t => t.name)}`).toBeDefined(); return t!.ways; }, []);

describe('ground routes at Los Angeles', () => {
  it('lead out of an alley to a holding point, one taxiway after another', () => {
    const s = open([plan('DAL1', 'B738', '24L', 5, '35')]); until(s, () => s.find('DAL1')); const f = s.find('DAL1')!; expect(s.targets(f).map(t => t.name).sort()).toEqual(['E6', 'E7', 'E8']);
    const ways = press(s, f, ['D9', 'E', 'E7']), all = s.finished(f, ways); expect(all).not.toBeNull(); expect(s.command('DAL1', [{ push: all! }, { taxi: [] }])).toBeNull(); until(s, () => f.reached); expect(f.point).toBe('E7'); expect(s.score.departed.count).toBe(1);
  });
  it('offer a heavy aircraft only the holding points with enough runway in front of them', () => { const s = open([plan('QFA1', 'A388', '24L', 5, '134')]); until(s, () => s.find('QFA1')); expect(s.targets(s.find('QFA1')!).map(t => t.name).sort()).toEqual(['E6', 'E7']); });
  it('take arrivals from 25L over 25R where the player says', () => { for (const by of ['J', 'Q']) { const s = open([plan('UAL1', 'B738', '25L', 100)]); until(s, () => s.find('UAL1')?.asks === 'taxi'); const f = s.find('UAL1')!, drawn = s.shortest(f, [by]); expect(drawn, by).not.toBeNull(); expect(s.command('UAL1', [{ taxi: drawn! }])).toBeNull(); until(s, () => !f.want && !f.told.size); expect(f.point).toBe(by); until(s, () => s.over === 'complete', 2400); expect(s.score.landed.count).toBe(1); } });
  it('leave an arrival with Ground while it waits between the runways without a route, however long that takes', () => {
    // It once went to Tower there, which cleared it to cross: it could not move without a route, the player could no longer give it one, and 24L stayed blocked for good.
    for (const type of ['B738', 'B77W', 'A388']) { const s = open([plan('SWA1', type, '24R', 100), plan('DAL2', 'B738', '24L', 60, '35')]); until(s, () => s.find('SWA1')?.asks === 'taxi' && s.find('SWA1')!.mover!.still > 60); const f = s.find('SWA1')!; expect(f.stage, type).toBe('taxi in');
      const out = s.shortest(s.find('DAL2')!, [])!; expect(s.command('DAL2', [{ push: out }, { taxi: [] }])).toBeNull(); until(s, () => !s.find('DAL2')); expect(s.score.departed.count, 'take-offs go on in front of it').toBe(1);
      expect(s.command('SWA1', [{ taxi: s.shortest(f, [])! }])).toBeNull(); until(s, () => s.over === 'complete', 2400); expect(s.score.landed.count, type).toBe(1); expect(s.losses).toEqual([]); }
  });
});

describe('warnings in the alleys', () => {
  it('come when someone is pushed back in front of an arrival on its way into the same alley', () => {
    // The check once looked only at the way forwards, and not at the lane an aircraft stands in while it is pushed back.
    const s = open([plan('UAL1', 'B738', '25L', 100), plan('UAL2', 'B738', '25R', 250, '74')], true); until(s, () => s.find('UAL1')?.asks === 'taxi'); const f = s.find('UAL1')!; f.plan = { ...f.plan, gate: '84' }; const way = s.route(f, ['J'])!; expect(way.path.names).toContain('C6'); expect(s.command('UAL1', [{ taxi: s.shortest(f, ['J'])! }])).toBeNull();
    const o = () => s.find('UAL2')!; until(s, () => s.find('UAL2') && s.traffic.position(f.mover!).x > 300); if (o().asks === 'push') expect(s.command('UAL2', [{ push: s.shortest(o(), [])! }])).toBeNull(); until(s, () => s.meetings.length, 120); expect([s.meetings[0].a, s.meetings[0].b].sort()).toEqual(['UAL1', 'UAL2']); expect(s.pushing(o()), 'while it is still being pushed back').toBe(true);
  });
});

describe('Los Angeles’ ground shifts', () => {
  for (const data of grounds) it(`${data.id}, ${data.name}, can be finished in both modes with no jam, no go-around and nobody touching`, () => {
    for (const [seed, realistic] of [[data.seed, false], [11, false], [data.seed, true]] as const) {
      let near = Infinity; const watch = (s: Ground) => { near = Math.min(near, nearest(s.flights.filter(f => f.mover).map(f => f.a))); }, { s, stuck, stuckWho } = realistic ? watchGround(airport, net, rules, data, fleet, airlines, seed, watch) : playGround(airport, net, rules, data, fleet, airlines, seed, false, false, 2 * 3600, watch), at = `seed ${seed} ${realistic ? 'realistic' : 'relaxed'}`;
      expect(s.over, at).toBe('complete'); expect(s.losses, at).toEqual([]); expect(s.score.goAround.count, at).toBe(0); expect(s.score.landed.count, at).toBe(s.planned.arrivals); expect(s.score.departed.count, at).toBe(s.planned.departures); expect(stuck, `${at} ${stuckWho}`).toBeLessThan(900); expect(near, at).toBeGreaterThan(3);
    }
  }, 120000);
});
