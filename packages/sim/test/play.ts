// Plays a radar shift with the bot, in both modes, and checks how it went: in the air, and on the ground beside it. The shifts of an airport are spread over several test files, so that they are played side by side.
import { expect, it } from 'vitest';
import airlines from '../../../data/aircraft/airlines.json';
import { playShift } from './bot';
import { approachFrame, makeDepartures, makeTraffic, NM_M, onGround, RadarGround, Shift, type Aircraft, type Airport, type Arrival, type Departure, type Fleet, type GroundNet, type Performance, type Point, type ShiftData, type TowerRules } from '../src';

const R = Math.PI / 180;
/** Nose, tail and wingtips of an aircraft, and points between them, in metres. */
export function outline(pos: Point, heading: number, { lengthM, spanM }: Performance) {
  const s = Math.sin(heading * R), c = Math.cos(heading * R), p: number[][] = [];
  for (let k = -1; k <= 1.01; k += 0.2) { const L = lengthM / 2 * k, W = spanM / 2 * k, back = Math.abs(k) * lengthM / 8; p.push([pos.x * NM_M + s * L, pos.y * NM_M + c * L], [pos.x * NM_M + c * W - s * back, pos.y * NM_M - s * W - c * back]); } return p;
}
/** How close the nearest two of these aircraft on the ground are, in metres, up to the distance at which two A380s could touch. */
export function nearest(list: Pick<Aircraft, 'pos' | 'heading' | 'perf'>[]) {
  let near = Infinity; for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) { const a = list[i], b = list[j]; if (Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) * NM_M > 95) continue; for (const p of outline(a.pos, a.heading, a.perf)) for (const q of outline(b.pos, b.heading, b.perf)) near = Math.min(near, Math.hypot(p[0] - q[0], p[1] - q[1])); } return near;
}

/** What there is to work with at one airport. */
export interface Site { airport: Airport; net: GroundNet; rules: TowerRules; fleet: Fleet }
export const playsAt = ({ airport, net, rules, fleet }: Site) => (data: ShiftData) => {
  for (const realistic of [false, true]) it(`shift ${data.id}, ${data.name}, can be finished in ${realistic ? 'realistic' : 'relaxed'} mode without a conflict or a go-around${realistic ? '' : ', and everyone taxies without touching'}`, () => {
    const { seed } = data, off = data.departures?.flights ?? 0, list = makeTraffic(data, airport, fleet, airlines, seed), out = makeDepartures(data, list, airlines, seed), { s, stuck } = playShift(airport, data, fleet, list, seed, realistic, out);
    expect(s.over).toBe('complete'); expect(s.losses).toEqual([]); expect(stuck).toEqual([]); expect(s.score.landed.count).toBe(data.flights); expect(s.score.departed.count).toBe(off); expect(s.score.goAround.count).toBe(0);
    expect(s.score.left.count + s.score.storm.count).toBe(0); expect(s.score.delay.points, 'late').toBeGreaterThan(-6 * (data.flights + off)); if (!realistic) taxies({ airport, net, rules, fleet }, data, seed, list, out, s);
  }, 180000);
};
/** Plays the same shift again from its messages, with the taxiing beside it. */
function taxies({ airport, net, rules, fleet }: Site, data: ShiftData, seed: number, list: Arrival[], out: Departure[], played: Shift) {
  const s = new Shift(airport, data, fleet, list, seed, false, out), g = new RadarGround(s, net, rules, out), log = [...played.playerLog], gates = new Set<string>(), landed = new Set<string>(), was = new Map<string, Point>(); let near = Infinity, leap = 0, who = '', back = 0, late = -Infinity;
  const look = () => {
    for (const p of g.parked) gates.add(p.callsign); const all = [...s.flights.filter(f => onGround(f.a)).map(f => ({ callsign: f.a.callsign, perf: f.a.perf, ...g.place(f) })), ...g.others.map(f => f.a)];
    for (const a of all) { const b = was.get(a.callsign), o = s.find(a.callsign); if (!b) continue; const d = Math.hypot(a.pos.x - b.x, a.pos.y - b.y) * NM_M; if (d > leap) { leap = d; who = `${a.callsign} at ${s.time} s`; } if (o?.exit) back = Math.max(back, (approachFrame(airport.ends[o.runway], a.pos).along - approachFrame(airport.ends[o.runway], b).along) * NM_M); }
    was.clear(); for (const a of all) was.set(a.callsign, { ...a.pos }); near = Math.min(near, nearest(all));
  };
  while (!s.over) {
    while (log[0]?.tick === s.ticks) { const c = log.shift()!; s.command(c.callsign, c.instructions); } const next = s.nextOff, before = g.count.off, swapped = g.swaps.length; s.step(); g.step();
    for (const pair of g.swaps.slice(swapped)) for (const id of pair) was.delete(id); if (g.count.off > before) late = Math.max(late, next - s.time); if (s.ticks % 4 === 0) look(); for (const f of s.flights) if (f.touchdown !== null) landed.add(f.a.callsign);
  }
  expect(s.total).toBe(played.total); for (let i = 0; i < 4 * 1800 && g.others.length; i++) { g.step(); if (i % 4 === 0) look(); } look();
  expect(g.others.map(f => f.a.callsign), 'still taxiing').toEqual([]); for (const id of landed) expect(gates, 'at a gate').toContain(id); expect(near, 'metres between the nearest two').toBeGreaterThan(3); expect(leap, who).toBeLessThan(90);
  expect(g.count, 'lined up in time').toEqual({ off: out.length, linedUp: out.length }); expect(back, 'rolled backwards').toBeLessThan(0.1); expect(late, 'a take-off sooner than a crossing was told').toBeLessThanOrEqual(0);
}
