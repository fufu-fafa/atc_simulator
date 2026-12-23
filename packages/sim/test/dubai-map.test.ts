import { describe, expect, it } from 'vitest';
import airportData from '../../../data/airports/omdb/airport.json';
import { airport, fleet, grounds, net, rules, towers } from './dubai';
import { aboveWake, approachFrame, bearing, distance, GroundTraffic, move, NM_M, oneFinal, openGates, sameStrip, turn, wayOut, type Mover, type Path } from '../src';

const dms = (d: number, m: number, s: number) => d + m / 60 + s / 3600, metres = (p: { x: number; y: number }, q: { x: number; y: number }) => distance(p, q) * NM_M;
const touchdown = (runway: string) => { const e = airport.ends[runway], p = move(e.threshold, e.course, 400 / NM_M); return { x: p.x * NM_M, y: p.y * NM_M }; };
const jump = (p: Path) => Math.max(...Array.from(p.x.slice(1), (x, i) => Math.hypot(x - p.x[i], p.y[i + 1] - p.y[i])));

describe('Dubai on the map', () => {
  it('has its landing thresholds where the AIP has them, some way along each runway', () => {
    const aip = { '12L': [dms(25, 15, 52.66), dms(55, 21, 1.52)], '30R': [dms(25, 14, 51.75), dms(55, 22, 51.35)], '12R': [dms(25, 15, 10.21), dms(55, 21, 51.75)], '30L': [dms(25, 14, 9.31), dms(55, 23, 41.57)] };
    for (const [id, [lat, lon]] of Object.entries(aip)) expect(metres(airport.ends[id].threshold, airport.proj.toXY(lat, lon)), id).toBeLessThan(3); for (const r of airportData.runways) expect(Math.abs(airport.ends[r.ends[0].id].lengthNm * NM_M - r.lengthM)).toBeLessThan(5);
  });
  it('has its two runways 385 m apart, with the second threshold of each pair 1.9 km further on', () => { for (const [first, second] of airport.arrivals!.close!) { const f = approachFrame(airport.ends[first], airport.ends[second].threshold); expect(Math.abs(f.lateral) * NM_M).toBeGreaterThan(380); expect(Math.abs(f.lateral) * NM_M).toBeLessThan(390); expect(-f.along * NM_M).toBeGreaterThan(1850); expect(-f.along * NM_M).toBeLessThan(1950); } });
  it('knows which finals count as one, and who comes in above whose wake', () => { expect(oneFinal(airport, '30L', '30R')).toBe(true); expect(oneFinal(airport, '30L', '12L')).toBe(false); expect(aboveWake(airport, '30R', '30L')).toBe(true); expect(aboveWake(airport, '30L', '30R')).toBe(false); expect(sameStrip(airport, '12L', '30R')).toBe(true); expect(sameStrip(airport, '12L', '30L')).toBe(false); });
  it('leads departures on past their exit, since the fixes lie inside the airspace', () => { for (const e of airport.arrivals!.departures.exits) { const b = airport.beacons[e.beacon], home = { x: 0, y: 0 }, way = bearing(home, b); expect(distance(home, b)).toBeLessThan(50); expect(Math.abs(turn(bearing(move(home, way, 60), wayOut(airport, e.beacon)), way))).toBeLessThan(1); } });
});

describe('taxi routes at Dubai', () => {
  const south = ['A3', 'A9', 'B9', 'B24', 'C56', 'D5', 'F10', 'F20'], north = ['E1', 'E10L', 'E25'];
  it('join every gate to the runways, without gaps, and over no runway on the way out', () => {
    let n = 0; for (const runway of ['30R', '12R', '30L']) for (const g of net.gates([runway])) for (const p of net.waysOut(runway, g.id, 20, false)) { n++; expect(jump(p), `${g.id} to ${runway}`).toBeLessThan(8); expect(p.cusp).toBeGreaterThan(60); expect(p.strips.map(r => r.runway), `${g.id} to ${runway} via ${p.names}`).toEqual([runway]); } expect(n).toBeGreaterThan(900);
  }, 30000);
  it('take Terminals 1 and 3 round the end of the southern runway to 30R, as on the AIP’s taxi chart, and Terminal 2 round the other one to 12R', () => {
    for (const g of south) for (const p of net.waysOut('30R', g, 20, false)) { expect(p.names.some(n => /^L[134]$/.test(n)), `${g} via ${p.names}`).toBe(true); expect(p.names).toContain('M'); expect(p.names.at(-1)).toMatch(/^M1[34]A?$/); }
    for (const g of north) { for (const p of net.waysOut('12R', g, 20, false)) { expect(p.names, g).toContain('R'); expect(p.names.at(-1)).toBe('M7B'); } for (const p of net.waysOut('30R', g, 20, false)) expect(p.names.at(-1), 'its own side of the runway').toMatch(/^N(8A|9|10)$/); }
  });
  it('bring arrivals in without crossing, or across the other runway where told to', () => {
    const ways = (runway: string, gate: string, by?: string) => net.exits(runway).flatMap(x => net.arrive(runway, touchdown(runway), x.way, gate, 60, 1.4, 20, by) ?? []);
    for (const g of south) { const list = ways('30L', g, ''); expect(list.length, g).toBeGreaterThan(2); for (const p of list) { expect(p.strips.map(r => r.runway)).toEqual(['30L']); expect(jump(p)).toBeLessThan(8); } }
    for (const by of rules.crossings['30L']) { const list = ways('30L', 'E10L', by).filter(p => p.names.includes(by)); expect(list.length, by).toBeGreaterThan(0); for (const p of list) expect(p.strips.map(r => r.runway)).toEqual(['30L', '30R']); }
    for (const p of ways('12L', 'F10', '')) { expect(p.strips.map(r => r.runway)).toEqual(['12L']); expect(p.names.some(n => /^L[134]$/.test(n)), `${p.names}`).toBe(true); } // round the end
    const over = ways('12L', 'F10', 'M10B').filter(p => p.names.includes('M10B')); expect(over.length).toBeGreaterThan(0); for (const p of over) { expect(p.strips.map(r => r.runway), 'crosses the runway in use, 12R, not 30L').toEqual(['12L', '12R']); const r = p.strips[1]; expect(r.s0 - r.hold).toBeGreaterThan(20); expect(net.crossing(p)).toBe('M10B'); }
  });
  it('let heavy aircraft take off from every entry in use, each with 3.4 km of runway ahead', () => { for (const r of ['30R', '12R', '30L']) { const all = net.entries(r); expect(net.entries(r, true)).toEqual(all); for (const e of all) expect(airport.ends[r].lengthNm * NM_M - e.past).toBeGreaterThan(3400); } });
  it('start radar take-offs near where aircraft line up', () => { for (const [r, m] of Object.entries(airport.arrivals!.departures.rollM!)) for (const e of net.entries(r)) expect(Math.abs(e.past + 90 - m), `${r} from ${net.entryName(e.way)}`).toBeLessThan(200); });
});

describe('stands at Dubai', () => {
  it('leave the taxilane behind them free, so a long aircraft gets only a long one', () => { const all = [...net.stands.values()]; for (const type of ['A388', 'B77W']) for (const t of ['T1', 'T2', 'T3']) for (const g of openGates(all, [], type, t, fleet)) expect(g.longest, `${type} at ${g.id}`).toBeGreaterThanOrEqual(fleet[type].lengthM); expect(openGates(all, [], 'A388', 'T3', fleet).length).toBeGreaterThan(40); });
  it('are enough for each shift', () => { for (const s of [...towers, ...grounds]) expect(net.gates(s.departures.map(d => d.runway)).length, s.id).toBeGreaterThan(100); });
});

describe('warnings of a meeting', () => {
  it('can be worked out for an arrival and an aircraft that pushes back beside its gate', () => {
    // The search for the stretch two aircraft share once ran on past the end of a path that ends in it.
    const t = new GroundTraffic(net), gates = [...net.stands.values()].filter(g => /^[BF]/.test(g.id)), mover = (path: Path, next: number, type: string): Mover => ({ id: type, path, s: path.cells[next].s0, v: 0, half: fleet[type].lengthM / 2, span: fleet[type].spanM, brake: 1.4, next, held: [], stop: Infinity, pause: Infinity, halted: false, wait: 0, heading: 0, still: 0, last: new Map() });
    let met = 0; for (const [i, g] of gates.entries()) for (const o of gates.slice(Math.max(0, i - 3), i + 4)) { if (o === g) continue; const out = net.waysOut('30R', o.id, 37, true)[0], ways = net.exits('30L').slice(6, 12).flatMap(x => net.arrive('30L', touchdown('30L'), x.way, g.id, 60, 1.4, 20, '') ?? []);
      for (const way of ways) for (const next of [0, 3, 7]) for (const type of ['A320', 'B77W']) { const p = mover(way, 0, type), q = mover(out, next, 'B77W'); for (const hit of [t.meet(p, q), t.meet(q, p)]) if (hit) { met++; expect(Number.isFinite(hit.seconds)).toBe(true); } } } expect(met).toBeGreaterThan(50);
  }, 60000);
});
