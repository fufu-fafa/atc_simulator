// Plays a whole shift the way a careful controller would, to show that each shift can be finished without a conflict.
// Every aircraft has a plan: a script of instructions, and the path it should give, flown ahead on a copy. A new aircraft takes the quickest plan
// that stays clear of all the others. If none is free it loses time (slower, other heights, a detour, the other runway), or another aircraft moves over.
// Plans are compared with what the aircraft really do, and made again when they no longer hold.
import { allRunways, approachFrame, bearing, centre, check, clearVisual, closesAt, copyAircraft, distance, established, glideAltitude, move, norm360, onGround, oneFinal, runwaysAt, sameStrip, takeOffRunways, wayOut, ScriptedController, Shift, stepAircraft, stormAt, strength, TICK, tooBigFor, turn, windOf, type Action, type Aircraft, type Airport, type Arrival, type Cell, type Departure, type Fleet, type Flight, type Instruction, type ShiftData, type Step } from '../src';

/** MARGIN: extra miles kept between planned paths. TOWER_NM: when to hand over to Tower. REPLY: seconds a crew usually takes to act. MOVING_FT: height wanted between two aircraft while one of them climbs or descends, since a crew may act a few seconds earlier or later. */
const MARGIN = 0.7, TOWER_NM = 8, REPLY = 4, EVERY = 2, MOVING_FT = 1150;
/** A departure's path goes on this long after it could be handed to Control: Control refuses it while a conflict warning, up to 60 seconds ahead, involves it, so others must stay clear of where it goes meanwhile. */
const HANDOFF_S = 75;
/** Seconds between two landings at the two ends of one runway, so that the second is not still in the air while the first rolls towards it. */
const CLASH_S = 80;
type Fix = [number, number];
interface World { airport: Airport; data: ShiftData; realistic: boolean; storms: Cell[]; entries: { x: number; y: number; altitudeFt: number }[] }
/** What an aircraft will be told, and when. Copies can be flown ahead. */
interface Script { runway?: string; next(a: Aircraft, t: number): Instruction[]; copy(): Script }
/** Where the aircraft will be, every two seconds from t0, and where and when it lands. */
interface Path { t0: number; at: Aircraft[]; nearEntry: boolean; landed?: { runway: string; t: number } }
interface Option { script: Script; path: Path }
interface Plan extends Option { solved: boolean; tried: number }

// Arrivals: a list of steps, with an optional detour on one heading first.
class ArrivalScript implements Script {
  private turned = false;
  constructor(readonly runway: string, private steps: ScriptedController, private detour: { heading: number; until: number } | null) {}
  next(a: Aircraft, t: number): Instruction[] {
    if (this.detour && t < this.detour.until) { if (this.turned) return []; this.turned = true; return [{ heading: this.detour.heading }, ...(a.cleared.speed > 220 ? [{ speed: 220 }] : [])]; }
    return this.steps.tick(a, t).filter(i => !('altitude' in i) || i.altitude < a.cleared.altitude).map(i => 'speed' in i ? { speed: Math.max(a.perf.minKt, Math.min(i.speed, a.perf.maxBelow10000Kt)) } : i);
  }
  copy() { const c = new ArrivalScript(this.runway, Object.assign(Object.create(ScriptedController.prototype), this.steps), this.detour); c.turned = this.turned; return c; }
}
interface Shape { fast: number; level: number; every: number }
/** For a visual runway: 1 if the side away from the other runways is on the pilot's right, as for 24, and -1 if on the left, as for 06. */
function outerSide(airport: Airport, runway: string) {
  const end = airport.ends[runway], others = Object.values(airport.ends).filter(e => !sameStrip(airport, e.id, runway));
  return others.reduce((sum, e) => sum + approachFrame(end, e.threshold).lateral, 0) < 0 ? 1 : -1;
}
/** Ways to reach the final, from where the aircraft is now: in from the south, or past the runway and back on the north side. */
function shapes(a: Aircraft, runway: string, w: World, { fast, level, every }: Shape): Step[][] {
  if (w.airport.arrivals!.close) return anySide(a, runway, w, { fast, level, every }); const visual = w.airport.arrivals!.approaches[runway]?.kind === 'visual', s = visual ? outerSide(w.airport, runway) : 1;
  const out: Step[][] = [], f = approachFrame(w.airport.ends[runway], a.pos), north = f.lateral * s > 0, high = a.altitude > 13500 && !north, far = w.realistic && !visual ? 23 : 34;
  const some = (from: number, to: number, by: number) => { const l: number[] = []; for (let d = from; d <= to; d += by * every) l.push(d); return l; };
  /** The first leg goes past the runway. Leave it out when that is already behind. */
  const past = (x: number, side: number, first: Action[], then: Step[]) => f.along > x - 2 ? [{ do: [...first, ...then[0].do] }, ...then.slice(1)] : [{ do: [{ vectorTo: [x, side] as Fix }, ...first] }, { when: { near: [x, side], within: 2.5 }, do: then[0].do }, ...then.slice(1)];
  const first: Action[] = [{ altitude: level }, { speed: fast }], low: Action[] = [{ altitude: 3000 }, { speed: Math.min(210, fast) }];
  const down: Step[] = high ? [{ when: { lateralAbove: -34 }, do: [{ altitude: 7000 }] }] : [], start: Action[] = high ? [{ altitude: 13000 }, { speed: fast }] : first;
  // A visual runway, from the side away from the other runways (north of 24, but north of 06 is on the left), in steps of s.
  if (visual && north) {
    // Beside the runway, clear it once it is in sight or a little later; or go further out and come back in.
    for (const side of [6, 7.5]) for (const x of some(-2, 6, 1)) if (f.along < x) out.push([...past(-6, s * side, first, [{ do: [{ vectorTo: [24, s * side] }, ...low] }]), { when: { alongAbove: x }, do: [{ visual: true }] }]);
    for (const side of [10, 14]) for (const d of some(10, 28, 2)) if (f.along < d) out.push([...past(-3, s * 9, first, [{ do: [{ vectorTo: [d, s * side] }, { altitude: 4000 }, { speed: Math.min(210, fast) }] }]), { when: { near: [d, s * side], within: 2 }, do: [{ vectorTo: [8, s * 4] }, { altitude: 3000 }] }, { when: { near: [8, s * 4], within: 1 }, do: [{ visual: true }] }]);
    if (f.along > 4) for (const x of [6, 8]) out.push([{ do: [{ vectorTo: [x, s * 3] }, ...low] }, { when: { near: [x, s * 3], within: 1 }, do: [{ visual: true }] }]);
  } else if (visual) {
    for (const side of [4, 8, 12]) for (const d of some(10, 34, 1.5)) out.push([{ do: [{ vectorTo: [d, -s * side] }, ...start] }, ...down, { when: { near: [d, -s * side], within: 9 }, do: low }, { when: { near: [d, -s * side], within: 1.5 }, do: [{ vectorTo: [8, -s * 0.5] }] }, { when: { near: [0, 0], within: 9.3 }, do: [{ visual: true }] }]);
  } else for (const wide of [0, 4, 8, 12]) for (const d of some(wide && f.along < 25 ? 14 : 18, far, wide ? 2 : 1)) {
    if (north) { if (f.along < d) out.push([...past(-3, 9, [{ altitude: Math.max(8000, level) }, { speed: fast }], [{ do: [{ vectorTo: [d, 9 + wide] }, { altitude: 5000 }, { speed: Math.min(220, fast) }] }]), { when: { alongAbove: d - 2 }, do: [{ base: true }, ...low] }, { when: { lateralBelow: 5 }, do: [{ intercept: 30 }] }]); }
    else out.push([{ do: [{ vectorTo: [d, -4.5 - wide] }, ...start] }, ...down, { when: { near: [d, -4.5 - wide], within: 11 }, do: low }, ...(wide ? [{ when: { near: [d, -4.5 - wide], within: 1.5 }, do: [{ base: true as const }] }, { when: { lateralAbove: -5 }, do: [{ intercept: 30 }] }] : [{ when: { near: [d, -4.5], within: 1.5 }, do: [{ intercept: 30 }] }])]);
  }
  return out;
}
/** The same where traffic comes from every side: straight in from far out, or first along the runway on the side it comes from, or on the other one, high enough to pass over whoever flies low there. */
function anySide(a: Aircraft, runway: string, w: World, { fast, level, every }: Shape): Step[][] {
  const out: Step[][] = [], f = approachFrame(w.airport.ends[runway], a.pos), near = f.lateral >= 0 ? 1 : -1, far = w.realistic ? 23 : 32, first: Action[] = [{ altitude: level }, { speed: fast }];
  // Of two finals side by side, the one with the nearer threshold, or the southern one, is flown at 2,000 ft until the glide path, and the other one at 3,000.
  const upper = w.airport.arrivals!.close!.some(c => c[1] === runway) || w.airport.arrivals!.independent.some(p => p[0] === runway), low: Action[] = [{ altitude: upper ? 3000 : 2000 }, { speed: Math.min(210, fast) }];
  const some = (from: number, to: number, by: number) => { const l: number[] = []; for (let d = from; d <= to; d += by * every) l.push(d); return l; };
  for (const s of every > 1 ? [near, -near] : [near]) for (const wide of [0, 4, 8, 12]) for (const d of some((upper ? 17 : 14) - (wide ? 2 : 0), far, wide ? 3 : 1.5)) { // the other side only when the near one is full
    const over = s !== near || f.along < 0 && Math.abs(f.lateral) < 8 + wide; // it has to get to that side first, beyond the far end of the runway
    if (f.along > d - 1 && s === near && Math.abs(f.lateral) < 12) { if (!wide && f.along > d + 2) out.push([{ do: [{ vectorTo: [d, s * Math.min(4.5, Math.max(1.5, Math.abs(f.lateral)))] }, ...first] }, { when: { near: [d, s * 3], within: 13 }, do: low }, { when: { near: [d, s * Math.min(4.5, Math.max(1.5, Math.abs(f.lateral)))], within: 1.5 }, do: [{ intercept: 30 }] }]); continue; }
    if (f.along > d && (s !== near || wide || Math.abs(f.lateral) < 12)) continue; // from far to one side it can fly straight to where it turns on
    const side = s * (over ? 8 : 4.5) + s * wide, turnIn: Step[] = over || wide ? [{ when: { alongAbove: d - 2 }, do: [{ base: true }, ...low] }, { when: s > 0 ? { lateralBelow: 5 } : { lateralAbove: -5 }, do: [{ intercept: 30 }] }] : [{ when: { near: [d, side], within: 11 }, do: low }, { when: { near: [d, side], within: 1.5 }, do: [{ intercept: 30 }] }];
    const outbound: Action[] = [{ vectorTo: [d, side] }, { altitude: over ? 5000 : level }, { speed: Math.min(over ? 220 : fast, fast) }];
    if (over && f.along < -5) out.push([{ do: [{ vectorTo: [-4, s * 8] as Fix }, { altitude: Math.max(level, 7000) }, { speed: fast }] }, { when: { near: [-4, s * 8], within: 2.5 }, do: outbound }, ...turnIn]); else if (!over || s === near) out.push([{ do: outbound }, ...turnIn]);
  } return out;
}
/** Past one side of a storm first: to a point beside where it will be by then. */
function past(a: Aircraft, t: number, runway: string, w: World, s: Shape): Step[][] {
  const out: Step[][] = [], all = shapes(a, runway, w, s), end = w.airport.ends[runway];
  for (const c of w.storms) {
    const then = t + distance(a.pos, centre(c, t)) / 4.4 * 60, m = centre(c, then), size = c.radiusNm * strength(c, then); if (!size || distance(a.pos, m) > 45) continue;
    for (const side of [90, -90]) for (const wide of [2.5, 5]) { const p = approachFrame(end, move(m, bearing(a.pos, m) + side, size * 1.18 + wide)), at: Fix = [p.along, p.lateral]; for (const steps of all) out.push([{ do: [{ vectorTo: at }, { altitude: Math.max(s.level, 8000) }, { speed: s.fast }] }, { when: { near: at, within: 1.5 }, do: steps[0].do }, ...steps.slice(1)]); }
  } return out;
}
/** Plans to try, easiest first. Later rounds lose more time. */
function arrivalScripts(f: Flight, t: number, round: number, w: World): Script[] {
  const a = f.a, out: Script[] = [], wind = windOf(w.data, t), add = (runway: string, steps: Step[], detour: { heading: number; until: number } | null = null) => out.push(new ArrivalScript(runway, new ScriptedController(steps, w.airport, runway, wind), detour));
  // Around a runway change, the runways at either end are worth a try: fly() keeps only the plans that are cleared while their runway is in use.
  const each = (runway: string, s: Shape) => { for (const steps of shapes(a, runway, w, s)) add(runway, steps); }, others = allRunways(w.data).filter(r => r !== f.runway && closesAt(w.data, r) > t && !tooBigFor(w.airport, r, a.perf.wake));
  if (round === 0) for (const fast of [250, 210]) each(f.runway, { fast, level: 6000, every: 1 });
  if (round === 1) { for (const [fast, level] of [[180, 6000], [250, 8000], [210, 8000], [180, 8000], [250, 4000], [210, 4000], [180, 4000]]) each(f.runway, { fast, level, every: 2 }); for (const r of others) for (const fast of [250, 210, 180]) each(r, { fast, level: 6000, every: 2 }); for (const fast of [250, 210]) for (const steps of past(a, t, f.runway, w, { fast, level: 6000, every: 4 })) add(f.runway, steps); }
  if (round === 2) for (const off of [-30, 30, -60, 60, -100, 100, -170, 170]) for (const seconds of [60, 120, 200]) for (const fast of [210, 180]) for (const steps of shapes(a, f.runway, w, { fast, level: 6000, every: 5 })) add(f.runway, steps, { heading: norm360(Math.round((a.heading + off) / 5) * 5 + 1), until: t + seconds });
  return out;
}

// Departures: straight ahead, then towards the exit or to one side of it first, level under the arrivals for as long as needed.
const LEVELS: Fix[][] = [[[0, 13000]], [[0, 10000]], [[0, 5000], [12, 13000]], [[0, 5000], [18, 13000]], [[0, 4000], [12, 10000]], [[0, 7000], [18, 13000]], [[0, 4000], [22, 13000]], [[0, 5000], [28, 13000]], [[0, 3000], [15, 13000]], [[0, 8000], [30, 14000]], [[0, 5000], [35, 13000]], [[0, 3000], [25, 12000]]];
class DepartureScript implements Script {
  private heading = ''; private level = 0;
  constructor(private exit: Airport['beacons'][string], private turnNm: number, private off: number, private levels: Fix[], private speed: number) {}
  next(a: Aircraft): Instruction[] {
    const nm = Math.hypot(a.pos.x, a.pos.y), out: Instruction[] = [], want = nm < this.turnNm ? '' : this.off && nm < 22 ? 'beside' : 'exit';
    if (want && want !== this.heading) { this.heading = want; out.push(want === 'exit' ? { direct: this.exit.id } : { heading: norm360(bearing(a.pos, this.exit) + this.off) }); }
    const level = Math.max(this.level, this.levels.filter(l => nm >= l[0]).at(-1)![1]); if (level !== this.level) { this.level = level; if (level !== a.cleared.altitude) out.push({ altitude: level }); }
    if (this.speed && this.speed !== a.cleared.speed) out.push({ speed: this.speed });
    return out;
  }
  copy() { return Object.assign(Object.create(DepartureScript.prototype), this); }
}
function departureScripts(f: Flight, round: number, w: World): Script[] {
  const out: Script[] = [], exit = w.airport.beacons[f.exit!]; if (round > 1) return out;
  for (const levels of LEVELS) for (const turnNm of [3, 6, 10]) for (const off of round ? [-75, 75, -50, 50, -25, 25, 0] : [0, -25, 25, -50, 50]) if (!round || Math.abs(off) !== 50) out.push(new DepartureScript(exit, turnNm, off, levels, round ? 210 : 0));
  return out;
}

/** Fly a script on a copy. Null when it does not end in a landing, or in a departure ready for Control. */
function fly(f: Flight, script: Script, at: number, w: World): Path | null {
  const { airport } = w, a = copyAircraft(f.a), s = script.copy(), due = f.queue.map(q => ({ ...q })), path: Path = { t0: Math.ceil(at / EVERY) * EVERY, at: [], nearEntry: false }, h = airport.arrivals!.departures.handoff;
  for (let t = at, left = Infinity; t < at + 2700; t += TICK) {
    if (Number.isInteger(t) && !due.length && !onGround(a) && a.phase !== 'flare') { const instructions = s.next(a, t); if (instructions.length) due.push({ at: t + REPLY, instructions }); }
    while (due[0]?.at <= t) for (const i of due.shift()!.instructions) {
      if ('heading' in i) { if (airport.arrivals!.close && Math.abs(turn(a.heading, i.heading)) > 165) return null; // half a circle: the crew could turn either way
        a.cleared.heading = i.heading; a.cleared.direct = null; if (a.cleared.visual) a.cleared.approach = a.cleared.visual = null; }
      if ('altitude' in i) { if (i.altitude < a.altitude && airport.terrain.some(v => i.altitude < v.minimumFt && [0, 30, 60, 90].some(q => distance(move(a.pos, a.track, a.groundSpeed / 3600 * q), v) < v.radiusNm + 0.5))) return null; a.cleared.altitude = i.altitude; }
      if ('speed' in i) a.cleared.speed = i.speed;
      if ('direct' in i) { const b = airport.beacons[i.direct]; a.cleared.direct = { name: b.name, x: b.x, y: b.y }; }
      if ('approach' in i) { if (!runwaysAt(w.data, t - 3).includes(i.approach) || !runwaysAt(w.data, t + 3).includes(i.approach)) return null; if (airport.arrivals!.approaches[i.approach].kind !== 'visual') a.cleared.approach = i.approach; else if (clearVisual({ ...copyAircraft(a), altitude: a.altitude + 300 }, airport, i.approach, w.data.visibilityNm) || clearVisual(a, airport, i.approach, w.data.visibilityNm)) return null; } // 300 ft spare, so that the crew will not refuse
    }
    const ev = stepAircraft(a, airport, windOf(w.data, t), TICK, w.realistic);
    if (t % EVERY === 0) {
      path.at.push({ ...a, cleared: { ...a.cleared } });
      if (airport.terrain.some(v => distance(a.pos, v) < v.radiusNm + 0.3 && a.altitude < v.minimumFt - 50)) return null;
      // Round every storm with room to spare, and never heading for one from close by: the crew would turn away.
      if (w.storms.length && !onGround(a) && (stormAt(w.storms, t, a.pos, t > at + 40 ? 1 : 0) || stormAt(w.storms, t + 30, move(a.pos, a.track, a.groundSpeed / 120), 0.3))) return null;
      if (t > at + 150 && w.entries.some(e => Math.abs(e.altitudeFt - a.altitude) < 950 && distance(e, a.pos) < 7)) path.nearEntry = true; // the next arrival could appear right here
      if (f.exit && left === Infinity && Math.hypot(a.pos.x, a.pos.y) > h.nm + 0.5 && a.altitude >= h.altitudeFt && Math.abs(turn(a.track, bearing(a.pos, wayOut(airport, f.exit)))) < 28) left = t + HANDOFF_S;
    }
    if (ev.includes('go-around') || ev.includes('missed-localizer')) return null;
    if (airport.arrivals!.close && ev.includes('localizer')) { const end = airport.ends[a.cleared.approach!]; if (a.altitude > glideAltitude(airport, end, approachFrame(end, a.pos).along) - 300) return null; } // it would meet the glide path only just in time
    if (ev.includes('touchdown')) { if (t > closesAt(w.data, a.cleared.approach!) - 5) return null; path.landed = { runway: a.cleared.approach!, t }; return path; }
    if (t >= left) return path;
  }
  return null;
}
/** The first time two paths come too close, or Infinity. finalNm: the gap wanted between landings on each runway, to let departures go. */
function meet(p: Path, q: Path, airport: Airport, finalNm: (runway: string) => number): number {
  const l = p.landed, m = q.landed; if (l && m && l.runway !== m.runway && sameStrip(airport, l.runway, m.runway) && Math.abs(l.t - m.t) < CLASH_S) return Math.min(l.t, m.t);
  const from = Math.max(p.t0, q.t0), to = Math.min(p.t0 + p.at.length * EVERY, q.t0 + q.at.length * EVERY);
  for (let t = from; t < to; t += EVERY) {
    const a = p.at[(t - p.t0) / EVERY], b = q.at[(t - q.t0) / EVERY]; if (Math.abs(a.pos.x - b.pos.x) > 9 || Math.abs(a.pos.y - b.pos.y) > 9) continue;
    const c = check(a, b, airport); if (!c) continue; const inLine = established(a) && established(b) && oneFinal(airport, a.cleared.approach!, b.cleared.approach!);
    if (inLine ? c.gap < Math.max(c.need + MARGIN, finalNm(a.cleared.approach!)) : c.gap < c.need + MARGIN && c.vertical < (Math.abs(a.vs) > 500 || Math.abs(b.vs) > 500 ? MOVING_FT : 950)) return t;
  }
  return Infinity;
}

export function playShift(airport: Airport, data: ShiftData, fleet: Fleet, traffic: Arrival[], seed: number, realistic: boolean, departures: Departure[] = []) {
  const s = new Shift(airport, data, fleet, traffic, seed, realistic, departures), plans = new Map<string, Plan>(), stuck: string[] = [], count = { moved: 0, again: 0 };
  const w: World = { airport, data, realistic, storms: s.storms, entries: airport.arrivals!.entries.filter(e => data.entries[e.id]).map(e => ({ ...move({ x: 0, y: 0 }, bearing({ x: 0, y: 0 }, airport.beacons[e.beacon]), e.rangeNm), altitudeFt: e.altitudeFt })) };
  // Gaps to leave between landings, widest first: on a runway with take-offs between its landings, room for one; on one linked to a take-off runway, room for those.
  const d = data.departures, outs = new Set(takeOffRunways(data)), links = new Map([...outs].flatMap(r => { const l = airport.arrivals!.departures.linked[r]; return l ? [[l.runway, l.nm] as [string, number]] : []; })), fog = data.fog ? data.fog.finalNm + 0.3 : 0;
  // Landings that face the take-offs need gaps in which one can get away.
  const headOn = airport.arrivals!.departures.headOnNm, facing = (r: string) => headOn !== undefined && [...outs].some(o => Math.abs(turn(airport.ends[o].course, airport.ends[r].course)) > 90) && !data.change;
  const wide = (k: number) => (r: string) => Math.max(fog, facing(r) ? [headOn! + 5, headOn! + 3, 0][k] : 0, outs.has(r) ? [8, 7, 0][k] : links.has(r) && k < 2 ? links.get(r)! + [1.5, 0.3][k] : 0), gaps = d ? [0, 1, 2].map(wide) : [() => fog];
  const free = (f: Flight) => !onGround(f.a) && f.a.phase === 'vectors' && !f.a.cleared.approach && !f.queue.some(q => q.instructions.some(i => 'approach' in i || 'control' in i));
  const take = (f: Flight, o: Option, solved: boolean) => plans.set(f.a.callsign, { ...o, solved, tried: s.time });

  function solve(f: Flight) {
    const known = new Map<string, Option[]>(), id = f.a.callsign;
    /** Every plan of one round that works on its own, quickest first. */
    const options = (g: Flight, round: number) => { const k = `${g.a.callsign} ${round}`; if (!known.has(k)) known.set(k, (g.exit ? departureScripts(g, round, w) : arrivalScripts(g, s.time, round, w)).flatMap(script => { const path = fly(g, script, s.time, w); return path && !path.nearEntry ? [{ script, path }] : []; }).sort((p, q) => p.path.at.length - q.path.at.length)); return known.get(k)!; };
    const rest = [...plans].filter(([k]) => k !== id && s.find(k) && !onGround(s.find(k)!.a));
    let last: { o: Option; t: number } | null = null;
    for (const gap of gaps) {
      const blocked: { o: Option; by: string }[] = [];
      for (const round of [0, 1, 2]) for (const o of options(f, round)) {
        const by: string[] = []; let first = Infinity; for (const [k, p] of rest) { const t = meet(o.path, p.path, airport, gap); if (t < Infinity) { by.push(k); first = Math.min(first, t); if (by.length > 1) break; } }
        if (!by.length) { take(f, o, true); return; }
        if (by.length === 1) blocked.push({ o, by: by[0] }); if (!last || first > last.t) last = { o, t: first };
      }
      // Nothing is free: let the one aircraft in the way move over.
      for (const { o, by } of blocked.slice(0, 250)) {
        const g = s.find(by)!; if (!free(g)) continue;
        for (const round of [0, 1]) for (const q of options(g, round)) if (meet(o.path, q.path, airport, gap) === Infinity && rest.every(([k, p]) => k === by || meet(q.path, p.path, airport, gap) === Infinity)) { take(f, o, true); take(g, q, true); count.moved++; return; }
      }
    }
    if (!stuck.includes(id)) stuck.push(id);
    if (last) take(f, last.o, false); else if (plans.has(id)) plans.get(id)!.tried = s.time; // the plan that goes well for longest; try again soon
  }
  /** Compare a plan with the real aircraft, and make it again if it no longer holds. */
  function review(f: Flight) {
    const p = plans.get(f.a.callsign)!, was = p.path.at[(s.time - p.path.t0) / EVERY];
    if (!p.solved && free(f) && s.time - p.tried >= 10) { solve(f); return; }
    if (was && distance(was.pos, f.a.pos) < 0.25 && Math.abs(was.altitude - f.a.altitude) < 250) return;
    const path = fly(f, p.script, s.time, w); count.again++;
    if (path) p.path = path;
    if (free(f) && (!path || [...plans].some(([k, q]) => { const g = s.find(k); return k !== f.a.callsign && g && !onGround(g.a) && meet(path, q.path, airport, () => 0) < Infinity; }))) solve(f);
  }

  while (!s.over && s.time < 3 * 3600) {
    if (Number.isInteger(s.time)) for (const f of [...s.flights]) {
      const a = f.a, id = a.callsign; if (onGround(a) || f.gone) continue;
      if (!plans.has(id)) solve(f); else if (s.time % 4 === 0) review(f);
      const p = plans.get(id); if (f.queue.length || f.tower || a.phase === 'flare' || !p) continue;
      const list = p.script.next(a, s.time); if (list.length) s.command(id, list);
      else if (f.exit) { if (f.asked && !s.notReady(f)) s.command(id, [{ control: true }]); }
      else if (established(a) && s.frame(f).along < TOWER_NM) s.command(id, [{ tower: true }]);
    }
    s.step();
  }
  return { s, stuck, extra: count };
}
