import { approachFrame, fromFrame, glideAltitude, type Airport, type RunwayEnd } from './airport';
import { bearing, clamp, distance, norm360, turn, NM_M, NM_FT, RAD, type Point } from './geo';

export interface Performance {
  type: string; wake: string; lengthM: number; spanM: number; approachKt: number; touchdownKt: number;
  maxBelow10000Kt: number; maxKt: number; minKt: number; descentFastFpm: number; descentSlowFpm: number;
  climbFpm: number; bankDeg: number; brakingMps2: number;
}
export interface Wind { surface: number[]; at10000: number[] }
export type Phase = 'takeoff' | 'vectors' | 'localizer' | 'glide' | 'flare' | 'rollout' | 'stopped' | 'taxi';

/** A point to fly to. With a hold, the aircraft then circles it: right turns, one minute out. */
export interface Direct { name: string; x: number; y: number; hold?: { inbound: number | null; leg: 'to' | 'out'; seconds: number } }
export type GoAroundReason = 'too high on final' | 'not stable on final' | 'runway still occupied' | 'runway not reported clear' | 'no landing clearance' | 'tailwind too strong' | 'as instructed';

export interface Aircraft {
  callsign: string; perf: Performance; pos: Point; altitude: number; ias: number; heading: number; bank: number; vs: number;
  groundSpeed: number; track: number; phase: Phase;
  cleared: { heading: number; altitude: number; speed: number; approach: string | null; direct?: Direct | null;
    /** Cleared for a visual approach: the crew steers and descends to join final at this distance. */
    visual?: { joinNm: number; base: boolean } | null };
  /** How far it has flown level, in NM. Realistic mode wants 2 NM before the glide path. */
  levelNm?: number;
  /** Set for a short time after a go-around, while it turns away from the other final. */
  missed?: { runway: string; seconds: number; reason: GoAroundReason };
  /** A departure: the runway it left, and how long Tower still keeps it clear of aircraft landing beside it. */
  takeoff?: { runway: string; seconds: number };
  landing?: { pastThresholdM: number; offCentreM: number; speedKt: number; sinkFpm: number; stopM?: number };
}
export type AircraftEvent = 'localizer' | 'glide' | 'missed-localizer' | 'go-around' | 'touchdown' | 'stopped' | 'over-fix' | 'airborne';

const KT = 0.514444, G = 9.80665;
/** True airspeed from indicated airspeed in a standard atmosphere. */
export const trueAirspeed = (ias: number, altFt: number) => ias / Math.sqrt((1 - 6.8756e-6 * altFt) ** 4.2559);
export const turnRadiusNm = (tasKt: number, bankDeg: number) => (tasKt * KT) ** 2 / (G * Math.tan(bankDeg * RAD)) / NM_M;

export function windAt(w: Wind, altFt: number) {
  const k = clamp(altFt / 10000, 0, 1.5);
  return { from: w.surface[0] + turn(w.surface[0], w.at10000[0]) * Math.min(k, 1), kt: w.surface[1] + (w.at10000[1] - w.surface[1]) * k };
}
/** Speed the crew flies once cleared for the approach: 180 kt by 8 NM and 150 kt by 4 NM, as CGK asks and close to what Dubai does. */
const finalSpeed = (along: number, p: Performance) => along > 10.7 ? 210 : along > 6.3 ? 180 : along > 4 ? 150 : p.approachKt;

export function stepAircraft(a: Aircraft, airport: Airport, wind: Wind, dt: number, realistic = false): AircraftEvent[] {
  const ev: AircraftEvent[] = [], p = a.perf;
  if (a.phase === 'stopped' || a.phase === 'taxi') return ev; // taxiing aircraft are moved by ground.ts
  const end: RunwayEnd | undefined = a.cleared.approach ? airport.ends[a.cleared.approach] : undefined;
  if (a.phase === 'takeoff') { takeOff(a, airport.ends[a.takeoff!.runway], dt, ev); return ev; }
  if (a.phase === 'rollout') { rollout(a, end!, dt, ev); return ev; }

  const w = windAt(wind, a.altitude), tas = trueAirspeed(a.ias, a.altitude);
  let wantHeading = a.cleared.heading, wantVs = verticalSpeed(a), wantIas = a.cleared.speed, gain = 1.2;
  const visual = a.cleared.visual, range = realistic && !visual ? airport.arrivals?.ilsRange : undefined, steepest = visual ? 115 : realistic ? 35 : 45; // 30° as instructed, plus rounding to the nearest 5°
  a.levelNm = Math.abs(a.vs) < 250 ? (a.levelNm ?? 0) + a.groundSpeed / 3600 * dt : 0;
  if (a.missed && (a.missed.seconds -= dt) <= 0) a.missed = undefined;
  if (a.takeoff && (a.takeoff.seconds -= dt) <= 0) a.takeoff = undefined;
  const d = a.phase === 'vectors' ? a.cleared.direct : null; let rightOnly = false;
  if (d) ({ wantHeading, rightOnly } = navigate(a, d, w, tas, dt, ev));

  if (end) {
    const f = approachFrame(end, a.pos), off = turn(a.track, end.course);
    if (a.phase === 'vectors' && f.along > 1 && f.along <= (range?.localizerNm ?? Infinity)) {
      const lead = turnRadiusNm(a.groundSpeed, p.bankDeg) * (1 - Math.cos(off * RAD)) + a.groundSpeed / 3600 * 3 * Math.abs(Math.sin(off * RAD)) + 0.02;
      const angle = Math.abs(realistic ? turn(a.heading, end.course) : off); // judged on the heading given, so wind cannot spoil a correct 30° turn
      const closing = f.lateral * off > 0 || Math.abs(f.lateral) < 0.03;
      if (angle <= steepest && Math.abs(f.lateral) <= lead && !(Math.abs(off) > 2 && !closing)) { a.phase = 'localizer'; a.cleared.direct = null; ev.push('localizer'); }
      else if (angle > steepest && Math.abs(f.lateral) < 0.06 && f.along < 30) { a.cleared.approach = null; ev.push('missed-localizer'); }
    }
    if (visual && a.phase === 'vectors') {
      const join = fromFrame(end, visual.joinNm, 0), side = f.lateral >= -0.3 ? 1 : -1; visual.base ||= f.along >= visual.joinNm;
      // Short of the joining point they fly outbound beside the runway first, then turn in towards it.
      const track = visual.base ? bearing(a.pos, join) : end.course + 180 - (Math.abs(f.lateral) < 2.5 ? 30 * side : 0);
      const toGo = visual.joinNm + (visual.base ? distance(a.pos, join) : visual.joinNm - f.along + Math.abs(f.lateral));
      wantHeading = track + Math.asin(clamp(w.kt * Math.sin((w.from - track) * RAD) / tas, -0.5, 0.5)) / RAD;
      wantVs = a.altitude > glideAltitude(airport, end, toGo - 1) ? wantVs : 0; wantIas = Math.min(wantIas, finalSpeed(toGo, p)); // a little low, to meet the glide path from below
    } else if (f.along > 0 && f.along < 12) wantIas = Math.min(wantIas, finalSpeed(f.along, p));
    if (a.phase !== 'vectors') {
      // Fly a track that closes the remaining offset in about 14 seconds, then correct for wind.
      const closingAngle = Math.asin(clamp(f.lateral / 14 / (a.groundSpeed / 3600), -0.5, 0.5)) / RAD;
      const wantTrack = end.course - closingAngle;
      wantHeading = wantTrack + Math.asin(clamp(w.kt * Math.sin((w.from - wantTrack) * RAD) / tas, -0.5, 0.5)) / RAD;
      gain = 2;
      const glide = glideAltitude(airport, end, f.along), height = a.altitude - end.elevationFt;
      if (a.phase === 'localizer' && Math.abs(f.lateral) < 0.3 && a.altitude >= glide - 60 && a.altitude <= glide + 120 && (!range || f.along <= range.glideNm && a.levelNm >= 2)) { a.phase = 'glide'; ev.push('glide'); }
      const tooHigh = a.phase === 'localizer' && a.altitude > glide + 500 && f.along < 4;
      const unstable = a.phase === 'glide' && height < 1000 && height > 900 && (a.ias > p.approachKt + 20 || Math.abs(f.lateral) > 0.05);
      if (tooHigh || unstable) { goAround(a, airport, tooHigh ? 'too high on final' : 'not stable on final'); ev.push('go-around'); return ev; }
      if (a.phase === 'glide') {
        wantVs = -a.groundSpeed / 60 * NM_FT * Math.tan(airport.data.glidePathDeg * RAD) + (glide - a.altitude) * 6;
        if (height < 45) a.phase = 'flare';
      }
      if (a.phase === 'flare') { wantVs = -(130 + 600 * clamp(height / 45, 0, 1)); wantIas = p.touchdownKt - 3; }
      if (a.phase === 'flare' && height <= 1) {
        a.altitude = end.elevationFt; a.phase = 'rollout'; a.bank = 0;
        a.landing = { pastThresholdM: -f.along * NM_M, offCentreM: Math.abs(f.lateral) * NM_M, speedKt: a.ias, sinkFpm: -a.vs };
        a.ias = a.groundSpeed; a.vs = 0; a.heading = end.course; ev.push('touchdown'); return ev;
      }
    }
  }
  if (a.takeoff) { const e = airport.ends[a.takeoff.runway]; if (a.altitude < e.elevationFt + 500) wantHeading = e.course; } // no turns just after take-off
  // Turn: roll towards the wanted bank, then let bank and speed set the rate of turn.
  const left = turn(a.heading, wantHeading), off = rightOnly && left < -5 ? left + 360 : left;
  const wantBank = clamp(off * gain, -p.bankDeg, p.bankDeg);
  a.bank += clamp(wantBank - a.bank, -5 * dt, 5 * dt);
  a.heading = norm360(a.heading + G * Math.tan(a.bank * RAD) / (tas * KT) / RAD * dt);
  // Speed: crews start slowing at 12,000 ft to meet the 250 kt limit by 10,000. Slowing is harder while descending, until flaps and gear are out on final.
  if (a.altitude < 12000) wantIas = Math.min(wantIas, p.maxBelow10000Kt);
  const slow = a.phase === 'glide' || a.phase === 'flare' ? 0.9 : a.vs < -500 ? 0.6 : 1;
  a.ias += clamp(wantIas - a.ias, -slow * dt, 1.5 * dt);
  a.vs += clamp(wantVs - a.vs, -250 * dt, 250 * dt);
  a.altitude += a.vs / 60 * dt;
  moveThroughAir(a, w, dt);
  return ev;
}
function moveThroughAir(a: Aircraft, w: { from: number; kt: number }, dt: number) {
  const tas = trueAirspeed(a.ias, a.altitude);
  const vx = tas * Math.sin(a.heading * RAD) - w.kt * Math.sin(w.from * RAD), vy = tas * Math.cos(a.heading * RAD) - w.kt * Math.cos(w.from * RAD);
  a.groundSpeed = Math.hypot(vx, vy); a.track = norm360(Math.atan2(vx, vy) / RAD);
  a.pos = { x: a.pos.x + vx / 3600 * dt, y: a.pos.y + vy / 3600 * dt };
}
function verticalSpeed(a: Aircraft) {
  const err = a.cleared.altitude - a.altitude, p = a.perf;
  if (Math.abs(err) < 5) return err * 6;
  const down = p.descentSlowFpm + (p.descentFastFpm - p.descentSlowFpm) * clamp((a.ias - 200) / 50, 0, 1);
  return err < 0 ? -Math.min(down, -err * 6 + 30) : Math.min(p.climbFpm, err * 6 + 30);
}
export function goAround(a: Aircraft, airport: Airport, reason: GoAroundReason) {
  const id = a.cleared.approach!, end = airport.ends[id];
  a.phase = 'vectors'; a.missed = { runway: id, seconds: 120, reason };
  a.cleared = { heading: norm360(end.course + (airport.arrivals?.approaches[id]?.missedTurnDeg ?? 0)), altitude: 3000, speed: Math.min(180, a.perf.maxKt), approach: null };
}
/** Fly to a point, correcting for wind, then carry on or hold there. */
function navigate(a: Aircraft, d: Direct, w: { from: number; kt: number }, tas: number, dt: number, ev: AircraftEvent[]) {
  const track = bearing(a.pos, d), gap = distance(a.pos, d), h = d.hold, keep = { wantHeading: a.cleared.heading, rightOnly: false };
  const withWind = (t: number) => t + Math.asin(clamp(w.kt * Math.sin((w.from - t) * RAD) / tas, -0.5, 0.5)) / RAD;
  if (h?.leg === 'out') {
    const out = norm360(h.inbound! + 180); if (Math.abs(turn(a.heading, withWind(out))) < 8) h.seconds += dt;
    if (h.seconds >= 60) { h.leg = 'to'; h.seconds = 0; }
    return { wantHeading: withWind(out), rightOnly: true };
  }
  const passed = gap < 0.25 || gap < 1.5 && Math.abs(turn(a.track, track)) > 80;
  if (!passed) return { wantHeading: withWind(track), rightOnly: !!h && h.inbound !== null && gap < 8 && Math.abs(turn(a.heading, track)) > 30 };
  if (h) { h.inbound ??= a.track; h.leg = 'out'; h.seconds = 0; return { wantHeading: withWind(norm360(h.inbound + 180)), rightOnly: true }; }
  a.cleared.heading = a.heading; a.cleared.direct = null; ev.push('over-fix');
  return { ...keep, wantHeading: a.heading };
}
/** Clears a visual approach, or says why the crew cannot accept it. Joining final closer in is quicker but leaves less room to descend. */
export function clearVisual(a: Aircraft, airport: Airport, id: string, visibilityNm = Infinity): string | null {
  const end = airport.ends[id], f = approachFrame(end, a.pos);
  if (distance(a.pos, end.threshold) > Math.min(airport.arrivals?.approaches[id]?.sightNm ?? Infinity, visibilityNm)) return 'runway not in sight';
  const outbound = f.along < 5 || Math.abs(turn(a.track, end.course)) > 90, farthest = outbound ? 12 : f.along;
  for (let j = 5; j <= farthest; j += 0.5) {
    const toGo = j + (f.along >= j ? Math.hypot(f.along - j, f.lateral) : j - f.along + Math.abs(f.lateral));
    if (a.altitude - end.elevationFt > toGo * 300) continue;
    a.cleared.direct = null; a.cleared.approach = id; a.cleared.visual = { joinNm: j, base: false }; a.cleared.altitude = Math.min(a.altitude, Math.round(glideAltitude(airport, end, j - 1) / 100) * 100);
    return null;
  }
  return 'we are too high to get down from here';
}
/** A copy that can be flown ahead without touching the real one. */
export const copyAircraft = (a: Aircraft): Aircraft => ({ ...a, cleared: { ...a.cleared, visual: a.cleared.visual && { ...a.cleared.visual }, direct: a.cleared.direct && { ...a.cleared.direct, hold: a.cleared.direct.hold && { ...a.cleared.direct.hold } } }, missed: a.missed && { ...a.missed }, takeoff: a.takeoff && { ...a.takeoff } });
/** The take-off roll: 1.9 m/s² up to lifting off a little above approach speed. */
function takeOff(a: Aircraft, end: RunwayEnd, dt: number, ev: AircraftEvent[]) {
  a.groundSpeed += 1.9 / KT * dt; a.ias = a.groundSpeed; a.heading = a.track = end.course; a.altitude = end.elevationFt;
  a.pos = { x: a.pos.x + Math.sin(a.track * RAD) * a.groundSpeed / 3600 * dt, y: a.pos.y + Math.cos(a.track * RAD) * a.groundSpeed / 3600 * dt };
  if (a.ias >= a.perf.approachKt + 5) { a.phase = 'vectors'; ev.push('airborne'); }
}
function rollout(a: Aircraft, end: RunwayEnd, dt: number, ev: AircraftEvent[]) {
  const lateral = approachFrame(end, a.pos).lateral;
  a.groundSpeed = Math.max(0, a.groundSpeed - a.perf.brakingMps2 / KT * dt); a.ias = a.groundSpeed;
  a.heading = a.track = norm360(end.course - clamp(lateral * NM_M * 0.3, -2, 2));
  a.pos = { x: a.pos.x + Math.sin(a.track * RAD) * a.groundSpeed / 3600 * dt, y: a.pos.y + Math.cos(a.track * RAD) * a.groundSpeed / 3600 * dt };
  if (a.groundSpeed === 0) { a.phase = 'stopped'; a.landing!.stopM = -approachFrame(end, a.pos).along * NM_M; ev.push('stopped'); }
}
