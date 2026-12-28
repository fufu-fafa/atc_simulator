import type { Airport } from './airport';
import type { Performance, Wind } from './aircraft';
import { clamp, norm360, RAD } from './geo';
import type { StormSpec } from './storm';

export interface ShiftData {
  id: string; name: string; teaches: string; brief: string[]; runways: string[]; wind: Wind; /** How far crews can see, when the weather is poor. */ visibilityNm?: number; /** Fog slows everything on the runways. runwayS: how long a landing takes to report its runway clear. finalNm: the gap between landings which that asks for. takeOffNm: how far the next landing must be out for a take-off. */ fog?: { runwayS: number; finalNm: number; takeOffNm: number }; perHour: number; flights: number; seed: number;
  entries: Record<string, number>; mix: { type: string; weight: number; airlines: string[] }[]; /** Types there are for certain, whatever the mix draws: here among the arrivals, below among the departures. */ include?: string[];
  storms?: StormSpec; /** Added to the normal time of every arrival, for the way round the storms. */ extraMinutes?: number;
  /** Messages to each flight before more of them cost points; six if left out. */ freeMessages?: number; /** Seconds late for each point lost; 10 if left out. */ lateSeconds?: number;
  /** byAirline: the runway for that airline's departures, where it is not `runway`: the one nearer its terminal. */
  departures?: { runway: string; byAirline?: Record<string, string>; perHour: number; flights: number; exits: Record<string, number>; include?: string[] };
  /** Normal times by entry and by exit, where the shift does not use the runways the airport's own times are for. */ minutes?: Record<string, number>; exitMinutes?: Record<string, number>;
  change?: RunwayChange;
}
/** The wind swings round during the shift, and the airport turns with it. at: when the new runways open for approach clearances and take-offs, and the old ones take no new approach clearances. graceS: how long after that crews already cleared for an old runway may still land on it. The wind turns from turnS before `at` until the grace is over. departures: the new take-off runway. byAirline: another one for these airlines, as before the change. minutes: normal time from check-in to landing on the new runways, by entry; exitMinutes: from being ready at the new take-off runway to Control, by exit. */
export interface RunwayChange { at: number; graceS: number; turnS: number; wind: Wind; runways: string[]; departures: string; byAirline?: Record<string, string>; minutes: Record<string, number>; exitMinutes: Record<string, number> }
/** Arrivals due to land this soon after the change still go to the old runways, since they will be cleared for an approach before it. Departures ready this soon before it already go from the new runway, and wait for it to open: from the old one they would climb out into the first arrivals for the new runways. */
const OLD_UNTIL_S = 300, NEW_FROM_S = 240;

/** The wind at this time of the shift. While it turns, it passes through calm rather than round the compass, as a real wind change does. */
export function windOf(shift: ShiftData, t: number): Wind {
  const c = shift.change; if (!c) return shift.wind;
  const k = clamp((t - c.at + c.turnS) / (c.turnS + c.graceS), 0, 1); if (k === 0) return shift.wind; if (k === 1) return c.wind;
  const mix = (p: number[], q: number[]) => { const x = (1 - k) * p[1] * Math.sin(p[0] * RAD) + k * q[1] * Math.sin(q[0] * RAD), y = (1 - k) * p[1] * Math.cos(p[0] * RAD) + k * q[1] * Math.cos(q[0] * RAD); return [norm360(Math.atan2(x, y) / RAD), Math.hypot(x, y)]; };
  return { surface: mix(shift.wind.surface, c.wind.surface), at10000: mix(shift.wind.at10000, c.wind.at10000) };
}
/** Runways that take approach clearances at this time. */
export const runwaysAt = (shift: ShiftData, t: number) => shift.change && t >= shift.change.at ? shift.change.runways : shift.runways;
/** Normal minutes from this entry to landing on the shift's first runways. */
export const minutesFrom = (shift: ShiftData, entry: { id: string; minutes: number }) => shift.minutes?.[entry.id] ?? entry.minutes;
/** Every runway the shift lands on, at one time or another. */
export const allRunways = (shift: ShiftData) => shift.change ? [...new Set([...shift.runways, ...shift.change.runways])] : shift.runways;
/** When landings on this runway must stop: once the grace after a change is over, for a runway that is not in use after it. */
export const closesAt = (shift: ShiftData, runway: string) => shift.change && !shift.change.runways.includes(runway) ? shift.change.at + shift.change.graceS : Infinity;
/** The runways that take-offs move to with a change. */
export const newTakeOffs = (c: RunwayChange) => [...new Set([c.departures, ...Object.values(c.byAirline ?? {})])];
/** Every runway the shift has take-offs from, at one time or another. */
export const takeOffRunways = (shift: ShiftData) => { const d = shift.departures; return d ? [...new Set([d.runway, ...Object.values(d.byAirline ?? {}), ...shift.change ? newTakeOffs(shift.change) : []])] : []; };
/** The runways that take-offs use at this time. */
export const takeOffsAt = (shift: ShiftData, t: number) => { const d = shift.departures, c = shift.change; return !d ? [] : c && t >= c.at ? newTakeOffs(c) : [...new Set([d.runway, ...Object.values(d.byAirline ?? {})])]; };
/** The runway that this airline takes off from, before a change or after it. */
export const takesOffFrom = (shift: ShiftData, airline: string, changed: boolean) => { const c = shift.change, d = shift.departures!; return changed && c ? c.byAirline?.[airline] ?? c.departures : d.byAirline?.[airline] ?? d.runway; };
export interface Plan { at: number; callsign: string; spoken: string; type: string; runway: string }
/** rangeNm: how far out it checks in, where that is not the entry's own distance. */
export interface Arrival extends Plan { entry: string; altitudeFt: number; ias: number; rangeNm?: number }
/** at: when it is ready at the runway. */
export interface Departure extends Plan { exit: string }
export type Fleet = Record<string, Performance>;

export const random = (a: number) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
/** Seconds between two aircraft at one entry: 8 NM or more, with room for a slower one ahead. */
const SAME_ENTRY_S = 150;
const WAKES = 'LMHJ';
export const tooBigFor = (airport: Airport, runway: string, wake: string) => WAKES.indexOf(wake) > WAKES.indexOf(airport.arrivals?.approaches[runway]?.maxWake ?? 'J');

/** Which flights are of the types that have to be there: never one of the first two or the last two. They fly for the airlines that the mix has for that type; it may give the type no weight. */
const placed = (types: string[] | undefined, mix: ShiftData['mix'], flights: number, rnd: () => number) => { const must = new Map<number, { type: string; airlines: string[] }>(); for (const type of types ?? []) { let i; do i = 2 + Math.floor(rnd() * (flights - 4)); while (must.has(i)); must.set(i, { type, airlines: mix.find(m => m.type === type)?.airlines ?? ['UAE'] }); } return must; };

/** The arrivals of one shift. The same shift and seed always give the same list. */
export function makeTraffic(shift: ShiftData, airport: Airport, fleet: Fleet, airlines: Record<string, string>, seed: number): Arrival[] {
  const rnd = random(seed * 7919 + 13), pick = <T>(list: T[], weight: (v: T) => number) => { let r = rnd() * list.reduce((s, v) => s + weight(v), 0); return list.find(v => (r -= weight(v)) < 0) ?? list[list.length - 1]; };
  const out: Arrival[] = [], last: Record<string, number> = {}, numbers = new Set<number>(), must = placed(shift.include, shift.mix, shift.flights, rnd);
  // Each entry's arrivals go to the northern or the southern runway in use when they land, or to the first one.
  const sides = (runways: string[]) => { const byNorth = [...runways].sort((p, q) => airport.ends[q].threshold.y - airport.ends[p].threshold.y); return { runways, north: byNorth[0], south: byNorth[byNorth.length - 1] }; }, before = sides(shift.runways), after = shift.change ? sides(shift.change.runways) : before;
  let at = 0;
  for (let i = 0; i < shift.flights; i++) {
    const free = airport.arrivals!.entries.filter(e => shift.entries[e.id] && at - (last[e.id] ?? -Infinity) >= SAME_ENTRY_S);
    if (!free.length) { at += 10; i--; continue; }
    const entry = pick(free, e => shift.entries[e.id]), kind = must.get(i) ?? pick(shift.mix, m => m.weight), perf = fleet[kind.type];
    const airline = kind.airlines[Math.floor(rnd() * kind.airlines.length)]; let n; do n = 100 + Math.floor(rnd() * 899); while (numbers.has(n)); numbers.add(n);
    const use = shift.change && at + minutesFrom(shift, entry) * 60 >= shift.change.at + OLD_UNTIL_S ? after : before, wanted = entry.side === 'north' ? use.north : entry.side === 'south' ? use.south : use.runways[0], fits = use.runways.filter(r => !tooBigFor(airport, r, perf.wake));
    out.push({ at: Math.round(at), callsign: `${airline}${n}`, spoken: `${airlines[airline]} ${n}`, type: kind.type, entry: entry.id, altitudeFt: entry.altitudeFt, ias: Math.min(entry.ias, perf.maxKt), runway: fits.includes(wanted) ? wanted : fits[0] });
    last[entry.id] = at; at += 3600 / shift.perHour * (0.65 + 0.7 * rnd());
  }
  return out;
}

/** The departures of one shift, with flight numbers no arrival uses. */
export function makeDepartures(shift: ShiftData, arrivals: Arrival[], airlines: Record<string, string>, seed: number): Departure[] {
  const d = shift.departures; if (!d) return [];
  const rnd = random(seed * 6007 + 29), pick = <T>(list: [T, number][]) => { let r = rnd() * list.reduce((s, v) => s + v[1], 0); return (list.find(v => (r -= v[1]) < 0) ?? list[list.length - 1])[0]; };
  const numbers = new Set(arrivals.map(a => Number(a.callsign.slice(3)))), out: Departure[] = [], must = placed(d.include, shift.mix, d.flights, rnd); let at = 20;
  for (let i = 0; i < d.flights; i++) {
    const kind = must.get(i) ?? pick(shift.mix.map(m => [m, m.weight])), airline = kind.airlines[Math.floor(rnd() * kind.airlines.length)]; let n; do n = 100 + Math.floor(rnd() * 899); while (numbers.has(n)); numbers.add(n);
    out.push({ at: Math.round(at), callsign: `${airline}${n}`, spoken: `${airlines[airline]} ${n}`, type: kind.type, runway: takesOffFrom(shift, airline, !!shift.change && Math.round(at) >= shift.change.at - NEW_FROM_S), exit: pick(Object.entries(d.exits)) });
    at += 3600 / d.perHour * (0.65 + 0.7 * rnd());
  }
  return out;
}
