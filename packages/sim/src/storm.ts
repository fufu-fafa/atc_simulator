// Storm cells: they drift with the wind, grow and fade. Where a cell is depends only on the time, so everyone can look ahead and a shift replays exactly.
import { fromFrame, type Airport } from './airport';
import { windAt } from './aircraft';
import { bearing, clamp, distance, move, RAD, type Point } from './geo';
import { random, type ShiftData } from './traffic';

/** How many cells a shift has, their size, and how long they live. */
export interface StormSpec { cells: number; radiusNm: [number, number]; minutes: [number, number] }
/** born and life are in seconds. x and y: its middle when it is born. vx and vy: NM a second. bumps: what makes its outline uneven. */
export interface Cell { id: number; born: number; life: number; x: number; y: number; vx: number; vy: number; radiusNm: number; bumps: [number, number] }

const GROW = 0.28, FADE = 0.36, /** The outline reaches this much beyond the radius at most. */ BULGE = 1.18;
/** Kept clear, so that a shift is always fair: CLEAR_NM around the airport, where aircraft from the north turn in to 24, both finals out to FINAL_NM, and the places where arrivals appear. GAP_NM: the way through between two cells. */
const CLEAR_NM = 10, FINAL_NM = 15, FINAL_SPARE = 1.5, ENTRY_SPARE = 12, GAP_NM = 6;
const ease = (k: number) => { const v = clamp(k, 0, 1); return v * v * (3 - 2 * v); };

/** Its size now, from 0 to 1. */
export const strength = (c: Cell, t: number) => { const u = (t - c.born) / c.life; return u <= 0 || u >= 1 ? 0 : Math.min(ease(u / GROW), ease((1 - u) / FADE)); };
export const centre = (c: Cell, t: number): Point => ({ x: c.x + c.vx * (t - c.born), y: c.y + c.vy * (t - c.born) });
export const trend = (c: Cell, t: number) => { const u = (t - c.born) / c.life; return u < GROW ? 'growing' as const : u > 1 - FADE ? 'fading' as const : 'steady' as const; };
/** From its middle to its edge in this direction, in NM. */
export const reach = (c: Cell, t: number, deg: number) => c.radiusNm * strength(c, t) * (1 + 0.11 * Math.sin(2 * deg * RAD + c.bumps[0]) + 0.07 * Math.sin(3 * deg * RAD + c.bumps[1]));
/** The cell over this place, or within `spare` NM of it. */
export function stormAt(cells: Cell[], t: number, p: Point, spare = 0): Cell | undefined {
  return cells.find(c => { const k = strength(c, t); if (!k) return false; const m = centre(c, t), d = distance(m, p); return d < c.radiusNm * k * BULGE + spare && d < reach(c, t, bearing(m, p)) + spare; });
}

const toSegment = (p: Point, a: Point, b: Point) => { const x = b.x - a.x, y = b.y - a.y, k = clamp(((p.x - a.x) * x + (p.y - a.y) * y) / (x * x + y * y), 0, 1); return Math.hypot(p.x - a.x - x * k, p.y - a.y - y * k); };
/** How long the traffic of a shift lasts, roughly, in seconds. */
const lasts = (shift: ShiftData) => shift.flights / shift.perHour * 3600 + 1200;

/** The storms of one shift: across the ways in, but never over a final or where arrivals appear. The same shift and seed always give the same ones. */
export function makeStorms(shift: ShiftData, airport: Airport, seed: number): Cell[] {
  const spec = shift.storms; if (!spec) return [];
  const rnd = random(seed * 5081 + 71), between = ([a, b]: [number, number]) => a + (b - a) * rnd(), out: Cell[] = [], end = lasts(shift), wind = windAt(shift.wind, 10000), home = { x: 0, y: 0 };
  const entries = airport.arrivals!.entries.filter(e => shift.entries[e.id]).map(e => ({ id: e.id, at: move(home, bearing(home, airport.beacons[e.beacon]), e.rangeNm) })), finals = shift.runways.map(r => airport.ends[r]);
  for (let i = 0; i < spec.cells; i++) for (let tries = 0; tries < 400; tries++) {
    // Somewhere along the way from an entry to a final, in the middle of its life.
    const e = entries[Math.floor(rnd() * entries.length)], to = e.id === 'north' ? fromFrame(airport.ends['24'], 8, 8) : fromFrame(airport.ends['25L'], 17, -5), k = 0.2 + 0.65 * rnd(), side = (rnd() - 0.5) * 10, way = bearing(e.at, to);
    const mid = move(move(e.at, way, distance(e.at, to) * k), way + 90, side), life = between(spec.minutes) * 60, middle = (i + rnd()) / spec.cells * end, born = middle - life / 2, drift = wind.kt / 3600 * (0.7 + 0.5 * rnd()), turned = (wind.from + 180 + (rnd() - 0.5) * 30) * RAD, vx = Math.sin(turned) * drift, vy = Math.cos(turned) * drift;
    const c: Cell = { id: i, born, life, vx, vy, x: mid.x - vx * life / 2, y: mid.y - vy * life / 2, radiusNm: between(spec.radiusNm), bumps: [rnd() * 6.28, rnd() * 6.28] }; let fits = true;
    for (let t = Math.max(0, born); fits && t < born + life; t += 60) {
      const m = centre(c, t), r = c.radiusNm * strength(c, t) * BULGE;
      fits = distance(m, home) > r + CLEAR_NM && finals.every(f => toSegment(m, f.far, fromFrame(f, FINAL_NM, 0)) > r + FINAL_SPARE) && entries.every(v => distance(m, v.at) > r + ENTRY_SPARE) && out.every(o => !strength(o, t) || distance(m, centre(o, t)) > r + o.radiusNm * strength(o, t) * BULGE + GAP_NM);
    }
    if (fits) { out.push(c); break; }
  }
  return out;
}
