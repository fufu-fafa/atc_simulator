import { bearing, distance, move, norm360, projection, NM_FT, NM_M, RAD, type Point } from './geo';

/** Where a runway begins. displacedM: metres from there to the landing threshold, which only take-offs may use. */
export interface RunwayEndData { id: string; lat: number; lon: number; elevationFt?: number; displacedM?: number }
export interface AirportData {
  icao: string; iata: string; city: string; name: string; reference: number[]; variationDeg: number;
  transitionAltitudeFt: number; transitionLevel: number; thresholdCrossingFt: number; glidePathDeg: number;
  /** The part of the map the radar shows at first, in NM: its middle and its size. name: where the airport's code goes when the runways are too small to be labelled. */
  view: { x: number; y: number; widthNm: number; heightNm: number; name: number[] };
  /** Whose map this is, where that has to be said at every zoom. */ mapCredit?: string;
  /** What each position is called on the radio. */
  radio: { arrival: string; departure: string; control: string; tower: string; ground: string };
  taxi: TaxiData;
  runways: { lengthM: number; widthM: number; role: string; ends: RunwayEndData[] }[];
  /** label: its name goes on the map, since no beacon there has it. */
  neighbours: { icao: string; name: string; widthM: number; ends: RunwayEndData[]; label?: boolean }[];
  beacons: { id: string; name: string; lat: number; lon: number }[];
}
/** Which taxiways aircraft prefer, by name. fast: the wide ones. across: those that lead onto the other runway, by the runway an aircraft uses: it stays off them, except the one it is told to cross by. entries: where take-offs may begin; left out, every way onto the first 400 m. arriving, leaving, rerouted: what a metre costs on these taxiways, where it is 1 on others, so that arrivals keep to one of each pair of parallel ones and departures to the other. flow: the usual direction of traffic on some taxiways, by the runway an aircraft uses: 1 along that runway, -1 the other way, or for those across it the heading, in degrees. heavyM: runway that a heavy aircraft wants in front of it to take off, in metres, where that is not 3.4 km. tight: the parallel taxiways are so close to the runways that whoever waits beside one leaves the taxiway in front of it free. main: the names worth showing on the map first, from which scale on when Ground is played, in pixels per metre, and how far apart one name may be repeated, in metres. */
export interface TaxiData { fast: string; main: { names: string; from: number; everyM?: number }; across: Record<string, string>; entries?: Record<string, string[]>; arriving: Record<string, number>; leaving: Record<string, number>; rerouted?: Record<string, number>; flow?: Record<string, Record<string, number>>; heavyM?: number; tight?: boolean }
/** How arrivals work at this airport: entry points, approaches, terrain. Kept apart from the surveyed geometry. */
export interface ArrivalData {
  /** ias and minutes: speed at the entry, and the normal time from there to landing at that speed. side: with two runways to land on, whether its arrivals go to the northern or the southern one; left out, to the shift's first. join: where their way in meets a final. */
  entries: { id: string; beacon: string; rangeNm: number; altitudeFt: number; ias: number; minutes: number; side?: string; join: { runway: string; along: number; lateral: number } }[];
  /** above: the runway's name goes above its final on the map, not below. */ approaches: Record<string, { kind: string; maxWake: string; missedTurnDeg: number; sightNm?: number; above?: boolean }>;
  /** Where departures leave. They may go to Control once far and high enough, flying towards their exit. */
  departures: { exits: { id: string; beacon: string; minutes: number }[]; /** How far along each runway take-offs begin to roll, in metres, where they line up at a taxiway further on. */ rollM?: Record<string, number>; climbFt: number; handoff: { nm: number; altitudeFt: number }; /** How far they turn from the runway's course by themselves once they are in the air, where they do not climb straight ahead. */ turnDeg?: Record<string, number>; /** Pairs of runways far enough apart that take-offs from one do not wait for those from the other: they turn away from each other at once. */ apart?: string[][]; /** How long Tower keeps a take-off clear of others once it is in the air, in seconds; 90 if left out. */ watchS?: number; /** Take-offs from this runway wait while a landing on the other is this close. */ linked: Record<string, { runway: string; nm: number }>; /** Take-offs wait while a landing on their own runway is this close. */ sameNm: number; /** The same for a landing the other way, on whichever runway, which they would meet head on. Left out, they wait for everyone on such a final, and for those cleared for it within 15 NM. */ headOnNm?: number; /** Seconds between take-offs from one runway, [ahead][behind], where the airport does not use the basic ones. */ afterSeconds?: Record<string, Record<string, number>> };
  independent: string[][];
  /** Pairs of finals so close together that they count as one. The second runway of a pair begins further on, so traffic for it comes in above the wake of traffic for the first. */
  close?: string[][];
  /** NM behind a larger aircraft, [ahead][behind], where the airport does not use ICAO's basic table. */
  wakeNm?: Record<string, Record<string, number>>;
  ilsRange: { localizerNm: number; glideNm: number };
  terrain: { name: string; lat: number; lon: number; radiusNm: number; minimumFt: number }[];
}
/** One direction of a runway: where it begins, its landing threshold, its far end and its course. */
export interface RunwayEnd { id: string; start: Point; threshold: Point; far: Point; course: number; lengthNm: number; elevationFt: number }

export function loadAirport(data: AirportData, arrivals?: ArrivalData) {
  const proj = projection(data.reference[0], data.reference[1]);
  const ends: Record<string, RunwayEnd> = {};
  for (const r of data.runways) for (const [i, j] of [[0, 1], [1, 0]]) {
    const start = proj.toXY(r.ends[i].lat, r.ends[i].lon), far = proj.toXY(r.ends[j].lat, r.ends[j].lon), course = bearing(start, far), past = r.ends[i].displacedM;
    ends[r.ends[i].id] = { id: r.ends[i].id, start, threshold: past ? move(start, course, past / NM_M) : start, far, course, lengthNm: distance(start, far), elevationFt: r.ends[i].elevationFt ?? 0 };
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

/** Where an exit leads: its fix, or when that lies inside the airspace a place far beyond it, so that an aircraft that has passed it is still on its way out. */
export function wayOut(a: Airport, exit: string): Point { const b = a.beacons[exit], home = { x: 0, y: 0 }; return distance(home, b) > 65 ? b : move(home, bearing(home, b), 150); }
/** Do these two finals count as one: the same runway, or a pair close together? */
export const oneFinal = (a: Airport, p: string, q: string) => p === q || !!a.arrivals?.close?.some(c => c.includes(p) && c.includes(q));
/** Does traffic for this runway come in above the wake of traffic for the other one of its pair? */
export const aboveWake = (a: Airport, runway: string, other: string) => !!a.arrivals?.close?.some(c => c[1] === runway && c[0] === other);

/** Do take-offs from these two runways go without waiting for each other? */
export const takeOffsApart = (a: Airport, p: string, q: string) => p !== q && !!a.arrivals?.departures.apart?.some(c => c.includes(p) && c.includes(q));
/** The heading after a take-off from this runway, until the aircraft is given another one. */
export function firstHeading(a: Airport, runway: string) { const { course } = a.ends[runway], by = a.arrivals?.departures.turnDeg?.[runway]; return by ? norm360(course + by) : course; }

/** Position relative to an approach. along: NM still to fly to the threshold. lateral: NM to the pilot's right of the centreline. */
export function approachFrame(end: RunwayEnd, p: Point) {
  const dx = p.x - end.threshold.x, dy = p.y - end.threshold.y, s = Math.sin(end.course * RAD), c = Math.cos(end.course * RAD);
  return { along: -(dx * s + dy * c), lateral: dx * c - dy * s };
}
/** Metres from where the runway begins to abeam this place. */
export const pastStart = (end: RunwayEnd, p: Point) => ((p.x - end.start.x) * Math.sin(end.course * RAD) + (p.y - end.start.y) * Math.cos(end.course * RAD)) * NM_M;
export function fromFrame(end: RunwayEnd, along: number, lateral: number): Point {
  const s = Math.sin(end.course * RAD), c = Math.cos(end.course * RAD);
  return { x: end.threshold.x - along * s + lateral * c, y: end.threshold.y - along * c - lateral * s };
}
/** Altitude of the glide path in feet above sea level. */
export const glideAltitude = (a: Airport, end: RunwayEnd, along: number) =>
  end.elevationFt + a.data.thresholdCrossingFt + along * NM_FT * Math.tan(a.data.glidePathDeg * RAD);
