import { describe, expect, it } from 'vitest';
import airlines from '../../../data/aircraft/airlines.json';
import { airport, fleet, nearest, net, rules, towers } from './dubai';
import { playTower } from './tower-bot';
import { aboveWake, makeTowerTraffic, Tower, wakeGap, type TowerFlight, type TowerPlan, type TowerShiftData } from '../src';

/** A Tower shift with only the flights a test needs. at: touchdown time, or time ready at the runway. */
const plan = (callsign: string, type: string, runway: string, at: number, gate = ''): TowerPlan => ({ callsign, type, runway, at, arriving: !gate, gate, spoken: callsign, terminal: callsign.startsWith('FDB') ? 'T2' : 'T3' });
const open = (plans: TowerPlan[], realistic = false, base = towers[0]) => new Tower(airport, net, rules, base, fleet, plans, 1, realistic);
const until = (s: Tower, done: () => unknown, limit = 1800) => { const end = s.time + limit; while (!done() && s.time < end && !s.over) s.step(); expect(done(), `at ${s.time} s: ${s.flights.map(f => `${f.a.callsign} ${f.stage} ${f.point}`)}`).toBeTruthy(); };
const stage = (s: Tower, id: string, want: TowerFlight['stage']) => until(s, () => s.find(id)?.stage === want);
const heard = (s: Tower) => s.log.map(l => l.text).join('\n');

describe('tower rules at Dubai', () => {
  it('let a take-off go from 30R until the next landing on 30L is inside 2 NM', () => {
    const s = open([plan('UAE1', 'B77W', '30R', 60, 'F10'), plan('UAE2', 'B77W', '30L', 300)]); stage(s, 'UAE1', 'holding'); s.command('UAE1', [{ lineUp: true }]); stage(s, 'UAE1', 'lined up'); until(s, () => s.out(s.find('UAE2')!) < 2.9); expect(s.rule(s.find('UAE1')!, { takeOff: true })).toBeNull();
    until(s, () => s.out(s.find('UAE2')!) < 1.9); expect(s.command('UAE1', [{ takeOff: true }])).toMatch(/UAE2 is 1\.\d NM from 30L/); expect(s.needNm('30R', '30L')).toBe(2); expect(s.needNm('30R', '30R')).toBe(3);
  });
  it('do not let a departure line up on 30R when a landing on 30L would keep it there until the next one on 30R', () => {
    const ready = (also: TowerPlan[]) => { const s = open([plan('UAE1', 'B77W', '30R', 60, 'F10'), plan('FDB3', 'B738', '30R', 400), ...also], false, towers[4]); s.command('FDB3', [{ land: true }]); stage(s, 'UAE1', 'holding'); until(s, () => s.time >= 215); return s.rule(s.find('UAE1')!, { lineUp: true }); };
    expect(ready([])).toBeNull(); expect(ready([plan('UAE2', 'B77W', '30L', 300)])).toBe('FDB3 lands too soon.');
  });
  it('let an A380 line up from M14A while another one waits at M13A beside it', () => {
    const s = open([plan('UAE1', 'A388', '30R', 60, 'F18'), plan('UAE2', 'A388', '30R', 90, 'F22')]); until(s, () => s.find('UAE1')?.stage === 'holding' && s.find('UAE2')?.stage === 'holding'); until(s, () => s.find('UAE2')!.mover!.still > 10); expect([s.find('UAE1')!.point, s.find('UAE2')!.point].sort()).toEqual(['M13A', 'M14A']);
    const first = s.flights.find(f => f.point === 'M14A')!.a.callsign; expect(s.command(first, [{ lineUp: true }])).toBeNull(); until(s, () => s.find(first)!.stage === 'lined up', 120);
  });
  it('take Terminal 2 arrivals over 30R, and send nobody else across', () => { const s = open([plan('FDB1', 'B738', '30L', 100), plan('UAE2', 'B77W', '30L', 260)]); until(s, () => s.find('FDB1')); s.command('FDB1', [{ land: true }]); stage(s, 'FDB1', 'holding'); expect(heard(s)).toMatch(/at M(10A|5A|2), request to cross runway 30 right/); s.command('UAE2', [{ land: true }]); s.command('FDB1', [{ cross: true }]); until(s, () => s.over, 2400); expect(s.over).toBe('complete'); expect(heard(s)).not.toMatch(/UAE2, at .* request to cross/); });
  it('let nobody cross in front of a landing that has just touched down', () => {
    const s = open([plan('FDB1', 'B738', '30L', 100), plan('UAE2', 'B77W', '30R', 260)]); until(s, () => s.find('UAE2')); for (const id of ['FDB1', 'UAE2']) s.command(id, [{ land: true }]); stage(s, 'FDB1', 'holding'); stage(s, 'UAE2', 'landing'); const f = s.find('FDB1')!;
    expect(s.command('FDB1', [{ cross: true }])).toBe('UAE2 has just landed.'); until(s, () => !s.rule(f, { cross: true }), 120); expect(s.command('FDB1', [{ cross: true }])).toBeNull(); stage(s, 'FDB1', 'crossing'); until(s, () => f.stage === 'taxi in', 120); expect(s.losses).toEqual([]);
  });
  it('have a crew look again when it could not cross at once', () => {
    const s = open([plan('FDB1', 'B738', '30L', 100), plan('UAE2', 'B77W', '30R', 330)]); until(s, () => s.find('FDB1')); s.command('FDB1', [{ land: true }]); stage(s, 'FDB1', 'holding'); const f = s.find('FDB1')!, { reserve } = s.traffic; let full = true; s.traffic.reserve = function (m, ...rest) { return m === f.mover && full ? false : reserve.call(this, m, ...rest); }; // someone stands on the other side
    until(s, () => s.find('UAE2')); s.command('UAE2', [{ land: true }]); until(s, () => s.out(s.find('UAE2')!) < 3.6); expect(s.command('FDB1', [{ cross: true }])).toBeNull(); until(s, () => s.out(s.find('UAE2')!) < 0.6); full = false; for (let i = 0; i < 8; i++) s.step();
    expect(f.stage).toBe('holding'); expect(f.told.size).toBe(0); expect(heard(s)).toMatch(/holding position, UAE2 is about to land/); stage(s, 'UAE2', 'landing'); until(s, () => !s.rule(f, { cross: true }), 120); s.command('FDB1', [{ cross: true }]); stage(s, 'FDB1', 'crossing'); expect(s.losses).toEqual([]); expect(s.score.goAround.count).toBe(0);
  });
  it('name the runway in use when arrivals on 12L cross to the terminals', () => { const s = open([plan('UAE2', 'A359', '12L', 100)], false, towers[3]); s.step(); until(s, () => s.find('UAE2')); s.command('UAE2', [{ land: true }]); until(s, () => ['holding', 'taxi in'].includes(s.find('UAE2')?.stage ?? '')); until(s, () => s.find('UAE2')?.stage === 'holding' || s.over); expect(heard(s)).toMatch(/request to cross runway 12 right/); expect(heard(s)).not.toMatch(/30 (left|right)/); });
});

describe('tower traffic at Dubai', () => {
  const traffic = (data: TowerShiftData, seed: number) => makeTowerTraffic(data, airport, fleet, rules, airlines, net.gates(data.departures.map(d => d.runway)), seed);
  it('keeps landings on both runways apart as on one final', () => { for (let seed = 1; seed <= 30; seed++) { const list = traffic(towers[4], seed).filter(p => p.arriving); for (const [i, p] of list.entries()) if (i) { const q = list[i - 1], need = aboveWake(airport, p.runway, q.runway) ? 3 : wakeGap(fleet[q.type].wake, fleet[p.type].wake, airport); expect(p.at - q.at, `seed ${seed}: ${p.callsign} on ${p.runway} behind ${q.callsign} on ${q.runway}`).toBeGreaterThan(need / 140 * 3600); } } });
  it('brings an A380 each way in the first two shifts, and two in the third, as the briefings say', () => { for (const [data, each] of [[towers[0], 1], [towers[1], 1], [towers[2], 2]] as const) for (let seed = 1; seed <= 30; seed++) { const big = traffic(data, seed).filter(p => p.type === 'A388'); expect([big.filter(p => p.arriving).length, big.filter(p => !p.arriving).length], `${data.id}, traffic ${seed}`).toEqual([each, each]); } });
  it('puts everyone at their own terminal', () => { for (const p of traffic(towers[2], 3)) if (!p.arriving && p.type !== 'A388') expect(net.stands.get(p.gate)!.terminal, p.callsign).toBe(p.callsign.startsWith('UAE') ? 'T3' : p.callsign.startsWith('FDB') ? 'T2' : 'T1'); });
  it('lets nobody taxi round the airport to a holding point on the far side', () => { for (const data of towers) for (const p of traffic(data, data.seed)) if (!p.arriving) for (const way of net.waysOut(p.runway, p.gate, 20, false)) expect(way.names.at(-1), `${p.gate} to ${p.runway}`).toMatch(p.runway === '30R' && net.stands.get(p.gate)!.terminal === 'T2' ? /^N/ : /^[KM]/); });
});

describe('Dubai’s tower shifts', () => {
  for (const data of towers) it(`${data.id}, ${data.name}, can be finished with no rule broken, no go-around and no one stuck or touching`, () => {
    for (const [seed, realistic] of [[data.seed, false], [data.seed, true], [11, false], [12, true]] as const) {
      let near = Infinity; const { s, stuck, stuckWho } = playTower(airport, net, rules, data, fleet, airlines, seed, realistic, 2 * 3600, s => { near = Math.min(near, nearest(s.flights.filter(f => f.mover).map(f => f.a))); }), at = `seed ${seed}`;
      expect(s.over, at).toBe('complete'); expect(s.losses, at).toEqual([]); expect(s.score.goAround.count, at).toBe(0); expect(s.score.landed.count, at).toBe(s.planned.arrivals); expect(s.score.departed.count, at).toBe(s.planned.departures); expect(stuck, `${at} ${stuckWho}`).toBeLessThan(900); expect(near, at).toBeGreaterThan(3);
    }
  }, 60000);
});
