// One shift as Arrival and Departure: many aircraft, their crews, the separation rules and the score.
import { approachFrame, firstHeading, oneFinal, otherEnd, sameStrip, takeOffsApart, wayOut, type Airport } from './airport';
import { clearVisual, copyAircraft, goAround, stepAircraft, trueAirspeed, type Aircraft, type AircraftEvent, type GoAroundReason } from './aircraft';
import type { Instruction } from './commands';
import { bearing, distance, move, NM_M, norm360, turn } from './geo';
import { check, established, findAlerts, gapBehind, onGround, VERTICAL_FT, wakeGap, type Alert } from './rules';
import { makeStorms, stormAt, type Cell } from './storm';
import { FREE_MESSAGES, MAX_LOSSES, minutes, pickMoments, POINTS, Session, spokenRunway, TICK, type Moment } from './session';
import { allRunways, closesAt, minutesFrom, newTakeOffs, random, runwaysAt, tooBigFor, windOf, type Arrival, type Departure, type Fleet, type Plan, type ShiftData } from './traffic';

export interface Flight {
  a: Aircraft; plan: Plan; /** Shift time by which it should land, or leave for Control. */ due: number;
  /** Departures only: the beacon they leave towards. */
  exit?: string; /** Handed to Control: no longer the player's. */ gone?: boolean;
  /** Runway the player has in mind; an approach clearance changes it. */
  runway: string;
  tower: boolean; asked: boolean; /** The crew has reported the runway in sight. */ sighted: boolean; messages: number; touchdown: number | null;
  /** Set when the aircraft ahead crossed the threshold with this one next in line. */
  spacing?: { gap: number; need: number };
  queue: { at: number; instructions: Instruction[] }[];
  /** A storm on its way: the heading the crew asks for, and the seconds until it would be inside. */
  storm?: { cell: number; heading: number; seconds: number } | null; /** When it last asked about a storm, or turned away from one by itself. */ stormAt?: number; /** It turned away by itself, and waits for a heading. */ strayed?: boolean; /** Storms it has lost points for. */ fined?: Set<number>;
}
/** A time the minimum was broken, for the summary. */
export interface Loss { time: number; a: string; b: string; gap: number; need: number; vertical: number; cause: string | null }

/** Seconds before a storm: when the crew asks for a way round, when they turn away by themselves, and how close an instruction may bring them. LOOK_S: how long a way round has to stay clear. */
const ASK_S = 100, TURN_S = 25, REFUSE_S = 40, LOOK_S = 220, SPARE_S = 45;
/** ROLL_SECONDS: how long a take-off still on the ground, or lined up, is taken to need the runway. LINE_UP_SECONDS: how long a departure takes to get onto a runway that also takes landings. */
/** A pair counts as a close call when it comes within CLOSE_NM of its minimum without the height to be apart; it ends once they have been clear for CLOSE_END_S. */
const CLOSE_NM = 1, CLOSE_END_S = 15;
const RUNWAY_SECONDS = 67, ROLL_SECONDS = 40, LINE_UP_SECONDS = 60, EDGE_NM = 65, ft = (n: number) => `${n.toLocaleString('en-US')} feet`;
/** A take-off waits while a landing the other way, cleared for its approach, is this close to its runway: the two would meet head on. An airport may have its own distance. WARN_S: how long before a runway change the radio says it is coming. */
const AGAINST_NM = 15, WARN_S = 300;
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'], compass = (deg: number) => COMPASS[Math.round(deg / 45) % 8];
const both = (list: string[]) => list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0];

/** Seconds between a take-off and the next one from the same runway, unless the airport has its own table. */
const wakeSeconds = (f: Flight) => f.a.perf.wake === 'J' ? 180 : f.a.perf.wake === 'H' ? 120 : 90;
/** Seconds between take-offs from two different runways: far enough apart that no wake reaches the other, but the first should be about 3 NM ahead before the second climbs out beside it. Twice that when the second climbs faster, or it would catch up; and behind a heavy or an A380 as on one runway, since the radar wants the wake gap between any two in trail. */
const OTHER_RUNWAY_SECONDS = 60, OTHER_RUNWAY_FASTER_SECONDS = 120;

export class Shift extends Session<Instruction> {
  flights: Flight[] = []; alerts: Alert[] = []; losses: Loss[] = [];
  /** The storms of this shift, for its whole length. */ readonly storms: Cell[];
  /** The last take-off from each runway. */ private lastOff = new Map<string, { f: Flight; at: number }>(); private ready: Departure[];
  /** On runways that also take landings: who Tower has told to line up, and when. */ private lined = new Map<string, { d: Departure; at: number }>();
  private coming: Arrival[]; private rnd: () => number; private open = new Map<string, { loss: Loss; clear: number }>(); private said = new Map<string, string>();
  /** Go-arounds, flights that left, storms entered: moments that cost points, other than losses. */ private events: Moment[] = [];
  /** Close calls that are over, and those still going on, by pair. */ private closeCalls: Moment[] = []; private closing = new Map<string, { m: Moment; seen: number }>();

  constructor(readonly airport: Airport, readonly data: ShiftData, readonly fleet: Fleet, traffic: Arrival[], readonly seed: number, readonly realistic: boolean, departures: Departure[] = []) {
    super(); this.coming = [...traffic]; this.ready = [...departures]; this.rnd = random(seed * 104729 + 7); this.storms = makeStorms(data, airport, seed);
  }
  get waiting() { return this.coming.length; }
  /** The wind now: it may turn during the shift. */
  get wind() { return windOf(this.data, this.time); }
  /** Runways that take approach clearances now. */
  get runways() { return runwaysAt(this.data, this.time); }
  /** Every runway this shift lands on, before and after a change. */
  get allRunways() { return allRunways(this.data); }
  /** Runways that may have someone on final: those in use, and during the grace after a change the old ones too. */
  get shownRunways() { const c = this.data.change; return c && this.time >= c.at && this.time < c.at + c.graceS ? this.allRunways : this.runways; }
  /** Departures waiting at the runway, or already lined up on it, first in line first. */
  get queue() { return this.ready.filter(d => d.at <= this.time || this.lined.get(d.runway)?.d === d); }
  find(callsign: string | null) { return this.flights.find(f => f.a.callsign === callsign); }
  frame(f: Flight) { return approachFrame(this.airport.ends[f.a.cleared.approach ?? f.runway], f.a.pos); }
  magnetic(t: number) { return Math.round(norm360(t - this.airport.data.variationDeg)) || 360; }
  /** Messages each flight gets before more of them cost points. */
  get freeMessages() { return this.data.freeMessages ?? FREE_MESSAGES; }
  /** Points lost so far, one for every full 10 seconds (or the shift's own step) after the due time, or that landing now would lose. */
  latePoints(f: Flight) { return Math.max(0, Math.floor(((f.touchdown ?? this.time) - f.due) / (this.data.lateSeconds ?? 10))) * -POINTS.delayPer10s; }
  /** Aircraft in line for one runway, nearest first. */
  line(runway: string) { return this.flights.filter(f => established(f.a) && f.a.cleared.approach === runway).sort((p, q) => this.frame(p).along - this.frame(q).along); }
  /** The same, with those on the final beside it where the two count as one. */
  inLine(runway: string) { const end = this.airport.ends[runway], along = (f: Flight) => approachFrame(end, f.a.pos).along; return this.flights.filter(f => established(f.a) && oneFinal(this.airport, f.a.cleared.approach!, runway)).sort((p, q) => along(p) - along(q)); }
  /** The gap wanted between two in line: what separation asks for, or more in fog, where the runway takes longer to clear. */
  gapFor(ahead: Flight, behind: Flight) { return Math.max(gapBehind(ahead.a, behind.a, this.airport), ahead.a.cleared.approach === behind.a.cleared.approach ? this.data.fog?.finalNm ?? 0 : 0); }
  /** How long a landing keeps its runway, in seconds. */
  private get runwaySeconds() { return this.data.fog?.runwayS ?? RUNWAY_SECONDS; }

  /** Why this message cannot be sent now, or null when it can. */
  refuses(callsign: string, instructions: Instruction[]): string | null {
    const f = this.find(callsign); if (!f) return `${callsign} is not on the radar.`; if (this.over) return 'The shift is over.';
    if (f.a.phase === 'takeoff') return `${callsign} is still on the runway.`;
    if (f.a.phase === 'flare' || onGround(f.a)) return `${callsign} is landing.`;
    if (f.tower && !instructions.every(i => 'goAround' in i)) return `${callsign} is with Tower now. Only a go-around (GA) will reach it.`;
    return instructions.length ? null : 'Nothing to send.';
  }
  /** Returns why the message could not be sent, or null once it is on the radio. */
  command(callsign: string, instructions: Instruction[]): string | null {
    const no = this.refuses(callsign, instructions), f = this.find(callsign); if (no || !f) return no;
    this.playerLog.push({ tick: this.ticks, callsign, instructions }); f.messages++;
    if (f.messages > this.freeMessages) this.add('commands', POINTS.extraCommand);
    const text = instructions.map(i => this.phrase(f, i)).join(', ');
    this.write('Arrival', `${f.plan.spoken}, ${text}.`, callsign); this.said.set(callsign, text);
    // Crews answer and start to act after 2 to 6 seconds, in the order they were told.
    f.queue.push({ at: Math.max(this.time + 2 + this.rnd() * 4, f.queue.at(-1)?.at ?? 0), instructions });
    return null;
  }

  step() {
    if (this.over) return;
    while (this.coming[0] && this.coming[0].at <= this.time) this.spawn(this.coming.shift()!);
    if (this.ready.length && this.ticks % 4 === 0) { this.lineUp(); const d = this.queue.find(d => this.firstFor(d) && !this.holds(d)); if (d) { this.ready.splice(this.ready.indexOf(d), 1); this.lined.delete(d.runway); this.takeOff(d); } }
    const wind = this.wind;
    for (const f of this.flights) {
      while (f.queue[0] && f.queue[0].at <= this.time) this.apply(f, f.queue.shift()!.instructions);
      for (const e of stepAircraft(f.a, this.airport, wind, TICK, this.realistic)) this.onEvent(f, e);
    }
    this.ticks++;
    if (this.ticks % 4 === 0) this.everySecond();
  }

  private spawn(p: Arrival) {
    const e = this.airport.arrivals!.entries.find(e => e.id === p.entry)!, b = this.airport.beacons[e.beacon], home = { x: 0, y: 0 }, heading = bearing(b, home);
    const a: Aircraft = { callsign: p.callsign, perf: this.fleet[p.type], pos: move(home, bearing(home, b), p.rangeNm ?? e.rangeNm), altitude: p.altitudeFt, ias: p.ias, heading, bank: 0, vs: 0, groundSpeed: trueAirspeed(p.ias, p.altitudeFt), track: heading, phase: 'vectors', cleared: { heading, altitude: p.altitudeFt, speed: p.ias, approach: null } };
    const c = this.data.change, normal = c?.runways.includes(p.runway) ? c.minutes[e.id] ?? e.minutes : minutesFrom(this.data, e);
    this.flights.push({ a, plan: p, due: this.time + (normal * e.ias / p.ias + (this.data.extraMinutes ?? 0)) * 60, runway: p.runway, tower: false, asked: false, sighted: false, messages: 0, touchdown: null, queue: [] });
    const size = { H: ' heavy', J: ' super' }[a.perf.wake] ?? '';
    this.write('pilot', `${this.airport.data.radio.arrival}, ${p.spoken}${size}, ${this.level(p.altitudeFt)}, inbound from ${b.name}.`, p.callsign);
  }

  /** Why Tower cannot let any departure go yet, or null when it can. With take-offs from two runways, the reason is the first one's. */
  blocked(): string | null {
    const list = this.queue.filter(d => this.firstFor(d)); if (!list.length) return 'No one is waiting';
    const why = list.map(d => this.holds(d)); return why.some(w => !w) ? null : why[0];
  }
  /** Does this runway take departures by now? After a change, the new one opens at the change. */
  opensFor(runway: string, early = 0) { const c = this.data.change; return !c || !newTakeOffs(c).includes(runway) || this.time >= c.at - early; }
  /** Who goes next from this runway. */
  nextFrom(runway: string) { return this.ready.find(d => d.runway === runway)?.callsign ?? null; }
  /** Is it first in line for its runway? Those behind it wait, whatever their type. */
  private firstFor(d: Departure) { return this.ready.find(o => o.runway === d.runway) === d; }
  /** Does this runway take landings in this shift? Then a departure first lines up, and only while no landing is due. */
  private mixed(runway: string) { return this.allRunways.includes(runway); }
  /** Who is lined up on this runway, or on their way onto it. */
  linedUp(runway: string): string | null { return this.lined.get(runway)?.d.callsign ?? null; }
  /** Tower lines up the first departure for a runway that takes landings, one at a time, once it is nearly ready and no landing still in the air will need the runway before it has gone. */
  private lineUp() {
    for (const d of this.ready) {
      const rw = d.runway; if (this.lined.size) return; // one at a time, since each makes the others wait
      if (!this.mixed(rw) || this.ready.find(o => o.runway === rw) !== d || d.at - LINE_UP_SECONDS > this.time) continue;
      if (this.landingWithin(rw, Math.max(0, this.offFrom(rw) - this.time, this.trailClear(d)))) continue; // behind a landing that is already down is fine
      this.lined.set(rw, { d, at: this.time }); this.write('Tower', `${d.spoken}, runway ${spokenRunway(rw)}, line up and wait.`, d.callsign);
    }
  }
  /** Seconds until the take-off before, from the same runway, is far enough ahead of this one, at the speed it has now: a slow climber takes a while. */
  private trailClear(d: Departure) {
    const last = this.lastOff.get(d.runway); if (!last || last.f.gone) return 0; const need = wakeGap(last.f.a.perf.wake, this.fleet[d.type].wake, this.airport) + 1, now = distance(last.f.a.pos, this.airport.ends[d.runway].start);
    return Math.max(0, need - now) / Math.max(120, last.f.a.groundSpeed) * 3600;
  }
  /** Landings that keep a take-off from this runway waiting, and from how far out: on the runway itself, and on the one linked to it. */
  landingsFor(runway: string) { const { linked, sameNm } = this.airport.arrivals!.departures, link = linked[runway], fog = this.data.fog?.takeOffNm ?? 0; return [{ runway, nm: Math.max(sameNm, fog) }, ...link ? [{ runway: link.runway, nm: Math.max(link.nm, fog) }] : []]; }
  /** A landing still on this runway. */
  private onRunway(runway: string) { return this.flights.find(f => f.touchdown !== null && f.touchdown > -Infinity && sameStrip(this.airport, f.a.cleared.approach, runway) && this.time - f.touchdown < this.runwaySeconds); }
  /** A landing the other way, close enough to meet a take-off from this runway head on: cleared for its approach, or after a change on its way to a new runway. cleared: only the first of these. */
  protected against(runway: string, cleared = false): { f: Flight; runway: string } | null {
    const { course } = this.airport.ends[runway], own = this.airport.arrivals!.departures.headOnNm;
    for (const f of this.flights) { const rw = f.a.cleared.approach ?? f.a.missed?.runway ?? (!cleared && this.data.change?.runways.includes(f.runway) && this.runways.includes(f.runway) ? f.runway : null); if (f.exit || f.touchdown !== null || onGround(f.a) || !rw || Math.abs(turn(this.airport.ends[rw].course, course)) < 90) continue; if (own === undefined && established(f.a) || f.a.missed || distance(f.a.pos, this.airport.ends[rw].threshold) < (own ?? AGAINST_NM)) return { f, runway: rw }; }
    return null;
  }
  /** Someone who can only leave the ground once nobody is on their way in to this runway: see the crew's own shift. */
  keepClear(_runway: string): string | null { return null; }
  /** How close a landing the other way may be when a take-off begins. */
  get headOnNm() { return this.airport.arrivals!.departures.headOnNm ?? AGAINST_NM; }
  /** An arrival for this runway that is, or within this many seconds could be, closer to it than a take-off allows. Those not yet on final count by straight-line distance, which is never more than they still have to fly. */
  landingWithin(runway: string, seconds: number): Flight | null {
    const nm = this.landingsFor(runway)[0].nm, end = this.airport.ends[runway];
    return this.flights.find(f => !f.exit && f.touchdown === null && !onGround(f.a) && (f.a.cleared.approach ?? f.runway) === runway && (established(f.a) ? this.frame(f).along : distance(f.a.pos, end.threshold)) - f.a.groundSpeed / 3600 * seconds < nm) ?? null;
  }
  /** When the take-offs before let this one go: wake on its own runway, a head start on another. */
  private spacing(d: Departure) { let until = -Infinity, by: Flight | null = null; const own = this.airport.arrivals!.departures.afterSeconds; for (const [rw, l] of this.lastOff) { if (takeOffsApart(this.airport, rw, d.runway)) continue; const t = l.at + (rw === d.runway || l.f.a.perf.wake !== 'M' ? own?.[l.f.a.perf.wake]?.[this.fleet[d.type].wake] ?? wakeSeconds(l.f) : this.fleet[d.type].climbFpm > l.f.a.perf.climbFpm * 1.2 ? OTHER_RUNWAY_FASTER_SECONDS : OTHER_RUNWAY_SECONDS); if (!l.f.gone && t > until) { until = t; by = l.f; } } return { until, by }; }
  /** Why Tower cannot let this departure go yet, or null when it can. */
  private holds(d: Departure): string | null {
    const end = this.airport.ends[d.runway], last = this.lastOff.get(d.runway), gap = this.spacing(d);
    if (this.time < gap.until) return `${gap.by!.a.callsign} has just left`; if (last && !last.f.gone && distance(last.f.a.pos, end.start) < wakeGap(last.f.a.perf.wake, this.fleet[d.type].wake, this.airport) + 1) return `${last.f.a.callsign} has just left`;
    const down = this.onRunway(d.runway); if (down) return `${down.a.callsign} is still on ${d.runway}`;
    // One lined up where landings come goes first: a take-off from the other runway would make it wait there, in the way of the next landing.
    for (const [rw, l] of this.lined) if (rw !== d.runway) return `${l.d.callsign} is lined up on ${rw}`;
    if (this.mixed(d.runway)) { const l = this.lined.get(d.runway); if (!l || l.d !== d) { const coming = this.landingWithin(d.runway, Math.max(0, this.offFrom(d.runway) - this.time)); return coming ? `${coming.a.callsign} is landing on ${d.runway}` : `${d.callsign} is waiting to line up`; } if (this.time - l.at < LINE_UP_SECONDS) return `${d.callsign} is lining up`; }
    const coming = this.landingWithin(d.runway, 0); if (coming) return `${coming.a.callsign} is landing on ${d.runway}`;
    if (!this.opensFor(d.runway)) return `${d.runway} opens at ${minutes(this.data.change!.at)}`;
    const head = this.against(d.runway); if (head) return `${head.f.a.callsign} is landing the other way, on ${head.runway}`;
    for (const l of this.landingsFor(d.runway)) {
      const next = this.line(l.runway).find(f => !onGround(f.a)); if (next && this.frame(next).along < l.nm) return `${next.a.callsign} is landing on ${l.runway}`;
      const missed = this.flights.find(f => f.a.missed?.runway === l.runway); if (missed) return `${missed.a.callsign} is going around`;
    }
    const ahead = move(end.far, end.course, 3), near = this.flights.find(f => !f.exit && !onGround(f.a) && !established(f.a) && f.a.altitude < 6000 && distance(f.a.pos, ahead) < 4); // traffic where it would climb
    return near ? `${near.a.callsign} is in the way` : null;
  }
  /** The soonest the next take-off could start: never later than it really does. */
  get nextOff(): number { return Math.min(Infinity, ...[...new Set(this.ready.map(d => d.runway))].map(r => this.offFrom(r))); }
  /** The soonest the next take-off from this runway could start, Infinity if no one is to leave from it. */
  offFrom(runway: string): number {
    const d = this.ready.find(d => d.runway === runway); if (!d) return Infinity;
    let at = Math.max(this.time, d.at, this.spacing(d).until);
    if (this.mixed(runway)) { const l = this.lined.get(runway); at = Math.max(at, (l ? l.at : this.time) + LINE_UP_SECONDS); }
    const down = this.onRunway(runway); if (down) at = Math.max(at, down.touchdown! + this.runwaySeconds);
    for (const l of this.landingsFor(runway)) { const next = this.line(l.runway).find(f => !onGround(f.a)), along = next ? this.frame(next).along : Infinity; if (along < l.nm) at = Math.max(at, this.time + Math.max(0, along) / Math.max(60, next!.a.groundSpeed) * 3600 + (l.runway === runway ? this.runwaySeconds : 0)); }
    return at;
  }
  private takeOff(d: Departure) {
    const { departures } = this.airport.arrivals!, end = this.airport.ends[d.runway], exit = departures.exits.find(e => e.id === d.exit)!, perf = this.fleet[d.type];
    const a: Aircraft = { callsign: d.callsign, perf, pos: move(end.start, end.course, departures.rollM?.[d.runway] !== undefined ? departures.rollM[d.runway] / NM_M : 0.05), altitude: end.elevationFt, ias: 0, heading: end.course, bank: 0, vs: 0, groundSpeed: 0, track: end.course, phase: 'takeoff', takeoff: { runway: d.runway, seconds: departures.watchS ?? 90 }, cleared: { heading: firstHeading(this.airport, d.runway), altitude: departures.climbFt, speed: perf.maxBelow10000Kt, approach: null } };
    // After a change, a departure's clock starts once the old runways are closed, since landings on them hold it up until then.
    const c = this.data.change, after = c && newTakeOffs(c).includes(d.runway), due = (after ? Math.max(d.at, c.at + c.graceS) : d.at) + (after ? c.exitMinutes[d.exit] ?? exit.minutes : this.data.exitMinutes?.[d.exit] ?? exit.minutes) * 60;
    const f: Flight = { a, plan: d, due, exit: exit.beacon, runway: d.runway, tower: false, asked: false, sighted: false, messages: 0, touchdown: null, queue: [] };
    this.flights.push(f); this.lastOff.set(d.runway, { f, at: this.time }); this.write('Tower', `${d.spoken}, runway ${spokenRunway(d.runway)}, cleared for take-off.`, d.callsign);
  }
  /** Why a departure cannot go to Control yet, or null when it can. */
  notReady(f: Flight): string | null {
    const a = f.a, h = this.airport.arrivals!.departures.handoff, exit = this.airport.beacons[f.exit!];
    if (Math.hypot(a.pos.x, a.pos.y) < h.nm) return `we are not ${h.nm} miles out yet`; if (a.altitude < h.altitudeFt - 50) return `we are still below ${ft(h.altitudeFt)}`;
    if (Math.abs(turn(a.track, bearing(a.pos, wayOut(this.airport, f.exit!)))) > 30) return `we are not flying towards ${exit.name}`;
    return this.alerts.some(v => v.a === a.callsign || v.b === a.callsign) ? 'there is traffic close to us' : null;
  }

  /** The crew acts on a message: what they can do they read back, the rest they refuse and say why. */
  private apply(f: Flight, instructions: Instruction[]) {
    const a = f.a, done: string[] = [], refused: string[] = [];
    if (f.gone || a.phase === 'flare' || onGround(a)) return; // too late: they are landing, or with Control already
    const inOrder = [...instructions.filter(i => !('approach' in i)), ...instructions.filter(i => 'approach' in i)]; // a new heading would cancel a visual approach, so clear it last
    for (const i of inOrder) { const words = this.phrase(f, i), no = this.refusal(f, i); if (no) { refused.push(`unable ${no}`); continue; } done.push(words + this.act(f, i)); }
    const text = [...done, ...refused].join(', '); this.write('pilot', `${text[0].toUpperCase()}${text.slice(1)}, ${f.plan.spoken}.`, a.callsign);
  }
  private refusal(f: Flight, i: Instruction): string | null {
    const a = f.a, p = a.perf;
    if ('speed' in i) { if (i.speed < p.minKt) return `${i.speed} knots, our minimum is ${p.minKt}`; if (i.speed > p.maxKt) return `${i.speed} knots, our maximum is ${p.maxKt}`; if (i.speed > p.maxBelow10000Kt && Math.min(a.altitude, a.cleared.altitude) < 10000) return `${i.speed} knots, the limit is ${p.maxBelow10000Kt} below 10,000 feet`; }
    if ('altitude' in i) {
      if (i.altitude < 1500) return `${ft(i.altitude)}, that is too low here`; if (i.altitude > 40000) return `${ft(i.altitude)}, that is too high for us`;
      const hill = i.altitude < a.altitude && this.terrainAhead(a, i.altitude); if (hill) return `${ft(i.altitude)}, terrain: ${hill.name} needs ${ft(hill.minimumFt)}`;
    }
    if ('approach' in i) { if (!this.runways.includes(i.approach) && a.cleared.approach !== i.approach) return `runway ${spokenRunway(i.approach)}, ${this.data.change?.runways.includes(i.approach) ? 'it is not in use yet' : this.allRunways.includes(i.approach) ? 'the wind has changed, it is not in use any more' : 'it is not in use'}`; if (tooBigFor(this.airport, i.approach, p.wake)) return `runway ${spokenRunway(i.approach)}, it cannot take our size`;
      if (this.isVisual(i.approach) && !(established(a) && a.cleared.approach === i.approach)) { const why = clearVisual(copyAircraft(a), this.airport, i.approach, this.data.visibilityNm); if (why) return `visual approach runway ${spokenRunway(i.approach)}, ${why}`; } }
    if (f.exit && 'approach' in i) return 'to land, we are departing'; if (f.exit && 'tower' in i) return 'Tower, we have just left them';
    if ('control' in i) { if (!f.exit) return 'Control, we are landing here'; const why = this.notReady(f); if (why) return `Control, ${why}`; }
    if ('tower' in i) { if (!established(a)) return 'Tower, we are not on final yet'; if (this.frame(f).along > 15) return 'Tower, we are still more than 15 miles out'; }
    if ('goAround' in i && !established(a)) return 'to go around, we are not on final';
    if (this.intoStorm(f, i)) return `${'approach' in i ? `visual approach runway ${spokenRunway(i.approach)}` : 'direct' in i ? `direct ${this.airport.beacons[i.direct].name}` : 'heading' in i ? `heading ${this.spoken(i.heading)}` : 'to hold here'}, that leads into a storm`;
    return null;
  }
  private act(f: Flight, i: Instruction): string {
    if ('heading' in i || 'direct' in i || 'hold' in i || 'approach' in i) f.strayed = false; // it has a way to go again
    const a = f.a, c = a.cleared, offFinal = () => { const was = c.approach && (a.phase !== 'vectors' || c.visual); if (was) { a.phase = 'vectors'; c.approach = c.visual = null; return ', approach cancelled'; } return ''; };
    if ('heading' in i) { c.heading = norm360(i.heading); c.direct = null; return offFinal(); }
    if ('altitude' in i) { c.altitude = i.altitude; return a.phase === 'glide' || a.phase === 'vectors' && c.visual ? (c.heading = a.heading, offFinal()) : ''; }
    if ('speed' in i) c.speed = i.speed;
    if ('approach' in i) {
      if (established(a) && c.approach === i.approach) return '';
      if (a.phase !== 'vectors' && c.approach !== i.approach) { c.heading = a.heading; a.phase = 'vectors'; }
      if (c.direct?.hold) { c.heading = a.heading; c.direct = null; } c.approach = f.runway = i.approach; c.visual = null;
      if (this.isVisual(i.approach)) clearVisual(a, this.airport, i.approach, this.data.visibilityNm);
    }
    if ('direct' in i) { const b = this.airport.beacons[i.direct]; c.direct = { name: b.name, x: b.x, y: b.y }; return offFinal(); }
    if ('hold' in i) { const b = i.hold ? this.airport.beacons[i.hold] : null; c.direct = { name: b?.name ?? 'present position', x: b?.x ?? a.pos.x, y: b?.y ?? a.pos.y, hold: { inbound: null, leg: 'to', seconds: 0 } }; const s = offFinal(); c.approach = c.visual = null; return s; }
    if ('tower' in i) this.toTower(f);
    if ('control' in i) { f.gone = true; this.add('departed', POINTS.departed); this.late(f); return ', goodbye'; }
    if ('goAround' in i) { goAround(a, this.airport, 'as instructed'); this.wentAround(f); }
    return '';
  }
  /** Tower clears it to land at once. */
  protected toTower(f: Flight) { f.tower = true; this.write('Tower', `${f.plan.spoken}, runway ${spokenRunway(f.a.cleared.approach!)}, cleared to land.`, f.a.callsign); }
  private terrainAhead(a: Aircraft, altitude: number) {
    return this.airport.terrain.find(t => altitude < t.minimumFt && [0, 30, 60, 90].some(s => distance(move(a.pos, a.track, a.groundSpeed / 3600 * s), t) < t.radiusNm));
  }

  // Storms.
  private spoken(heading: number) { return String(this.magnetic(heading)).padStart(3, '0'); }
  /** Flies a copy ahead: the first storm it would enter, and when. `spare`: NM to stay away from them, once it has had SPARE_S to get that far. `early`: the same until then. */
  private fliesInto(a: Aircraft, seconds: number, spare = 0, early = 0): { cell: Cell; seconds: number } | null {
    const c = copyAircraft(a), far = a.groundSpeed / 3600 * seconds * 1.2 + spare + 1, near = this.storms.filter(s => [0, seconds].some(t => stormAt([s], this.time + t, a.pos, far))); if (!near.length) return null;
    for (let t = 0; t <= seconds; t++) { const cell = stormAt(near, this.time + t, c.pos, t < SPARE_S ? early : spare); if (cell) return { cell, seconds: t }; stepAircraft(c, this.airport, windOf(this.data, this.time + t), 1, this.realistic); if (onGround(c)) return null; } return null;
  }
  /** Would this instruction take it straight into a storm? Whoever is in one already may go anywhere. */
  private intoStorm(f: Flight, i: Instruction): boolean {
    if (!this.storms.length || stormAt(this.storms, this.time, f.a.pos)) return false; const c = copyAircraft(f.a);
    if ('heading' in i) this.steer(c, norm360(i.heading)); else if ('direct' in i) { this.steer(c, c.heading); const b = this.airport.beacons[i.direct]; c.cleared.direct = { name: b.name, x: b.x, y: b.y }; }
    else if ('hold' in i) { this.steer(c, c.heading); const b = i.hold ? this.airport.beacons[i.hold] : c.pos; c.cleared.direct = { name: '', x: b.x, y: b.y, hold: { inbound: null, leg: 'to', seconds: 0 } }; }
    else if ('approach' in i && this.isVisual(i.approach) && !established(c)) { if (clearVisual(c, this.airport, i.approach, this.data.visibilityNm)) return false; } else return false;
    return !!this.fliesInto(c, 'approach' in i ? 150 : REFUSE_S);
  }
  /** Turns it away, off its final or visual approach if it was on one. */
  private steer(a: Aircraft, heading: number) { if (a.cleared.visual || a.phase !== 'vectors') a.cleared.approach = a.cleared.visual = null; a.phase = 'vectors'; a.cleared.heading = heading; a.cleared.direct = null; }
  /** The smallest turn that keeps it clear of every storm and of high ground, in steps of 5°. If there is none, the one that stays clear for longest. */
  private wayRound(a: Aircraft): number {
    const base = Math.round(this.magnetic(a.heading) / 5) * 5; let best = a.heading, longest = -1;
    for (const early of [0.5, 0]) for (let k = 1; k <= 36; k++) for (const side of [1, -1]) {
      const heading = norm360(base + side * k * 5 + this.airport.data.variationDeg), c = copyAircraft(a); this.steer(c, heading); c.cleared.approach = null; const hit = this.fliesInto(c, LOOK_S, 1, early);
      if (!hit && !this.airport.terrain.some(t => a.cleared.altitude < t.minimumFt && [60, 120, 180].some(s => distance(move(a.pos, heading, a.groundSpeed / 3600 * s), t) < t.radiusNm))) return heading; if (hit && hit.seconds > longest) { longest = hit.seconds; best = heading; }
    } return best;
  }
  /** Each storm costs a flight points only once. */
  private fine(f: Flight, s: Cell, what: string) { f.fined ??= new Set(); if (f.fined.has(s.id)) return false; f.fined.add(s.id); this.add('storm', POINTS.storm); this.moment('storm', f.a.callsign, `${f.a.callsign} ${what}`, POINTS.storm); return true; }
  /** The crew looks at its weather radar every second. */
  private lookForStorms(f: Flight) {
    const a = f.a, id = a.callsign, say = f.plan.spoken; if (!this.storms.length || onGround(a) || a.phase === 'flare' || a.takeoff) return;
    const inside = stormAt(this.storms, this.time, a.pos); if (inside) { if (this.fine(f, inside, 'flew into a storm')) this.write('alert', `${id} has flown into a storm.`, id); f.storm = null; return; }
    const ahead = this.fliesInto(a, ASK_S), since = this.time - (f.stormAt ?? -Infinity);
    if (!ahead) { f.storm = null; if (f.strayed && since > 20 && !this.fliesInto({ ...copyAircraft(a), cleared: { ...a.cleared, heading: bearing(a.pos, f.exit ? wayOut(this.airport, f.exit) : { x: 0, y: 0 }) } }, 120)) { f.strayed = false; this.write('pilot', `Clear of the storm, ${say}, request a heading.`, id); } return; }
    if (f.queue.length && ahead.seconds > TURN_S / 2) return; // an answer is on its way
    if (ahead.seconds <= TURN_S && !(f.strayed && since < 20)) {
      const heading = this.wayRound(a), was = a.cleared.approach; this.write('pilot', `Storm just ahead, turning ${turn(a.heading, heading) > 0 ? 'right' : 'left'} heading ${this.spoken(heading)}${was ? ', approach cancelled' : ''}, ${say}.`, id);
      this.steer(a, heading); a.cleared.approach = null; f.tower = f.asked = false; f.strayed = true; f.stormAt = this.time; f.storm = null; this.fine(f, ahead.cell, 'had to turn away from a storm by itself'); return;
    }
    const fresh = !f.storm || f.storm.cell !== ahead.cell.id, heading = fresh || this.time % 5 === 0 ? this.wayRound(a) : f.storm!.heading; f.storm = { cell: ahead.cell.id, heading, seconds: ahead.seconds };
    if (fresh && since > 30) { f.stormAt = this.time; this.write('pilot', `${say}, storm ${say5(ahead.seconds * a.groundSpeed / 3600)} miles ahead, request heading ${this.spoken(heading)}.`, id); }
  }

  protected onEvent(f: Flight, e: AircraftEvent) {
    const a = f.a, say = f.plan.spoken, id = a.callsign;
    if (e === 'localizer' && a.cleared.approach) this.write('pilot', `Established on final runway ${spokenRunway(a.cleared.approach)}, ${say}.`, id); // unless it goes around at the same moment, and says that
    if (e === 'missed-localizer') this.write('pilot', `We crossed final at too steep an angle to turn on, ${say}. Request a heading back.`, id);
    if (e === 'over-fix') this.write('pilot', `Over the fix, continuing heading ${this.spoken(a.heading)}, ${say}.`, id);
    if (e === 'airborne') this.write('pilot', `${this.airport.data.radio.departure}, ${say}, airborne, climbing to ${this.level(a.cleared.altitude)}, for ${this.airport.beacons[f.exit!].name}.`, id);
    if (e === 'go-around') this.wentAround(f);
    if (e === 'touchdown') {
      f.touchdown = this.time; this.add('landed', POINTS.landed);
      this.late(f);
      const spare = f.spacing && f.spacing.gap - f.spacing.need; if (spare !== undefined && spare >= -0.05 && spare <= 0.5) this.add('tight', Math.round(POINTS.tight * (1 - Math.max(0, spare) / 0.5 / 2)));
      const end = this.airport.ends[a.cleared.approach!], here = approachFrame(end, a.pos).along, next = this.inLine(a.cleared.approach!).find(v => v !== f && approachFrame(end, v.a.pos).along > here); if (next) next.spacing = { gap: distance(a.pos, next.a.pos), need: gapBehind(a, next.a, this.airport) };
    }
  }
  private late(f: Flight) { const n = this.latePoints(f); if (n) { this.add('delay', -n); this.moment('late', f.a.callsign, `${f.a.callsign} was ${minutes((f.touchdown ?? this.time) - f.due)} late`, -n, f.due, null); } }
  protected wentAround(f: Flight) { this.add('goAround', POINTS.goAround); this.moment('goAround', f.a.callsign, `${f.a.callsign} went around: ${f.a.missed!.reason}`, POINTS.goAround); this.back(f); }
  /** Climbing out of a missed approach, and with the player again. */
  protected back(f: Flight) { f.tower = f.asked = f.sighted = false; f.spacing = undefined; this.write('pilot', `Going around, ${f.a.missed!.reason}, ${f.plan.spoken}. Climbing to 3,000 feet.`, f.a.callsign); }

  protected everySecond() {
    this.turnRunways();
    for (const f of this.flights) {
      this.lookForStorms(f);
      const a = f.a; if (f.exit && !f.asked && !onGround(a) && !this.notReady(f)) { f.asked = true; this.write('pilot', `${f.plan.spoken}, passing ${this.level(Math.round(a.altitude / 100) * 100)}, ready for Control.`, a.callsign); }
      if (!established(a)) { this.avoidTerrain(f); this.lookForRunway(f); continue; }
      const along = this.frame(f).along;
      if (!f.tower && along < 5 && !f.asked) { f.asked = true; this.write('pilot', `${say5(along)} miles from the runway, ${f.plan.spoken}, ready for Tower.`, a.callsign); }
      const why = this.whyAround(f, along); if (why) { goAround(a, this.airport, why); this.wentAround(f); }
    }
    for (const f of this.flights) if (!onGround(f.a) && Math.hypot(f.a.pos.x, f.a.pos.y) > EDGE_NM) { this.add('left', POINTS.left); this.moment('left', f.a.callsign, `${f.a.callsign} left your airspace`, POINTS.left); this.write('alert', `${f.a.callsign} has left your airspace.`, f.a.callsign); f.touchdown = -Infinity; }
    this.flights = this.flights.filter(f => !f.gone && f.touchdown === null || f.touchdown !== null && ( f.a.phase !== 'stopped' && f.touchdown !== -Infinity || this.time - f.touchdown < this.runwaySeconds));
    this.separate();
    if (!this.over && this.empty) this.over = 'complete';
  }
  /** Is there nothing left to do? */
  protected get empty() { return !this.coming.length && !this.ready.length && !this.flights.length; }
  /** Why this one on final has to go around now, or null. */
  protected whyAround(f: Flight, along: number): GoAroundReason | null {
    const a = f.a, runway = a.cleared.approach!, landed = this.flights.filter(o => o !== f && o.touchdown !== null && sameStrip(this.airport, o.a.cleared.approach, runway)), rolling = [...this.lined.keys()].some(r => sameStrip(this.airport, r, runway)) || this.flights.some(o => o.exit && o.a.phase === 'takeoff' && sameStrip(this.airport, o.runway, runway));
    const left = Math.max(0, ...landed.map(o => this.runwaySeconds - (this.time - o.touchdown!)), rolling ? ROLL_SECONDS : 0);
    // At 1 NM there are about 25 seconds left: go around unless the runway will be clear by then.
    return !f.tower && along < 1.5 ? 'no landing clearance' : along < 1 && along > 0 && a.phase !== 'flare' && left > along / Math.max(60, a.groundSpeed) * 3600 ? this.data.fog && !rolling ? 'runway not reported clear' : 'runway still occupied' : null;
  }
  /** A runway change: said on the radio before it comes, then the new runways open, and once the grace is over crews still cleared for the old ones give up on them. */
  private turnRunways() {
    const c = this.data.change; if (!c) return; const old = this.data.runways.filter(r => !c.runways.includes(r)), t = this.time;
    if (t === Math.max(0, c.at - WARN_S)) this.write('note', `The wind is turning to the ${compass(c.wind.surface[0])}. At ${minutes(c.at)} runways ${both(c.runways)} open for landings and ${both(newTakeOffs(c))} for take-offs, and ${both(old)} take no more approach clearances. Crews already cleared for ${both(old)} must be down by ${minutes(c.at + c.graceS)}.`);
    if (t === c.at) {
      this.write('note', `Runways ${both(c.runways)} are in use for landings, ${both(newTakeOffs(c))} for take-offs. Crews already cleared for ${both(old)} may land there until ${minutes(c.at + c.graceS)}.`);
      // Everyone not yet cleared now has the other end of the same runway in mind, or the first new one.
      for (const f of this.flights) if (!f.exit && !f.a.cleared.approach && !c.runways.includes(f.runway)) this.turnAround(f);
    }
    if (t < c.at + c.graceS) return;
    if (t === c.at + c.graceS) this.write('note', `The tailwind is too strong for ${both(old)} now: they are closed.`);
    for (const f of this.flights) {
      const a = f.a, rw = a.cleared.approach; if (f.exit || !rw || onGround(a) || a.phase === 'flare' || closesAt(this.data, rw) > t) continue;
      if (established(a)) { goAround(a, this.airport, 'tailwind too strong'); this.wentAround(f); continue; }
      a.cleared.approach = a.cleared.visual = null; a.cleared.heading = a.heading; a.cleared.direct = null; this.write('pilot', `The tailwind on runway ${spokenRunway(rw)} is too strong now, approach cancelled, ${f.plan.spoken}, request vectors.`, a.callsign);
    }
    for (const f of this.flights) if (!f.exit && !f.a.cleared.approach && closesAt(this.data, f.runway) <= t) this.turnAround(f);
  }
  /** After a change: the other end of the same runway, if it is in use and big enough, or else the first new runway that is. */
  private turnAround(f: Flight) {
    const c = this.data.change!, fits = (r: string) => c.runways.includes(r) && !tooBigFor(this.airport, r, f.a.perf.wake), end = otherEnd(this.airport, f.runway);
    f.runway = fits(end) ? end : c.runways.find(fits) ?? c.runways[0]; f.sighted = false;
  }
  private isVisual(runway: string) { return this.airport.arrivals?.approaches[runway]?.kind === 'visual'; }
  private lookForRunway(f: Flight) {
    const a = f.a, r = f.runway; if (f.sighted || onGround(a) || a.missed || a.cleared.approach || !this.isVisual(r)) return;
    if (distance(a.pos, this.airport.ends[r].threshold) > Math.min(this.airport.arrivals!.approaches[r].sightNm ?? Infinity, this.data.visibilityNm ?? Infinity)) return;
    f.sighted = true; this.write('pilot', `Runway ${spokenRunway(r)} in sight, ${f.plan.spoken}.`, a.callsign);
  }
  private avoidTerrain(f: Flight) {
    const a = f.a; if (onGround(a)) return; const t = this.airport.terrain.find(t => distance(a.pos, t) < t.radiusNm && a.altitude < t.minimumFt - 50);
    if (t && a.cleared.altitude < t.minimumFt) { a.cleared.altitude = t.minimumFt; a.cleared.approach = a.cleared.visual = null; this.write('pilot', `Terrain, climbing to ${ft(t.minimumFt)}, ${f.plan.spoken}.`, a.callsign); }
  }
  private separate() {
    this.alerts = findAlerts(this.flights.map(f => f.a), this.airport, this.wind, this.realistic);
    for (const r of this.alerts.filter(v => v.level === 'red')) {
      const key = `${r.a} ${r.b}`, now = this.open.get(key);
      if (now) { now.clear = 0; if (r.gap < now.loss.gap) Object.assign(now.loss, { gap: r.gap, need: r.need, vertical: r.vertical }); continue; }
      const loss: Loss = { time: this.time, a: r.a, b: r.b, gap: r.gap, need: r.need, vertical: r.vertical, cause: this.lastSaid(r.a, r.b) };
      this.open.set(key, { loss, clear: 0 }); this.write('alert', `Separation lost: ${r.a} and ${r.b}, ${r.gap.toFixed(1)} NM apart, ${r.need} NM needed.`); this.lost(loss);
    }
    // A pair must stay clear for 15 seconds before it can count as a new loss.
    for (const [key, o] of this.open) { const [a, b] = key.split(' ').map(c => this.find(c)); if (!a || !b || !check(a.a, b.a, this.airport)?.broken && ++o.clear > 15) this.open.delete(key); }
    this.closeOnes();
  }
  /** It costs points, and too many of them end the shift. */
  protected lost(loss: Loss) { this.losses.push(loss); this.add('loss', POINTS.loss); if (this.losses.length >= MAX_LOSSES) this.over = 'losses'; }
  /** Pairs that come near their minimum without breaking it: the closest point of each such approach is kept. Two in line on one final count only when they break it, since a tight gap there is the aim. */
  private closeOnes() {
    const up = this.flights.filter(f => !onGround(f.a));
    for (let i = 0; i < up.length; i++) for (let j = 0; j < i; j++) {
      const p = up[i].a, q = up[j].a, c = check(p, q, this.airport); if (!c || c.broken || c.vertical >= VERTICAL_FT - 50 || c.gap - c.need >= CLOSE_NM) continue;
      if (established(p) && established(q) && oneFinal(this.airport, p.cleared.approach!, q.cleared.approach!)) continue;
      const [a, b] = [p.callsign, q.callsign].sort(), key = `${a} ${b}`; if (this.open.has(`${p.callsign} ${q.callsign}`) || this.open.has(`${q.callsign} ${p.callsign}`)) continue;
      const o = this.closing.get(key); if (o) o.seen = this.time; if (o && c.gap - c.need >= o.m.gap! - o.m.need!) continue;
      const m: Moment = { time: this.time, kind: 'close', a, b, gap: c.gap, need: c.need, vertical: c.vertical, what: `${a} and ${b} came close`, detail: null, cause: this.lastSaid(a, b), points: 0, margin: c.gap - c.need };
      if (o) o.m = m; else this.closing.set(key, { m, seen: this.time });
    }
    for (const [key, o] of this.closing) if (this.time - o.seen > CLOSE_END_S) { this.closeCalls.push(o.m); this.closing.delete(key); }
  }
  /** The last message to either aircraft, as it was said. */
  private lastSaid(...ids: string[]) { const last = this.playerLog.filter(p => ids.includes(p.callsign)).at(-1); return last ? `${last.callsign}: ${this.said.get(last.callsign)}` : null; }
  protected moment(kind: Moment['kind'], a: string, what: string, points: number, time = this.time, cause = this.lastSaid(a)) { this.events.push({ time, kind, a, b: null, gap: null, need: null, vertical: null, what, detail: null, cause, points, margin: null }); }
  /** The moments for the replay: everything that cost points, worst first, then the closest calls. */
  get moments(): Moment[] {
    const losses: Moment[] = this.losses.map(l => ({ time: l.time, kind: 'loss', a: l.a, b: l.b, gap: l.gap, need: l.need, vertical: l.vertical, what: `${l.a} and ${l.b} lost separation`, detail: null, cause: l.cause, points: POINTS.loss, margin: null }));
    return pickMoments([...losses, ...this.events], [...this.closeCalls, ...[...this.closing.values()].map(o => o.m)]);
  }

  private level(v: number) { return v > this.airport.data.transitionAltitudeFt ? `flight level ${Math.round(v / 100)}` : ft(v); }
  private phrase(f: Flight, i: Instruction): string {
    const a = f.a;
    if ('heading' in i) { const t = turn(a.heading, i.heading); return `${Math.abs(t) < 2 ? 'fly' : t > 0 ? 'turn right' : 'turn left'} heading ${this.spoken(i.heading)}`; }
    if ('altitude' in i) return `${Math.abs(i.altitude - a.altitude) < 100 ? 'maintain' : i.altitude < a.altitude ? 'descend to' : 'climb to'} ${this.level(i.altitude)}`;
    if ('speed' in i) return `speed ${i.speed} knots`;
    if ('approach' in i) return `cleared ${this.airport.arrivals!.approaches[i.approach]?.kind ?? 'ILS'} approach runway ${spokenRunway(i.approach)}`;
    if ('direct' in i) return `direct ${this.airport.beacons[i.direct].name}`;
    if ('hold' in i) return i.hold ? `hold at ${this.airport.beacons[i.hold].name}` : 'hold at present position';
    return 'control' in i ? `contact ${this.airport.data.radio.control}` : 'tower' in i ? 'contact Tower' : 'go around';
  }
}
const say5 = (n: number) => String(Math.max(1, Math.round(n)));
