import { describe, expect, it } from 'vitest';
import airportData from '../../../data/airports/wiii/airport.json';
import arrivals from '../../../data/airports/wiii/arrivals.json';
import airlines from '../../../data/aircraft/airlines.json';
import a320 from '../../../data/aircraft/a320.json';
import b738 from '../../../data/aircraft/b738.json';
import at76 from '../../../data/aircraft/at76.json';
import a333 from '../../../data/aircraft/a333.json';
import shift3 from '../../../data/scenarios/shift3.json';
import shift5 from '../../../data/scenarios/shift5.json';
import { approachFrame, bearing, centre, distance, fromFrame, loadAirport, makeStorms, makeTraffic, move, norm360, reach, Shift, stormAt, strength, TICK, type Aircraft, type Arrival, type Cell, type Fleet, type ShiftData } from '../src';

const airport = loadAirport(airportData, arrivals), fleet: Fleet = { A320: a320, B738: b738, AT76: at76, A333: a333 }, data = shift5 as unknown as ShiftData, home = { x: 0, y: 0 };
/** A storm that stays the same all shift. */
const cell = (x: number, y: number, radiusNm = 4, id = 0): Cell => ({ id, born: -10000, life: 20000, x, y, vx: 0, vy: 0, radiusNm, bumps: [0, 0] });
/** One aircraft flying east at 8,000 ft from 30 NM west of the storm, which is 20 NM north of the airport. */
const start = (cells: Cell[], over: Partial<Aircraft> = {}) => {
  const one: Arrival = { at: 0, callsign: 'GIA412', spoken: 'Indonesia 412', type: 'A320', entry: 'north', altitudeFt: 14000, ias: 250, runway: '25L' }, s = new Shift(airport, data, fleet, [one], 1, false); s.storms.splice(0, Infinity, ...cells); s.step();
  const f = s.flights[0]; Object.assign(f.a, { pos: { x: -30, y: 20 }, altitude: 8000, ias: 250, heading: 90, track: 90, bank: 0, vs: 0, cleared: { heading: 90, altitude: 8000, speed: 250, approach: null } }, over); return { s, f };
};
const run = (s: Shift, seconds: number, until: () => unknown = () => false) => { for (let i = 0; i < seconds / TICK && !until(); i++) s.step(); };
const heard = (s: Shift) => s.log.map(l => l.text).join('\n');

describe('storms', () => {
  it('are the same for the same seed, different for another, and only in shifts that have them', () => { expect(makeStorms(data, airport, 5)).toEqual(makeStorms(data, airport, 5)); expect(makeStorms(data, airport, 6)).not.toEqual(makeStorms(data, airport, 5)); expect(makeStorms(shift3 as unknown as ShiftData, airport, 3)).toEqual([]); });
  it('never come near the airport, a final or the place where an arrival appears, and leave a way through between them', () => {
    const entries = airport.arrivals!.entries.map(e => move(home, bearing(home, airport.beacons[e.beacon]), e.rangeNm)); let seen = 0;
    for (let seed = 1; seed <= 40; seed++) { const cells = makeStorms(data, airport, seed); expect(cells.length, `seed ${seed}`).toBeGreaterThanOrEqual(5);
      for (let t = 0; t < 3600; t += 60) {
        for (const r of data.runways) for (let d = 0; d <= 15; d += 0.5) expect(stormAt(cells, t, fromFrame(airport.ends[r], d, 0), 1)).toBeUndefined(); for (const p of entries) expect(stormAt(cells, t, p, 10)).toBeUndefined(); expect(stormAt(cells, t, home, 9)).toBeUndefined();
        const now = cells.filter(c => strength(c, t) > 0); seen += now.length; for (const a of now) for (const b of now) if (a.id < b.id) { const m = centre(a, t), n = centre(b, t); expect(distance(m, n) - reach(a, t, bearing(m, n)) - reach(b, t, bearing(n, m))).toBeGreaterThan(4); }
      } } expect(seen).toBeGreaterThan(40 * 60 * 2);
  });
  it('give every arrival more time', () => { const { f } = start([]); expect(f.due).toBe((21 * 280 / 250 + shift5.extraMinutes) * 60); });
});
describe('crews near a storm', () => {
  it('ask for a heading in time, and it takes them round', () => {
    const { s, f } = start([cell(0, 20)]); run(s, 600, () => f.storm); expect(heard(s)).toMatch(/storm \d+ miles ahead, request heading \d{3}/); expect(f.storm!.seconds).toBeGreaterThan(90); expect(s.command('GIA412', [{ heading: f.storm!.heading }])).toBeNull();
    let near = Infinity; run(s, 400, () => { near = Math.min(near, distance(f.a.pos, { x: 0, y: 20 }) - reach(s.storms[0], s.time, bearing({ x: 0, y: 20 }, f.a.pos))); return false; }); expect(near).toBeGreaterThan(0.4); expect(s.score.storm.count).toBe(0); expect(heard(s)).not.toContain('just ahead');
  });
  it('turn away by themselves when nobody answers, once for 50 points, and ask for a heading when they are clear', () => {
    const { s, f } = start([cell(0, 20)]); let inside = false; run(s, 900, () => { inside ||= !!stormAt(s.storms, s.time, f.a.pos); return /Clear of the storm/.test(heard(s)); });
    expect(heard(s)).toMatch(/Storm just ahead, turning (left|right) heading \d{3}/); expect(heard(s)).toContain('Clear of the storm, Indonesia 412, request a heading.'); expect(inside).toBe(false); expect(s.score.storm).toEqual({ count: 1, points: -50 });
  });
  it('refuse to hold where a storm is close, and hold where there is room', () => { for (const [x, words] of [[-6.2, 'Unable to hold here, that leads into a storm'], [-24, 'Hold at present position']] as const) { const { s } = start([cell(0, 20)], { pos: { x, y: 20 } }); s.command('GIA412', [{ hold: null }]); run(s, 8); expect(heard(s)).toContain(words); } });
  it('refuse a heading or a fix that leads into one, and take any other', () => {
    const { s, f } = start([cell(0, 20)], { pos: { x: -5.2, y: 21 }, heading: 180, track: 180, cleared: { heading: 180, altitude: 8000, speed: 250, approach: null } });
    s.command('GIA412', [{ heading: 90 }, { altitude: 6000 }]); run(s, 8); expect(heard(s)).toMatch(/Descend to 6,000 feet, unable heading 089, that leads into a storm, Indonesia 412/); expect(f.a.cleared.heading).toBe(180); s.command('GIA412', [{ heading: 270 }]); run(s, 8); expect(f.a.cleared.heading).toBe(270);
  });
  it('refuse a visual approach that would go through one', () => {
    const at = fromFrame(airport.ends['24'], 2, 5), way = norm360(airport.ends['24'].course + 180), side = (cells: Cell[]) => { const { s, f } = start(cells, { pos: at, heading: way, track: way, altitude: 4000, ias: 210, cleared: { heading: way, altitude: 4000, speed: 210, approach: null } }); f.runway = '24'; s.command('GIA412', [{ approach: '24' }]); run(s, 8); return { s, f }; };
    expect(side([]).f.a.cleared.approach).toBe('24'); const p = fromFrame(airport.ends['24'], 7, 4), { s, f } = side([cell(p.x, p.y, 1.5)]); expect(heard(s)).toContain('Unable visual approach runway 24, that leads into a storm'); expect(f.a.cleared.approach).toBeNull(); expect(approachFrame(airport.ends['24'], f.a.pos).lateral).toBeGreaterThan(4);
  });
  it('break off a final that a storm covers, and stop avoiding it once they have a new way to go', () => {
    const e = airport.ends['25L'], at = fromFrame(e, 24, 0), m = fromFrame(e, 18, 0), { s, f } = start([cell(m.x, m.y, 2)], { pos: at, heading: e.course, track: e.course, altitude: 3000, ias: 210, phase: 'localizer', cleared: { heading: e.course, altitude: 3000, speed: 210, approach: '25L' } });
    run(s, 200, () => f.strayed); expect(heard(s)).toMatch(/Storm just ahead, turning (left|right) heading \d{3}, approach cancelled/); expect(f.a.phase).toBe('vectors'); expect(f.a.cleared.approach).toBeNull(); s.command('GIA412', [{ altitude: 4000 }]); run(s, 8); expect(f.strayed).toBe(true); s.command('GIA412', [{ heading: f.a.cleared.heading }]); run(s, 8); expect(f.strayed).toBe(false);
  });
  it('get out of a storm that they are in, whatever heading they are given', () => { const { s, f } = start([cell(-30, 20, 5)]); run(s, 3); expect(heard(s)).toContain('GIA412 has flown into a storm.'); s.command('GIA412', [{ heading: 270 }]); run(s, 8); expect(f.a.cleared.heading).toBe(270); run(s, 200); expect(stormAt(s.storms, s.time, f.a.pos)).toBeUndefined(); expect(s.score.storm.count).toBe(1); });
  it('meet a storm on most shifts: the straight way in is blocked for a good part of them', () => {
    for (const seed of [5, 6, 7]) { const cells = makeStorms(data, airport, seed), blocked = makeTraffic(data, airport, fleet, airlines, seed).filter(p => { const e = airport.arrivals!.entries.find(e => e.id === p.entry)!, join = p.entry === 'north' ? { x: -3, y: 9 } : { x: 19, y: 2 }; let pos = move(home, bearing(home, airport.beacons[e.beacon]), e.rangeNm), t = p.at; while (distance(pos, join) > 1) { pos = move(pos, bearing(pos, join), 0.375); t += 5; if (stormAt(cells, t, pos)) return true; } return false; }); expect(blocked.length, `seed ${seed}`).toBeGreaterThan(5); }
  });
});
