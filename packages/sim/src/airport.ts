import { bearing, distance, projection, NM_FT, RAD, type Point } from './geo';

export interface RunwayEndData { id: string; lat: number; lon: number; elevationFt?: number }
export interface AirportData {
  icao: string; iata: string; name: string; reference: number[]; variationDeg: number;
  transitionAltitudeFt: number; transitionLevel: number; thresholdCrossingFt: number; glidePathDeg: number;
  runways: { lengthM: number; widthM: number; role: string; ends: RunwayEndData[] }[];
  neighbours: { icao: string; name: string; widthM: number; ends: RunwayEndData[] }[];
  beacons: { id: string; name: string; lat: number; lon: number }[];
}
/** How arrivals work at this airport: entry points, approaches, terrain. Kept apart from the surveyed geometry. */
export interface ArrivalData {
  entries: { id: string; beacon: string; rangeNm: number; altitudeFt: number; ias: number; minutes: number }[];
  approaches: Record<string, { kind: string; maxWake: string; missedTurnDeg: number; sightNm?: number }>;
  /** Where departures leave. They may go to Control once far and high enough, flying towards their exit. */
  departures: { exits: { id: string; beacon: string; minutes: number }[]; climbFt: number; handoff: { nm: number; altitudeFt: number }; /** Take-offs from this runway wait while a landing on the other is this close. */ linked: Record<string, { runway: string; nm: number }>; /** Take-offs wait while a landing on their own runway is this close. */ sameNm: number };
  independent: string[][]; ilsRange: { localizerNm: number; glideNm: number };
  terrain: { name: string; lat: number; lon: number; radiusNm: number; minimumFt: number }[];
}
/** One landing direction: threshold, far end and the approach course. */
export interface RunwayEnd { id: string; threshold: Point; far: Point; course: number; lengthNm: number; elevationFt: number }

export function loadAirport(data: AirportData, arrivals?: ArrivalData) {
  const proj = projection(data.reference[0], data.reference[1]);
  const ends: Record<string, RunwayEnd> = {};
  for (const r of data.runways) for (const [i, j] of [[0, 1], [1, 0]]) {
    const threshold = proj.toXY(r.ends[i].lat, r.ends[i].lon), far = proj.toXY(r.ends[j].lat, r.ends[j].lon);
    ends[r.ends[i].id] = { id: r.ends[i].id, threshold, far, course: bearing(threshold, far), lengthNm: distance(threshold, far), elevationFt: r.ends[i].elevationFt ?? 0 };
  }
  /** Which runway each end belongs to: 06 and 24 are one strip of concrete, landed on from either end. */
  const strip: Record<string, number> = Object.fromEntries(data.runways.flatMap((r, i) => r.ends.map(e => [e.id, i])));
  return { data, proj, ends, strip, arrivals, terrain: (arrivals?.terrain ?? []).map(t => ({ ...t, ...proj.toXY(t.lat, t.lon) })), beacons: Object.fromEntries(data.beacons.map(b => [b.id, { ...b, ...proj.toXY(b.lat, b.lon) }])) };
}
export type Airport = ReturnType<typeof loadAirport>;
/** Are these two ends, or the same end twice, one runway? */
export const sameStrip = (a: Airport, p: string | null | undefined, q: string | null | undefined) => !!p && !!q && a.strip[p] !== undefined && a.strip[p] === a.strip[q];
/** The end at the other side of the same runway. */
export const otherEnd = (a: Airport, id: string) => a.data.runways[a.strip[id]].ends.find(e => e.id !== id)!.id;

/** Position relative to an approach. along: NM still to fly to the threshold. lateral: NM to the pilot's right of the centreline. */
export function approachFrame(end: RunwayEnd, p: Point) {
  const dx = p.x - end.threshold.x, dy = p.y - end.threshold.y, s = Math.sin(end.course * RAD), c = Math.cos(end.course * RAD);
  return { along: -(dx * s + dy * c), lateral: dx * c - dy * s };
}
export function fromFrame(end: RunwayEnd, along: number, lateral: number): Point {
  const s = Math.sin(end.course * RAD), c = Math.cos(end.course * RAD);
  return { x: end.threshold.x - along * s + lateral * c, y: end.threshold.y - along * c - lateral * s };
}
/** Altitude of the glide path in feet above sea level. */
export const glideAltitude = (a: Airport, end: RunwayEnd, along: number) =>
  end.elevationFt + a.data.thresholdCrossingFt + along * NM_FT * Math.tan(a.data.glidePathDeg * RAD);
