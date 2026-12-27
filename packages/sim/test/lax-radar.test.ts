import { describe, expect, it } from 'vitest';
import airlines from '../../../data/aircraft/airlines.json';
import { airport, fleet, shifts } from './lax';
import { check, distance, fromFrame, glideAltitude, makeDepartures, makeTraffic, onGround, Shift, takeOffRunways, TICK, turn, wakeGap, type Aircraft, type Arrival, type Departure, type ShiftData } from '../src';

const at = (callsign: string, type: string, runway: string, along: number, over: Partial<Aircraft> = {}): Aircraft => { const e = airport.ends[runway]; return { callsign, perf: fleet[type], pos: fromFrame(e, along, 0), altitude: 3000, ias: 180, heading: e.course, bank: 0, vs: 0, groundSpeed: 180, track: e.course, phase: 'localizer', cleared: { heading: e.course, altitude: 3000, speed: 180, approach: runway }, ...over }; };
const one = (over: Partial<Arrival> = {}): Arrival => ({ at: 0, callsign: 'AAL412', spoken: 'American 412', type: 'B738', entry: 'east', altitudeFt: 10000, ias: 250, runway: '25L', ...over });
const off = (over: Partial<Departure> = {}): Departure => ({ at: 1, callsign: 'UAL9', spoken: 'United 9', type: 'B738', runway: '25R', exit: 'west', ...over });
const start = (data: ShiftData, list = [one({ at: 9000 })], out: Departure[] = []) => { const s = new Shift(airport, data, fleet, list, 1, false, out); s.step(); return s; };
const run = (s: Shift, seconds: number, until: () => unknown = () => false) => { for (let i = 0; i < seconds / TICK && !until(); i++) s.step(); return s; };
const heard = (s: Shift) => s.log.map(l => l.text).join('\n');
/** On the glide path to a runway, this far out, and with Tower. */
const landing = (s: Shift, id: string, runway: string, along: number) => { const f = s.find(id)!, e = airport.ends[runway]; Object.assign(f.a, { pos: fromFrame(e, along, 0), altitude: glideAltitude(airport, e, along), ias: f.a.perf.approachKt, groundSpeed: f.a.perf.approachKt, heading: e.course, track: e.course, bank: 0, vs: -750, phase: 'glide' }); Object.assign(f.a.cleared, { approach: runway, speed: f.a.perf.approachKt, direct: null }); f.runway = runway; f.tower = f.asked = true; return f; };
const shift = (id: string) => shifts.find(s => s.id === id)!;

describe('arrivals at Los Angeles', () => {
  it('keep the FAA’s wake gaps', () => { expect(['JJ', 'JH', 'JM', 'HH', 'HM', 'MM', 'MH'].map(p => wakeGap(p[0], p[1], airport))).toEqual([3, 5, 7, 3, 5, 3, 3]); });
  it('do not affect each other on 24R and 25L, but need 3 NM or 1,000 ft until both are on final', () => {
    expect(check(at('A', 'B738', '24R', 8), at('B', 'B738', '25L', 8), airport)).toBeNull(); const joining = { phase: 'vectors' as const };
    expect(check(at('A', 'B738', '24R', 8), at('B', 'B738', '25L', 8, joining), airport)).toMatchObject({ need: 3, broken: true }); expect(check(at('A', 'B738', '24R', 8, { altitude: 4000 }), at('B', 'B738', '25L', 8, joining), airport)).toMatchObject({ broken: false });
    expect(check(at('A', 'A388', '24R', 6), at('B', 'B738', '25L', 9.4, joining), airport), 'no wake across').toMatchObject({ need: 3, broken: false });
  });
  it('go to the side they come from', () => { for (const id of ['2', '3', '5', '8']) for (const p of makeTraffic(shift(id), airport, fleet, airlines, 3)) expect(p.runway, `${p.callsign} from the ${p.entry}`).toBe(['east', 'south'].includes(p.entry) ? '25L' : '24R'); });
  it('bring the A380s the briefings promise, flown by airlines that have them', () => { for (const [id, n] of [['3', 2], ['5', 1]] as const) for (let seed = 1; seed <= 30; seed++) { const land = makeTraffic(shift(id), airport, fleet, airlines, seed), big = land.filter(p => p.type === 'A388'); expect(big.length, `shift ${id}, traffic ${seed}`).toBe(n); for (const p of big) expect(['UAE', 'QFA', 'BAW', 'KAL', 'SIA']).toContain(p.callsign.slice(0, 3)); } });
});

describe('take-offs at Los Angeles', () => {
  const data = shift('8');
  it('go from both sides at once: 24L straight ahead, 25R left over the bay, and never too close if nobody says a word', () => {
    for (const [north, south] of [['B738', 'B738'], ['B77W', 'E75L'], ['E75L', 'B77W'], ['A21N', 'B789']]) {
      const s = start(data, undefined, [off({ callsign: 'DAL1', type: north, runway: '24L' }), off({ type: south })]); run(s, 6); const [n, o] = [s.find('DAL1')!, s.find('UAL9')!]; expect(n && o, 'both roll').toBeTruthy();
      run(s, 75, () => !onGround(n.a) && !onGround(o.a) && o.a.altitude > 1500); expect(Math.abs(turn(n.a.cleared.heading, 263))).toBeLessThan(1); expect(Math.abs(turn(o.a.cleared.heading, 228))).toBeLessThan(1); let near = Infinity; run(s, 240, () => { if (!n.a.takeoff && !o.a.takeoff) near = Math.min(near, distance(n.a.pos, o.a.pos)); return false; }); expect(s.losses, `${north} and ${south}`).toEqual([]); expect(s.alerts).toEqual([]); expect(near, `${north} and ${south}`).toBeGreaterThan(3.3);
    }
  });
  it('do not wait for a heavy from the other side, but two minutes for one on their own runway', () => { for (const [runway, least, most] of [['24L', 0, 5], ['25R', 119, 150]] as const) { const s = start(data, undefined, [off({ callsign: 'JAL8', type: 'B77W' }), off({ callsign: 'SWA2', at: 2, runway })]); run(s, 20, () => s.find('JAL8')); const t = s.time; run(s, 400, () => s.find('SWA2')); expect(s.time - t, runway).toBeGreaterThanOrEqual(least); expect(s.time - t, runway).toBeLessThan(most); } });
  it('count as too close once one is turned towards the other', () => { const s = start(data, undefined, [off({ callsign: 'DAL1', runway: '24L' }), off()]); run(s, 70, () => s.find('DAL1') && s.find('DAL1')!.a.altitude > 700); s.command('DAL1', [{ heading: 160 }]); run(s, 90, () => s.losses.length); expect(s.losses.length).toBe(1); });
  it('leave from the side of their terminal, and A380s never from 25R or 07L', () => {
    for (const id of ['5', '7', '8']) for (let seed = 1; seed <= 20; seed++) { const d = shift(id), land = makeTraffic(d, airport, fleet, airlines, seed); for (const p of makeDepartures(d, land, airlines, seed)) { const north = /^(24L|06R)$/.test(p.runway), by = p.callsign.slice(0, 3); if (['SWA', 'JBU', 'DAL'].includes(by)) expect(north, `${p.callsign} from ${p.runway}`).toBe(true); if (['UAL', 'AAL', 'ASA', 'SKW'].includes(by)) expect(north, `${p.callsign} from ${p.runway}`).toBe(false); if (p.type === 'A388') expect(north, p.callsign).toBe(true); } }
  });
  it('wait for a landing inside 2 NM on the runway beside, not for one on the other side', () => { const go = (runway: string, along: number) => { const s = start(shift('8'), [one({ runway })], [off()]); landing(s, 'AAL412', runway, along); run(s, 4); return !!s.find('UAL9'); }; expect(go('25L', 2.6)).toBe(true); expect(go('25L', 1.8)).toBe(false); expect(go('24R', 1.8)).toBe(true); });
});

describe('over the ocean', () => {
  const data = shift('6'), with06R = (along: number) => { const s = start(data, [one({ runway: '06R', entry: 'west' })], [off()]); landing(s, 'AAL412', '06R', along); run(s, 4); return s; };
  it('lets a take-off go only while the next landing is 10 NM out, on final or not', () => { expect(with06R(10.6).find('UAL9')).toBeDefined(); const s = with06R(9.5); expect(s.find('UAL9')).toBeUndefined(); expect(s.blocked()).toBe('AAL412 is landing the other way, on 06R'); run(s, 400, () => s.find('UAL9')); expect(s.find('AAL412')?.touchdown ?? 0, 'goes once it is down').toBeGreaterThan(0); });
  it('keeps the two apart even if the player says nothing', () => { const s = with06R(10.2), f = s.find('UAL9')!, g = s.find('AAL412')!; let least = Infinity; run(s, 260, () => { if (!onGround(f.a) && !onGround(g.a) && Math.abs(f.a.altitude - g.a.altitude) < 1000) least = Math.min(least, distance(f.a.pos, g.a.pos)); return false; }); expect(s.losses).toEqual([]); expect(least).toBeGreaterThan(2.9); });
});

describe('the Santa Ana wind', () => {
  const data = shift('7');
  it('moves each side’s take-offs to the other end of its runway', () => { expect(takeOffRunways(data).sort()).toEqual(['06R', '07L', '24L', '25R']); const land = makeTraffic(data, airport, fleet, airlines, data.seed), out = makeDepartures(data, land, airlines, data.seed); for (const p of out) expect(/^2/.test(p.runway), `${p.callsign} at ${p.at}`).toBe(p.at < data.change!.at - 240); expect(new Set(out.map(p => p.runway)).size).toBeGreaterThan(2); for (const p of land) if (p.at > 1500) expect(['06L', '07R']).toContain(p.runway); });
  it('opens both new take-off runways at 25:00, and says so', () => { const s = start(data, undefined, []); for (const r of ['06R', '07L']) { expect(s.opensFor(r)).toBe(false); expect(s.opensFor('25R')).toBe(true); } run(s, 1501); for (const r of ['06R', '07L']) expect(s.opensFor(r)).toBe(true); expect(heard(s)).toMatch(/At 25:00 runways 06L and 07R open for landings and 07L and 06R for take-offs, and 24R and 25L take no more approach clearances/); expect(s.runways).toEqual(['06L', '07R']); });
  it('gives those on the radar the other end of the same runway', () => { const s = start(data, [one(), one({ callsign: 'SWA7', entry: 'northwest', runway: '24R' })], []); for (const f of s.flights) { f.a.pos = { x: f.a.pos.x, y: 30 }; f.a.cleared.altitude = f.a.altitude; } s.ticks = 1498 / TICK; run(s, 4); expect(s.find('AAL412')!.runway).toBe('07R'); expect(s.find('SWA7')!.runway).toBe('06L'); });
});

describe('Los Angeles’ mountains and radio', () => {
  it('keep aircraft at 3,000 ft or above over Palos Verdes', () => { const s = start(shift('1'), [one()]), f = s.flights[0], p = airport.terrain.find(t => t.name === 'Palos Verdes')!; Object.assign(f.a, { pos: { x: p.x + 6, y: p.y }, heading: 270, track: 270, altitude: 4000 }); f.a.cleared.heading = 270; f.a.cleared.altitude = 4000; s.command('AAL412', [{ altitude: 2000 }]); run(s, 7); expect(heard(s)).toContain('terrain: Palos Verdes needs 3,000 feet'); });
  it('leaves both finals and all ways in clear of high ground', () => { for (const r of ['24R', '25L', '06L', '07R']) for (let d = 0; d <= 25; d++) for (const t of airport.terrain) expect(distance(fromFrame(airport.ends[r], d, 0), t), `${t.name}, ${d} NM from ${r}`).toBeGreaterThan(t.radiusNm); });
  it('uses its own callsigns, and flight levels only from 18,000 ft', () => { const s = start(shift('4'), [one()], [off({ exit: 'northeast' })]); run(s, 60, () => /airborne/.test(heard(s))); expect(heard(s)).toMatch(/^SoCal Approach, American 412, 10,000 feet, inbound from SEAVU\./); expect(heard(s)).toMatch(/SoCal Departure, United 9, airborne, climbing to 5,000 feet, for ORCKA\./); });
});
