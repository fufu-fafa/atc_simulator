import { describe, expect, it } from 'vitest';
import airportData from '../../../data/airports/wiii/airport.json';
import arrivals from '../../../data/airports/wiii/arrivals.json';
import airlines from '../../../data/aircraft/airlines.json';
import a320 from '../../../data/aircraft/a320.json';
import b738 from '../../../data/aircraft/b738.json';
import at76 from '../../../data/aircraft/at76.json';
import a333 from '../../../data/aircraft/a333.json';
import b77w from '../../../data/aircraft/b77w.json';
import a388 from '../../../data/aircraft/a388.json';
import shift1 from '../../../data/scenarios/shift1.json';
import shift2 from '../../../data/scenarios/shift2.json';
import shift3 from '../../../data/scenarios/shift3.json';
import shift4 from '../../../data/scenarios/shift4.json';
import shift5 from '../../../data/scenarios/shift5.json';
import shift6 from '../../../data/scenarios/shift6.json';
import shift7 from '../../../data/scenarios/shift7.json';
import shift8 from '../../../data/scenarios/shift8.json';
import { playShift } from './bot';
import { approachFrame, bearing, check, distance, findAlerts, fromFrame, loadAirport, makeDepartures, makeTraffic, parseCommand, Shift, stepAircraft, TICK, turn, wakeGap, wayOut, windOf, type Aircraft, type Arrival, type Departure, type Fleet, type Instruction, type ShiftData } from '../src';

const airport = loadAirport(airportData, arrivals), fleet: Fleet = { A320: a320, B738: b738, AT76: at76, A333: a333, B77W: b77w, A388: a388 }, shifts = [shift1, shift2, shift3, shift4, shift5, shift6, shift7, shift8] as unknown as ShiftData[], calm = { surface: [0, 0], at10000: [0, 0] };
const traffic = (s: ShiftData, seed = s.seed) => makeTraffic(s, airport, fleet, airlines, seed);
/** An aircraft on or near a final: NM out, NM to the side, degrees off course. */
const at = (callsign: string, type: string, runway: string, along: number, lateral = 0, over: Partial<Aircraft> = {}, off = 0): Aircraft => { const e = airport.ends[runway], h = e.course + off; return { callsign, perf: fleet[type], pos: fromFrame(e, along, lateral), altitude: 3000, ias: 180, heading: h, bank: 0, vs: 0, groundSpeed: 188, track: h, phase: 'localizer', cleared: { heading: h, altitude: 3000, speed: 180, approach: runway }, ...over }; };
const one = (over: Partial<Arrival> = {}): Arrival => ({ at: 0, callsign: 'GIA412', spoken: 'Indonesia 412', type: 'A320', entry: 'east', altitudeFt: 11000, ias: 280, runway: '25L', ...over });
const start = (list = [one()], data = shifts[1], realistic = false) => { const s = new Shift(airport, data, fleet, list, 1, realistic); s.step(); return s; };
const leaving = (s: ShiftData, seed = s.seed) => makeDepartures(s, traffic(s, seed), airlines, seed);
const run = (s: Shift, seconds: number) => { for (let i = 0; i < seconds / TICK; i++) s.step(); return s; };
const heard = (s: Shift) => s.log.map(l => l.text).join('\n');

describe('typed commands', () => {
  const c = { callsigns: ['GIA412', 'LNI620', 'CTV620'], selected: 'GIA412', fixes: ['IMU', 'DKI'], runways: ['24', '25L'], variationDeg: 1 };
  const ok = (line: string, instructions: Instruction[], callsign = 'GIA412') => expect(parseCommand(line, c)).toEqual({ callsign, instructions });
  it('reads every command in the plan', () => {
    ok('GIA412 H230', [{ heading: 231 }]); ok('GIA412 A30', [{ altitude: 3000 }]); ok('GIA412 S180', [{ speed: 180 }]); ok('GIA412 D IMU', [{ direct: 'IMU' }]);
    ok('GIA412 APP 25L', [{ approach: '25L' }]); ok('GIA412 HOLD IMU', [{ hold: 'IMU' }]); ok('GIA412 TWR', [{ tower: true }]); ok('GIA412 GA', [{ goAround: true }]); });
  it('chains commands, ignores case and accepts short forms', () => { ok('lni620 h230 a30 s180', [{ heading: 231 }, { altitude: 3000 }, { speed: 180 }], 'LNI620'); ok('412 h 90 app24', [{ heading: 91 }, { approach: '24' }]); ok('a3000 hold', [{ altitude: 3000 }, { hold: null }]); });
  it('says what is wrong', () => { for (const [line, why] of [['', 'Type a command'], ['XYZ999 H230', 'not on the radar'], ['620 H230', 'More than one'], ['999 H230', 'numbered 999'], ['H400', 'not a heading'], ['H', 'needs a number'], ['D ABC', 'needs a fix'], ['APP 07L', 'runway in use'], ['FLY', 'not a command'], ['GIA412', 'What should'], ['TAXI T3', 'is for Ground']])
    expect((parseCommand(line, c) as { error: string }).error).toContain(why); });
});
describe('pilots', () => {
  it('answer after 2 to 6 seconds, then act', () => { const s = start(); s.command('GIA412', [{ heading: 200 }]); run(s, 1.5); expect(s.flights[0].a.cleared.heading).not.toBe(200); run(s, 5); expect(s.flights[0].a.cleared.heading).toBe(200); expect(heard(s)).toContain('Turn left heading 199, Indonesia 412.'); });
  it('refuse what they cannot do, and do the rest', () => { const s = start(); s.command('GIA412', [{ speed: 100 }, { altitude: 8000 }, { approach: '25R' }]); run(s, 7); expect(s.flights[0].a.cleared).toMatchObject({ speed: 280, altitude: 8000, approach: null }); expect(heard(s)).toMatch(/unable 100 knots, our minimum is 140/); expect(heard(s)).toMatch(/not in use/); });
  it('refuse a descent into terrain', () => { const s = start(), p = airport.terrain[0]; Object.assign(s.flights[0].a, { pos: { x: p.x + 12, y: p.y }, track: 270, altitude: 14000 }); s.command('GIA412', [{ altitude: 6000 }]); run(s, 7); expect(heard(s)).toContain('terrain: Mt Pangrango'); expect(s.flights[0].a.cleared.altitude).not.toBe(6000); });
  it('refuse 24 in an A380', () => { const s = start([one({ type: 'A388' })]); s.command('GIA412', [{ approach: '24' }]); run(s, 7); expect(heard(s)).toContain('cannot take our size'); });
  it('fly to a fix and carry on past it', () => { const s = start(); s.command('GIA412', [{ direct: 'DKI' }]); let near = 99; for (let i = 0; i < 4 * 600; i++) { s.step(); near = Math.min(near, distance(s.flights[0].a.pos, airport.beacons.DKI)); } expect(near).toBeLessThan(0.4); expect(s.flights[0].a.cleared.direct).toBeNull(); expect(heard(s)).toContain('Over the fix'); });
  it('hold over a fix until told otherwise', () => { const s = start([one({ ias: 220 })]); s.command('GIA412', [{ hold: 'DKI' }, { speed: 210 }]); run(s, 560); let far = 0, passes = 0, was = false; for (let i = 0; i < 4 * 900; i++) { s.step(); const d = distance(s.flights[0].a.pos, airport.beacons.DKI); far = Math.max(far, d); const near = d < 0.4; if (near && !was) passes++; was = near; } expect(far).toBeLessThan(9); expect(passes).toBeGreaterThanOrEqual(2); expect(passes).toBeLessThanOrEqual(5); });
});
describe('landing deadline', () => {
  for (const [after, points] of [[-30, 0], [9, 0], [10.5, 1], [65, 6]] as const) it(`costs ${points} when landing ${after} s after it`, () => {
    const s = start(), f = s.flights[0], due = f.due; s.ticks = Math.round((due + after) / TICK) - 1; f.tower = true;
    Object.assign(f.a, at('GIA412', 'A320', '25L', 0.02, 0, { phase: 'flare', altitude: 35, ias: 135, groundSpeed: 137, vs: -200 }));
    for (let i = 0; i < 200 && f.touchdown === null; i++) { s.ticks = Math.round((due + after) / TICK) - 1; s.step(); }
    expect(f.touchdown).not.toBeNull(); expect(s.latePoints(f)).toBe(points); expect(-s.score.delay.points).toBeCloseTo(points); run(s, 30); expect(s.latePoints(f)).toBe(points); });
});
describe('allowances in shifts 3 and 5', () => {
  for (const data of [shifts[2], shifts[4]]) {
    const begin = () => start([one()], data);
    it(`shift ${data.id} gives each flight twelve free messages, then costs 5 for each one more`, () => {
      const s = begin(); for (let i = 0; i < 12; i++) expect(s.command('GIA412', [{ speed: 250 }])).toBeNull(); expect(s.score.commands.points).toBe(0);
      s.command('GIA412', [{ speed: 250 }]); s.command('GIA412', [{ speed: 250 }]); expect(s.score.commands).toEqual({ count: 2, points: -10 }); });
    it(`shift ${data.id} gives every arrival its extra minutes, and takes 1 point for every 20 seconds late`, () => {
      const s = begin(), f = s.flights[0]; expect(data.extraMinutes).toBeGreaterThan(0); expect(f.due - start().flights[0].due).toBeCloseTo(data.extraMinutes! * 60, 5);
      for (const [after, points] of [[19, 0], [20.5, 1], [65, 3], [125, 6]]) { f.touchdown = f.due + after; expect(s.latePoints(f)).toBe(points); } });
  }
  it('other shifts keep six free messages and 1 point every 10 seconds', () => {
    const s = start(), f = s.flights[0]; for (let i = 0; i < 7; i++) s.command('GIA412', [{ speed: 250 }]); expect(s.score.commands.points).toBe(-5);
    f.touchdown = f.due + 65; expect(s.latePoints(f)).toBe(6); });
});
describe('separation', () => {
  it('uses the wake table, or 3 NM', () => { expect(['JH', 'JM', 'HH', 'HM', 'MM', 'MH', 'ML'].map(p => wakeGap(p[0], p[1]))).toEqual([5, 7, 4, 5, 3, 3, 5]); });
  it('needs 3 NM or 1,000 ft', () => { const a = at('A', 'A320', '25L', 20, -8, { phase: 'vectors' }), b = (over: Partial<Aircraft>) => at('B', 'A320', '25L', 20, -5.5, { phase: 'vectors', ...over }); expect(check(a, b({}), airport)!.broken).toBe(true); expect(check(a, b({ altitude: 4000 }), airport)!.broken).toBe(false); expect(check(a, at('B', 'A320', '25L', 20, -4.9, { phase: 'vectors' }), airport)!.broken).toBe(false); });
  it('keeps wake gaps on final even though the glide path separates heights', () => { const lead = at('A', 'A333', '25L', 5, 0, { phase: 'glide', altitude: 1600 }), c = check(lead, at('B', 'A320', '25L', 9.5), airport)!; expect(c).toMatchObject({ need: 5, broken: true }); });
  it('treats 24 and 25L as independent only once both are on final', () => { const a = at('A', 'A320', '25L', 10), b = at('B', 'A320', '24', 10); expect(check(a, b, airport)).toBeNull(); expect(check(a, { ...b, phase: 'vectors' }, airport)!.broken).toBe(true); });
  it('warns up to 60 seconds ahead, and not when the crew will level off', () => {
    const v = { phase: 'vectors' as const }, a = at('A', 'A320', '25L', 20, 0, v), b = at('B', 'A320', '25L', 11, 0, v, 180), alerts = (p: Aircraft, q: Aircraft) => findAlerts([p, q], airport, calm, false);
    a.cleared.approach = b.cleared.approach = null; expect(alerts(a, b)[0]).toMatchObject({ level: 'amber' }); expect(alerts(a, b)[0].seconds).toBeGreaterThan(40); expect(alerts(a, { ...b, altitude: 5500, vs: -1200, cleared: { ...b.cleared, altitude: 4000 } })).toEqual([]); });
  it('counts one loss once, and ends the shift at the third', () => {
    const s = start([one(), one({ callsign: 'LNI620', entry: 'south' }), one({ callsign: 'CTV101', entry: 'north' })]), [a, b, c] = s.flights.map(f => f.a), put = (p: Aircraft, x: number, y: number) => Object.assign(p, { pos: { x, y }, altitude: 9000, vs: 0, track: 70, heading: 70 }), hold = (p: Aircraft) => { p.cleared.altitude = 9000; p.cleared.heading = 70; };
    [a, b, c].forEach(hold); put(a, 0, 20); put(b, 0, 22); put(c, 0, -20); run(s, 10); expect(s.losses.length).toBe(1); expect(s.score.loss.points).toBe(-500); put(c, b.pos.x, b.pos.y - 1); run(s, 2); expect(s.losses.length).toBe(3); expect(s.over).toBe('losses'); });
});
describe('moments for the replay', () => {
  const two = () => { const s = start([one(), one({ callsign: 'LNI620', entry: 'south' })]), [a, b] = s.flights.map(f => f.a), put = (p: Aircraft, x: number, y: number) => { Object.assign(p, { pos: { x, y }, altitude: 9000, vs: 0, track: 70, heading: 70 }); p.cleared.altitude = 9000; p.cleared.heading = 70; }; return { s, a, b, put }; };
  it('put a loss first, with how close they came and the last message before it', () => {
    const { s, a, b, put } = two(); s.command('LNI620', [{ speed: 250 }]); run(s, 7); put(a, 0, 20); put(b, 0, 22); run(s, 10);
    expect(s.moments).toHaveLength(1); expect(s.moments[0]).toMatchObject({ kind: 'loss', a: 'GIA412', b: 'LNI620', need: 3, points: -500, cause: 'LNI620: speed 250 knots' }); expect(s.moments[0].gap).toBeLessThan(2.1); });
  it('keep the closest point of a close call, and make up three with close calls only', () => {
    const { s, a, b, put } = two(); put(a, 0, 20); put(b, 0, 23.8); run(s, 4); put(b, 0, 23.5); run(s, 4); put(b, 0, 23.9); run(s, 4); put(b, 0, 40); run(s, 20);
    expect(s.losses).toEqual([]); expect(s.moments).toHaveLength(1); expect(s.moments[0]).toMatchObject({ kind: 'close', a: 'GIA412', b: 'LNI620', need: 3, points: 0, cause: null }); expect(s.moments[0].gap).toBeLessThan(3.6); });
  it('list a go-around before a close call', () => {
    const { s, a, b, put } = two(); put(a, 0, 20); put(b, 0, 23.5); run(s, 4); put(b, 0, 40);
    Object.assign(b, at('LNI620', 'A320', '25L', 1.6, 0, { phase: 'glide', altitude: 69 + 318.4 * 1.6, ias: 140, groundSpeed: 142 })); run(s, 20);
    expect(s.moments.map(m => m.kind)).toEqual(['goAround', 'close']); expect(s.moments[0]).toMatchObject({ a: 'LNI620', what: 'LNI620 went around: no landing clearance', points: -150 }); });
  it('leave out a tight gap between two in line on one final', () => {
    const s = start([one(), one({ callsign: 'LNI620', entry: 'south' })]), [a, b] = s.flights.map(f => f.a); Object.assign(a, at('GIA412', 'A320', '25L', 8)); Object.assign(b, at('LNI620', 'A320', '25L', 11.4)); run(s, 20); expect(s.losses).toEqual([]); expect(s.moments).toEqual([]); });
});
describe('final approach', () => {
  const fly = (a: Aircraft, s: number, realistic: boolean) => { const ev: string[] = []; for (let t = 0; t < s; t += TICK) ev.push(...stepAircraft(a, airport, calm, TICK, realistic)); return ev; };
  const joining = (along: number) => at('A', 'A320', '25L', along, -1.5, { phase: 'vectors' }, 25);
  it('has no signal beyond 25 NM in realistic mode, and keeps the last heading', () => { const a = joining(31), h = a.heading; expect(fly(a, 60, true)).toEqual([]); expect(Math.abs(turn(a.heading, h))).toBeLessThan(1); expect(a.altitude).toBeCloseTo(3000, -1); expect(fly(joining(31), 60, false)).toContain('localizer'); expect(fly(joining(22), 60, true)).toContain('localizer'); });
  it('gives the glide path only within 10 NM in realistic mode', () => { const high = () => at('A', 'A320', '25L', 18, 0, { altitude: 4500, cleared: { heading: 247, altitude: 4500, speed: 180, approach: '25L' } }); expect(fly(high(), 150, false)).toContain('glide'); expect(fly(high(), 420, true)).toContain('go-around'); expect(fly(at('A', 'A320', '25L', 16), 170, true)).toContain('glide'); });
  it('turns away from the other final when going around', () => { const s = start([one({ runway: '24' })]); Object.assign(s.flights[0].a, at('GIA412', 'A320', '24', 6, 0, { altitude: 1950, phase: 'glide' })); s.command('GIA412', [{ goAround: true }]); run(s, 60); expect(heard(s)).toContain('Going around, as instructed'); expect(approachFrame(airport.ends['24'], s.flights[0].a.pos).lateral).toBeGreaterThan(0.5); expect(s.score.goAround.points).toBe(-150); });
  it('reports only the go-around when it joins so high and close in that it has to go around at once', () => {
    const s = start(); Object.assign(s.flights[0].a, at('GIA412', 'A320', '25L', 1.8, 0, { altitude: 2000, phase: 'vectors' })); run(s, 3); expect(s.flights[0].a.phase).toBe('vectors'); expect(s.flights[0].a.cleared.approach).toBeNull(); expect(heard(s)).toContain('Going around, too high on final'); expect(heard(s)).not.toContain('Established'); expect(s.score.goAround.count).toBe(1);
  });
  it('goes around without a landing clearance', () => { const s = start(); Object.assign(s.flights[0].a, at('GIA412', 'A320', '25L', 9)); run(s, 260); expect(heard(s)).toContain('ready for Tower'); expect(heard(s)).toContain('no landing clearance'); });
  it('goes around at 1 NM when the runway is occupied, but not 3 NM behind', () => { for (const [gap, want] of [[2.2, true], [3.2, false]] as const) {
    const s = start([one(), one({ callsign: 'LNI620', entry: 'south' })]); s.flights.forEach((f, i) => { Object.assign(f.a, at(f.a.callsign, 'A320', '25L', 3 + i * gap, 0, { phase: 'glide', altitude: 77 + 318.4 * (3 + i * gap), ias: 140, groundSpeed: 142 })); f.a.cleared.speed = 140; f.tower = true; }); run(s, 200); expect(heard(s).includes('runway still occupied')).toBe(want); } });
  it('refuses Tower before it is on final', () => { const s = start(); s.command('GIA412', [{ tower: true }]); run(s, 7); expect(heard(s)).toContain('not on final yet'); });
});
describe('visual approach to 24', () => {
  /** One aircraft beside or ahead of 24, as [NM out, NM to the side, degrees off course]. */
  const near = (along: number, lateral: number, off: number, altitude = 3000, data = shifts[1], type = 'A320') => { const s = start([one({ entry: 'north', runway: '24', type })], data), a = s.flights[0].a, p = at('GIA412', type, '24', along, lateral, { phase: 'vectors', altitude, ias: 210, groundSpeed: 218 }, off); p.cleared.approach = null; p.cleared.altitude = altitude; p.cleared.speed = 210; Object.assign(a, p); return s; };
  const land = (s: Shift) => { const f = s.flights[0]; let join = 0, tower = false; for (let i = 0; i < 4 * 1200 && f.touchdown === null; i++) { s.step(); if (!join && f.a.phase === 'localizer') join = s.frame(f).along; if (!tower && join) { tower = true; s.command('GIA412', [{ tower: true }]); } } return { f, join }; };
  it('is refused until the runway is in sight', () => { const s = near(16, 5, 0); s.command('GIA412', [{ approach: '24' }]); run(s, 7); expect(heard(s)).toContain('Unable visual approach runway 24, runway not in sight'); expect(s.flights[0].a.cleared.approach).toBeNull(); });
  it('has the crew report the runway once it is in sight', () => { const s = near(12, 0, 0); run(s, 10); expect(heard(s)).not.toContain('in sight'); run(s, 60); expect(heard(s).match(/Runway 24 in sight/g)).toHaveLength(1); });
  for (const [name, along, lateral, off, altitude, type] of [['beside the runway', 0, 5, 180, 3000, 'A320'], ['beside it and higher', -2, 6, 180, 5000, 'A333'], ['on base', 7, 5, -90, 3000, 'B77W'], ['straight in', 9, 1, 0, 2500, 'AT76'], ['close beside it', 2, 1, 180, 2500, 'A320']] as const)
    it(`lets the crew find its own way to final from ${name}`, () => { const s = near(along, lateral, off, altitude, shifts[1], type); s.command('GIA412', [{ approach: '24' }]); const { f, join } = land(s); expect(heard(s)).not.toMatch(/Going around|unable/); expect(f.touchdown).not.toBeNull(); expect(join).toBeGreaterThan(4); expect(join).toBeLessThan(13); expect(f.a.landing!.offCentreM).toBeLessThan(8); expect(f.a.landing!.pastThresholdM).toBeLessThan(900); });
  it('is refused when too high to get down', () => { const s = near(8, 0, 0, 7000); s.command('GIA412', [{ approach: '24' }]); run(s, 7); expect(heard(s)).toContain('too high to get down'); });
  it('is cancelled by a new heading, but a heading in the same message is fine', () => { const s = near(0, 5, 180); s.command('GIA412', [{ approach: '24' }, { heading: 68 }]); run(s, 7); expect(s.flights[0].a.cleared.visual).toBeTruthy(); s.command('GIA412', [{ heading: 90 }]); run(s, 7); expect(heard(s)).toContain('approach cancelled'); expect(s.flights[0].a.cleared).toMatchObject({ heading: 90, approach: null, visual: null }); });
  it('is not possible in poor visibility', () => { const s = near(6, 3, 0, 2500, { ...shifts[1], visibilityNm: 2 }); s.command('GIA412', [{ approach: '24' }]); run(s, 20); expect(heard(s)).toContain('not in sight'); });
  it('needs no radar gap to 25L from its own side, but does when crossing', () => { const v = (lateral: number) => at('B', 'A320', '24', 7, lateral, { phase: 'vectors', cleared: { heading: 0, altitude: 3000, speed: 180, approach: '24', visual: { joinNm: 5, base: true } } }), ils = at('A', 'A320', '25L', 7); expect(check(ils, v(1), airport)).toBeNull(); expect(check(ils, v(-2.5), airport)!.broken).toBe(true); });
});
describe('departures', () => {
  const dep = (over: Partial<Departure> = {}): Departure => ({ at: 0, callsign: 'LNI620', spoken: 'Lion 620', type: 'B738', runway: '25R', exit: 'west', ...over });
  /** Shift 4 with one lander placed on final for 24, and these departures. */
  const open = (along: number, out = [dep()], phase: Aircraft['phase'] = 'glide') => { const s = new Shift(airport, shifts[3], fleet, [one({ runway: '24' })], 1, false, out); s.step(); Object.assign(s.flights.find(f => f.a.callsign === 'GIA412')!.a, at('GIA412', 'A320', '24', along, 0, { phase, altitude: 69 + 318.4 * along, ias: 140, groundSpeed: 142 })); return s; };
  const off = (s: Shift, id = 'LNI620') => s.find(id);
  const alone = (out = [dep()]) => { const s = new Shift(airport, shifts[3], fleet, [], 1, false, out); s.step(); return s; };
  it('take off, call in and climb straight ahead', () => { const s = alone(); run(s, 60); const a = off(s)!.a; expect(heard(s)).toContain('Jakarta Departure, Lion 620, airborne, climbing to 5,000 feet, for Lampung.'); const f = approachFrame(airport.ends['25R'], a.pos); expect(Math.abs(f.lateral)).toBeLessThan(0.1); run(s, 180); expect(a.altitude).toBeCloseTo(5000, -2); });
  it('lift off within the runway', () => { for (const type of ['A320', 'B738', 'A333', 'B77W']) { const s = alone([dep({ type })]); while (s.flights[0].a.phase === 'takeoff') s.step(); expect(-approachFrame(airport.ends['25R'], s.flights[0].a.pos).along).toBeLessThan(airport.ends['25R'].lengthNm * 0.75); } });
  it('wait while a landing on 24 is within 4 NM, and go once it is down', () => { const late = [dep({ at: 5 })], s = open(3.8, late); s.flights[0].tower = true; run(s, 30); expect(off(s)).toBeUndefined(); expect(s.blocked()).toBe('GIA412 is landing on 24'); while (s.flights[0].touchdown === null) { expect(off(s)).toBeUndefined(); s.step(); } run(s, 2); expect(off(s)!.a.phase).toBe('takeoff'); });
  it('go ahead of a landing that is further out, without a separation alarm', () => { const s = open(4.6, [dep({ at: 5 })]); s.flights[0].tower = true; run(s, 12); expect(off(s)).toBeDefined(); run(s, 150); expect(s.losses).toEqual([]); expect(heard(s)).not.toContain('Going around'); });
  it('leave room behind the one before, more behind a heavy', () => { const gap = (type: string) => { const s = alone([dep({ type }), dep({ callsign: 'CTV101', spoken: 'Citilink 101' })]); while (!s.find('CTV101') && s.time < 600) s.step(); run(s, 60); expect(s.alerts).toEqual([]); return s.time - 60; }; expect(gap('A320')).toBeGreaterThanOrEqual(90); expect(gap('A333')).toBeGreaterThanOrEqual(120); });
  it('go to Control only when far, high and pointing the right way', () => {
    const s = alone(); run(s, 60); s.command('LNI620', [{ control: true }]); run(s, 7); expect(heard(s)).toContain('not 25 miles out yet'); const a = off(s)!.a;
    Object.assign(a, { pos: { x: -32, y: 18 }, altitude: 8000 }); a.cleared.altitude = 8000; a.cleared.heading = a.heading = 120; run(s, 2); s.command('LNI620', [{ control: true }]); run(s, 7); expect(heard(s)).toContain('still below 10,000 feet');
    a.altitude = a.cleared.altitude = 12000; run(s, 1); expect(s.notReady(off(s)!)).toContain('not flying towards Lampung'); s.command('LNI620', [{ direct: 'TKG' }]); run(s, 200); expect(heard(s)).toContain('ready for Control'); s.command('LNI620', [{ control: true }]); run(s, 7); expect(off(s)).toBeUndefined(); expect(s.score.departed).toEqual({ count: 1, points: 100 }); expect(s.over).toBe('complete'); });
  it('count once, even if they are told to contact Control twice', () => {
    const s = alone(); run(s, 60); const f = off(s)!, a = f.a; Object.assign(a, { pos: { x: -32, y: 18 }, altitude: 12000 }); a.cleared.altitude = 12000; a.cleared.heading = a.heading = bearing(a.pos, wayOut(airport, f.exit!)); run(s, 2); expect(s.notReady(f)).toBeNull();
    s.command('LNI620', [{ control: true }]); s.command('LNI620', [{ control: true }]); f.queue[1].at = f.queue[0].at; run(s, 10); expect(off(s)).toBeUndefined(); expect(s.score.departed.count).toBe(1);
  });
  it('refuse an approach and Tower, and arrivals refuse Control', () => { const s = open(9, [dep()]); run(s, 60); s.command('LNI620', [{ approach: '24' }, { tower: true }]); s.command('GIA412', [{ control: true }]); run(s, 7); expect(heard(s)).toContain('we are departing'); expect(heard(s)).toContain('we have just left them'); expect(heard(s)).toContain('we are landing here'); });
  it('are the same for the same seed, and share no flight number with an arrival', () => { expect(leaving(shifts[3])).toEqual(leaving(shifts[3])); expect(leaving(shifts[1])).toEqual([]); for (let seed = 1; seed <= 30; seed++) { const all = [...traffic(shifts[3], seed), ...leaving(shifts[3], seed)]; expect(new Set(all.map(p => p.callsign.slice(3))).size).toBe(20); } });
});
describe('landings and take-offs on one runway (shift 6)', () => {
  const dep = (over: Partial<Departure> = {}): Departure => ({ at: 0, callsign: 'LNI620', spoken: 'Lion 620', type: 'B738', runway: '25L', exit: 'south', ...over });
  /** Shift 6 with one lander placed on a final, and these departures: ready a little after a minute, so that Tower sees the lander before lining anyone up. */
  const open = (runway: string, along: number, out = [dep({ at: 65 })]) => { const s = new Shift(airport, shifts[5], fleet, [one({ runway })], 1, false, out); s.step(); const f = s.find('GIA412')!; Object.assign(f.a, at('GIA412', 'A320', runway, along, 0, { phase: 'glide', altitude: 69 + 318.4 * along, ias: 140, groundSpeed: 142 })); f.runway = runway; f.tower = true; return s; };
  const until = (s: Shift, done: () => unknown, limit = 600) => { const end = s.time + limit; while (!done() && s.time < end) s.step(); return s.time; };
  it('send arrivals from the north to 25R and the rest to 25L, and Terminal 1 departures from 25L', () => { for (let seed = 1; seed <= 30; seed++) { for (const p of traffic(shifts[5], seed)) expect(p.runway).toBe(p.entry === 'north' ? '25R' : '25L'); for (const d of leaving(shifts[5], seed)) expect(d.runway).toBe(['LNI', 'CTV', 'WON'].includes(d.callsign.slice(0, 3)) ? '25L' : '25R'); for (const p of traffic(shifts[1], seed)) expect(p.runway).toBe(p.entry === 'north' ? '24' : '25L'); } });
  it('line a departure up a minute before it goes, and only when no landing will need the runway first', () => { const s = new Shift(airport, shifts[5], fleet, [], 1, false, [dep({ at: 100 })]); s.step(); run(s, 30); expect(s.linedUp('25L')).toBeNull(); run(s, 15); expect(s.linedUp('25L')).toBe('LNI620'); expect(heard(s)).toContain('Lion 620, runway 25 left, line up and wait.'); expect(until(s, () => s.find('LNI620'))).toBeCloseTo(100, -1); });
  it('hold a take-off while a landing on its runway is near, and until it has left the runway', () => {
    const s = open('25L', 3.8); run(s, 70); expect(s.find('LNI620')).toBeUndefined(); expect(s.linedUp('25L')).toBeNull(); expect(s.blocked()).toBe('GIA412 is landing on 25L');
    const down = until(s, () => s.find('GIA412')!.touchdown !== null); expect(s.find('LNI620')).toBeUndefined(); run(s, 5); expect(s.linedUp('25L')).toBe('LNI620'); expect(s.blocked()).toBe('GIA412 is still on 25L');
    expect(until(s, () => s.find('LNI620')) - down).toBeGreaterThanOrEqual(67); expect(s.time - down).toBeLessThan(70); });
  it('let a take-off go ahead of a landing further out on the same runway, without an alarm or a go-around', () => { const s = open('25L', 8); run(s, 70); expect(s.find('LNI620')).toBeDefined(); run(s, 240); expect(s.losses).toEqual([]); expect(s.alerts).toEqual([]); expect(heard(s)).not.toContain('Going around'); expect(s.score.landed.count).toBe(1); });
  it('let one runway take off while the other lands', () => { const s = open('25R', 2); run(s, 70); expect(s.find('LNI620')).toBeDefined(); });
  it('keep take-offs from the two runways a minute apart, or two behind a slower climber', () => { for (const [type, gap] of [['B738', 60], ['AT76', 120]] as const) { const s = new Shift(airport, shifts[5], fleet, [], 1, false, [dep({ type }), dep({ callsign: 'CTV101', spoken: 'Citilink 101', runway: '25R', exit: 'west' })]); s.step(); const first = until(s, () => s.find('LNI620')); expect(until(s, () => s.find('CTV101')) - first).toBeGreaterThanOrEqual(gap); expect(s.time - first).toBeLessThan(gap + 5); run(s, 120); expect(s.losses).toEqual([]); expect(s.alerts).toEqual([]); } });
  it('let departures from one runway go in the order they are ready, whatever their type', () => { const s = new Shift(airport, shifts[5], fleet, [], 1, false, [dep({ type: 'A333', runway: '25R', exit: 'west' }), dep({ callsign: 'CTV101', spoken: 'Citilink 101', type: 'AT76', at: 1 }), dep({ callsign: 'GIA700', spoken: 'Indonesia 700', type: 'B77W', runway: '25R', exit: 'west', at: 2 }), dep({ callsign: 'BTK800', spoken: 'Batik 800', runway: '25R', exit: 'west', at: 3 })]); s.step(); run(s, 900); const order = s.log.filter(l => /cleared for take-off/.test(l.text)).map(l => l.callsign); expect(order.filter(c => c !== 'CTV101')).toEqual(['LNI620', 'GIA700', 'BTK800']); });
  it('send a landing around if a departure is still on its runway', () => { const s = new Shift(airport, shifts[5], fleet, [one()], 1, false, [dep()]); s.step(); until(s, () => s.find('LNI620')); expect(s.find('LNI620')!.a.phase).toBe('takeoff'); const f = s.find('GIA412')!; Object.assign(f.a, at('GIA412', 'A320', '25L', 1.1, 0, { phase: 'glide', altitude: 69 + 318.4 * 1.1, ias: 140, groundSpeed: 142 })); f.tower = true; run(s, 6); expect(heard(s)).toContain('Going around, runway still occupied'); });
});
describe('the runway change (shift 7)', () => {
  const data = shift7 as unknown as ShiftData, c = data.change!, north = (p: Arrival) => p.entry === 'north';
  const dep = (over: Partial<Departure> = {}): Departure => ({ at: 0, callsign: 'LNI620', spoken: 'Lion 620', type: 'B738', runway: '07L', exit: 'east', ...over });
  /** Shift 7 from this time on, with these arrivals and departures. */
  const begin = (time: number, list = [one({ runway: '24', entry: 'north' })], out: Departure[] = []) => { const s = new Shift(airport, data, fleet, list, 1, false, out); s.step(); s.ticks = Math.round(time / TICK); return s; };
  /** One arrival on the glide path, this far from the threshold of this runway, already cleared to land. */
  const onFinal = (s: Shift, id: string, runway: string, along: number) => { const f = s.find(id)!, e = airport.ends[runway]; Object.assign(f.a, at(id, 'A320', runway, along, 0, { phase: 'glide', altitude: e.elevationFt + 50 + 318.4 * along, ias: 140, groundSpeed: 142 })); f.runway = runway; f.tower = true; return f; };
  it('sends arrivals to 24 and 25L until shortly after the change, then to 06 and 07R, and departures from 07L from shortly before it', () => { for (let seed = 1; seed <= 30; seed++) {
    for (const p of traffic(data, seed)) { const lands = p.at + arrivals.entries.find(e => e.id === p.entry)!.minutes * 60; expect(p.runway).toBe(lands >= c.at + 300 ? north(p) ? '06' : '07R' : north(p) ? '24' : '25L'); }
    for (const d of leaving(data, seed)) expect(d.runway).toBe(d.at >= c.at - 240 ? '07L' : '25R'); } });
  it('turns the wind through calm, from the west to the east', () => {
    expect(windOf(data, c.at - c.turnS - 1)).toEqual(data.wind); expect(windOf(data, c.at + c.graceS)).toEqual(c.wind); expect(windOf(shifts[1], 900)).toEqual(shifts[1].wind);
    const half = windOf(data, c.at - c.turnS + (c.turnS + c.graceS) / 2); expect(half.surface[1]).toBeLessThan(3); });
  it('is said on the radio five minutes before, and when it comes', () => { const s = begin(c.at - 302); run(s, 5); expect(heard(s)).toContain('The wind is turning to the east. At 25:00 runways 06 and 07R open for landings and 07L for take-offs, and 24 and 25L take no more approach clearances. Crews already cleared for 24 and 25L must be down by 33:00.'); run(s, 300); expect(heard(s)).toContain('Runways 06 and 07R are in use for landings, 07L for take-offs.'); expect(s.find('GIA412')!.runway).toBe('06'); });
  it('takes approach clearances for the new runways only from the change, and for the old ones only until then', () => {
    const s = begin(c.at - 60); s.command('GIA412', [{ approach: '07R' }]); run(s, 7); expect(heard(s)).toContain('Unable runway 07 right, it is not in use yet'); expect(s.runways).toEqual(['24', '25L']);
    run(s, 60); expect(s.runways).toEqual(['06', '07R']); s.command('GIA412', [{ approach: '24' }]); run(s, 7); expect(heard(s)).toContain('Unable runway 24, the wind has changed, it is not in use any more'); });
  it('lets a crew already cleared for 24 land during the grace, and sends it around once the tailwind is too strong', () => {
    const early = begin(c.at + 60), f = onFinal(early, 'GIA412', '24', 6); run(early, 200); expect(f.touchdown).not.toBeNull(); expect(heard(early)).not.toContain('Going around');
    const late = begin(c.at + c.graceS - 10), g = onFinal(late, 'GIA412', '24', 6); run(late, 20); expect(heard(late)).toContain('Going around, tailwind too strong, Indonesia 412.'); expect(late.score.goAround.count).toBe(1); expect(g.runway).toBe('06');
    expect(heard(late)).toContain('The tailwind is too strong for 24 and 25L now: they are closed.'); });
  it('cancels an approach to an old runway that the crew has not joined by then', () => { const s = begin(c.at + c.graceS - 10), a = s.find('GIA412')!.a; a.cleared.approach = '25L'; run(s, 20); expect(heard(s)).toContain('The tailwind on runway 25 left is too strong now, approach cancelled, Indonesia 412, request vectors.'); expect(a.cleared.approach).toBeNull(); });
  it('keeps 07L shut until the change', () => { const s = begin(c.at - 100, [], [dep()]); run(s, 30); expect(s.find('LNI620')).toBeUndefined(); expect(s.blocked()).toBe('07L opens at 25:00'); run(s, 80); expect(s.find('LNI620')).toBeDefined(); });
  it('holds a take-off while a landing the other way is cleared and near, and lets it go once that has landed', () => {
    const s = begin(c.at + 30, [one({ runway: '24', entry: 'north' })], [dep()]), f = onFinal(s, 'GIA412', '24', 9); run(s, 10); expect(s.blocked()).toBe('GIA412 is landing the other way, on 24');
    while (f.touchdown === null) { expect(s.find('LNI620')).toBeUndefined(); s.step(); } run(s, 10); expect(s.find('LNI620')).toBeDefined(); });
  it('treats the two ends of one runway as one: a landing on 06 goes around while one on 24 is still on it', () => {
    const s = begin(c.at + 60, [one({ runway: '24', entry: 'north' }), one({ callsign: 'LNI620', spoken: 'Lion 620', runway: '06', entry: 'north' })]); onFinal(s, 'GIA412', '24', 0.3); onFinal(s, 'LNI620', '06', 2.5); run(s, 60);
    expect(heard(s)).toContain('Going around, runway still occupied, Lion 620.'); });
  it('shows the old and new runways on the finals strip only during the grace', () => { const s = begin(c.at - 10); expect(s.shownRunways).toEqual(['24', '25L']); run(s, 20); expect(s.shownRunways).toEqual(['24', '25L', '06', '07R']); run(s, c.graceS); expect(s.shownRunways).toEqual(['06', '07R']); expect(s.allRunways).toEqual(['24', '25L', '06', '07R']); });
});
describe('traffic', () => {
  it('is the same for the same seed and different for another', () => { expect(traffic(shifts[1])).toEqual(traffic(shifts[1])); expect(traffic(shifts[1], 99)).not.toEqual(traffic(shifts[1])); });
  it('spaces each entry by 8 NM and keeps the A380 off 24', () => { for (const d of shifts) for (let seed = 1; seed <= 30; seed++) { const t = traffic(d, seed); expect(t.length).toBe(d.flights); expect(new Set(t.map(p => p.callsign)).size).toBe(t.length);
    for (const e of ['east', 'south', 'north']) { const l = t.filter(p => p.entry === e); for (let i = 1; i < l.length; i++) expect(l[i].at - l[i - 1].at).toBeGreaterThan(115); } for (const p of t) if (p.type === 'A388') expect(p.runway).toBe('25L'); if (d.id === '3') expect(t.some(p => p.type === 'A388')).toBe(true); } });
});
describe('whole shifts', () => {
  for (const data of shifts) for (const realistic of [false, true]) it(`shift ${data.id} can be finished without a conflict, ${realistic ? 'realistic' : 'relaxed'}`, () => {
    const { s, stuck } = playShift(airport, data, fleet, traffic(data), data.seed, realistic, leaving(data));
    expect(stuck).toEqual([]); expect(s.losses).toEqual([]); expect(s.over).toBe('complete'); expect(s.score.landed.count).toBe(data.flights); expect(s.score.departed.count).toBe(data.departures?.flights ?? 0); expect(s.score.left.count).toBe(0); expect(s.score.goAround.count).toBe(0); expect(s.total).toBeGreaterThan(0);
  }, 180000);
  // Traffic that needs give and take: aircraft must slow down, take a detour or move over for each other.
  for (const [n, seed, realistic] of [[1, 15, true], [3, 13, true], [4, 1, false], [4, 9, false], [4, 12, false], [5, 6, true], [5, 12, true], [5, 13, false], [8, 7, false], [8, 10, false], [8, 14, true]] as const) it(`shift ${n} can be finished without a conflict on harder traffic, number ${seed}`, () => {
    const data = shifts.find(s => s.id === String(n))!, { s, stuck } = playShift(airport, data, fleet, traffic(data, seed), seed, realistic, leaving(data, seed));
    expect(stuck).toEqual([]); expect(s.losses).toEqual([]); expect(s.over).toBe('complete'); expect(s.score.landed.count).toBe(data.flights); expect(s.score.departed.count).toBe(data.departures?.flights ?? 0); expect(s.score.goAround.count).toBe(0);
  }, 180000);
  for (const data of [shifts[1], shifts[3], shifts[4], shifts[5], shifts[6]]) it(`replays shift ${data.id} exactly from the player log`, () => { const { s } = playShift(airport, data, fleet, traffic(data), data.seed, false, leaving(data)), r = new Shift(airport, data, fleet, traffic(data), data.seed, false, leaving(data)); let i = 0; while (!r.over) { while (s.playerLog[i]?.tick === r.ticks) { const p = s.playerLog[i++]; r.command(p.callsign, p.instructions); } r.step(); } expect(r.log).toEqual(s.log); expect(r.moments).toEqual(s.moments); expect(s.moments.length).toBeLessThanOrEqual(5); for (const m of s.moments) expect(['close', 'late']).toContain(m.kind); expect(r.total).toBe(s.total); }, 180000);
});
