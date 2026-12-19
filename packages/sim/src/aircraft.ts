import { approachFrame, glideAltitude, type Airport, type RunwayEnd } from './airport';
import { clamp, norm360, turn, NM_M, NM_FT, RAD, type Point } from './geo';

export interface Performance {
  type: string; wake: string; lengthM: number; spanM: number; approachKt: number; touchdownKt: number;
  maxBelow10000Kt: number; maxKt: number; minKt: number; descentFastFpm: number; descentSlowFpm: number;
  climbFpm: number; bankDeg: number; brakingMps2: number;
}
export interface Wind { surface: number[]; at10000: number[] }
export type Phase = 'vectors' | 'localizer' | 'glide' | 'flare' | 'rollout' | 'stopped';

export interface Aircraft {
  callsign: string; perf: Performance; pos: Point; altitude: number; ias: number; heading: number; bank: number; vs: number;
  groundSpeed: number; track: number; phase: Phase;
  cleared: { heading: number; altitude: number; speed: number; approach: string | null };
  landing?: { pastThresholdM: number; offCentreM: number; speedKt: number; sinkFpm: number; stopM?: number };
}
export type AircraftEvent = 'localizer' | 'glide' | 'missed-localizer' | 'go-around' | 'touchdown' | 'stopped';

const KT = 0.514444, G = 9.80665;
/** True airspeed from indicated airspeed in a standard atmosphere. */
export const trueAirspeed = (ias: number, altFt: number) => ias / Math.sqrt((1 - 6.8756e-6 * altFt) ** 4.2559);
export const turnRadiusNm = (tasKt: number, bankDeg: number) => (tasKt * KT) ** 2 / (G * Math.tan(bankDeg * RAD)) / NM_M;

export function windAt(w: Wind, altFt: number) {
  const k = clamp(altFt / 10000, 0, 1.5);
  return { from: w.surface[0] + turn(w.surface[0], w.at10000[0]) * Math.min(k, 1), kt: w.surface[1] + (w.at10000[1] - w.surface[1]) * k };
}
/** Speed the crew flies once cleared for the approach: 180 kt by 8 NM and 150 kt by 4 NM, as CGK asks. */
const finalSpeed = (along: number, p: Performance) => along > 10.7 ? 210 : along > 6.3 ? 180 : along > 4 ? 150 : p.approachKt;

export function stepAircraft(a: Aircraft, airport: Airport, wind: Wind, dt: number): AircraftEvent[] {
  const ev: AircraftEvent[] = [], p = a.perf;
  if (a.phase === 'stopped') return ev;
  const end: RunwayEnd | undefined = a.cleared.approach ? airport.ends[a.cleared.approach] : undefined;
  if (a.phase === 'rollout') { rollout(a, end!, dt, ev); return ev; }

  const w = windAt(wind, a.altitude), tas = trueAirspeed(a.ias, a.altitude);
  let wantHeading = a.cleared.heading, wantVs = verticalSpeed(a), wantIas = a.cleared.speed, gain = 1.2;

  if (end) {
    const f = approachFrame(end, a.pos), off = turn(a.track, end.course);
    if (a.phase === 'vectors' && f.along > 1) {
      const lead = turnRadiusNm(a.groundSpeed, p.bankDeg) * (1 - Math.cos(off * RAD)) + a.groundSpeed / 3600 * 3 * Math.abs(Math.sin(off * RAD)) + 0.02;
      const closing = f.lateral * off > 0 || Math.abs(f.lateral) < 0.03;
      if (Math.abs(off) <= 45 && Math.abs(f.lateral) <= lead && !(Math.abs(off) > 2 && !closing)) { a.phase = 'localizer'; ev.push('localizer'); }
      else if (Math.abs(off) > 45 && Math.abs(f.lateral) < 0.06 && f.along < 30) { a.cleared.approach = null; ev.push('missed-localizer'); }
    }
    if (f.along > 0 && f.along < 12) wantIas = Math.min(wantIas, finalSpeed(f.along, p));
    if (a.phase !== 'vectors') {
      // Fly a track that closes the remaining offset in about 14 seconds, then correct for wind.
      const closingAngle = Math.asin(clamp(f.lateral / 14 / (a.groundSpeed / 3600), -0.5, 0.5)) / RAD;
      const wantTrack = end.course - closingAngle;
      wantHeading = wantTrack + Math.asin(clamp(w.kt * Math.sin((w.from - wantTrack) * RAD) / tas, -0.5, 0.5)) / RAD;
      gain = 2;
      const glide = glideAltitude(airport, end, f.along), height = a.altitude - end.elevationFt;
      if (a.phase === 'localizer' && Math.abs(f.lateral) < 0.3 && a.altitude >= glide - 60 && a.altitude <= glide + 120) { a.phase = 'glide'; ev.push('glide'); }
      const tooHigh = a.phase === 'localizer' && a.altitude > glide + 500 && f.along < 4;
      const unstable = a.phase === 'glide' && height < 1000 && height > 900 && (a.ias > p.approachKt + 20 || Math.abs(f.lateral) > 0.05);
      if (tooHigh || unstable) { goAround(a, end); ev.push('go-around'); return ev; }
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
  // Turn: roll towards the wanted bank, then let bank and speed set the rate of turn.
  const wantBank = clamp(turn(a.heading, wantHeading) * gain, -p.bankDeg, p.bankDeg);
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
function goAround(a: Aircraft, end: RunwayEnd) {
  a.phase = 'vectors';
  a.cleared = { heading: end.course, altitude: 3000, speed: 180, approach: null };
}
function rollout(a: Aircraft, end: RunwayEnd, dt: number, ev: AircraftEvent[]) {
  const lateral = approachFrame(end, a.pos).lateral;
  a.groundSpeed = Math.max(0, a.groundSpeed - a.perf.brakingMps2 / KT * dt); a.ias = a.groundSpeed;
  a.heading = a.track = norm360(end.course - clamp(lateral * NM_M * 0.3, -2, 2));
  a.pos = { x: a.pos.x + Math.sin(a.track * RAD) * a.groundSpeed / 3600 * dt, y: a.pos.y + Math.cos(a.track * RAD) * a.groundSpeed / 3600 * dt };
  if (a.groundSpeed === 0) { a.phase = 'stopped'; a.landing!.stopM = -approachFrame(end, a.pos).along * NM_M; ev.push('stopped'); }
}
