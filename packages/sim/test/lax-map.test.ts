import { describe, expect, it } from 'vitest';
import airportData from '../../../data/airports/klax/airport.json';
import { airport, fleet, grounds, net, rules, towers } from './lax';
import { approachFrame, distance, move, NM_M, oneFinal, openGates, sameStrip, takeOffsApart, turn, type Path } from '../src';

const metres = (p: { x: number; y: number }, q: { x: number; y: number }) => distance(p, q) * NM_M, at = (deg: number, minutes: number) => deg + minutes / 60;
const touchdown = (runway: string) => { const e = airport.ends[runway], p = move(e.threshold, e.course, 400 / NM_M); return { x: p.x * NM_M, y: p.y * NM_M }; };
const jump = (p: Path) => Math.max(...Array.from(p.x.slice(1), (x, i) => Math.hypot(x - p.x[i], p.y[i + 1] - p.y[i])));
/** Every way in from a runway to a gate: by each exit an airliner can take, and each crossing it may use from there. */
const waysIn = (runway: string, gate: string) => net.exits(runway).filter(x => x.past > 1400).flatMap(x => rules.crossings[runway].flatMap(by => { const p = net.arrive(runway, touchdown(runway), x.way, gate, 60, 1.4, 20, by); return p && net.crossesBy(p, by) ? [{ p, by, exit: net.ways[x.way].name }] : []; }));

describe('Los Angeles on the map', () => {
  it('has its runways where the FAA has them, as long as they are', () => {
    const faa: Record<string, [number, number]> = { '06L': [at(33, 56.946748), -at(118, 25.869592)], '24R': [at(33, 57.126235), -at(118, 24.116935)], '06R': [at(33, 56.808947), -at(118, 26.08007)], '24L': [at(33, 57.027797), -at(118, 23.94276)], '07L': [at(33, 56.133107), -at(118, 25.323892)], '25R': [at(33, 56.392673), -at(118, 22.786675)], '07R': [at(33, 56.018963), -at(118, 25.1411)], '25L': [at(33, 56.241782), -at(118, 22.962835)] };
    for (const [id, [lat, lon]] of Object.entries(faa)) expect(metres(airport.ends[id].start, airport.proj.toXY(lat, lon)), id).toBeLessThan(1); for (const r of airportData.runways) expect(Math.abs(airport.ends[r.ends[0].id].lengthNm * NM_M - r.lengthM), r.ends[0].id).toBeLessThan(5);
    for (const [id, feet] of [['06R', 537], ['24L', 801], ['07L', 832], ['25R', 957]] as const) expect(metres(airport.ends[id].start, airport.ends[id].threshold) / 0.3048, id).toBeCloseTo(feet, -1);
  });
  it('has two pairs of runways: 700 and 800 ft apart, with 1.4 km between the pairs', () => { const apart = (p: string, q: string) => Math.abs(approachFrame(airport.ends[p], airport.ends[q].threshold).lateral) * NM_M; expect(apart('24R', '24L')).toBeCloseTo(213, -1); expect(apart('25L', '25R')).toBeCloseTo(244, -1); expect(apart('24L', '25R')).toBeGreaterThan(1350); });
  it('lets the two sides work without each other', () => { expect(airport.arrivals!.independent).toContainEqual(['24R', '25L']); expect(oneFinal(airport, '24R', '25L')).toBe(false); expect(takeOffsApart(airport, '25R', '24L')).toBe(true); expect(takeOffsApart(airport, '06R', '07L')).toBe(true); expect(takeOffsApart(airport, '24L', '24L')).toBe(false); expect(sameStrip(airport, '24R', '06L')).toBe(true); });
});

describe('taxi routes at Los Angeles', () => {
  const sample = ['11B', '14', '27', '35', '43', '46C', '65A', '67', '74', '84', '52D', '132', '134', '154', '205', '206'];
  it('have no piece without a length, which would lead nowhere', () => { for (const w of net.ways) if (!w.stand) expect(w.length, `${w.name} at ${Math.round(net.nodes[w.from].x)}, ${Math.round(net.nodes[w.from].y)}`).toBeGreaterThan(0.3); });
  it('join nearly every gate to all four take-off runways, without gaps, and over no runway on the way', () => {
    const all = [...net.stands.keys()]; expect(all.length).toBeGreaterThan(100);
    for (const runway of ['24L', '25R', '06R', '07L']) { const gates = net.gates([runway]); expect(gates.length, runway).toBeGreaterThan(all.length * 0.9); for (const g of gates) for (const p of net.waysOut(runway, g.id, 20, false)) { expect(jump(p), `${g.id} to ${runway}`).toBeLessThan(8); expect(p.strips.map(r => r.runway), `${g.id} to ${runway} via ${p.names}`).toEqual([runway]); } }
  }, 60000);
  it('give a heavy aircraft the length it needs, also on 24L, which has less than 3.4 km', () => { const names = (r: string, heavy: boolean) => net.entries(r, heavy).map(e => net.entryName(e.way)); expect(names('24L', false)).toEqual(['E6', 'E7', 'E8']); expect(names('24L', true)).toEqual(['E6', 'E7']); expect(new Set(names('25R', true))).toEqual(new Set(['B1', 'F'])); for (const g of ['35', '134', '205']) expect(net.waysOut('24L', g, 37, true).length, g).toBe(2); });
  it('lead from every exit of 24R straight to a crossing of its own, and name that one', () => {
    for (const g of sample) { const ways = waysIn('24R', g), by = ways.map(w => w.by); expect(new Set(by), g).toEqual(new Set(['V', 'W', 'Y', 'Z'])); expect(by.length, g).toBe(4); for (const { p } of ways) { expect(p.strips.map(r => r.runway), `${g} via ${p.names}`).toEqual(['24R', '24L']); expect(jump(p)).toBeLessThan(8); } }
  });
  it('let arrivals on 25L choose where they cross 25R, and those from the west do the same', () => {
    for (const g of sample) { const ways = waysIn('25L', g); expect(new Set(ways.map(w => w.by)), g).toEqual(new Set(['J', 'L', 'Q'])); for (const { p } of ways) expect(p.strips.map(r => r.runway), `${g} via ${p.names}`).toEqual(['25L', '25R']); }
    for (const [land, over] of [['06L', '06R'], ['07R', '07L']]) for (const g of sample) { const ways = waysIn(land, g); expect(ways.length, `${land} to ${g}`).toBeGreaterThan(2); for (const { p } of ways) expect(p.strips.map(r => r.runway), `${land} to ${g} via ${p.names}`).toEqual([land, over]); }
  }, 60000);
  it('have room for the longest aircraft between each two runways', () => { const longest = Math.max(...Object.values(fleet).map(p => p.lengthM)); for (const runway of ['24R', '25L', '06L', '07R']) for (const { p, by, exit } of waysIn(runway, '134')) expect(p.strips[1].hold - p.strips[0].s1, `${runway}, off at ${exit}, over at ${by}`).toBeGreaterThan(longest + 2); });
  it('follow the usual flow: K and L towards the north, B and E towards the take-off runway', () => {
    const heads = (name: string, p: Path) => p.ways.filter(w => net.ways[w].name === name && net.ways[w].length > 60).map(w => net.ways[w].out), north = net.waysOut('24L', '74', 20, false)[0]; expect(north.names).toContain('K'); for (const h of heads('K', north)) expect(Math.abs(turn(h, 353))).toBeLessThan(5); for (const h of heads('E', north)) expect(Math.abs(turn(h, 83))).toBeLessThan(10);
    const south = net.waysOut('25R', '14', 20, false)[0]; expect(south.names).not.toContain('K'); expect(south.names).toContain('N'); for (const h of heads('B', south)) expect(Math.abs(turn(h, 83))).toBeLessThan(10); const west = net.waysOut('06R', '14', 20, false)[0]; for (const h of heads('E', west)) expect(Math.abs(turn(h, 263))).toBeLessThan(10);
  });
  it('shows that flow as arrows on the map, where all runways in use agree on it', () => {
    const ways = (runways: string[], name: string) => new Set(net.arrows(runways, []).filter(a => net.ways.some(w => w.name === name && !w.runway && w.pts.some((p, i) => i && Math.hypot(p.x - a.at.x, p.y - a.at.y) + Math.hypot(w.pts[i - 1].x - a.at.x, w.pts[i - 1].y - a.at.y) < Math.hypot(p.x - w.pts[i - 1].x, p.y - w.pts[i - 1].y) + 0.01))).map(a => ['north', 'east', 'south', 'west'][Math.round(a.heading / 90) % 4]));
    for (const use of [['24R', '24L'], ['24R', '25L', '24L', '25R'], ['06L', '07R', '06R', '07L']]) { expect(ways(use, 'K'), `${use}`).toEqual(new Set(['north'])); expect(ways(use, 'P')).toEqual(new Set(['south'])); expect(ways(use, 'E')).toEqual(new Set([use[0] === '06L' ? 'west' : 'east'])); }
    expect(ways(['24R', '24L'], 'D')).toEqual(new Set(['east'])); expect(ways(['24R', '25L', '24L', '25R'], 'D'), 'only the northern runways have one there').toEqual(new Set()); expect(ways(['24R', '24L'], 'C')).toEqual(new Set());
  });
  it('start radar take-offs near where aircraft line up', () => { for (const [r, m] of Object.entries(airport.arrivals!.departures.rollM!)) for (const e of net.entries(r)) expect(Math.abs(e.past + 90 - m), `${r} from ${net.entryName(e.way)}`).toBeLessThan(200); });
});

describe('gates at Los Angeles', () => {
  const all = [...net.stands.values()];
  it('are at the right terminals, and none at Terminal 5, which is being rebuilt', () => { for (const g of all) { const n = parseInt(g.id), t = /^52[A-I]$/.test(g.id) ? 'TR' : n < 20 ? 'T1' : n < 40 ? 'T3' : n < 50 ? 'T4' : n < 70 ? 'T6' : n < 100 ? 'T7' : 'TB'; expect(n < 50 || n >= 60 || t === 'TR', g.id).toBe(true); expect(g.terminal, g.id).toBe(t); } for (const t of Object.keys(rules.terminals)) expect(all.filter(g => g.terminal === t).length, t).toBeGreaterThan(6); });
  it('leave the lane behind them free, so A380s and 747s go to the Bradley terminal', () => { for (const type of ['A388', 'B748', 'B77W', 'B789']) for (const g of openGates(all, [], type, 'TB', fleet)) { expect(g.terminal, type).toBe('TB'); expect(g.longest, `${type} at ${g.id}`).toBeGreaterThanOrEqual(fleet[type].lengthM); } expect(openGates(all, [], 'A388', 'TB', fleet).length).toBeGreaterThan(12); for (const t of ['T1', 'T3', 'T4', 'T6', 'T7']) for (const type of ['B738', 'A21N']) expect(openGates(all, [], type, t, fleet).every(g => g.terminal === t), `${type} at ${t}`).toBe(true); });
  it('are enough for each shift', () => { for (const s of [...towers, ...grounds]) expect(net.gates(s.departures.map(d => d.runway)).length, s.id).toBeGreaterThan(90); });
});
