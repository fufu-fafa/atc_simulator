import { describe, expect, it } from 'vitest';
import airlines from '../../../data/aircraft/airlines.json';
import { airport, fleet, nearest, net, rules, towers } from './lax';
import { playTower } from './tower-bot';
import { makeTowerTraffic, Tower, type TowerFlight, type TowerPlan, type TowerShiftData } from '../src';

/** A Tower shift with only the flights a test needs. at: touchdown time, or time ready at the runway. */
const plan = (callsign: string, type: string, runway: string, at: number, gate = ''): TowerPlan => ({ callsign, type, runway, at, arriving: !gate, gate, spoken: callsign, terminal: /^(SWA|JBU)/.test(callsign) ? 'T1' : callsign.startsWith('DAL') ? 'T3' : callsign.startsWith('UAL') ? 'T7' : 'TB' });
const open = (plans: TowerPlan[], realistic = false, base = towers[4]) => new Tower(airport, net, rules, base, fleet, plans, 1, realistic);
const until = (s: Tower, done: () => unknown, limit = 1800) => { const end = s.time + limit; while (!done() && s.time < end && !s.over) s.step(); expect(done(), `at ${s.time} s: ${s.flights.map(f => `${f.a.callsign} ${f.stage} ${f.point}`)}`).toBeTruthy(); };
const stage = (s: Tower, id: string, want: TowerFlight['stage']) => until(s, () => s.find(id)?.stage === want);
const heard = (s: Tower) => s.log.map(l => l.text).join('\n');

describe('tower rules at Los Angeles', () => {
  it('let a take-off go from 24L until the next landing on 24R is inside 2 NM, whoever lands on 25L', () => {
    const s = open([plan('DAL1', 'B738', '24L', 60, '35'), plan('SWA2', 'B738', '24R', 300), plan('UAL3', 'B738', '25L', 300)]); stage(s, 'DAL1', 'holding'); s.command('DAL1', [{ lineUp: true }]); stage(s, 'DAL1', 'lined up'); until(s, () => s.out(s.find('SWA2')!) < 2.9); expect(s.rule(s.find('DAL1')!, { takeOff: true })).toBeNull();
    until(s, () => s.out(s.find('SWA2')!) < 1.9); expect(s.command('DAL1', [{ takeOff: true }])).toMatch(/SWA2 is 1\.\d NM from 24R/); expect(s.needNm('24L', '24R')).toBe(2);
  });
  it('want two minutes behind a heavy, three behind an A380 and 75 seconds behind anyone else, whatever follows', () => { for (const [ahead, seconds] of [['B738', 75], ['B77W', 120], ['A388', 180]] as const) for (const behind of ['B738', 'B77W']) expect((rules.afterSeconds[fleet[ahead].wake] ?? {})[fleet[behind].wake], `${behind} behind ${ahead}`).toBe(seconds); });
  it('ask for each crossing by its name', () => {
    const s = open([plan('SWA2', 'B738', '24R', 100), plan('UAL3', 'B738', '25L', 100)]); until(s, () => s.find('SWA2') && s.find('UAL3')); s.command('SWA2', [{ land: true }]); s.command('UAL3', [{ land: true }]); stage(s, 'SWA2', 'holding'); expect(heard(s)).toMatch(/SWA2, at [VWYZ], request to cross runway 24 left/); stage(s, 'UAL3', 'holding'); expect(heard(s)).toMatch(/UAL3, at [JLQ], request to cross runway 25 right/);
    s.command('SWA2', [{ cross: true }]); s.command('UAL3', [{ cross: true }]); until(s, () => s.over, 2400); expect(s.over).toBe('complete'); expect(s.losses).toEqual([]);
  });
  it('bring heavy aircraft to 24L only by E6 and E7', () => { for (const [i, type] of ['A388', 'B77W', 'B748', 'A359'].entries()) { const s = open([plan('QFA1', type, '24L', 60 + i, '134')]); stage(s, 'QFA1', 'holding'); expect(s.find('QFA1')!.point, type).toMatch(/^E[67]$/); } });
  it('clear a runway behind the longest aircraft, although it has to wait in front of the next one', () => { for (const type of ['B748', 'B77W', 'A388']) for (const runway of ['24R', '25L']) { const s = open([plan('KAL1', type, runway, 100)]); until(s, () => s.find('KAL1')); s.command('KAL1', [{ land: true }]); stage(s, 'KAL1', 'holding'); until(s, () => s.find('KAL1')!.mover!.still > 5); expect(s.board(runway).state, `${type} beside ${runway}`).toBe('open'); s.command('KAL1', [{ cross: true }]); until(s, () => s.over, 2400); expect(s.over).toBe('complete'); } });
});

describe('tower traffic at Los Angeles', () => {
  const traffic = (data: TowerShiftData, seed: number) => makeTowerTraffic(data, airport, fleet, rules, airlines, net.gates(data.departures.map(d => d.runway)), seed);
  it('has room for everyone at a gate that is long enough', () => { for (const data of towers) for (let seed = 1; seed <= 10; seed++) for (const p of traffic(data, seed)) if (!p.arriving) expect(net.stands.get(p.gate)!.longest, `${p.callsign} ${p.type} at ${p.gate}`).toBeGreaterThanOrEqual(fleet[p.type].lengthM); });
  it('brings the A380s of the briefing, one each way', () => { for (let seed = 1; seed <= 20; seed++) { const big = traffic(towers[2], seed).filter(p => p.type === 'A388'); expect([big.filter(p => p.arriving).length, big.filter(p => !p.arriving).length], `traffic ${seed}`).toEqual([1, 1]); } });
  it('lets nobody taxi round to a holding point on the far side', () => { const near: Record<string, RegExp> = { '24L': /^E[678]$/, '25R': /^(B1|F)$/, '06R': /^E1[68]$/, '07L': /^B17$/ }; for (const data of towers) for (const p of traffic(data, data.seed)) if (!p.arriving) for (const way of net.waysOut(p.runway, p.gate, 20, false)) expect(way.names.at(-1), `${p.gate} to ${p.runway}`).toMatch(near[p.runway]); });
});

describe('Los Angeles’ tower shifts', () => {
  for (const data of towers) it(`${data.id}, ${data.name}, can be finished with no rule broken, no go-around and no one stuck or touching`, () => {
    for (const [seed, realistic] of [[data.seed, false], [data.seed, true], [11, false], [12, true]] as const) {
      let near = Infinity; const { s, stuck, stuckWho } = playTower(airport, net, rules, data, fleet, airlines, seed, realistic, 2 * 3600, s => { near = Math.min(near, nearest(s.flights.filter(f => f.mover).map(f => f.a))); }), at = `seed ${seed}`;
      expect(s.over, at).toBe('complete'); expect(s.losses, at).toEqual([]); expect(s.score.goAround.count, at).toBe(0); expect(s.score.landed.count, at).toBe(s.planned.arrivals); expect(s.score.departed.count, at).toBe(s.planned.departures); expect(stuck, `${at} ${stuckWho}`).toBeLessThan(900); expect(near, at).toBeGreaterThan(3);
    }
  }, 60000);
});
