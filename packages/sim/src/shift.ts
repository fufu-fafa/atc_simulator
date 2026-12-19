// One shift as Jakarta Arrival: many aircraft, their crews, the separation rules and the score.
import { approachFrame, type Airport } from './airport';
import { clearVisual, copyAircraft, goAround, stepAircraft, trueAirspeed, type Aircraft, type AircraftEvent } from './aircraft';
import type { Instruction } from './commands';
import { bearing, distance, move, norm360, turn } from './geo';
import { check, established, findAlerts, onGround, wakeGap, type Alert } from './rules';
import { TICK } from './sim';
import { random, tooBigFor, type Arrival, type Departure, type Fleet, type Plan, type ShiftData } from './traffic';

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
}
export interface ShiftLine { time: number; from: 'Arrival' | 'Tower' | 'pilot' | 'note' | 'alert'; text: string; callsign?: string }
/** A time the minimum was broken, for the summary. */
export interface Loss { time: number; a: string; b: string; gap: number; need: number; vertical: number; cause: string | null }
export type ScoreKind = 'landed' | 'departed' | 'tight' | 'delay' | 'commands' | 'goAround' | 'loss' | 'left';
export interface PlayerEntry { tick: number; callsign: string; instructions: Instruction[] }

const POINTS = { landed: 100, departed: 100, tight: 50, delayPer10s: -1, extraCommand: -5, goAround: -150, loss: -500, left: -150 };
const FREE_MESSAGES = 6, MAX_LOSSES = 3, RUNWAY_SECONDS = 67, EDGE_NM = 65;
const ft = (n: number) => `${n.toLocaleString('en-US')} feet`, spokenRunway = (r: string) => r.replace('L', ' left').replace('R', ' right');

export class Shift {
  ticks = 0; flights: Flight[] = []; log: ShiftLine[] = []; alerts: Alert[] = []; losses: Loss[] = [];
  over: 'complete' | 'losses' | null = null;
  score: Record<ScoreKind, { count: number; points: number }> = { landed: z(), departed: z(), tight: z(), delay: z(), commands: z(), goAround: z(), loss: z(), left: z() };
  /** Every player command with its tick: the same list on the same seed gives the same shift. */
  playerLog: PlayerEntry[] = [];
  private lastOff: { f: Flight; at: number } | null = null; private ready: Departure[];
  private coming: Arrival[]; private rnd: () => number; private open = new Map<string, { loss: Loss; clear: number }>(); private said = new Map<string, string>();

  constructor(readonly airport: Airport, readonly data: ShiftData, readonly fleet: Fleet, traffic: Arrival[], readonly seed: number, readonly realistic: boolean, departures: Departure[] = []) {
    this.coming = [...traffic]; this.ready = [...departures]; this.rnd = random(seed * 104729 + 7);
  }
  get time() { return this.ticks * TICK; }
  get waiting() { return this.coming.length; }
  /** Departures waiting at the runway, first in line first. */
  get queue() { return this.ready.filter(d => d.at <= this.time); }
  get total() { return Math.round(Object.values(this.score).reduce((s, v) => s + v.points, 0)); }
  find(callsign: string | null) { return this.flights.find(f => f.a.callsign === callsign); }
  frame(f: Flight) { return approachFrame(this.airport.ends[f.a.cleared.approach ?? f.runway], f.a.pos); }
  magnetic(t: number) { return Math.round(norm360(t - this.airport.data.variationDeg)) || 360; }
  /** Points lost so far, one for every full 10 seconds after the due time, or that landing now would lose. */
  latePoints(f: Flight) { return Math.max(0, Math.floor(((f.touchdown ?? this.time) - f.due) / 10)) * -POINTS.delayPer10s; }
  /** Aircraft in line for one runway, nearest first. */
  line(runway: string) { return this.flights.filter(f => established(f.a) && f.a.cleared.approach === runway).sort((p, q) => this.frame(p).along - this.frame(q).along); }

  /** Returns why the message could not be sent, or null once it is on the radio. */
  command(callsign: string, instructions: Instruction[]): string | null {
    const f = this.find(callsign); if (!f) return `${callsign} is not on the radar.`; if (this.over) return 'The shift is over.';
    if (f.a.phase === 'takeoff') return `${callsign} is still on the runway.`;
    if (f.a.phase === 'flare' || onGround(f.a)) return `${callsign} is landing.`;
    if (f.tower && !instructions.every(i => 'goAround' in i)) return `${callsign} is with Tower now. Only a go-around (GA) will reach it.`;
    if (!instructions.length) return 'Nothing to send.';
    this.playerLog.push({ tick: this.ticks, callsign, instructions }); f.messages++;
    if (f.messages > FREE_MESSAGES) this.add('commands', POINTS.extraCommand);
    const text = instructions.map(i => this.phrase(f, i)).join(', ');
    this.write('Arrival', `${f.plan.spoken}, ${text}.`, callsign); this.said.set(callsign, text);
    // Crews answer and start to act after 2 to 6 seconds, in the order they were told.
    f.queue.push({ at: Math.max(this.time + 2 + this.rnd() * 4, f.queue.at(-1)?.at ?? 0), instructions });
    return null;
  }

  step() {
    if (this.over) return;
    while (this.coming[0] && this.coming[0].at <= this.time) this.spawn(this.coming.shift()!);
    if (this.ready.length && this.ticks % 4 === 0 && !this.blocked()) this.takeOff(this.ready.shift()!);
    for (const f of this.flights) {
      while (f.queue[0] && f.queue[0].at <= this.time) this.apply(f, f.queue.shift()!.instructions);
      for (const e of stepAircraft(f.a, this.airport, this.data.wind, TICK, this.realistic)) this.onEvent(f, e);
    }
    this.ticks++;
    if (this.ticks % 4 === 0) this.everySecond();
  }

  private spawn(p: Arrival) {
    const e = this.airport.arrivals!.entries.find(e => e.id === p.entry)!, b = this.airport.beacons[e.beacon], home = { x: 0, y: 0 }, heading = bearing(b, home);
    const a: Aircraft = { callsign: p.callsign, perf: this.fleet[p.type], pos: move(home, bearing(home, b), e.rangeNm), altitude: p.altitudeFt, ias: p.ias, heading, bank: 0, vs: 0, groundSpeed: trueAirspeed(p.ias, p.altitudeFt), track: heading, phase: 'vectors', cleared: { heading, altitude: p.altitudeFt, speed: p.ias, approach: null } };
    this.flights.push({ a, plan: p, due: this.time + e.minutes * 60 * (280 / p.ias), runway: p.runway, tower: false, asked: false, sighted: false, messages: 0, touchdown: null, queue: [] });
    const size = { H: ' heavy', J: ' super' }[a.perf.wake] ?? '';
    this.write('pilot', `Jakarta Arrival, ${p.spoken}${size}, ${this.level(p.altitudeFt)}, inbound from ${b.name}.`, p.callsign);
  }

  /** Why Tower cannot let the next departure go yet, or null when it can. */
  blocked(): string | null {
    const d = this.queue[0]; if (!d) return 'No one is waiting';
    const end = this.airport.ends[d.runway], link = this.airport.arrivals!.departures.linked[d.runway], last = this.lastOff;
    if (last && !last.f.gone) { const wait = last.f.a.perf.wake === 'J' ? 180 : last.f.a.perf.wake === 'H' ? 120 : 90; if (this.time - last.at < wait || distance(last.f.a.pos, end.threshold) < wakeGap(last.f.a.perf.wake, this.fleet[d.type].wake) + 1) return `${last.f.a.callsign} has just left`; }
    if (link) {
      const next = this.line(link.runway).find(f => !onGround(f.a)); if (next && this.frame(next).along < link.nm) return `${next.a.callsign} is landing on ${link.runway}`;
      const missed = this.flights.find(f => f.a.missed?.runway === link.runway); if (missed) return `${missed.a.callsign} is going around`;
    }
    const ahead = move(end.far, end.course, 3), near = this.flights.find(f => !f.exit && !onGround(f.a) && !established(f.a) && f.a.altitude < 6000 && distance(f.a.pos, ahead) < 4); // traffic where it would climb
    return near ? `${near.a.callsign} is in the way` : null;
  }
  private takeOff(d: Departure) {
    const { departures } = this.airport.arrivals!, end = this.airport.ends[d.runway], exit = departures.exits.find(e => e.id === d.exit)!, perf = this.fleet[d.type];
    const a: Aircraft = { callsign: d.callsign, perf, pos: move(end.threshold, end.course, 0.05), altitude: end.elevationFt, ias: 0, heading: end.course, bank: 0, vs: 0, groundSpeed: 0, track: end.course, phase: 'takeoff', takeoff: { runway: d.runway, seconds: 90 }, cleared: { heading: end.course, altitude: departures.climbFt, speed: perf.maxBelow10000Kt, approach: null } };
    const f: Flight = { a, plan: d, due: d.at + exit.minutes * 60, exit: exit.beacon, runway: d.runway, tower: false, asked: false, sighted: false, messages: 0, touchdown: null, queue: [] };
    this.flights.push(f); this.lastOff = { f, at: this.time }; this.write('Tower', `${d.spoken}, runway ${spokenRunway(d.runway)}, cleared for take-off.`, d.callsign);
  }
  /** Why a departure cannot go to Control yet, or null when it can. */
  notReady(f: Flight): string | null {
    const a = f.a, h = this.airport.arrivals!.departures.handoff, exit = this.airport.beacons[f.exit!];
    if (Math.hypot(a.pos.x, a.pos.y) < h.nm) return `we are not ${h.nm} miles out yet`; if (a.altitude < h.altitudeFt - 50) return `we are still below ${ft(h.altitudeFt)}`;
    if (Math.abs(turn(a.track, bearing(a.pos, exit))) > 30) return `we are not flying towards ${exit.name}`;
    return this.alerts.some(v => v.a === a.callsign || v.b === a.callsign) ? 'there is traffic close to us' : null;
  }

  /** The crew acts on a message: what they can do they read back, the rest they refuse and say why. */
  private apply(f: Flight, instructions: Instruction[]) {
    const a = f.a, done: string[] = [], refused: string[] = [];
    if (a.phase === 'flare' || onGround(a)) return; // too late: they are landing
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
    if ('approach' in i) { if (!this.data.runways.includes(i.approach)) return `runway ${spokenRunway(i.approach)}, it is not in use`; if (tooBigFor(this.airport, i.approach, p.wake)) return `runway ${spokenRunway(i.approach)}, it cannot take our size`;
      if (this.isVisual(i.approach) && !(established(a) && a.cleared.approach === i.approach)) { const why = clearVisual(copyAircraft(a), this.airport, i.approach, this.data.visibilityNm); if (why) return `visual approach runway ${spokenRunway(i.approach)}, ${why}`; } }
    if (f.exit && 'approach' in i) return 'to land, we are departing'; if (f.exit && 'tower' in i) return 'Tower, we have just left them';
    if ('control' in i) { if (!f.exit) return 'Control, we are landing here'; const why = this.notReady(f); if (why) return `Control, ${why}`; }
    if ('tower' in i) { if (!established(a)) return 'Tower, we are not on final yet'; if (this.frame(f).along > 15) return 'Tower, we are still more than 15 miles out'; }
    if ('goAround' in i && !established(a)) return 'to go around, we are not on final';
    return null;
  }
  private act(f: Flight, i: Instruction): string {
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
    if ('tower' in i) { f.tower = true; this.write('Tower', `${f.plan.spoken}, runway ${spokenRunway(c.approach!)}, cleared to land.`, a.callsign); }
    if ('control' in i) { f.gone = true; this.add('departed', POINTS.departed); this.late(f); return ', goodbye'; }
    if ('goAround' in i) { goAround(a, this.airport, 'as instructed'); this.wentAround(f); }
    return '';
  }
  private terrainAhead(a: Aircraft, altitude: number) {
    return this.airport.terrain.find(t => altitude < t.minimumFt && [0, 30, 60, 90].some(s => distance(move(a.pos, a.track, a.groundSpeed / 3600 * s), t) < t.radiusNm));
  }

  private onEvent(f: Flight, e: AircraftEvent) {
    const a = f.a, say = f.plan.spoken, id = a.callsign;
    if (e === 'localizer') this.write('pilot', `Established on final runway ${spokenRunway(a.cleared.approach!)}, ${say}.`, id);
    if (e === 'missed-localizer') this.write('pilot', `We crossed final at too steep an angle to turn on, ${say}. Request a heading back.`, id);
    if (e === 'over-fix') this.write('pilot', `Over the fix, continuing heading ${String(this.magnetic(a.heading)).padStart(3, '0')}, ${say}.`, id);
    if (e === 'airborne') this.write('pilot', `Jakarta Departure, ${say}, airborne, climbing to ${this.level(a.cleared.altitude)}, for ${this.airport.beacons[f.exit!].name}.`, id);
    if (e === 'go-around') this.wentAround(f);
    if (e === 'touchdown') {
      f.touchdown = this.time; this.add('landed', POINTS.landed);
      this.late(f);
      const spare = f.spacing && f.spacing.gap - f.spacing.need; if (spare !== undefined && spare >= -0.05 && spare <= 0.5) this.add('tight', Math.round(POINTS.tight * (1 - Math.max(0, spare) / 0.5 / 2)));
      const next = this.line(a.cleared.approach!).find(v => v !== f); if (next) next.spacing = { gap: distance(a.pos, next.a.pos), need: wakeGap(a.perf.wake, next.a.perf.wake) };
    }
  }
  private late(f: Flight) { const n = this.latePoints(f); if (n) this.add('delay', -n); }
  private wentAround(f: Flight) {
    f.tower = f.asked = f.sighted = false; f.spacing = undefined; this.add('goAround', POINTS.goAround);
    this.write('pilot', `Going around, ${f.a.missed!.reason}, ${f.plan.spoken}. Climbing to 3,000 feet.`, f.a.callsign);
  }

  private everySecond() {
    for (const f of this.flights) {
      const a = f.a; if (f.exit && !f.asked && !onGround(a) && !this.notReady(f)) { f.asked = true; this.write('pilot', `${f.plan.spoken}, passing ${this.level(Math.round(a.altitude / 100) * 100)}, ready for Control.`, a.callsign); }
      if (!established(a)) { this.avoidTerrain(f); this.lookForRunway(f); continue; }
      const along = this.frame(f).along, runway = a.cleared.approach!;
      if (!f.tower && along < 5 && !f.asked) { f.asked = true; this.write('pilot', `${say5(along)} miles from the runway, ${f.plan.spoken}, ready for Tower.`, a.callsign); }
      const landing = this.flights.find(o => o !== f && o.touchdown !== null && o.a.cleared.approach === runway), left = landing ? RUNWAY_SECONDS - (this.time - landing.touchdown!) : 0;
      // At 1 NM there are about 25 seconds left: go around unless the runway will be clear by then.
      const why = !f.tower && along < 1.5 ? 'no landing clearance' as const : along < 1 && along > 0 && a.phase !== 'flare' && left > along / Math.max(60, a.groundSpeed) * 3600 ? 'runway still occupied' as const : null;
      if (why) { goAround(a, this.airport, why); this.wentAround(f); }
    }
    for (const f of this.flights) if (!onGround(f.a) && Math.hypot(f.a.pos.x, f.a.pos.y) > EDGE_NM) { this.add('left', POINTS.left); this.write('alert', `${f.a.callsign} has left your airspace.`, f.a.callsign); f.touchdown = -Infinity; }
    this.flights = this.flights.filter(f => !f.gone && f.touchdown === null || f.touchdown !== null && ( f.a.phase !== 'stopped' && f.touchdown !== -Infinity || this.time - f.touchdown < RUNWAY_SECONDS));
    this.separate();
    if (!this.over && !this.coming.length && !this.ready.length && !this.flights.length) this.over = 'complete';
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
    this.alerts = findAlerts(this.flights.map(f => f.a), this.airport, this.data.wind, this.realistic);
    for (const r of this.alerts.filter(v => v.level === 'red')) {
      const key = `${r.a} ${r.b}`, now = this.open.get(key);
      if (now) { now.clear = 0; if (r.gap < now.loss.gap) Object.assign(now.loss, { gap: r.gap, need: r.need, vertical: r.vertical }); continue; }
      const last = this.playerLog.filter(p => p.callsign === r.a || p.callsign === r.b).at(-1);
      const loss: Loss = { time: this.time, a: r.a, b: r.b, gap: r.gap, need: r.need, vertical: r.vertical, cause: last ? `${last.callsign}: ${this.said.get(last.callsign)}` : null };
      this.open.set(key, { loss, clear: 0 }); this.losses.push(loss); this.add('loss', POINTS.loss);
      this.write('alert', `Separation lost: ${r.a} and ${r.b}, ${r.gap.toFixed(1)} NM apart, ${r.need} NM needed.`);
      if (this.losses.length >= MAX_LOSSES) this.over = 'losses';
    }
    // A pair must stay clear for 15 seconds before it can count as a new loss.
    for (const [key, o] of this.open) { const [a, b] = key.split(' ').map(c => this.find(c)); if (!a || !b || !check(a.a, b.a, this.airport)?.broken && ++o.clear > 15) this.open.delete(key); }
  }

  private level(v: number) { return v > this.airport.data.transitionAltitudeFt ? `flight level ${Math.round(v / 100)}` : ft(v); }
  private phrase(f: Flight, i: Instruction): string {
    const a = f.a;
    if ('heading' in i) { const t = turn(a.heading, i.heading); return `${Math.abs(t) < 2 ? 'fly' : t > 0 ? 'turn right' : 'turn left'} heading ${String(this.magnetic(i.heading)).padStart(3, '0')}`; }
    if ('altitude' in i) return `${Math.abs(i.altitude - a.altitude) < 100 ? 'maintain' : i.altitude < a.altitude ? 'descend to' : 'climb to'} ${this.level(i.altitude)}`;
    if ('speed' in i) return `speed ${i.speed} knots`;
    if ('approach' in i) return `cleared ${this.airport.arrivals!.approaches[i.approach]?.kind ?? 'ILS'} approach runway ${spokenRunway(i.approach)}`;
    if ('direct' in i) return `direct ${this.airport.beacons[i.direct].name}`;
    if ('hold' in i) return i.hold ? `hold at ${this.airport.beacons[i.hold].name}` : 'hold at present position';
    return 'control' in i ? 'contact Jakarta Control' : 'tower' in i ? 'contact Tower' : 'go around';
  }
  private add(k: ScoreKind, points: number) { this.score[k].count++; this.score[k].points += points; }
  private write(from: ShiftLine['from'], text: string, callsign?: string) { this.log.push({ time: this.time, from, text, callsign }); }
}
const z = () => ({ count: 0, points: 0 });
const say5 = (n: number) => String(Math.max(1, Math.round(n)));
