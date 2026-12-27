// Separation: how far apart two aircraft must be, and whether they are or soon will be too close.
import { aboveWake, approachFrame, oneFinal, takeOffsApart, type Airport } from './airport';
import { copyAircraft, stepAircraft, type Aircraft, type Wind } from './aircraft';
import { bearing, distance, turn, RAD } from './geo';

export const RADAR_NM = 3, VERTICAL_FT = 1000;
/** ICAO wake distances in NM, [ahead][behind]. Anything not listed uses the radar minimum. An airport may have its own table. */
const WAKE: Record<string, Record<string, number>> = { J: { H: 5, M: 7, L: 8 }, H: { H: 4, M: 5, L: 6 }, M: { L: 5 } };
export const wakeGap = (ahead: string, behind: string, airport?: Airport) => Math.max(RADAR_NM, (airport?.arrivals?.wakeNm ?? WAKE)[ahead]?.[behind] ?? 0);
/** The gap this one needs behind the other, each bound for these finals, if for any. Of two finals that count as one, whoever comes in above the wake of the other needs only the radar minimum. */
export const gapBehind = (ahead: Aircraft, behind: Aircraft, airport: Airport, on = ahead.cleared.approach, to = behind.cleared.approach) => on && to && aboveWake(airport, to, on) ? RADAR_NM : wakeGap(ahead.perf.wake, behind.perf.wake, airport);

export const onGround = (a: Aircraft) => a.phase === 'rollout' || a.phase === 'stopped' || a.phase === 'takeoff' || a.phase === 'taxi';
/** The final it is established on, or has just gone around from. */
const finalOf = (a: Aircraft) => ['localizer', 'glide', 'flare'].includes(a.phase) ? a.cleared.approach : a.missed?.runway ?? null;
export const established = (a: Aircraft) => ['localizer', 'glide', 'flare'].includes(a.phase);

/** A crew on a visual approach keeps clear of the other final by eye, as long as it stays on its own side. */
const visualOn = (a: Aircraft, other: string | null, airport: Airport) => {
  const id = a.cleared.approach; if (!a.cleared.visual || a.phase !== 'vectors' || !id || !other || id === other) return null;
  const end = airport.ends[id]; return approachFrame(end, a.pos).lateral * approachFrame(end, airport.ends[other].threshold).lateral < 0 ? id : null;
};

/** Two take-offs side by side may close up this fast, in knots, before one counts as turning towards the other. */
const CLOSING_KT = 60;
/** How fast two aircraft come nearer to each other, in knots. */
function closing(a: Aircraft, b: Aircraft) {
  const x = b.pos.x - a.pos.x, y = b.pos.y - a.pos.y, east = (c: Aircraft) => c.groundSpeed * Math.sin(c.track * RAD), north = (c: Aircraft) => c.groundSpeed * Math.cos(c.track * RAD);
  return -(x * (east(b) - east(a)) + y * (north(b) - north(a))) / (Math.hypot(x, y) || 1);
}

export interface Check { gap: number; need: number; vertical: number; broken: boolean }
/** Null when the pair needs no separation: one is on the ground, or they are on independent finals. */
export function check(a: Aircraft, b: Aircraft, airport: Airport): Check | null {
  if (onGround(a) || onGround(b)) return null;
  const besideFinal = (p: Aircraft, q: Aircraft) => p.takeoff && (established(q) || q.missed); if (besideFinal(a, b) || besideFinal(b, a)) return null; // Tower watches these
  if (a.takeoff && b.takeoff && takeOffsApart(airport, a.takeoff.runway, b.takeoff.runway) && closing(a, b) < CLOSING_KT) return null; // just off the two sides of the airport, and neither has turned towards the other
  const onA = finalOf(a), onB = finalOf(b), fa = onA ?? visualOn(a, onB, airport), fb = onB ?? visualOn(b, onA, airport);
  if (fa && fb && fa !== fb && airport.arrivals?.independent.some(p => p.includes(fa) && p.includes(fb))) return null;
  const gap = distance(a.pos, b.pos), vertical = Math.abs(a.altitude - b.altitude);
  if (fa && fb && oneFinal(airport, fa, fb) && established(a) && established(b)) {
    // In line on one final: distance is what counts, since the glide path itself puts them at different heights.
    const end = airport.ends[fa], [ahead, behind] = approachFrame(end, a.pos).along < approachFrame(end, b.pos).along ? [a, b] : [b, a];
    const need = gapBehind(ahead, behind, airport); return { gap, need, vertical, broken: gap < need - 0.05 };
  }
  const trails = (ahead: Aircraft, behind: Aircraft) => Math.abs(turn(ahead.track, behind.track)) < 45 && Math.abs(turn(behind.track, bearing(behind.pos, ahead.pos))) < 30;
  // Bound for two independent finals, one of them still joining: 3 NM or 1,000 ft until both are on them, but no wake gap, since the runways are too far apart for wake to cross.
  const ra = fa ?? a.cleared.approach, rb = fb ?? b.cleared.approach, apart = !!ra && !!rb && ra !== rb && !!airport.arrivals?.independent.some(p => p.includes(ra) && p.includes(rb));
  const need = apart ? RADAR_NM : trails(a, b) ? gapBehind(a, b, airport, ra, rb) : trails(b, a) ? gapBehind(b, a, airport, rb, ra) : RADAR_NM;
  return { gap, need, vertical, broken: gap < need - 0.05 && vertical < VERTICAL_FT - 50 }; // crews level off within 50 ft
}

export interface Alert { a: string; b: string; level: 'amber' | 'red'; gap: number; need: number; vertical: number; seconds: number }
/** Every pair that is too close now (red) or will be within 60 seconds (amber), found by flying copies ahead. */
export function findAlerts(all: Aircraft[], airport: Airport, wind: Wind, realistic: boolean): Alert[] {
  const list = all.filter(a => !onGround(a)), out: Alert[] = [], waiting: [number, number][] = [];
  list.forEach((a, i) => { for (let j = i + 1; j < list.length; j++) {
    const b = list[j], now = check(a, b, airport);
    if (now?.broken) out.push({ a: a.callsign, b: b.callsign, level: 'red', gap: now.gap, need: now.need, vertical: now.vertical, seconds: 0 });
    else if (distance(a.pos, b.pos) < 22) waiting.push([i, j]); // further apart than two jets can close in a minute, plus the largest gap
  } });
  if (!waiting.length) return out;
  const ahead = list.map(copyAircraft);
  for (let t = 1; t <= 60 && waiting.length; t++) {
    for (const a of ahead) stepAircraft(a, airport, wind, 1, realistic);
    if (t % 3 === 0) for (let k = waiting.length - 1; k >= 0; k--) {
      const [i, j] = waiting[k], c = check(ahead[i], ahead[j], airport);
      if (c?.broken) { out.push({ a: list[i].callsign, b: list[j].callsign, level: 'amber', gap: c.gap, need: c.need, vertical: c.vertical, seconds: t }); waiting.splice(k, 1); }
    }
  }
  return out;
}
