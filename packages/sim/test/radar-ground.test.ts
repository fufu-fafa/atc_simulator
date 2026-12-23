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
import shift1 from '../../../data/scenarios/shift1.json';
import shift2 from '../../../data/scenarios/shift2.json';
import shift3 from '../../../data/scenarios/shift3.json';
import shift4 from '../../../data/scenarios/shift4.json';
import shift5 from '../../../data/scenarios/shift5.json';
import shift6 from '../../../data/scenarios/shift6.json';
import shift7 from '../../../data/scenarios/shift7.json';
import shift8 from '../../../data/scenarios/shift8.json';
import { playShift } from './bot';
import { GroundNet, loadAirport, approachFrame, makeDepartures, makeTraffic, NM_M, onGround, RadarGround, Shift, type Fleet, type GroundData, type Point, type TowerRules, type ShiftData } from '../src';

const airport = loadAirport(airportData, arrivals), net = new GroundNet(groundData as unknown as GroundData, airport), rules = towerRules as TowerRules, fleet: Fleet = { A320: a320, B738: b738, AT76: at76, A333: a333, B77W: b77w, A388: a388 }, shifts = [shift1, shift2, shift3, shift4, shift5, shift6, shift7, shift8] as unknown as ShiftData[];
const R = Math.PI / 180;
/** Nose, tail and wingtips, and points between them, in metres. */
const outline = (pos: Point, heading: number, type: string) => { const { lengthM, spanM } = fleet[type], s = Math.sin(heading * R), c = Math.cos(heading * R), p: number[][] = []; for (let k = -1; k <= 1.01; k += 0.2) { const L = lengthM / 2 * k, W = spanM / 2 * k, back = Math.abs(k) * lengthM / 8; p.push([pos.x * NM_M + s * L, pos.y * NM_M + c * L], [pos.x * NM_M + c * W - s * back, pos.y * NM_M - s * W - c * back]); } return p; };

describe('ground traffic in a radar shift', () => {
  for (const [n, seed] of [[1, 1], [2, 2], [3, 3], [4, 5], [4, 12], [5, 5], [6, 6], [6, 3], [6, 11], [7, 7], [7, 2], [8, 8]] as const) it(`follows shift ${n}, traffic ${seed}, to the gates without touching anyone or changing the shift`, () => {
    const data = shifts.find(s => s.id === String(n))!, list = makeTraffic(data, airport, fleet, airlines, seed), out = makeDepartures(data, list, airlines, seed), { s: played } = playShift(airport, data, fleet, list, seed, false, out);
    const s = new Shift(airport, data, fleet, list, seed, false, out), g = new RadarGround(s, net, rules, out), log = [...played.playerLog], gates = new Set<string>(), landed = new Set<string>(), was = new Map<string, Point>(); let near = Infinity, nearWho = '', leap = 0, leapWho = '', back = 0, late = 0;
    const look = () => {
      for (const p of g.parked) gates.add(p.callsign);
      const all = [...s.flights.filter(f => onGround(f.a)).map(f => ({ id: f.a.callsign, type: f.a.perf.type, ...g.place(f) })), ...g.others.map(f => ({ id: f.a.callsign, type: f.a.perf.type, pos: f.a.pos, heading: f.a.heading }))];
      for (const a of all) { const b = was.get(a.id), d = b ? Math.hypot(a.pos.x - b.x, a.pos.y - b.y) * NM_M : 0; if (d > leap) { leap = d; leapWho = `${a.id} at ${Math.round(s.time)} s`; } const out = s.find(a.id); if (b && out?.exit) back = Math.max(back, (approachFrame(airport.ends[out.runway], a.pos).along - approachFrame(airport.ends[out.runway], b).along) * NM_M); } was.clear(); for (const a of all) was.set(a.id, { ...a.pos });
      for (let i = 0; i < all.length; i++) for (let j = 0; j < i; j++) { const a = all[i], b = all[j]; if (Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) * NM_M < 90) for (const p of outline(a.pos, a.heading, a.type)) for (const q of outline(b.pos, b.heading, b.type)) { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (d < near) { near = d; nearWho = `${a.id} and ${b.id} at ${Math.round(s.time)} s`; } } }
    };
    // A callsign that moved to another aircraft in the line is not a jump.
    while (!s.over) { while (log[0]?.tick === s.ticks) { const c = log.shift()!; s.command(c.callsign, c.instructions); } const next = s.nextOff, before = g.count.off, swapped = g.swaps.length; s.step(); g.step(); for (const pair of g.swaps.slice(swapped)) for (const id of pair) was.delete(id); if (g.count.off > before) late = Math.max(late, next - s.time); if (s.ticks % 4 === 0) look(); for (const f of s.flights) if (f.touchdown !== null) landed.add(f.a.callsign); }
    expect(s.log).toEqual(played.log); expect(s.total).toBe(played.total);
    for (let i = 0; i < 4 * 1800 && g.others.length; i++) { g.step(); if (i % 4 === 0) look(); } look();
    expect(g.others.map(f => f.a.callsign)).toEqual([]); for (const id of landed) expect(gates).toContain(id); expect(near, nearWho).toBeGreaterThan(3); expect(leap, leapWho).toBeLessThan(90);
    expect(g.count).toEqual({ off: out.length, linedUp: out.length }); expect(back).toBeLessThan(0.1); expect(late).toBeLessThanOrEqual(0); // nobody rolls backwards, and no take-off comes sooner than a crossing was told
  }, 180000);
});
