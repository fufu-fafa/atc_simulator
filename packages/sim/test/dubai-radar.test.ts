import { describe, expect, it } from 'vitest';
import airlines from '../../../data/aircraft/airlines.json';
import { airport, fleet, shifts } from './dubai';
import { approachFrame, check, distance, fromFrame, glideAltitude, makeDepartures, makeTraffic, move, NM_M, onGround, pastStart, Shift, TICK, wakeGap, type Aircraft, type Arrival, type Departure, type ShiftData } from '../src';

/** An aircraft on a final: NM out from the threshold of 30L, whichever runway it is for, so that two of them are as far apart as these numbers say. */
const at = (callsign: string, type: string, runway: string, along: number, over: Partial<Aircraft> = {}): Aircraft => { const e = airport.ends[runway], beyond = approachFrame(airport.ends['30L'], e.threshold).along; return { callsign, perf: fleet[type], pos: fromFrame(e, along - beyond, 0), altitude: 2000, ias: 180, heading: e.course, bank: 0, vs: 0, groundSpeed: 180, track: e.course, phase: 'localizer', cleared: { heading: e.course, altitude: 2000, speed: 180, approach: runway }, ...over }; };
const one = (over: Partial<Arrival> = {}): Arrival => ({ at: 0, callsign: 'UAE412', spoken: 'Emirates 412', type: 'B77W', entry: 'east', altitudeFt: 12000, ias: 250, runway: '30L', ...over });
const start = (data: ShiftData, list = [one()], out: Departure[] = []) => { const s = new Shift(airport, data, fleet, list, 1, false, out); s.step(); return s; };
const run = (s: Shift, seconds: number, until: () => unknown = () => false) => { for (let i = 0; i < seconds / TICK && !until(); i++) s.step(); return s; };
const heard = (s: Shift) => s.log.map(l => l.text).join('\n');
/** On the glide path to a runway, this far out, and with Tower. */
const landing = (s: Shift, id: string, runway: string, along: number) => { const f = s.find(id)!, e = airport.ends[runway]; Object.assign(f.a, { pos: fromFrame(e, along, 0), altitude: glideAltitude(airport, e, along), ias: f.a.perf.approachKt, groundSpeed: f.a.perf.approachKt, heading: e.course, track: e.course, bank: 0, vs: -750, phase: 'glide' }); Object.assign(f.a.cleared, { approach: runway, speed: f.a.perf.approachKt, direct: null }); f.runway = runway; f.tower = f.asked = true; return f; };

describe('one stream for two runways', () => {
  it('uses ICAO’s enhanced wake table, and leaves the basic one to other airports', () => { const pairs = ['JJ', 'JH', 'JM', 'HH', 'HM', 'MM', 'MH']; expect(pairs.map(p => wakeGap(p[0], p[1], airport))).toEqual([3, 4, 5, 3, 4, 3, 3]); expect(pairs.map(p => wakeGap(p[0], p[1]))).toEqual([3, 5, 7, 4, 5, 3, 3]); });
  it('keeps 3 NM between any two on the finals, whichever runway they are for', () => { for (const [p, q] of [['30L', '30R'], ['30R', '30L'], ['30L', '30L']]) { expect(check(at('A', 'B738', p, 6), at('B', 'B738', q, 8.7), airport), `${p} ${q}`).toMatchObject({ need: 3, broken: true }); expect(check(at('A', 'B738', p, 6), at('B', 'B738', q, 9.2), airport), `${p} ${q}`).toMatchObject({ need: 3, broken: false }); } });
  it('lets a smaller jet close up behind an A380 on 30R, above its wake, but not the other way round', () => {
    for (const [ahead, behind, type, need] of [['30L', '30L', 'A388', 5], ['30L', '30R', 'A388', 3], ['30R', '30L', 'A388', 5], ['30R', '30R', 'A388', 5], ['30L', '30L', 'B77W', 4], ['30L', '30R', 'B77W', 3]] as const) expect(check(at('UAE1', type, ahead, 5), at('FDB2', 'B738', behind, 8.4), airport), `${type} on ${ahead}, behind it on ${behind}`).toMatchObject({ need, broken: need > 3 });
    const joins = (runway: string) => check(at('UAE1', 'A388', '30L', 6), at('FDB2', 'B738', runway, 9.6, { phase: 'vectors' }), airport); expect(joins('30R')).toMatchObject({ need: 3, broken: false }); expect(joins('30L')).toMatchObject({ need: 5, broken: true }); // the same while it is still joining
  });
  it('shows both finals as one line, nearest first, and pays for a tight gap across them', () => {
    const s = start(shifts[1], [one({ callsign: 'UAE1', type: 'A388' }), one({ callsign: 'FDB2', type: 'B738', entry: 'north' }), one({ callsign: 'FDB3', type: 'B738', entry: 'northwest' })]); landing(s, 'UAE1', '30L', 0.6); landing(s, 'FDB2', '30R', 4.8 - 0.05); landing(s, 'FDB3', '30L', 9); // FDB2 is 3.1 NM behind, since 30R begins a mile further on
    expect(s.inLine('30L').map(f => f.a.callsign)).toEqual(['UAE1', 'FDB2', 'FDB3']); expect(s.line('30L').map(f => f.a.callsign)).toEqual(['UAE1', 'FDB3']); run(s, 60, () => s.find('UAE1')!.touchdown); expect(s.find('FDB2')!.spacing).toMatchObject({ need: 3 }); run(s, 200, () => s.find('FDB2')?.touchdown); expect(s.losses).toEqual([]); expect(s.score.tight.count).toBe(1);
  });
  it('keeps arrivals on 30L in mind until the player sends them elsewhere', () => { for (const p of makeTraffic(shifts[1], airport, fleet, airlines, 2)) expect(p.runway).toBe('30L'); });
});

describe('take-offs at Dubai', () => {
  const ready = (over: Partial<Departure> = {}): Departure => ({ at: 0, callsign: 'FDB9', spoken: 'Skydubai 9', type: 'B738', runway: '30R', exit: 'west', ...over });
  const off = (along: number, data = shifts[3]) => { const s = start(data, [one({ runway: data.runways[0] })], [ready({ at: 1, runway: data.departures!.runway })]); landing(s, 'UAE412', data.runways[0], along); run(s, 3); return s; };
  it('wait only for a landing inside 2 NM on the runway beside', () => { expect(off(2.4).find('FDB9')).toBeDefined(); const s = off(1.9); expect(s.find('FDB9')).toBeUndefined(); expect(s.blocked()).toBe('UAE412 is landing on 30L'); run(s, 90, () => s.find('FDB9')); expect(s.find('UAE412')?.touchdown ?? 0).toBeGreaterThan(0); });
  it('wait for 4 NM in fog', () => { expect(shifts[5].fog).toBeDefined(); expect(off(3.6, shifts[5]).find('FDB9')).toBeUndefined(); expect(off(4.4, shifts[5]).find('FDB9')).toBeDefined(); });
  it('begin where aircraft line up, not at the end of the pavement', () => { const s = off(8), f = s.find('FDB9')!, from = pastStart(airport.ends['30R'], f.a.pos); expect(from).toBeGreaterThan(440); expect(from).toBeLessThan(520); });
  it('follow an A380 after 140 seconds, or 100 for a heavy one', () => { for (const [type, seconds] of [['B738', 140], ['B77W', 100]] as const) { const s = start(shifts[3], [one({ at: 3000 })], [ready({ at: 1, callsign: 'UAE8', type: 'A388' }), ready({ at: 2, type })]); run(s, 20, () => s.find('UAE8')); const t = s.time; run(s, 400, () => s.find('FDB9')); expect(s.time - t, type).toBeGreaterThan(seconds - 1); expect(s.time - t, type).toBeLessThan(seconds + 25); } });
  it('go to Control on their way out, also beyond the fix they leave by', () => { const s = off(8), f = s.find('FDB9')!, fix = airport.beacons.NABIX; run(s, 90, () => !onGround(f.a)); Object.assign(f.a, { pos: move(fix, 268, 6), altitude: 12000, heading: 268, track: 268, phase: 'vectors' }); f.a.cleared.heading = 268; f.a.cleared.altitude = 12000; expect(distance({ x: 0, y: 0 }, f.a.pos)).toBeGreaterThan(50); expect(s.notReady(f)).toBeNull(); Object.assign(f.a, { heading: 88, track: 88 }); expect(s.notReady(f)).toMatch(/not flying towards NABIX/); });
});

describe('A380s on the radar', () => {
  const a380s = (list: { type: string }[]) => list.flatMap((p, i) => p.type === 'A388' ? [i] : []);
  it('come in the numbers the briefings give, in both directions, and never first or last', () => {
    for (const [id, arriving, leaving] of [['3', 3, 0], ['4', 1, 1], ['5', 2, 0], ['6', 1, 1], ['7', 2, 1]] as const) for (let seed = 1; seed <= 30; seed++) {
      const data = shifts.find(s => s.id === id)!, land = makeTraffic(data, airport, fleet, airlines, seed), leave = makeDepartures(data, land, airlines, seed), why = `shift ${id}, traffic ${seed}`;
      expect([a380s(land).length, a380s(leave).length], why).toEqual([arriving, leaving]); for (const [list, at] of [[land, a380s(land)], [leave, a380s(leave)]] as const) for (const i of at) { expect(i, why).toBeGreaterThan(1); expect(i, why).toBeLessThan(list.length - 2); }
    }
  });
});

describe('fog', () => {
  const two = (gap: number) => { const s = start(shifts[5], [one({ callsign: 'UAE1', runway: '12L' }), one({ callsign: 'FDB2', type: 'B738', entry: 'north', runway: '12L' })]); landing(s, 'UAE1', '12L', 2); landing(s, 'FDB2', '12L', 2 + gap); run(s, 420, () => s.score.landed.count === 2 || s.score.goAround.count); return s; };
  it('sends a landing round when the one before has not reported the runway clear', () => { const s = two(4.2); expect(s.score.goAround.count).toBe(1); expect(heard(s)).toContain('Going around, runway not reported clear'); expect(s.losses).toEqual([]); });
  it('leaves room for both with 6 NM between them, which is what the strip asks for', () => { const s = two(6.2); expect(s.score.goAround.count).toBe(0); expect(s.score.landed.count).toBe(2); const [a, b] = [{ a: at('A', 'B738', '12L', 5) }, { a: at('B', 'B738', '12L', 11) }] as never[]; expect(s.gapFor(a, b)).toBe(6); });
});

describe('the Burj Khalifa', () => {
  it('keeps aircraft at 4,000 ft or above around it', () => { const s = start(shifts[0]), f = s.flights[0], p = airport.terrain.find(t => t.name === 'Burj Khalifa')!; Object.assign(f.a, { pos: { x: p.x + 5, y: p.y }, heading: 270, track: 270, altitude: 5000 }); f.a.cleared.heading = 270; f.a.cleared.altitude = 5000; s.command('UAE412', [{ altitude: 2000 }]); run(s, 7); expect(heard(s)).toContain('terrain: Burj Khalifa needs 4,000 feet'); expect(f.a.cleared.altitude).toBe(5000); });
});

describe('Dubai’s radio', () => {
  it('uses its own callsigns', () => { const s = start(shifts[3], [one()], [{ at: 1, callsign: 'FDB9', spoken: 'Skydubai 9', type: 'B738', runway: '30R', exit: 'west' }]); run(s, 60, () => /airborne/.test(heard(s))); expect(heard(s)).toMatch(/^Dubai Arrivals, Emirates 412 heavy, 12,000 feet, inbound from IMPED\./); expect(heard(s)).toMatch(/Dubai Departures, Skydubai 9, airborne, climbing to 4,000 feet, for NABIX\./); expect(heard(s)).not.toMatch(/Jakarta|Soekarno/); });
});
