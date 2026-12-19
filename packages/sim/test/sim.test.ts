import { describe, expect, it } from 'vitest';
import airportData from '../../../data/airports/wiii/airport.json';
import a320 from '../../../data/aircraft/a320.json';
import scenario from '../../../data/scenarios/phase0.json';
import { approachFrame, bearing, distance, fromFrame, glideAltitude, loadAirport, move, NM_M, Simulation, stepAircraft, TICK, trueAirspeed, turn, turnRadiusNm, type Aircraft, type Scenario } from '../src';

const airport = loadAirport(airportData), sc = scenario as unknown as Scenario, calm = { surface: [0, 0], at10000: [0, 0] };
const plane = (over: Partial<Aircraft> = {}): Aircraft => ({ callsign: 'T', perf: a320, pos: { x: 0, y: 0 }, altitude: 5000, ias: 210, heading: 0, bank: 0, vs: 0, groundSpeed: 226, track: 0, phase: 'vectors',
  cleared: { heading: 0, altitude: 5000, speed: 210, approach: null }, ...over });
const fly = (a: Aircraft, s: number, wind = calm, each?: () => void) => { const ev: string[] = []; for (let t = 0; t < s; t += TICK) { ev.push(...stepAircraft(a, airport, wind, TICK)); each?.(); } return ev; };
const onFinal = (along: number, lateral: number, off: number, altitude = 3000) => { const e = airport.ends['25L'], h = e.course + off;
  return plane({ pos: fromFrame(e, along, lateral), heading: h, track: h, altitude, ias: 200, groundSpeed: 209, cleared: { heading: h, altitude, speed: 210, approach: '25L' } }); };

describe('map', () => {
  it('draws each runway at its published length', () => { for (const r of airportData.runways) expect(Math.abs(airport.ends[r.ends[0].id].lengthNm * NM_M - r.lengthM)).toBeLessThan(30); });
  it('converts there and back', () => { const p = airport.proj.toXY(-6.3, 108.3), [la, lo] = airport.proj.toLatLon(p); expect(la).toBeCloseTo(-6.3, 9); expect(lo).toBeCloseTo(108.3, 9); });
  it('puts the runways 0.5 km and 2.4 km apart', () => {
    const gap = (a: string, b: string) => Math.abs(approachFrame(airport.ends[a], airport.ends[b].threshold).lateral) * NM_M;
    expect(gap('25R', '24')).toBeGreaterThan(450); expect(gap('25R', '24')).toBeLessThan(530); expect(gap('25L', '25R')).toBeGreaterThan(2350); expect(gap('25L', '25R')).toBeLessThan(2480); });
  it('puts every runway on the same heading, near 248 true', () => { for (const id of ['24', '25L', '25R']) expect(Math.abs(airport.ends[id].course - 248.4)).toBeLessThan(0.6); });
});
describe('movement', () => {
  it('turns with the radius physics gives', () => {
    const a = plane({ cleared: { heading: 180, altitude: 5000, speed: 210, approach: null } }); let maxX = 0;
    fly(a, 120, calm, () => { maxX = Math.max(maxX, Math.abs(a.pos.x)); });
    const want = 2 * turnRadiusNm(trueAirspeed(210, 5000), 25); expect(maxX).toBeGreaterThan(want * 0.98); expect(maxX).toBeLessThan(want * 1.2); });
  it('takes the short way round and stops on the heading', () => { const a = plane({ heading: 350, track: 350, cleared: { heading: 20, altitude: 5000, speed: 210, approach: null } }); let low = 0; fly(a, 90, calm, () => { low = Math.max(low, Math.abs(turn(5, a.heading))); }); expect(low).toBeLessThan(18); expect(Math.abs(turn(a.heading, 20))).toBeLessThan(0.5); });
  it('descends at the published rate and levels off without overshoot', () => {
    const a = plane({ altitude: 9000, ias: 250, cleared: { heading: 0, altitude: 5000, speed: 250, approach: null } }); let vs = 0, low = 9e9;
    fly(a, 300, calm, () => { vs = Math.min(vs, a.vs); low = Math.min(low, a.altitude); }); expect(vs).toBeCloseTo(-1970, -1); expect(low).toBeGreaterThan(4980); expect(a.altitude).toBeCloseTo(5000, -1); });
  it('holds 250 kt or less below 10,000 ft', () => { const a = plane({ altitude: 13000, ias: 280, cleared: { heading: 0, altitude: 7000, speed: 280, approach: null } }); fly(a, 400, calm, () => { if (a.altitude < 9500) expect(a.ias).toBeLessThan(252); }); });
});
describe('approach', () => {
  for (const [name, lat, off] of [['north', 3, -30], ['south', -3, 30], ['south at 20°', -2, 20]] as const)
    it(`turns on to final from the ${name}`, () => { const a = onFinal(15, lat, off); let over = 0; const ev = fly(a, 170, calm, () => { const f = approachFrame(airport.ends['25L'], a.pos); if (a.phase !== 'vectors') over = Math.max(over, -f.lateral * Math.sign(lat)); });
      expect(ev).toContain('localizer'); expect(over).toBeLessThan(0.15); expect(Math.abs(approachFrame(airport.ends['25L'], a.pos).lateral)).toBeLessThan(0.02); });
  it('meets the glide path from below and follows it', () => { const a = onFinal(13, 0, 0); const ev = fly(a, 200); expect(ev).toContain('glide'); expect(a.phase).toBe('glide');
    expect(Math.abs(a.altitude - glideAltitude(airport, airport.ends['25L'], approachFrame(airport.ends['25L'], a.pos).along))).toBeLessThan(25); });
  it('flies through final when the angle is too steep', () => { const ev = fly(onFinal(15, -3, 80), 200); expect(ev).toContain('missed-localizer'); expect(ev).not.toContain('localizer'); });
  it('goes around when left too high', () => { const a = onFinal(9, 0, 0, 6000); const ev = fly(a, 300); expect(ev).toContain('go-around'); expect(ev).not.toContain('touchdown'); expect(a.altitude).toBeCloseTo(3000, -2); });
});
describe('phase 0 test: one A320 lands itself on 25L', () => {
  const winds = [sc.wind, calm, { surface: [180, 15], at10000: [180, 35] }, { surface: [340, 15], at10000: [320, 35] }, { surface: [68, 8], at10000: [68, 25] }];
  for (const e of sc.entries) for (const [i, wind] of winds.entries()) it(`from the ${e.id}, wind ${i + 1}`, () => {
    for (let seed = 1; seed <= 6; seed++) {
      const s = new Simulation(airport, { ...sc, wind }, e.id, a320, seed), at: Record<number, number> = {};
      while (!s.done && s.time < 3600) { s.step(); for (const d of [8, 4]) if (s.frame.along < d && s.aircraft.phase === 'glide') at[d] ??= s.aircraft.ias; }
      const l = s.aircraft.landing!; expect(s.done).toBe(true);
      expect(l.pastThresholdM).toBeGreaterThan(250); expect(l.pastThresholdM).toBeLessThan(900); expect(l.offCentreM).toBeLessThan(8);
      expect(l.sinkFpm).toBeLessThan(250); expect(l.speedKt).toBeGreaterThan(128); expect(l.speedKt).toBeLessThan(145); expect(l.stopM).toBeLessThan(3660);
      expect(at[8]).toBeLessThan(183); expect(at[4]).toBeLessThan(153); expect(s.log.some(x => /Going around|Crossed final/.test(x.text))).toBe(false);
    } });
  it('a player instruction replaces one the computer just sent', () => { const s = new Simulation(airport, sc, 'south', a320, 2); s.step(); s.step(); s.command([{ heading: 301 }, { altitude: 14000 }]); for (let i = 0; i < 80; i++) s.step();
    expect(s.aircraft.cleared).toMatchObject({ heading: 301, altitude: 14000 }); });
  it('lands a flight the player controls by hand', () => { const s = new Simulation(airport, sc, 'east', a320, 3), e = airport.ends['25L'];
    s.command([{ heading: 287 }, { altitude: 3000 }, { speed: 210 }]); while (s.frame.lateral < -4.5) s.step(); s.command([{ heading: e.course + 25 }, { approach: '25L' }]); while (!s.done && s.time < 3600) s.step();
    expect(s.aircraft.landing!.offCentreM).toBeLessThan(8); });
  it('replays exactly from the player log', () => {
    const run = (log?: Simulation['playerLog']) => { const s = new Simulation(airport, sc, 'east', a320, 7); for (let t = 0; t < 2400; t++) { if (log) for (const c of log.filter(c => c.tick === t)) s.command(c.commands); else { if (t === 400) s.command([{ heading: 200 }]); if (t === 900) s.command([{ altitude: 4000 }, { speed: 190 }]); } s.step(); } return s; };
    const a = run(), b = run(a.playerLog); expect(b.aircraft).toEqual(a.aircraft); expect(b.log).toEqual(a.log); });
});
