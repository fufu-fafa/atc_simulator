// Radar without a player: brings everyone onto final and climbs the departures out, the way a careful controller would.
// Every aircraft has a plan: a script of instructions, and the path it should give, flown ahead on a copy. A new aircraft takes the quickest plan that stays clear of all the others.
// If none is free it loses time (slower, other heights, a detour, the other runway), or another aircraft moves over. Plans are compared with what the aircraft really do, and made again when they no longer hold.
import { approachFrame, glideAltitude, oneFinal, sameStrip, wayOut, type Airport, type RunwayEnd } from './airport';
import { clearVisual, copyAircraft, stepAircraft, type Aircraft } from './aircraft';
import type { Instruction } from './commands';
import { ScriptedController, type Action, type Step } from './controller';
import { bearing, distance, move, norm360, turn } from './geo';
import { check, established, onGround } from './rules';
import type { Flight, Shift } from './shift';
import { centre, stormAt, strength } from './storm';
import { allRunways, closesAt, runwaysAt, takeOffRunways, tooBigFor, windOf } from './traffic';

/** MARGIN: extra miles kept between planned paths. TOWER_NM: when to hand over to Tower. REPLY: seconds a crew usually takes to act. EVERY: seconds between two places of a path. MOVING_FT: height wanted between two aircraft while one of them climbs or descends, since a crew may act a few seconds earlier or later. */
const MARGIN = 0.7, TOWER_NM = 8, REPLY = 4, EVERY = 2, MOVING_FT = 1150;
/** HANDOFF_S: a departure's path goes on this long after it could be handed to Control, which refuses it while a conflict warning involves it. CLASH_S: between two landings at the two ends of one runway. LONGEST_S: no plan is flown further ahead. AGAIN_S, REVIEW_S: how often a plan that did not work out is tried again, and how often one that did is looked at. ROOM_S: for how long nobody is cleared for a runway that someone on the ground needs clear. */
const HANDOFF_S = 75, CLASH_S = 80, LONGEST_S = 2700, AGAIN_S = 10, REVIEW_S = 4, ROOM_S = 60;
type Fix = [number, number];
/** What an aircraft will be told, and when. Copies can be flown ahead. */
interface Script { next(a: Aircraft, t: number): Instruction[]; copy(): Script }
/** Where the aircraft will be, every two seconds from t0, and where and when it lands. */
interface Path { t0: number; at: Aircraft[]; nearEntry: boolean; landed: { runway: string; t: number } | null }
interface Option { script: Script; path: Path }
interface Plan extends Option { solved: boolean; tried: number; seen: number }
interface Shape { fast: number; level: number; every: number }

/** Nothing more to say: it is on final, or cleared for it. */
const SILENT: Script = { next: () => [], copy: () => SILENT };
/** Arrivals: a list of steps, with an optional detour on one heading first. */
class ArrivalScript implements Script {
  private turned = false;
  constructor(private steps: ScriptedController, private detour: { heading: number; until: number } | null) {}
  next(a: Aircraft, t: number): Instruction[] {
    if (this.detour && t < this.detour.until) { if (this.turned) return []; this.turned = true; const first: Instruction[] = [{ heading: this.detour.heading }]; if (a.cleared.speed > 220) first.push({ speed: 220 }); return first; }
    const out: Instruction[] = []; for (const i of this.steps.tick(a, t)) { if ('altitude' in i && i.altitude >= a.cleared.altitude) continue; out.push('speed' in i ? { speed: Math.max(a.perf.minKt, Math.min(i.speed, a.perf.maxBelow10000Kt)) } : i); } return out;
  }
  copy(): Script { const c = new ArrivalScript(this.steps.copy(), this.detour); c.turned = this.turned; return c; }
}
/** Departures: straight ahead, then towards the exit or to one side of it first, level under the arrivals for as long as needed. */
const LEVELS: Fix[][] = [[[0, 13000]], [[0, 10000]], [[0, 5000], [12, 13000]], [[0, 5000], [18, 13000]], [[0, 4000], [12, 10000]], [[0, 7000], [18, 13000]], [[0, 4000], [22, 13000]], [[0, 5000], [28, 13000]], [[0, 3000], [15, 13000]], [[0, 8000], [30, 14000]], [[0, 5000], [35, 13000]], [[0, 3000], [25, 12000]]];
class DepartureScript implements Script {
  private heading = ''; private level = 0;
  constructor(private exit: { id: string; x: number; y: number }, private turnNm: number, private off: number, private levels: Fix[], private speed: number) {}
  next(a: Aircraft): Instruction[] {
    const nm = Math.hypot(a.pos.x, a.pos.y), out: Instruction[] = [], want = nm < this.turnNm ? '' : this.off && nm < 22 ? 'beside' : 'exit';
    if (want && want !== this.heading) { this.heading = want; out.push(want === 'exit' ? { direct: this.exit.id } : { heading: norm360(bearing(a.pos, this.exit) + this.off) }); }
    let level = this.level; for (const l of this.levels) if (nm >= l[0]) level = Math.max(level, l[1]); if (level !== this.level) { this.level = level; if (level !== a.cleared.altitude) out.push({ altitude: level }); }
    if (this.speed && this.speed !== a.cleared.speed) out.push({ speed: this.speed });
    return out;
  }
  copy(): Script { const c = new DepartureScript(this.exit, this.turnNm, this.off, this.levels, this.speed); c.heading = this.heading; c.level = this.level; return c; }
}

export class AutoRadar {
  private plans = new Map<string, Plan>(); private readonly entries: { x: number; y: number; altitudeFt: number }[]; private readonly gaps: ((runway: string) => number)[];
  /** Aircraft no free way was found for, at one time or another. */ readonly stuck: string[] = [];
  /** say: sends a message, as a player would. pause: called now and then while it thinks, for whoever wants to spread that out. */
  constructor(readonly s: Shift, private say: (callsign: string, list: Instruction[]) => string | null, private pause: () => void = () => {}) {
    const { airport, data } = s, arrivals = airport.arrivals!, home = { x: 0, y: 0 };
    this.entries = arrivals.entries.filter(e => data.entries[e.id]).map(e => ({ ...move(home, bearing(home, airport.beacons[e.beacon]), e.rangeNm), altitudeFt: e.altitudeFt }));
    // Gaps to leave between landings, widest first: on a runway with take-offs between its landings, room for one; on one linked to a take-off runway, room for those.
    const outs = new Set(takeOffRunways(data)), links = new Map<string, number>(), fog = data.fog ? data.fog.finalNm + 0.3 : 0;
    for (const r of outs) { const l = arrivals.departures.linked[r]; if (l) links.set(l.runway, l.nm); }
    // Where the landings face the take-offs, one can only get away in a long gap.
    const headOn = arrivals.departures.headOnNm ?? 0, facing = new Set(headOn && !data.change ? data.runways.filter(r => [...outs].some(o => Math.abs(turn(airport.ends[o].course, airport.ends[r].course)) > 90)) : []);
    const wide = (k: number) => (r: string) => Math.max(fog, facing.has(r) ? [headOn + 5, headOn + 3, 0][k] : 0, outs.has(r) ? [8, 7, 0][k] : links.has(r) && k < 2 ? links.get(r)! + [1.5, 0.3][k] : 0); this.gaps = outs.size ? [0, 1, 2].map(wide) : [() => fog];
  }
  private get now() { return Math.round(this.s.time); }
  /** May it still be sent somewhere else? */
  private free(f: Flight) { return !onGround(f.a) && f.a.phase === 'vectors' && !f.a.cleared.approach && !f.queue.some(q => q.instructions.some(i => 'approach' in i || 'control' in i)); }
  private take(f: Flight, o: Option, solved: boolean) { this.plans.set(f.a.callsign, { ...o, solved, tried: this.now, seen: this.now }); }

  /** Says what is due now. Call it once a second. */
  act() {
    const { s } = this, t = this.now;
    for (const f of [...s.flights]) {
      const a = f.a, id = a.callsign, p = this.plans.get(id); if (!p || onGround(a) || f.gone || f.queue.length || f.tower || a.phase === 'flare') continue;
      const list = p.script.next(a, t); if (list.some(i => 'approach' in i && s.keepClear(i.approach))) { p.solved = false; p.tried = -Infinity; continue; } // someone has to get away first: another way, which takes longer
      if (list.length) this.say(id, list);
      else if (f.exit) { if (f.asked && !s.notReady(f)) this.say(id, [{ control: true }]); }
      else if (established(a) && s.frame(f).along < TOWER_NM) this.say(id, [{ tower: true }]);
    }
  }
  /** Makes a plan for everyone who needs one. This takes a while, and may be spread out: the shift can go on meanwhile. */
  think() {
    for (const id of [...this.plans.keys()]) if (!this.s.find(id)) this.plans.delete(id);
    for (const f of [...this.s.flights]) { if (onGround(f.a) || f.gone || f.a.phase === 'flare') continue; if (!this.plans.has(f.a.callsign)) this.adopt(f); else if (this.now - this.plans.get(f.a.callsign)!.seen >= REVIEW_S) this.review(f); }
  }
  /** Someone new, or left by a player. Whoever is on final already, or cleared for it, may simply go on. */
  private adopt(f: Flight) { if (!this.free(f)) { const path = this.fly(f, SILENT); if (path) { this.take(f, { script: SILENT, path }, true); return; } if (established(f.a)) return; } this.solve(f); }

  private solve(f: Flight) {
    const known = new Map<string, Option[]>(), id = f.a.callsign, { s } = this, { airport } = s;
    /** Every plan of one round that works on its own, quickest first. */
    const options = (g: Flight, round: number): Option[] => {
      const key = `${g.a.callsign} ${round}`; let list = known.get(key); if (list) return list; list = [];
      for (const script of g.exit ? this.departures(g, round) : this.arrivals(g, round)) { const path = this.fly(g, script); if (path && !path.nearEntry) list.push({ script, path }); }
      list.sort((p, q) => p.path.at.length - q.path.at.length); known.set(key, list); return list;
    };
    const rest = [...this.plans].filter(([k]) => { const g = s.find(k); return k !== id && g && !onGround(g.a); }); let best: Option | null = null, longest = -1;
    for (const gap of this.gaps) {
      const blocked: { o: Option; by: string }[] = [];
      for (const round of [0, 1, 2]) for (const o of options(f, round)) {
        this.pause(); let by = '', n = 0, first = Infinity; for (const [k, p] of rest) { const t = this.meet(o.path, p.path, gap); if (t < Infinity) { by = k; first = Math.min(first, t); n++; if (n > 1) break; } }
        if (!n) { this.take(f, o, true); return; } if (n === 1) blocked.push({ o, by }); if (first > longest) { longest = first; best = o; }
      }
      // Nothing is free: let the one aircraft in the way move over.
      for (const { o, by } of blocked.slice(0, 250)) {
        const g = s.find(by); if (!g || !this.free(g)) continue; this.pause();
        for (const round of [0, 1]) for (const q of options(g, round)) { this.pause(); if (this.meet(o.path, q.path, gap) === Infinity && rest.every(([k, p]) => k === by || this.meet(q.path, p.path, gap) === Infinity)) { this.take(f, o, true); this.take(g, q, true); return; } }
      }
    }
    if (!this.stuck.includes(id)) this.stuck.push(id);
    if (best) this.take(f, best, false); else { const p = this.plans.get(id); if (p) p.tried = p.seen = this.now; } // the plan that goes well for longest; try again soon
  }
  /** Compares a plan with the real aircraft, and makes it again if it no longer holds. */
  private review(f: Flight) {
    const id = f.a.callsign, p = this.plans.get(id)!, t = this.now, was = p.path.at[Math.round((t - p.path.t0) / EVERY)]; p.seen = t;
    if (!p.solved && this.free(f) && t - p.tried >= AGAIN_S) { this.solve(f); return; }
    if (was && distance(was.pos, f.a.pos) < 0.25 && Math.abs(was.altitude - f.a.altitude) < 250) return;
    const path = this.fly(f, p.script); if (path) p.path = path; if (!this.free(f)) return;
    if (!path) { this.solve(f); return; }
    for (const [k, q] of this.plans) { const g = this.s.find(k); if (k !== id && g && !onGround(g.a) && this.meet(path, q.path, () => 0) < Infinity) { this.solve(f); return; } }
  }

  /** Flies a script on a copy. Null when it does not end in a landing, or in a departure ready for Control. */
  private fly(f: Flight, from: Script): Path | null {
    this.pause(); const { airport, data, realistic, storms } = this.s, close = !!airport.arrivals!.close, at = this.now, a = copyAircraft(f.a), script = from.copy(), due = f.queue.map(q => ({ at: q.at, instructions: q.instructions })), path: Path = { t0: Math.ceil(at / EVERY) * EVERY, at: [], nearEntry: false, landed: null }, h = airport.arrivals!.departures.handoff; let left = Infinity;
    for (let t = at; t < at + LONGEST_S; t++) {
      if (t % 100 === 0) this.pause();
      if (!due.length && !onGround(a) && a.phase !== 'flare') { const instructions = script.next(a, t); if (instructions.length) due.push({ at: t + REPLY, instructions }); }
      while (due.length && due[0].at <= t) for (const i of due.shift()!.instructions) {
        if ('heading' in i) { if (close && Math.abs(turn(a.heading, i.heading)) > 165) return null; // half a circle: the crew could turn either way
          a.cleared.heading = i.heading; a.cleared.direct = null; if (a.cleared.visual) a.cleared.approach = a.cleared.visual = null; }
        if ('altitude' in i) { if (i.altitude < a.altitude && airport.terrain.some(v => i.altitude < v.minimumFt && [0, 30, 60, 90].some(q => distance(move(a.pos, a.track, a.groundSpeed / 3600 * q), v) < v.radiusNm + 0.5))) return null; a.cleared.altitude = i.altitude; }
        if ('speed' in i) a.cleared.speed = i.speed;
        if ('direct' in i) { const b = airport.beacons[i.direct]; a.cleared.direct = { name: b.name, x: b.x, y: b.y }; }
        if ('approach' in i) { if (t < at + ROOM_S && this.s.keepClear(i.approach)) return null; if (!runwaysAt(data, t - 3).includes(i.approach) || !runwaysAt(data, t + 3).includes(i.approach)) return null; if (airport.arrivals!.approaches[i.approach].kind !== 'visual') a.cleared.approach = i.approach; else if (clearVisual({ ...copyAircraft(a), altitude: a.altitude + 300 }, airport, i.approach, data.visibilityNm) || clearVisual(a, airport, i.approach, data.visibilityNm)) return null; } // 300 ft spare, so that the crew will not refuse
      }
      const events = stepAircraft(a, airport, windOf(data, t), 1, realistic);
      if (t % EVERY === 0) {
        path.at.push({ ...a, cleared: { ...a.cleared } });
        if (airport.terrain.some(v => distance(a.pos, v) < v.radiusNm + 0.3 && a.altitude < v.minimumFt - 50)) return null;
        // Round every storm with room to spare, and never heading for one from close by: the crew would turn away.
        if (storms.length && !onGround(a) && (stormAt(storms, t, a.pos, t > at + 40 ? 1 : 0) || stormAt(storms, t + 30, move(a.pos, a.track, a.groundSpeed / 120), 0.3))) return null;
        if (t > at + 150 && this.entries.some(e => Math.abs(e.altitudeFt - a.altitude) < 950 && distance(e, a.pos) < 7)) path.nearEntry = true; // the next arrival could appear right here
        if (f.exit && left === Infinity && Math.hypot(a.pos.x, a.pos.y) > h.nm + 0.5 && a.altitude >= h.altitudeFt && Math.abs(turn(a.track, bearing(a.pos, wayOut(airport, f.exit)))) < 28) left = t + HANDOFF_S;
      }
      if (events.includes('go-around') || events.includes('missed-localizer')) return null;
      if (close && events.includes('localizer')) { const end = airport.ends[a.cleared.approach!]; if (a.altitude > glideAltitude(airport, end, approachFrame(end, a.pos).along) - 300) return null; } // it would meet the glide path only just in time
      if (events.includes('touchdown')) { if (t > closesAt(data, a.cleared.approach!) - 5) return null; path.landed = { runway: a.cleared.approach!, t }; return path; }
      if (t >= left) return path;
    }
    return null;
  }
  /** The first time two paths come too close, or Infinity. finalNm: the gap wanted between landings on each runway, to let departures go. */
  private meet(p: Path, q: Path, finalNm: (runway: string) => number): number {
    const { airport } = this.s, l = p.landed, m = q.landed; if (l && m && l.runway !== m.runway && sameStrip(airport, l.runway, m.runway) && Math.abs(l.t - m.t) < CLASH_S) return Math.min(l.t, m.t);
    const from = Math.max(p.t0, q.t0), to = Math.min(p.t0 + p.at.length * EVERY, q.t0 + q.at.length * EVERY);
    for (let t = from; t < to; t += EVERY) {
      const a = p.at[(t - p.t0) / EVERY], b = q.at[(t - q.t0) / EVERY]; if (Math.abs(a.pos.x - b.pos.x) > 9 || Math.abs(a.pos.y - b.pos.y) > 9) continue;
      const c = check(a, b, airport); if (!c) continue; const inLine = established(a) && established(b) && oneFinal(airport, a.cleared.approach!, b.cleared.approach!);
      if (inLine ? c.gap < Math.max(c.need + MARGIN, finalNm(a.cleared.approach!)) : c.gap < c.need + MARGIN && c.vertical < (Math.abs(a.vs) > 500 || Math.abs(b.vs) > 500 ? MOVING_FT : 950)) return t;
    }
    return Infinity;
  }

  // Ways to go.
  /** Plans to try, easiest first. Later rounds lose more time. */
  private arrivals(f: Flight, round: number): Script[] {
    const { airport, data } = this.s, t = this.now, a = f.a, out: Script[] = [], wind = windOf(data, t), add = (runway: string, list: Step[][], detour: { heading: number; until: number } | null = null) => { for (const steps of list) out.push(new ArrivalScript(new ScriptedController(steps, airport, runway, wind), detour)); };
    // Around a runway change, the runways at either end are worth a try: fly() keeps only the plans that are cleared while their runway is in use.
    if (round === 0) for (const fast of [250, 210]) add(f.runway, this.shapes(a, f.runway, { fast, level: 6000, every: 1 }));
    if (round === 1) {
      for (const [fast, level] of [[180, 6000], [250, 8000], [210, 8000], [180, 8000], [250, 4000], [210, 4000], [180, 4000]]) add(f.runway, this.shapes(a, f.runway, { fast, level, every: 2 }));
      for (const r of allRunways(data)) if (r !== f.runway && closesAt(data, r) > t && !tooBigFor(airport, r, a.perf.wake)) for (const fast of [250, 210, 180]) add(r, this.shapes(a, r, { fast, level: 6000, every: 2 }));
      for (const fast of [250, 210]) add(f.runway, this.past(a, t, f.runway, { fast, level: 6000, every: 4 }));
    }
    if (round === 2) for (const off of [-30, 30, -60, 60, -100, 100, -170, 170]) for (const seconds of [60, 120, 200]) for (const fast of [210, 180]) add(f.runway, this.shapes(a, f.runway, { fast, level: 6000, every: 5 }), { heading: norm360(Math.round((a.heading + off) / 5) * 5 + 1), until: t + seconds });
    return out;
  }
  private departures(f: Flight, round: number): Script[] {
    const out: Script[] = [], exit = this.s.airport.beacons[f.exit!]; if (round > 1) return out;
    for (const levels of LEVELS) for (const turnNm of [3, 6, 10]) for (const off of round ? [-75, 75, -50, 50, -25, 25, 0] : [0, -25, 25, -50, 50]) if (!round || Math.abs(off) !== 50) out.push(new DepartureScript(exit, turnNm, off, levels, round ? 210 : 0));
    return out;
  }
  /** Ways to reach the final, from where the aircraft is now: in from the south, or past the runway and back on the north side. */
  private shapes(a: Aircraft, runway: string, { fast, level, every }: Shape): Step[][] {
    const { airport, realistic } = this.s; if (airport.arrivals!.close) return this.anySide(a, runway, { fast, level, every }); const end = airport.ends[runway], visual = airport.arrivals!.approaches[runway]?.kind === 'visual', s = visual ? outerSide(airport, runway) : 1;
    const out: Step[][] = [], f = approachFrame(end, a.pos), north = f.lateral * s > 0, high = a.altitude > 13500 && !north, far = realistic && !visual ? 23 : 34;
    /** The first leg goes past the runway. Leave it out when that is already behind. */
    const past = (x: number, side: number, first: Action[], then: Step[]): Step[] => f.along > x - 2 ? [{ do: [...first, ...then[0].do] }, ...then.slice(1)] : [{ do: [{ vectorTo: [x, side] as Fix }, ...first] }, { when: { near: [x, side], within: 2.5 }, do: then[0].do }, ...then.slice(1)];
    const first: Action[] = [{ altitude: level }, { speed: fast }], low: Action[] = [{ altitude: 3000 }, { speed: Math.min(210, fast) }];
    const down: Step[] = high ? [{ when: { lateralAbove: -34 }, do: [{ altitude: 7000 }] }] : [], start: Action[] = high ? [{ altitude: 13000 }, { speed: fast }] : first;
    // A visual runway, from the side away from the other runways (north of 24, but north of 06 is on the left), in steps of s.
    if (visual && north) {
      // Beside the runway, clear it once it is in sight or a little later; or go further out and come back in.
      for (const side of [6, 7.5]) for (const x of range(-2, 6, every)) if (f.along < x) out.push([...past(-6, s * side, first, [{ do: [{ vectorTo: [24, s * side] }, ...low] }]), { when: { alongAbove: x }, do: [{ visual: true }] }]);
      for (const side of [10, 14]) for (const d of range(10, 28, 2 * every)) if (f.along < d) out.push([...past(-3, s * 9, first, [{ do: [{ vectorTo: [d, s * side] }, { altitude: 4000 }, { speed: Math.min(210, fast) }] }]), { when: { near: [d, s * side], within: 2 }, do: [{ vectorTo: [8, s * 4] }, { altitude: 3000 }] }, { when: { near: [8, s * 4], within: 1 }, do: [{ visual: true }] }]);
      if (f.along > 4) for (const x of [6, 8]) out.push([{ do: [{ vectorTo: [x, s * 3] }, ...low] }, { when: { near: [x, s * 3], within: 1 }, do: [{ visual: true }] }]);
    } else if (visual) {
      for (const side of [4, 8, 12]) for (const d of range(10, 34, 1.5 * every)) out.push([{ do: [{ vectorTo: [d, -s * side] }, ...start] }, ...down, { when: { near: [d, -s * side], within: 9 }, do: low }, { when: { near: [d, -s * side], within: 1.5 }, do: [{ vectorTo: [8, -s * 0.5] }] }, { when: { near: [0, 0], within: 9.3 }, do: [{ visual: true }] }]);
    } else for (const wide of [0, 4, 8, 12]) for (const d of range(wide && f.along < 25 ? 14 : 18, far, (wide ? 2 : 1) * every)) {
      if (north) { if (f.along < d) out.push([...past(-3, 9, [{ altitude: Math.max(8000, level) }, { speed: fast }], [{ do: [{ vectorTo: [d, 9 + wide] }, { altitude: 5000 }, { speed: Math.min(220, fast) }] }]), { when: { alongAbove: d - 2 }, do: [{ base: true }, ...low] }, { when: { lateralBelow: 5 }, do: [{ intercept: 30 }] }]); continue; }
      const last: Step[] = wide ? [{ when: { near: [d, -4.5 - wide], within: 1.5 }, do: [{ base: true }] }, { when: { lateralAbove: -5 }, do: [{ intercept: 30 }] }] : [{ when: { near: [d, -4.5], within: 1.5 }, do: [{ intercept: 30 }] }];
      out.push([{ do: [{ vectorTo: [d, -4.5 - wide] }, ...start] }, ...down, { when: { near: [d, -4.5 - wide], within: 11 }, do: low }, ...last]);
    }
    return out;
  }
  /** The same where traffic comes from every side: straight in from far out, or first along the runway on the side it comes from, or on the other one, high enough to pass over whoever flies low there. */
  private anySide(a: Aircraft, runway: string, { fast, level, every }: Shape): Step[][] {
    const { airport, realistic } = this.s, out: Step[][] = [], end: RunwayEnd = airport.ends[runway], f = approachFrame(end, a.pos), near = f.lateral >= 0 ? 1 : -1, far = realistic ? 23 : 32, first: Action[] = [{ altitude: level }, { speed: fast }];
    // Of two finals side by side, the one with the nearer threshold, or the southern one, is flown at 2,000 ft until the glide path, and the other one at 3,000.
    const upper = airport.arrivals!.close!.some(c => c[1] === runway) || airport.arrivals!.independent.some(p => p[0] === runway), low: Action[] = [{ altitude: upper ? 3000 : 2000 }, { speed: Math.min(210, fast) }];
    for (const s of every > 1 ? [near, -near] : [near]) for (const wide of [0, 4, 8, 12]) for (const d of range((upper ? 17 : 14) - (wide ? 2 : 0), far, (wide ? 3 : 1.5) * every)) { // the other side only when the near one is full
      const over = s !== near || f.along < 0 && Math.abs(f.lateral) < 8 + wide, beside = s * Math.min(4.5, Math.max(1.5, Math.abs(f.lateral))); // it has to get to that side first, beyond the far end of the runway
      if (f.along > d - 1 && s === near && Math.abs(f.lateral) < 12) { if (!wide && f.along > d + 2) out.push([{ do: [{ vectorTo: [d, beside] }, ...first] }, { when: { near: [d, s * 3], within: 13 }, do: low }, { when: { near: [d, beside], within: 1.5 }, do: [{ intercept: 30 }] }]); continue; }
      if (f.along > d && (s !== near || wide || Math.abs(f.lateral) < 12)) continue; // from far to one side it can fly straight to where it turns on
      const side = s * (over ? 8 : 4.5) + s * wide, turnIn: Step[] = over || wide ? [{ when: { alongAbove: d - 2 }, do: [{ base: true }, ...low] }, { when: s > 0 ? { lateralBelow: 5 } : { lateralAbove: -5 }, do: [{ intercept: 30 }] }] : [{ when: { near: [d, side], within: 11 }, do: low }, { when: { near: [d, side], within: 1.5 }, do: [{ intercept: 30 }] }];
      const outbound: Action[] = [{ vectorTo: [d, side] }, { altitude: over ? 5000 : level }, { speed: Math.min(over ? 220 : fast, fast) }];
      if (over && f.along < -5) out.push([{ do: [{ vectorTo: [-4, s * 8] }, { altitude: Math.max(level, 7000) }, { speed: fast }] }, { when: { near: [-4, s * 8], within: 2.5 }, do: outbound }, ...turnIn]); else if (!over || s === near) out.push([{ do: outbound }, ...turnIn]);
    } return out;
  }
  /** Past one side of a storm first: to a point beside where it will be by then. */
  private past(a: Aircraft, t: number, runway: string, s: Shape): Step[][] {
    const out: Step[][] = [], { storms, airport } = this.s; if (!storms.length) return out; const all = this.shapes(a, runway, s), end = airport.ends[runway];
    for (const c of storms) {
      const then = t + distance(a.pos, centre(c, t)) / 4.4 * 60, m = centre(c, then), size = c.radiusNm * strength(c, then); if (!size || distance(a.pos, m) > 45) continue;
      for (const side of [90, -90]) for (const wide of [2.5, 5]) { const p = approachFrame(end, move(m, bearing(a.pos, m) + side, size * 1.18 + wide)), at: Fix = [p.along, p.lateral]; for (const steps of all) out.push([{ do: [{ vectorTo: at }, { altitude: Math.max(s.level, 8000) }, { speed: s.fast }] }, { when: { near: at, within: 1.5 }, do: steps[0].do }, ...steps.slice(1)]); }
    } return out;
  }
}
const range = (from: number, to: number, by: number) => { const l: number[] = []; for (let d = from; d <= to; d += by) l.push(d); return l; };
/** For a visual runway: 1 if the side away from the other runways is on the pilot's right, as for 24, and -1 if on the left, as for 06. */
function outerSide(airport: Airport, runway: string) {
  let sum = 0; for (const e of Object.values(airport.ends)) if (!sameStrip(airport, e.id, runway)) sum += approachFrame(airport.ends[runway], e.threshold).lateral; return sum < 0 ? 1 : -1;
}
