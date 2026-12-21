import { describe, expect, it } from 'vitest';
import airportData from '../../../data/airports/wiii/airport.json';
import arrivals from '../../../data/airports/wiii/arrivals.json';
import groundData from '../../../data/airports/wiii/ground.json';
import towerRules from '../../../data/airports/wiii/tower.json';
import airlines from '../../../data/aircraft/airlines.json';
import a320 from '../../../data/aircraft/a320.json';
import b738 from '../../../data/aircraft/b738.json';
import at76 from '../../../data/aircraft/at76.json';
import a333 from '../../../data/aircraft/a333.json';
import b77w from '../../../data/aircraft/b77w.json';
import a388 from '../../../data/aircraft/a388.json';
import tower1 from '../../../data/scenarios/tower1.json';
import tower2 from '../../../data/scenarios/tower2.json';
import tower3 from '../../../data/scenarios/tower3.json';
import tower4 from '../../../data/scenarios/tower4.json';
import tower5 from '../../../data/scenarios/tower5.json';
import { playTower } from './tower-bot';
import { GroundNet, GroundTraffic, loadAirport, NM_M, parseTower, random, Tower, type Aircraft, type Fleet, type GroundData, type Mover, type Path, type TowerFlight, type TowerPlan, type TowerRules, type TowerShiftData } from '../src';

const airport = loadAirport(airportData, arrivals), net = new GroundNet(groundData as unknown as GroundData, airport), rules = towerRules as TowerRules, fleet: Fleet = { A320: a320, B738: b738, AT76: at76, A333: a333, B77W: b77w, A388: a388 }, shifts = [tower1, tower2, tower3, tower4, tower5] as unknown as TowerShiftData[];
const touchdown = (runway: string) => { const e = airport.ends[runway], f = 400 / (e.lengthNm * NM_M); return { x: (e.threshold.x + (e.far.x - e.threshold.x) * f) * NM_M, y: (e.threshold.y + (e.far.y - e.threshold.y) * f) * NM_M }; };
/** A Tower shift with only the flights a test needs. at: touchdown time, or time ready at the runway. */
const plan = (callsign: string, type: string, runway: string, at: number, arriving: boolean, gate = ''): TowerPlan => ({ callsign, type, runway, at, arriving, gate, spoken: callsign, terminal: runway === '25L' ? 'T1' : 'T3' });
const open = (plans: TowerPlan[], realistic: boolean, base = shifts[0]) => new Tower(airport, net, rules, base, fleet, plans, 1, realistic);
const until = (s: Tower, done: () => unknown, limit = 1800) => { const end = s.time + limit; while (!done() && s.time < end && !s.over) s.step(); expect(done(), `at ${s.time} s: ${s.flights.map(f => `${f.a.callsign} ${f.stage}`)}`).toBeTruthy(); };
const stage = (s: Tower, id: string, want: TowerFlight['stage']) => until(s, () => s.find(id)?.stage === want);

describe('taxi routes', () => {
  it('join every gate to the runways, without gaps, and stop short of each runway', () => {
    const jump = (p: Path) => Math.max(...Array.from(p.x.slice(1), (x, i) => Math.hypot(x - p.x[i], p.y[i + 1] - p.y[i]))); let n = 0;
    for (const g of net.gates(['25R', '25L'])) {
      for (const [runway, crossings] of [['24', ['N6M', 'N7M', 'N8M']], ['25L', ['']]] as const) for (const exit of net.exits(runway)) for (const c of crossings) {
        const p = net.arrive(runway, touchdown(runway), exit.way, g.id, 70, 1.4, 19, c)!, end = p.x.length - 1; n++; expect(jump(p)).toBeLessThan(8); expect(Math.hypot(p.x[end] - g.end.x, p.y[end] - g.end.y)).toBeLessThan(2);
        const cross = p.strips.slice(1); expect(cross.map(r => r.runway)).toEqual(runway === '24' ? ['25R'] : []); for (const r of cross) { expect(r.s0 - r.hold).toBeGreaterThan(20); expect(r.s0 - r.hold).toBeLessThan(120); }
      }
      for (const runway of ['25R', '25L']) for (const entry of net.entries(runway)) { const p = net.depart(runway, g.id, entry.way, 19); if (!p) continue; n++; expect(jump(p)).toBeLessThan(8); expect(p.cusp).toBeGreaterThan(60); expect(p.strips.at(-1)!.runway).toBe(runway); }
    } expect(n).toBeGreaterThan(700);
  });
  it('carry an hour of packed traffic to the end: no deadlock, and nobody reserves what another one has', () => {
    // 80 movements an hour is the busiest shift in the plan. 144 is far too many, and must still never lock up.
    for (const [perHour, longest] of [[80, 600], [144, Infinity]]) for (const seed of [1, 2, 3, 4]) {
      const every = 7200 / perHour, t = new GroundTraffic(net), rnd = random(seed), free = net.gates(['25R', '25L']).map(g => g.id), jets = Object.values(fleet).filter(p => p.wake !== 'J'), pick = <T>(l: T[]) => l[Math.floor(rnd() * l.length)]; let sent = 0, done = 0, worst = 0, most = 0; const gate = new Map<Mover, string>();
      for (let k = 0; k < 7200 * 2 && (k < 7200 || t.movers.length); k++) {
        if (k < 7200 && k % every === 0 && free.length) {
          const lands = k % (2 * every) > 0;
          const jet = pick(jets), g = free.splice(Math.floor(rnd() * free.length), 1)[0], runway = pick(['24', '25L']), out = pick(['25R', '25L']), half = jet.lengthM / 2;
          const exits = net.exits(runway), path = lands ? net.arrive(runway, touchdown(runway), pick(exits.slice(0, 3)).way, g, 60, 1.4, half, pick(['N6M', 'N7M', 'N8M'])) : net.depart(out, g, pick(net.entries(out)).way, half);
          if (path) { const m = t.add(`${k}`, path, lands ? 1200 : half, lands ? 20 : 0, jet, 1.4); gate.set(m, g); sent++; } else free.push(g);
        }
        t.step(0.5); most = Math.max(most, t.movers.length);
        for (const m of [...t.movers]) { worst = Math.max(worst, m.still); if (m.path.length - m.half - m.s < 0.6) { free.push(gate.get(m)!); t.remove(m); done++; } }
        if (k % 20 === 0) { const holder = new Map<number, Mover>(); let clash = ''; for (const m of t.movers) for (const c of m.held) { const o = holder.get(c); if (o && o !== m) clash = `${o.id} ${m.id}`; holder.set(c, m); } for (const [c, m] of holder) net.near[c].forEach((n, i) => { const o = holder.get(n); if (o && o !== m && net.gaps[c][i] < (o.span + m.span) / 2) clash = `${o.id} ${m.id}`; }); expect(clash).toBe(''); }
      }
      const at = `seed ${seed} at ${perHour} an hour`; expect(t.movers.length, `${at}: still taxiing`).toBe(0); expect(done).toBe(sent); expect(sent).toBeGreaterThan(perHour * 0.8); expect(most).toBeGreaterThan(6); expect(worst, `${at}: longest wait`).toBeLessThan(longest);
    }
  }, 120000);
});

describe('tower rules', () => {
  const pair = (landing: number, realistic: boolean) => { const s = open([plan('GIA1', 'A320', '25R', 60, false, '12'), plan('BTK2', 'A320', '24', landing, true)], realistic); stage(s, 'GIA1', 'holding'); s.command('GIA1', [{ lineUp: true }]); stage(s, 'GIA1', 'lined up'); return s; };
  it('need 3 NM to the next landing on 24 before a take-off from 25R', () => {
    const s = pair(260, false); until(s, () => s.out(s.find('BTK2')!) < 3.2); expect(s.command('GIA1', [{ takeOff: true }])).toMatch(/BTK2 will be inside 3 NM of 24 by then/); until(s, () => s.out(s.find('BTK2')!) < 2.9); expect(s.command('GIA1', [{ takeOff: true }])).toMatch(/BTK2 is 2\.\d NM from 24/); expect(s.playerLog).toHaveLength(1);
    s.command('BTK2', [{ land: true }]); stage(s, 'BTK2', 'landing'); expect(s.command('GIA1', [{ takeOff: true }])).toMatch(/slowing down on 24/); until(s, () => !s.rule(s.find('GIA1')!, { takeOff: true })); expect(s.find('BTK2')!.a.groundSpeed).toBeLessThan(61); expect(s.command('GIA1', [{ takeOff: true }])).toBeNull(); stage(s, 'GIA1', 'rolling'); expect(s.losses).toHaveLength(0);
  });
  it('let realistic players break that rule, for 500 points', () => { const s = pair(260, true); until(s, () => s.out(s.find('BTK2')!) < 2.5); expect(s.command('GIA1', [{ takeOff: true }])).toBeNull(); stage(s, 'GIA1', 'rolling'); expect(s.losses).toHaveLength(1); expect(s.losses[0].text).toMatch(/too early: BTK2 is/); expect(s.score.loss.points).toBe(-500);
    expect(s.moments[0]).toMatchObject({ kind: 'loss', a: 'GIA1', b: 'BTK2', what: 'GIA1 started its take-off too early', points: -500 }); expect(s.moments[0].cause).toMatch(/^GIA1: .*cleared for take-off$/); expect(s.moments[0].detail).toBe(s.losses[0].text); });
  it('keep a lawful take-off with the next landing less than 4 NM out as a close call', () => {
    const s = pair(300, false); until(s, () => s.out(s.find('BTK2')!) < 3.9); expect(s.command('GIA1', [{ takeOff: true }])).toBeNull(); stage(s, 'GIA1', 'rolling');
    expect(s.moments).toHaveLength(1); expect(s.moments[0]).toMatchObject({ kind: 'close', a: 'GIA1', b: 'BTK2', need: 3, points: 0 }); expect(s.moments[0].gap).toBeGreaterThan(3); expect(s.moments[0].gap).toBeLessThan(4); });
  it('hold crossings while an aircraft takes off, and take-offs while one crosses', () => {
    const s = open([plan('BTK2', 'A320', '24', 100, true), plan('GIA1', 'A320', '25R', 130, false, '12')], false); s.step(); s.command('BTK2', [{ land: true }]); until(s, () => s.find('BTK2')?.stage === 'holding' && s.find('GIA1')?.stage === 'holding'); s.command('GIA1', [{ lineUp: true }]); stage(s, 'GIA1', 'lined up');
    expect(s.find('BTK2')!.told.size).toBe(0); expect(s.cannot(s.find('BTK2')!, { holdPosition: true })).toMatch(/no clearance/); // its landing clearance is used up
    s.command('GIA1', [{ takeOff: true }]); expect(s.command('BTK2', [{ cross: true }])).toMatch(/GIA1 is cleared for take-off/); stage(s, 'GIA1', 'rolling'); expect(s.command('BTK2', [{ cross: true }])).toMatch(/GIA1 is taking off/); until(s, () => !s.rule(s.find('BTK2')!, { cross: true }), 90);
    const t = open([plan('BTK2', 'A320', '24', 100, true), plan('GIA1', 'A320', '25R', 130, false, '12')], false); t.step(); t.command('BTK2', [{ land: true }]); until(t, () => t.find('BTK2')?.stage === 'holding' && t.find('GIA1')?.stage === 'holding'); t.command('GIA1', [{ lineUp: true }]); stage(t, 'GIA1', 'lined up'); expect(t.command('BTK2', [{ cross: true }])).toBeNull(); expect(t.command('GIA1', [{ takeOff: true }])).toMatch(/BTK2 is crossing/); stage(t, 'BTK2', 'crossing'); stage(t, 'BTK2', 'taxi in'); expect(t.rule(t.find('GIA1')!, { takeOff: true })).toBeNull();
  });
  it('count a crossing in front of a take-off as an incursion, and end the shift if they collide', () => {
    let hit = 0; for (let wait = 0; wait < 60; wait += 3) { const s = open([plan('BTK2', 'A320', '24', 100, true), plan('GIA1', 'A320', '25R', 130, false, '12')], true); s.step(); s.command('BTK2', [{ land: true }]); until(s, () => s.find('BTK2')?.stage === 'holding' && s.find('GIA1')?.stage === 'holding'); s.command('GIA1', [{ lineUp: true }]); stage(s, 'GIA1', 'lined up'); s.command('GIA1', [{ takeOff: true }]); const t0 = s.time; until(s, () => s.time > t0 + wait); s.command('BTK2', [{ cross: true }]); for (let i = 0; i < 480 && !s.over; i++) s.step(); if (s.losses.some(l => /incursion/i.test(l.text))) hit++; } expect(hit).toBeGreaterThan(0); expect(hit).toBeLessThan(20);
  });
  it('make a smaller aircraft wait two minutes behind a heavy one', () => {
    const s = open([plan('GIA1', 'A333', '25R', 40, false, '12'), plan('GIA2', 'A320', '25R', 60, false, '16')], false); stage(s, 'GIA1', 'holding'); s.command('GIA1', [{ takeOff: true }]); stage(s, 'GIA1', 'rolling'); const t0 = s.time; stage(s, 'GIA2', 'holding'); until(s, () => !s.cannot(s.find('GIA2')!, { lineUp: true }) && !s.rule(s.find('GIA2')!, { lineUp: true })); s.command('GIA2', [{ lineUp: true }]); stage(s, 'GIA2', 'lined up'); expect(s.command('GIA2', [{ takeOff: true }])).toMatch(/s more behind heavy GIA1/); until(s, () => !s.rule(s.find('GIA2')!, { takeOff: true })); s.command('GIA2', [{ takeOff: true }]); stage(s, 'GIA2', 'rolling'); expect(s.time - t0).toBeGreaterThan(117); expect(s.time - t0).toBeLessThan(135);
  });
  it('send a landing round without a clearance, or with someone on its runway, and bring it back', () => {
    const s = open([plan('LNI1', 'B738', '25L', 100, true)], false, shifts[1]); stage(s, 'LNI1', 'around'); expect(s.log.some(l => /no landing clearance/.test(l.text))).toBe(true); until(s, () => s.find('LNI1')?.stage === 'final'); s.command('LNI1', [{ land: true }]); until(s, () => s.over); expect(s.over).toBe('complete'); expect(s.total).toBe(-50);
    const t = open([plan('LNI1', 'B738', '25L', 200, true), plan('LNI2', 'B738', '25L', 30, false, 'B4')], true, shifts[1]); stage(t, 'LNI2', 'holding'); t.command('LNI2', [{ lineUp: true }]); until(t, () => t.find('LNI1')); t.command('LNI1', [{ land: true }]); stage(t, 'LNI1', 'around'); expect(t.log.some(l => /runway still occupied/.test(l.text))).toBe(true); expect(t.losses).toHaveLength(0); expect(t.moments[0]).toMatchObject({ kind: 'goAround', a: 'LNI1', what: 'LNI1 went around: runway still occupied', points: -150 });
  });
  it('start the late clock at touchdown, or when a departure reaches its runway', () => {
    const s = open([plan('GIA1', 'A320', '25R', 60, false, '12'), plan('BTK2', 'A320', '24', 200, true)], false); s.step(); expect(s.find('GIA1')!.due).toBe(Infinity); stage(s, 'GIA1', 'holding'); const f = s.find('GIA1')!; expect(f.due).toBeCloseTo(s.time + 240, 0); expect(s.latePoints(f)).toBe(0);
    until(s, () => s.find('BTK2')); expect(s.find('BTK2')!.due).toBe(Infinity); s.command('BTK2', [{ land: true }]); stage(s, 'BTK2', 'landing'); expect(s.find('BTK2')!.due).toBeGreaterThan(s.time + 150); until(s, () => s.time >= f.due + 31); expect(s.latePoints(f)).toBe(3);
  });
  it('pause the late clock of a departure while the rules block its take-off, and only then', () => {
    const s = open([plan('GIA1', 'A320', '25R', 60, false, '12'), plan('BTK2', 'A320', '24', 260, true)], false); stage(s, 'GIA1', 'holding'); const f = s.find('GIA1')!, due = f.due; until(s, () => s.rule(f, { takeOff: true })); expect(f.due - due).toBeLessThan(1.5);
    s.command('BTK2', [{ land: true }]); const t0 = s.time; until(s, () => !s.rule(f, { takeOff: true })); const blocked = s.time - t0; expect(blocked).toBeGreaterThan(60); expect(Math.abs(f.due - due - blocked)).toBeLessThan(2.5); expect(s.latePoints(f)).toBe(0);
    until(s, () => s.find('BTK2')?.stage === 'holding'); const open2 = f.due; until(s, () => s.time > open2 + 31); expect(f.paused).toBe(false); expect(f.due).toBe(open2); expect(s.latePoints(f)).toBe(3); // the player could have cleared it all this time
  });
  it('let the player take back a clearance that has not been used', () => { const s = pair(700, false); s.command('GIA1', [{ takeOff: true }, { holdPosition: true }]); const t0 = s.time; until(s, () => s.time > t0 + 20); expect(s.find('GIA1')!.stage).toBe('lined up'); expect(s.command('GIA1', [{ takeOff: true }])).toBeNull(); stage(s, 'GIA1', 'rolling'); });
});

describe('tower commands', () => {
  const c = { callsigns: ['GIA412', 'LNI620'], selected: 'GIA412' };
  it('are read with or without a callsign', () => { expect(parseTower('land', c)).toEqual({ callsign: 'GIA412', instructions: [{ land: true }] }); expect(parseTower('620 LU TO', c)).toEqual({ callsign: 'LNI620', instructions: [{ lineUp: true }, { takeOff: true }] }); for (const x of ['GIA412 X25R', 'X 25R', 'X']) expect(parseTower(x, c)).toEqual({ callsign: 'GIA412', instructions: [{ cross: true }] }); expect(parseTower('H230', c)).toEqual({ error: expect.stringContaining('not a Tower command') }); });
});

describe('tower shifts', () => {
  const R = Math.PI / 180, outline = (a: Aircraft) => { const s = Math.sin(a.heading * R), c = Math.cos(a.heading * R), p: number[][] = []; for (let k = -1; k <= 1.01; k += 0.2) { const L = a.perf.lengthM / 2 * k, W = a.perf.spanM / 2 * k, back = Math.abs(k) * a.perf.lengthM / 8; p.push([a.pos.x * NM_M + s * L, a.pos.y * NM_M + c * L], [a.pos.x * NM_M + c * W - s * back, a.pos.y * NM_M - s * W - c * back]); } return p; };
  for (const data of shifts) it(`${data.id} can be finished with no rule broken, no go-around and no one stuck or touching`, () => {
    for (const [seed, realistic] of [[data.seed, false], [data.seed, true], [11, false], [12, true]] as const) {
      let near = Infinity; const { s, stuck, stuckWho } = playTower(airport, net, rules, data, fleet, airlines, seed, realistic, 4 * 3600, s => { const l = s.flights.filter(f => f.mover); for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) { const a = l[i].a, b = l[j].a; if (Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) * NM_M < 90) for (const p of outline(a)) for (const q of outline(b)) near = Math.min(near, Math.hypot(p[0] - q[0], p[1] - q[1])); } });
      const at = `seed ${seed}`; expect(s.over, at).toBe('complete'); expect(s.losses, at).toEqual([]); expect(s.score.goAround.count, at).toBe(0); expect(s.score.landed.count, at).toBe(s.planned.arrivals); expect(s.score.departed.count, at).toBe(s.planned.departures); expect(stuck, `${at} ${stuckWho}`).toBeLessThan(900); expect(near, at).toBeGreaterThan(3);
    }
  }, 60000);
  it('replay exactly from the same seed and commands', () => {
    const a = playTower(airport, net, rules, shifts[3], fleet, airlines, 4, false).s, b = playTower(airport, net, rules, shifts[3], fleet, airlines, 4, false, 0).s, log = [...a.playerLog]; while (!b.over && b.ticks <= a.ticks) { while (log[0]?.tick === b.ticks) { const c = log.shift()!; expect(b.command(c.callsign, c.instructions)).toBeNull(); } b.step(); } expect(b.log).toEqual(a.log); expect(b.total).toBe(a.total); expect(b.moments).toEqual(a.moments);
  });
});
