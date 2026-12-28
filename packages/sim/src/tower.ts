// One shift as Tower: landings, take-offs and runway crossings. Aircraft taxi by themselves.
import { aboveWake, approachFrame, firstHeading, fromFrame, glideAltitude, oneFinal, pastStart, type Airport } from './airport';
import { goAround, stepAircraft, type Aircraft, type Wind } from './aircraft';
import type { FieldInstruction, TowerInstruction } from './commands';
import { clamp, distance, norm360, turn, NM_M, type Point } from './geo';
import { GroundNet, GroundTraffic, secondsBetween, type Mover, type Path, type Strip, type Route } from './ground';
import { onGround, RADAR_NM, wakeGap } from './rules';
import { FREE_MESSAGES, MAX_LOSSES, minutes, pickMoments, POINTS, Session, spokenRunway, TICK, type Moment, type ShiftLine } from './session';
import { random, tooBigFor, type Fleet } from './traffic';

type Mix = { type: string; weight: number; airlines: string[] }[];
interface Stream { runway: string; flights: number; perHour: number; mix: Mix; include?: { type: string; airline: string }[] }
export interface TowerShiftData { id: string; name: string; position: string; teaches: string; brief: string[]; wind: Wind; seed: number; arrivals: Stream[]; departures: Stream[]; /** The player is Ground: Tower runs itself. */ ground?: boolean; /** The part of the airport to show, where it is not all the runways in use: metres west, east, south and north of the middle. */ view?: number[] }
/** Which airline uses which terminal, and the distances and times Tower works with. linkedNm: how far out a landing on the runway beside must be for a take-off, where that is not takeOffNm. crossings: by landing runway, the taxiways that arrivals may cross the other runway by; an empty name means going round its end. views: the part of the airport to show for each runway, in metres west, east, south and north of the middle. */
export interface TowerRules { terminals: Record<string, string[]>; views: Record<string, number[]>; finalNm: number; takeOffNm: number; linkedNm?: number; slowKt: number; afterSeconds: Record<string, Record<string, number>>; crossings: Record<string, string[]>; allowance: { landedS: number; readyS: number; taxiInS: number; taxiOutS: number } }
/** at: when it should touch down, or be ready at the runway. In a Ground shift, when a departure asks for its pushback. */
export interface TowerPlan { at: number; callsign: string; spoken: string; type: string; runway: string; terminal: string; arriving: boolean; gate: string }

/** Arrivals: final, landing, taxi in, (holding, crossing, taxi in). Departures: stand, push, taxi out, holding, lining up, lined up, rolling, airborne. */
export type Stage = 'final' | 'landing' | 'taxi in' | 'crossing' | 'around' | 'stand' | 'push' | 'taxi out' | 'holding' | 'lining up' | 'lined up' | 'rolling' | 'airborne';
export type Told = 'land' | 'cross' | 'lineUp' | 'takeOff' | 'push' | 'taxi' | 'hold';
export interface TowerFlight {
  a: Aircraft; plan: TowerPlan; stage: Stage; mover?: Mover; /** Shift time by which it should be at its gate, or in the air. Infinity until it has landed, or has reached its runway. */ due: number; /** Its late clock stands still: the rules block its take-off now. */ paused: boolean;
  /** What the player has cleared, from the moment it is sent, and what the crew already acts on. */ told: Set<Told>; acts: Set<Told>;
  /** Name of the holding point or crossing it uses. */ point: string; /** Shift time its stage began. */ since: number; messages: number; queue: { at: number; instructions: FieldInstruction[] }[];
  /** In a Ground shift: what it asks for, the route it has been told but not started, and whether it is in line for its runway. */ asks: 'push' | 'taxi' | null; want: Route | null; reached: boolean;
  /** In a crew's shift: on final, but not handed over yet. */ early?: boolean;
}
export interface TowerLoss { time: number; text: string; /** In a crew's shift: whose it is. */ desk?: 'tower' | 'ground' }

const KT = 0.514444, REPLY = 6, /** Seconds to get moving from a holding point, and to spare when a crossing in front of a landing is cleared. */ START_S = 8, ACROSS_S = 20, LINE_UP_S = 6, /** From the threshold until a landing has slowed down enough for a take-off beside it. */ SLOWED_S = 40, /** Already cleared for take-off, crews start to roll this far before the end of the line-up. */ ROLLING_M = 25;
const inNm = (p: Point): Point => ({ x: p.x / NM_M, y: p.y / NM_M });
/** A take-off counts as a close call when the next landing is less than this many NM outside the rule. */
const CLOSE_NM = 1;
const WAKE_NAME: Record<string, string> = { H: 'heavy ', J: 'super ' };

export interface Gate { id: string; terminal: string; end: Point; longest?: number }
/** Gates where this aircraft fits: free, and with room for its wings beside those that are taken. Its own terminal first, then any. */
export function openGates(gates: Gate[], taken: { gate: string; type: string }[], type: string, terminal: string, fleet: Fleet): Gate[] {
  const used = taken.map(t => ({ at: gates.find(g => g.id === t.gate)?.end, span: fleet[t.type].spanM })), fits = gates.filter(g => !taken.some(t => t.gate === g.id) && fleet[type].lengthM <= (g.longest ?? Infinity) && used.every(u => !u.at || Math.hypot(u.at.x - g.end.x, u.at.y - g.end.y) > (u.span + fleet[type].spanM) / 2 + 4)), own = fits.filter(g => g.terminal === terminal);
  return own.length ? own : fits;
}
/** The terminal an airline uses. */
export const terminalOf = (rules: TowerRules, airline: string) => { const all = Object.keys(rules.terminals); return all.find(t => rules.terminals[t].includes(airline)) ?? all[all.length - 1]; };
/** The flights of one Tower shift. The same shift and seed always give the same list. */
export function makeTowerTraffic(shift: TowerShiftData, airport: Airport, fleet: Fleet, rules: TowerRules, airlines: Record<string, string>, gates: Gate[], seed: number): TowerPlan[] {
  const rnd = random(seed * 4799 + 17), out: TowerPlan[] = [], numbers = new Set<number>();
  /** Seconds a landing needs behind another one, on the same final or one that counts as one with it. */
  const behind = (ahead: { runway: string; wake: string }, me: { runway: string; wake: string }) => ((aboveWake(airport, me.runway, ahead.runway) ? RADAR_NM : wakeGap(ahead.wake, me.wake, airport)) + 0.4) / 140 * 3600;
  /** Later, if need be, until it is clear of everyone already on the final beside its own. */
  const beside = (at: number, runway: string, wake: string) => { for (let again = true; again;) { again = false; for (const o of out) if (o.arriving && o.runway !== runway && oneFinal(airport, o.runway, runway)) { const it = { runway: o.runway, wake: fleet[o.type].wake }, me = { runway, wake }; if (at > o.at - behind(me, it) && at < o.at + behind(it, me)) { at = o.at + behind(it, me); again = true; } } } return at; };
  const stream = (s: Stream, arriving: boolean) => {
    let at = arriving ? 100 + rnd() * 40 : 40 + rnd() * 30, last = 'M'; const must = new Map<number, { type: string; airline: string }>(); for (const f of s.include ?? []) { let i; do i = 2 + Math.floor(rnd() * (s.flights - 3)); while (must.has(i)); must.set(i, f); }
    for (let i = 0; i < s.flights; i++) {
      const fits = s.mix.filter(m => !arriving || !tooBigFor(airport, s.runway, fleet[m.type].wake)); let r = rnd() * fits.reduce((t, m) => t + m.weight, 0); const kind = fits.find(m => (r -= m.weight) < 0) ?? fits[fits.length - 1], forced = must.get(i), type = forced?.type ?? kind.type, airline = forced?.airline ?? kind.airlines[Math.floor(rnd() * kind.airlines.length)];
      let n; do n = 100 + Math.floor(rnd() * 899); while (numbers.has(n)); numbers.add(n); const terminal = terminalOf(rules, airline), wake = fleet[type].wake;
      if (arriving && i) at = Math.max(at, out[out.length - 1].at + behind({ runway: s.runway, wake: last }, { runway: s.runway, wake })); if (arriving) at = beside(at, s.runway, wake); last = wake;
      out.push({ at: Math.round(at), callsign: `${airline}${n}`, spoken: `${airlines[airline]} ${n}`, type, runway: s.runway, terminal, arriving, gate: '' }); at += 3600 / s.perHour * (0.65 + 0.7 * rnd());
    }
  };
  for (const s of shift.departures) stream(s, false); for (const s of shift.arrivals) stream(s, true);
  // Departures already stand at their gates. Arrivals get a free one when they check in.
  for (const p of out) if (!p.arriving) { const list = openGates(gates, out.filter(o => o.gate), p.type, p.terminal, fleet); p.gate = list[Math.floor(rnd() * list.length)].id; }
  return out.sort((a, b) => a.at - b.at);
}

/** One way off the runway and on to the gate. by: the taxiway on which it crosses the next runway. extra: seconds for the exits before it, and for those who wait to cross there. cost: all in all, and until its path is known the least that can be. round: it crosses no runway. */
interface WayOff { exit: number; past: number; by: string | undefined; extra: number; cost: number; ways: number[] | null; path: Path | null; point: string; round: boolean }
/** An arrival on the runway: where it is, how fast, and where it has to go. */
interface Rollout { runway: string; at: Point; past: number; gate: string; v: number; brake: number; half: number }
/** The ways off a runway, best first. At a big airport there can be sixty of them, and nearly always the first one is taken. So each is worked out only once no other can be better: first by the straight line to the gate, then by the ways it uses, and last with its whole path. */
export class WaysOff {
  constructor(private readonly net: GroundNet, private readonly from: Rollout, private list: WayOff[]) { for (const o of list) o.cost = this.rolling(o) + net.atLeast(o.exit, from.gate) + o.extra; }
  /** Seconds to the exit without braking. */
  private rolling(o: WayOff) { return (o.past - this.from.past) / (Math.max(this.from.v, 26) + 0.5); }
  /** The best one, apart from those tried already. */
  best(tried?: Set<WayOff>): WayOff | null {
    for (; ;) { let b: WayOff | null = null; for (const o of this.list) if (!tried?.has(o) && (!b || o.cost < b.cost || o.cost === b.cost && b.path && !o.path)) b = o; if (!b || b.path) return b; this.look(b); }
  }
  /** Finds out more about one of them. It is left out if there is no such way after all. */
  private look(o: WayOff) {
    const { net, from } = this, drop = () => { this.list = this.list.filter(w => w !== o); };
    if (!o.ways) { o.ways = net.wayIn(from.runway, o.exit, from.gate, o.by); if (!o.ways) { drop(); return; } o.cost = this.rolling(o) + net.atLeast(o.exit, from.gate, o.ways) + net.contraflow(from.runway, o.ways) * 0.6 + o.extra; return; }
    const path = net.arrive(from.runway, from.at, o.exit, from.gate, Math.max(from.v, 26) + 0.5, from.brake, from.half, o.by)!, over = path.strips.length > 1; if (over && o.by && !net.crossesBy(path, o.by)) { drop(); return; } // it cannot get to that crossing from this exit
    // Of the ways from one exit that cross nothing, the first will do.
    if (!over) { o.round = true; for (const w of this.list) { if (w === o) break; while (w.exit === o.exit && !w.path && this.list.includes(w)) this.look(w); } if (this.list.slice(0, this.list.indexOf(o)).some(w => w.exit === o.exit && w.round)) { drop(); return; } }
    o.path = path; o.point = over && o.by || ''; o.cost = path.t[path.t.length - 1] + o.extra + (path.v[0] >= from.v * 0.97 ? 0 : 1000) + net.contraflow(from.runway, path.ways) * 0.6;
  }
}

export class Tower extends Session<FieldInstruction> {
  flights: TowerFlight[] = []; losses: TowerLoss[] = []; readonly traffic: GroundTraffic;
  /** Aircraft standing at a gate: departures that have not called yet and arrivals that are done. */
  parked: { callsign: string; type: string; gate: string; until: number }[] = [];
  protected coming: { start: number; plan: TowerPlan; path?: Path; point?: string }[] = [];
  /** Is the player Ground? Then Tower's side of things runs without them. */ get ground() { return false; } /** Does it run by itself now? */ protected get auto() { return this.ground; }
  protected rnd: () => number; protected lastOff = new Map<string, { f: TowerFlight; at: number }>(); protected seen = new Set<string>(); protected finalSeconds = new Map<string, number>();
  /** For the replay: what cost points, the take-offs that came close to the next landing, and the last thing said to each flight. */ protected events: Moment[] = []; protected closeCalls: Moment[] = []; private said = new Map<string, string>();

  constructor(readonly airport: Airport, readonly net: GroundNet, readonly rules: TowerRules, readonly data: TowerShiftData, readonly fleet: Fleet, plans: TowerPlan[], readonly seed: number, readonly realistic: boolean) {
    super(); this.traffic = new GroundTraffic(net); this.traffic.strict = !(this.ground && realistic); this.traffic.patient = !this.ground; this.rnd = random(seed * 104729 + 11); const queued: Record<string, number> = {};
    for (const p of plans) {
      if (p.arriving) { this.coming.push({ start: p.at - this.secondsOnFinal(p), plan: p }); continue; }
      this.planDeparture(p, queued);
    }
    this.coming.sort((a, b) => a.start - b.start);
    // The first departures are already taxiing when the shift starts.
    this.ticks = Math.min(0, Math.floor((this.coming[0]?.start ?? 0) / TICK)); while (this.ticks < 0) { this.arrivals(); for (const f of this.flights) if (!f.mover) this.fly(f); this.taxi(); this.ticks++; }
    this.log = []; for (const f of this.flights) if (f.stage === 'final' || f.stage === 'holding') this.checkIn(f);
  }
  protected planDeparture(p: TowerPlan, queued: Record<string, number>) {
    // Each departure takes the holding point with fewer aircraft before it. Heavy ones need the full runway.
    const half = this.fleet[p.type].lengthM / 2, ways = this.net.waysOut(p.runway, p.gate, half, this.fleet[p.type].wake !== 'M').map(path => ({ path, point: path.names.at(-1)! })), pick = ways.sort((a, b) => (queued[a.point] ?? 0) - (queued[b.point] ?? 0))[0]; queued[pick.point] = (queued[pick.point] ?? 0) + 1;
    this.coming.push({ start: p.at - secondsBetween(pick.path, 0, pick.path.strips[0].hold) - 40, plan: p, ...pick }); this.parked.push({ callsign: p.callsign, type: p.type, gate: p.gate, until: Infinity });
  }
  find(callsign: string | null) { return this.flights.find(f => f.a.callsign === callsign); }
  get waiting() { return this.coming.length; }
  /** Runways in use, from north to south. */
  get runways() { return [...new Set([...this.data.arrivals, ...this.data.departures].map(s => s.runway))].sort((a, b) => this.airport.ends[b].threshold.y - this.airport.ends[a].threshold.y); }
  get planned() { return { arrivals: this.data.arrivals.reduce((s, v) => s + v.flights, 0), departures: this.data.departures.reduce((s, v) => s + v.flights, 0) }; }
  latePoints(f: TowerFlight) { return Math.max(0, Math.floor((this.time - f.due) / 10)) * -POINTS.delayPer10s; }
  /** NM from the threshold of the runway it lands on. */
  out(f: TowerFlight) { return approachFrame(this.airport.ends[f.plan.runway], f.a.pos).along; }
  /** Aircraft in the air on final for a runway, nearest first. */
  final(runway: string) { return this.flights.filter(f => f.stage === 'final' && f.plan.runway === runway).sort((a, b) => this.out(a) - this.out(b)); }
  /** The runway it waits to cross or enter next, if any. */
  ahead(f: TowerFlight): Strip | undefined { const m = f.mover; return m?.path.strips.find(r => !this.landedOn(f, r) && r.s1 + m.half > m.s); }
  /** Is this where it touched down? An arrival's path starts there. Further on, the same runway is one to cross like any other. */
  private landedOn(f: TowerFlight, r: Strip) { return f.plan.arriving && r.runway === f.plan.runway && r.s0 === 0; }
  /** Where it leaves the runway it landed on. */
  protected offAt(m: Mover, runway: string) { return m.path.strips.find(r => r.runway === runway)?.s1 ?? 0; }
  /** The runway it crosses now: the last one whose holding point it may pass. */
  protected across(f: TowerFlight): Strip | undefined { const m = f.mover; return m?.path.strips.filter(r => !this.landedOn(f, r) && r.hold < m.stop).at(-1); }
  /** Metres from where a runway begins. */
  protected past(f: TowerFlight, runway: string) { return pastStart(this.airport.ends[runway], f.a.pos); }
  protected linked(runway: string) { return this.airport.arrivals!.departures.linked[runway]?.runway ?? null; }
  /** How far out the next landing on `lands` must be for a take-off from this runway. */
  needNm(runway: string, lands: string | null) { return lands === runway ? this.rules.takeOffNm : this.rules.linkedNm ?? this.rules.takeOffNm; }

  /** Why this message cannot be sent now, or null when it can. In relaxed mode a clearance that would break a rule is held back too. */
  refuses(callsign: string, instructions: FieldInstruction[]): string | null {
    const f = this.find(callsign); if (!f) return `${callsign} is not with you.`; if (this.over) return 'The shift is over.'; if (!instructions.length) return 'Nothing to send.';
    for (const i of instructions) { const no = this.cannot(f, i, instructions) ?? (this.realistic ? null : this.rule(f, i)); if (no) return no; } return null;
  }
  /** Returns why the message could not be sent, or null once it is on the radio. */
  command(callsign: string, instructions: FieldInstruction[]): string | null {
    const no = this.refuses(callsign, instructions), f = this.find(callsign); if (no || !f) return no;
    this.playerLog.push({ tick: this.ticks, callsign, instructions }); f.messages++; if (f.messages > FREE_MESSAGES) this.add('commands', POINTS.extraCommand);
    this.send(f, instructions); const l = this.newest; if (l?.callsign === callsign) this.said.set(callsign, l.text.slice(l.text.indexOf(', ') + 2).replace(/\.$/, '')); return null;
  }
  /** The last line on the frequency that was just used. */
  protected get newest(): ShiftLine | undefined { return this.log.at(-1); }
  /** The moments for the replay at the end: what cost points, worst first, then the closest calls. */
  get moments() { return pickMoments(this.events, [...this.closeCalls, ...this.stillClose()]); }
  /** Close calls still going on. */
  protected stillClose(): Moment[] { return []; }
  /** The last message to any of these flights, as it was said. */
  protected lastSaid(...ids: string[]) { const last = this.playerLog.filter(p => ids.includes(p.callsign)).at(-1); return last ? `${last.callsign}: ${this.said.get(last.callsign)}` : null; }
  protected moment(m: Partial<Moment> & Pick<Moment, 'kind' | 'a' | 'what' | 'points'>, list = this.events) { list.push({ time: this.time, b: null, gap: null, need: null, vertical: null, detail: null, cause: this.lastSaid(...[m.a, m.b].filter((v): v is string => !!v)), margin: null, ...m }); }
  /** Puts it on the radio. The crew acts after 2 to 6 seconds. */
  protected send(f: TowerFlight, instructions: FieldInstruction[]) {
    for (const i of instructions) { if ('holdPosition' in i) f.told.clear(); for (const k of ['land', 'cross', 'lineUp', 'takeOff'] as const) if (k in i) f.told.add(k); if ('takeOff' in i) f.told.add('lineUp'); }
    this.radio('Tower', `${f.plan.spoken}, ${instructions.map(i => this.phrase(f, i)).join(', ')}.`, f.a.callsign); this.enqueue(f, instructions);
  }
  protected enqueue(f: TowerFlight, instructions: FieldInstruction[]) { f.queue.push({ at: Math.max(this.time + 2 + this.rnd() * (REPLY - 2), f.queue.at(-1)?.at ?? -Infinity), instructions }); }
  /** Tower's own frequency. Ground does not hear it. */
  protected radio(from: ShiftLine['from'], text: string, callsign?: string) { this.write(from, text, callsign); }
  /** Why this crew could not do it at all, whatever the traffic. */
  cannot(f: TowerFlight, i: FieldInstruction, _with: FieldInstruction[] = []): string | null {
    const id = f.a.callsign, waits = f.stage === 'holding', dep = !f.plan.arriving;
    if ('land' in i) return f.stage !== 'final' ? `${id} is not on final.` : f.told.has('land') ? `${id} is already cleared to land.` : null;
    if ('goAround' in i) return f.stage !== 'final' ? `${id} is not on final.` : f.a.phase === 'flare' ? `${id} is landing.` : null;
    if ('cross' in i) return dep || !waits ? `${id} is not waiting to cross a runway.` : f.told.has('cross') ? `${id} is already cleared to cross.` : null;
    if ('lineUp' in i) return !dep || !waits ? `${id} is not waiting at a runway.` : f.told.has('lineUp') ? `${id} is already cleared to line up.` : null;
    if ('takeOff' in i) return !dep || !['holding', 'lining up', 'lined up'].includes(f.stage) ? `${id} is not ready for take-off.` : f.told.has('takeOff') ? `${id} is already cleared for take-off.` : null;
    if (!('holdPosition' in i)) return `${id} taxies by itself.`;
    return f.stage === 'holding' && f.told.size || ['lining up', 'lined up'].includes(f.stage) && f.told.has('takeOff') ? null : `${id} has no clearance to take back.`;
  }
  /** Which runway rule this clearance would break now, or null when it is safe. */
  rule(f: TowerFlight, i: FieldInstruction): string | null { return 'cross' in i ? this.crossRule(f) : 'lineUp' in i ? this.lineUpRule(f) : 'takeOff' in i ? (f.stage === 'holding' ? this.lineUpRule(f, 0) : null) ?? this.takeOffRule(f, REPLY, 2) : null; }

  /** now: it has been cleared and is about to start, so only what is in its way still counts. */
  protected crossRule(f: TowerFlight, now = false) {
    const r = this.ahead(f)!, at = this.pastAt(f.mover!.path, (r.s0 + r.s1) / 2, r.runway);
    for (const o of this.flights) { if (o === f || o.plan.runway !== r.runway) continue; if (o.stage === 'landing' && this.past(o, r.runway) < at + 60) return `${o.a.callsign} has just landed.`; if (o.plan.arriving) continue;
      if ((o.stage === 'rolling' || o.stage === 'airborne') && this.past(o, r.runway) < at + 100) return `${o.a.callsign} is taking off.`; if (o.told.has('takeOff') && ['holding', 'lining up', 'lined up'].includes(o.stage)) return `${o.a.callsign} is cleared for take-off.`; }
    const next = this.final(r.runway)[0], m = f.mover!; if (!next) return null;
    // On the runway it landed on, landings follow each other too closely for the usual distance: there it has to be across in time.
    const soon = now || r.runway === f.plan.runway ? this.out(next) / Math.max(90, next.a.groundSpeed) * 3600 < secondsBetween(m.path, m.s, r.s1 + m.half) + (now ? START_S : REPLY + ACROSS_S) : this.out(next) < this.rules.takeOffNm;
    return soon ? `${next.a.callsign} is about to land.` : null;
  }
  /** After lining up, the crew still needs its take-off clearance: `extra` is the time for that second message. */
  protected lineUpRule(f: TowerFlight, extra = REPLY + 5) {
    const rw = f.plan.runway, at = this.pastAt(f.mover!.path, f.mover!.path.strips[0].s1, rw);
    for (const o of this.flights) { if (o === f) continue; const id = o.a.callsign;
      if (o.plan.runway === rw && !o.plan.arriving && (o.stage === 'lining up' || o.stage === 'lined up' || o.stage === 'holding' && o.told.has('lineUp'))) return `${id} is ${o.stage === 'lined up' ? 'on the runway' : 'lining up'}.`;
      if (o.plan.runway === rw && (o.stage === 'rolling' || o.stage === 'landing') && this.past(o, rw) < at + 60) return `${id} has not passed it yet.`; }
    const next = this.final(rw)[0]; if (next) { const when = this.freeBeside(rw, Math.max(REPLY + this.toLineUp(f), this.freeIn(f)) + extra), gap = this.out(next) - when * next.a.groundSpeed / 3600; if (gap < this.needNm(rw, rw)) return `${next.a.callsign} lands too soon.`; }
    return null;
  }
  /** The first moment from this one on, in seconds from now, when no landing on the runway beside holds up a take-off. */
  protected freeBeside(rw: string, from: number) { const also = this.linked(rw); for (const l of also ? this.final(also) : []) { const v = Math.max(90, l.a.groundSpeed) / 3600; if (from > (this.out(l) - this.needNm(rw, also)) / v) from = Math.max(from, this.out(l) / v + SLOWED_S); } return from; }
  /** Seconds until a landing has left the runway and the take-off before is far enough ahead. */
  protected freeIn(f: TowerFlight) {
    const rw = f.plan.runway, before = this.lastOff.get(rw), down = this.flights.find(o => o.stage === 'landing' && o.plan.runway === rw)?.mover;
    return Math.max(before ? this.spacing(before.f, f) - (this.time - before.at) : 0, down ? secondsBetween(down.path, down.s, this.offAt(down, rw) + down.half) : 0);
  }
  /** Rules for starting the take-off roll. The crew starts between `soon` and `late` seconds from now, plus the time to line up. */
  protected takeOffRule(f: TowerFlight, late: number, soon: number, slack = 0) {
    const rw = f.plan.runway, also = this.linked(rw), up = this.toLineUp(f);
    for (const o of this.flights) { if (o === f) continue; const id = o.a.callsign;
      if (this.crossing(o) === rw || o.stage === 'holding' && o.told.has('cross') && this.ahead(o)?.runway === rw) return `${id} is crossing.`;
      if (o.stage === 'landing' && o.plan.runway === rw) return `${id} is still on the runway.`;
      if (o.stage === 'landing' && o.plan.runway === also && o.a.groundSpeed > this.rules.slowKt) return `${id} is still slowing down on ${also}.`;
      if (o.stage === 'around' && (o.plan.runway === rw || o.plan.runway === also) && this.time - o.since < 60) return `${id} is going around.`; }
    const before = this.lastOff.get(rw); if (before && before.f !== f) { const wait = this.spacing(before.f, f) - (this.time - before.at) - soon - this.toLineUp(f, true); if (wait > 0.5) return `${Math.ceil(wait)} s more behind ${WAKE_NAME[before.f.a.perf.wake] ?? ''}${before.f.a.callsign}.`; }
    for (const r of [rw, also]) { const next = r && this.final(r)[0], need = this.needNm(rw, r); if (!next) continue; const gap = this.out(next) - (late + up) * next.a.groundSpeed / 3600; if (gap < need - slack) return this.out(next) < need ? `${next.a.callsign} is ${Math.max(0, this.out(next)).toFixed(1)} NM from ${r}.` : `${next.a.callsign} will be inside ${need} NM of ${r} by then.`; }
    return null;
  }
  /** Seconds between two take-offs on one runway. */
  protected spacing(ahead: TowerFlight, behind: TowerFlight) { const s = this.rules.afterSeconds; return (s[ahead.a.perf.wake] ?? s.M)[behind.a.perf.wake] ?? 90; }
  /** Seconds until it stands on the runway, ready to roll: what to expect, or the soonest it could be. */
  protected toLineUp(f: TowerFlight, soonest = false) { const m = f.mover; if (!m || f.stage === 'lined up') return 0; return soonest ? secondsBetween(m.path, m.s, m.path.length - m.half - ROLLING_M) * 0.9 : secondsBetween(m.path, m.s, m.path.length - m.half) + (f.stage === 'holding' ? LINE_UP_S : 1); }
  protected pastAt(p: Path, s: number, runway: string) { const i = clamp(Math.round(s / 4), 0, p.x.length - 1); return pastStart(this.airport.ends[runway], inNm({ x: p.x[i], y: p.y[i] })); }
  /** The runway it has started to cross and not yet left. */
  protected crossing(f: TowerFlight) { return f.stage === 'crossing' ? this.across(f)?.runway ?? null : null; }
  protected onStrip(f: TowerFlight, runway: string) { const m = f.mover; return !!m && m.path.strips.some(r => r.runway === runway && m.s + m.half > r.s0 && m.s - m.half < r.s1); }

  /** What is happening on a runway, for the board: who uses it, or how long a take-off may still start. */
  board(runway: string): { text: string; state: 'busy' | 'closed' | 'open' } {
    const on = this.flights.filter(f => f.stage === 'landing' && f.plan.runway === runway || this.crossing(f) === runway || ['lining up', 'lined up', 'rolling'].includes(f.stage) && f.plan.runway === runway);
    const word = { landing: 'is leaving the runway', crossing: 'is crossing', 'lining up': 'is lining up', 'lined up': 'is lined up', rolling: 'is taking off' } as Record<string, string>; const roll = on.find(f => f.stage === 'rolling') ?? on.find(f => f.stage === 'landing') ?? on.find(f => f.stage === 'crossing');
    if (roll) return { text: `${roll.a.callsign} ${word[roll.stage]}`, state: 'busy' }; const up = on[0] ? `${on[0].a.callsign} ${word[on[0].stage]}. ` : '';
    if (!this.data.departures.some(d => d.runway === runway)) { const next = this.final(runway)[0]; return { text: next ? `${next.a.callsign} lands in ${this.clock(this.out(next) / Math.max(90, next.a.groundSpeed) * 3600)}` : 'Free', state: 'open' }; }
    const probe = this.flights.filter(f => f.plan.runway === runway && !f.plan.arriving && ['holding', 'lining up', 'lined up'].includes(f.stage)).sort((a, b) => this.toLineUp(a) - this.toLineUp(b))[0], also = this.linked(runway);
    const why = probe && this.takeOffRule(probe, 0, 0); if (why) return { text: `${up}${/more behind/.test(why) ? `Wait ${why}` : why}`.replace(/\.$/, ''), state: 'closed' };
    const spare = (f: TowerFlight) => this.out(f) - this.needNm(runway, f.plan.runway), next = [runway, also].flatMap(r => r && this.final(r)[0] || []).sort((a, b) => spare(a) - spare(b))[0], closes = next ? spare(next) / next.a.groundSpeed * 3600 : Infinity;
    if (closes <= 0) return { text: `${up}${next.a.callsign} is ${Math.max(0, this.out(next)).toFixed(1)} NM from ${next.plan.runway}`, state: 'closed' }; return { text: `${up}Open for take-off${closes < 300 ? ` for ${this.clock(closes)}` : ''}`, state: 'open' };
  }
  protected clock(s: number) { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }

  step() {
    if (this.over) return; this.arrivals();
    for (const f of this.flights) { while (f.queue[0] && f.queue[0].at <= this.time) this.apply(f, f.queue.shift()!.instructions); if (!f.mover) this.fly(f); }
    this.taxi(); this.ticks++; if (this.ticks % 4 === 0) this.everySecond();
  }
  /** Seconds from the point where arrivals check in to touchdown, found by flying it. */
  protected secondsOnFinal(p: TowerPlan) { const key = `${p.type} ${p.runway}`; let t = this.finalSeconds.get(key); if (t === undefined) { const a = this.onFinal(p); t = 0; while (a.phase !== 'rollout' && t < 900) { stepAircraft(a, this.airport, this.data.wind, TICK); t += TICK; } this.finalSeconds.set(key, t); } return t; }
  protected onFinal(p: TowerPlan): Aircraft {
    const end = this.airport.ends[p.runway], along = this.rules.finalNm, altitude = glideAltitude(this.airport, end, along);
    return { callsign: p.callsign, perf: this.fleet[p.type], pos: fromFrame(end, along, 0), altitude, ias: 180, heading: end.course, bank: 0, vs: -900, groundSpeed: 185, track: end.course, phase: 'glide', cleared: { heading: end.course, altitude: 3000, speed: 180, approach: p.runway } };
  }
  protected arrivals() {
    while (this.coming[0] && this.coming[0].start <= this.time) {
      const c = this.coming.shift()!, p = c.plan, f = this.flight(p);
      if (p.arriving) {
        f.a = this.onFinal(p); f.plan = { ...p, gate: this.freeGate(p) }; this.flights.push(f); this.checkIn(f); continue;
      }
      this.parked = this.parked.filter(k => k.callsign !== p.callsign); this.flights.push(f); this.wake(f, c.path, c.point);
    }
  }
  /** A flight that has just called. Its aircraft is filled in next. */
  protected flight(plan: TowerPlan): TowerFlight { return { a: null!, plan, stage: 'final', due: Infinity, paused: false, told: new Set(), acts: new Set(), point: '', since: this.time, messages: 0, queue: [], asks: null, want: null, reached: false }; }
  /** A departure leaves the parked ones: here it starts to push back and taxi at once. */
  protected wake(f: TowerFlight, path?: Path, point?: string) {
    const p = f.plan, perf = this.fleet[p.type], m = this.traffic.add(p.callsign, path!, perf.lengthM / 2, 0, perf, 0); f.mover = m; m.stop = path!.strips[0].hold; f.point = point!; f.stage = 'taxi out'; f.a = this.standing(p, this.traffic.position(m), m.heading);
  }
  protected standing(p: TowerPlan, at: Point, heading: number): Aircraft {
    const perf = this.fleet[p.type]; return { callsign: p.callsign, perf, pos: inNm(at), altitude: this.airport.ends[p.runway].elevationFt, ias: 0, heading, bank: 0, vs: 0, groundSpeed: 0, track: heading, phase: 'taxi', cleared: { heading: 0, altitude: this.airport.arrivals!.departures.climbFt, speed: perf.maxBelow10000Kt, approach: null } };
  }
  protected checkIn(f: TowerFlight) {
    const p = f.plan, who = `${this.airport.data.radio.tower}, ${p.spoken}${f.a.perf.wake === 'M' ? '' : ` ${WAKE_NAME[f.a.perf.wake].trim()}`}`; this.radio('pilot', p.arriving ? `${who}, ${Math.round(this.out(f))} miles, runway ${spokenRunway(p.runway)}.` : `${who}, holding point ${f.point}, ready for departure.`, p.callsign);
  }
  protected freeGate(p: TowerPlan) {
    const taken = [...this.parked, ...this.flights.filter(f => f.plan.gate).map(f => f.plan)], all = [...this.net.stands.values()], list = openGates(all, taken, p.type, p.terminal, this.fleet); return (list[Math.floor(this.rnd() * list.length)] ?? all.find(g => !taken.some(t => t.gate === g.id))!).id;
  }

  /** Aircraft in the air, on final or just after take-off. */
  protected fly(f: TowerFlight) {
    for (const e of stepAircraft(f.a, this.airport, this.data.wind, TICK)) {
      if (e === 'touchdown') this.touchdown(f); if (e === 'go-around') this.wentAround(f);
      if (e === 'airborne') { f.stage = 'airborne'; f.since = this.time; }
    }
  }
  /** Points for the steps that count for this position. */
  protected done(f: TowerFlight, step: 'landed' | 'at the runway' | 'in the air' | 'at the gate') {
    if (step === 'landed') this.add('landed', POINTS.landed); if (step === 'in the air') this.add('departed', POINTS.departed); if (step === 'in the air' || step === 'at the gate') this.late(f); if (step === 'at the runway') { f.due = this.time + this.rules.allowance.readyS; this.checkIn(f); }
  }
  /** The ways it can take from where it touches down. */
  protected waysFrom(f: TowerFlight) { const { pos, groundSpeed } = f.a; return this.ways(f, { x: pos.x * NM_M, y: pos.y * NM_M }, groundSpeed * KT); }
  protected touchdown(f: TowerFlight, options = this.waysFrom(f)) {
    const a = f.a, rw = f.plan.runway, v = a.groundSpeed * KT;
    a.phase = 'taxi'; a.altitude = this.airport.ends[rw].elevationFt; f.stage = 'landing'; f.since = this.time; f.told.clear(); f.acts.clear(); this.done(f, 'landed');
    f.mover = this.traffic.add(a.callsign, options.best()!.path!, 0, v, a.perf, a.perf.brakingMps2 * 1.15); this.leave(f, options);
    f.due = this.time + secondsBetween(f.mover.path, 0, f.mover.path.length) + (this.ground ? this.rules.allowance.taxiInS : this.rules.allowance.landedS);
  }
  /** Ways off the runway to the gate, best first: the first exit it can slow down for, and the crossing with the shortest line. */
  protected ways(f: TowerFlight, at: Point, v: number): WaysOff {
    const rw = f.plan.runway, a = f.a, brake = a.perf.brakingMps2 * 1.15, past = pastStart(this.airport.ends[rw], inNm(at)), exits = this.net.exits(rw).filter(x => x.past > past + 60 && (x.past - past) * 2 * brake > v * v - 26 ** 2);
    const lines = (this.rules.crossings[rw] ?? [undefined]).map(by => ({ by, wait: 50 * this.flights.filter(o => o !== f && o.point === by && by && (o.stage === 'taxi in' || o.stage === 'landing' || o.stage === 'holding')).length }));
    return new WaysOff(this.net, { runway: rw, at, past, gate: f.plan.gate, v, brake, half: a.perf.lengthM / 2 }, exits.flatMap((x, k) => lines.map(({ by, wait }) => ({ exit: x.way, past: x.past, by, extra: k * 40 + wait, cost: 0, ways: null, path: null, point: '', round: false }))));
  }
  /** Takes the best way that has room beyond the runway. While nothing has, it keeps the best one and looks again. */
  protected leave(f: TowerFlight, options: WaysOff) {
    const m = f.mover!, first = options.best()!, tried = new Set<WayOff>();
    for (let o: WayOff | null = first; o; o = options.best(tried)) { const { strips } = o.path!; this.traffic.reroute(m, o.path!); if (this.traffic.reserve(m, strips[0].s1 + 2 * m.half + 10, true)) { f.point = o.point; m.stop = strips[1]?.hold ?? Infinity; return; } tried.add(o); }
    this.traffic.reroute(m, first.path!); f.point = first.point; m.stop = first.path!.strips[1]?.hold ?? Infinity;
  }

  /** Does this arrival know its way beyond the runway in front of it? Only then can it ask to cross. */
  protected knowsWay(_f: TowerFlight) { return true; }
  protected taxi() {
    this.traffic.step(TICK);
    for (const f of [...this.flights]) { const m = f.mover; if (!m) continue; const a = f.a, p = m.path;
      a.pos = inNm(this.traffic.position(m)); a.heading = a.track = norm360(m.heading); a.groundSpeed = a.ias = m.v / KT;
      const r = this.ahead(f), gap = r ? r.hold - m.half - m.s : Infinity;
      if (f.stage === 'landing') { if (m.s - m.half > this.offAt(m, f.plan.runway)) f.stage = 'taxi in'; else if (!m.held.length && this.ticks % 8 === 0 && m.v < 30) { const o = this.ways(f, this.traffic.position(m), m.v); if (o.best()) this.leave(f, o); } }
      else if (f.stage === 'taxi in' && r && gap < 60 && this.knowsWay(f)) { f.stage = 'holding'; f.since = this.time; if (r.runway === f.plan.runway) f.point = this.net.holdName(p, r); this.radio('pilot', `${f.plan.spoken}, at ${f.point}, request to cross runway ${spokenRunway(r.runway)}.`, a.callsign); }
      else if (f.stage === 'taxi out' && gap < 40) { f.stage = 'holding'; f.since = this.time; this.done(f, 'at the runway'); }
      if (f.stage === 'holding' && f.acts.has('cross') && r && (!this.realistic || this.auto)) { const why = this.crossRule(f, true); if (why) { f.told.delete('cross'); f.acts.delete('cross'); this.radio('pilot', `${f.plan.spoken}, holding position, ${why.replace(/\.$/, '')}.`, a.callsign); } } // it may have waited for room on the other side
      if (f.stage === 'holding' && f.acts.has('cross') && r && this.traffic.reserve(m, r.s1 + 2 * m.half + 8, true)) { f.stage = 'crossing'; m.stop = p.strips.find(s => s.s0 > r.s1)?.hold ?? Infinity; f.acts.delete('cross'); f.told.delete('cross'); } // never starts unless there is room on the other side
      else if (f.stage === 'crossing' && m.s - m.half > (this.across(f)?.s1 ?? 0)) { f.stage = 'taxi in'; if (this.across(f)?.runway === f.plan.runway) f.point = this.net.crossing(p) ?? ''; }
      else if (f.stage === 'holding' && f.acts.has('lineUp')) { f.stage = 'lining up'; m.stop = Infinity; }
      if (f.stage === 'lining up' && p.length - m.half - m.s < (f.acts.has('takeOff') ? ROLLING_M : 0.5) && Math.abs(turn(a.heading, this.airport.ends[f.plan.runway].course)) < 4) { f.stage = 'lined up'; f.since = this.time; }
      if (f.stage === 'lined up' && f.acts.has('takeOff')) this.roll(f);
      if (f.plan.arriving && f.stage === 'taxi in' && p.length - m.half - m.s < 0.5) { this.traffic.remove(m); this.flights = this.flights.filter(o => o !== f); this.parked.push({ callsign: a.callsign, type: a.perf.type, gate: f.plan.gate, until: this.time + 600 }); this.done(f, 'at the gate'); }
    }
  }
  protected roll(f: TowerFlight) {
    const a = f.a, rw = f.plan.runway, broken = this.takeOffRule(f, 0, 3, 0.2); // a little less than the rule, since crews take a moment longer or shorter
    const careful = !this.realistic || this.auto; if (broken && careful) { f.told.delete('takeOff'); f.acts.delete('takeOff'); this.radio('pilot', `${f.plan.spoken}, holding position, ${broken.replace(/\.$/, '')}.`, a.callsign); return; }
    if (broken) this.lose(`${a.callsign} started its take-off too early: ${broken}`, `off ${a.callsign}`, [a.callsign, ...(broken.match(/\b[A-Z]{3}\d+\b/g) ?? [])], `${a.callsign} started its take-off too early`);
    else if (!this.auto) this.closeTakeOff(f);
    const v = f.mover!.v / KT; this.traffic.remove(f.mover!); f.mover = undefined; f.stage = 'rolling'; f.since = this.time; this.lastOff.set(rw, { f, at: this.time }); a.phase = 'takeoff'; a.groundSpeed = a.ias = v; a.heading = a.track = this.airport.ends[rw].course; a.takeoff = { runway: rw, seconds: this.airport.arrivals!.departures.watchS ?? 90 }; a.cleared.heading = firstHeading(this.airport, rw);
  }

  protected apply(f: TowerFlight, instructions: FieldInstruction[]) {
    const done: string[] = []; for (const i of instructions) {
      const late = 'land' in i && f.stage !== 'final' || 'goAround' in i && (f.stage !== 'final' || f.a.phase === 'flare') || ('cross' in i || 'lineUp' in i) && f.stage !== 'holding' || 'takeOff' in i && !['holding', 'lining up', 'lined up'].includes(f.stage) || 'holdPosition' in i && ['rolling', 'airborne', 'crossing'].includes(f.stage);
      if (late) { done.push('unable'); continue; } done.push(this.phrase(f, i));
      for (const k of ['land', 'cross', 'lineUp', 'takeOff'] as const) if (k in i && f.told.has(k)) f.acts.add(k); if ('takeOff' in i && f.told.has('takeOff')) f.acts.add('lineUp'); if ('holdPosition' in i) f.acts.clear();
      if ('goAround' in i) { goAround(f.a, this.airport, 'as instructed'); this.wentAround(f); return; }
    }
    const text = done.join(', '); this.radio('pilot', `${text[0].toUpperCase()}${text.slice(1)}, ${f.plan.spoken}.`, f.a.callsign);
  }
  /** A take-off that started with the next landing less than CLOSE_NM outside the rule. */
  private closeTakeOff(f: TowerFlight) {
    const rw = f.plan.runway, id = f.a.callsign;
    for (const r of [rw, this.linked(rw)]) { const next = r && this.final(r)[0], need = this.needNm(rw, r); if (!next) continue; const d = this.out(next); if (d - need >= CLOSE_NM) continue;
      this.moment({ kind: 'close', a: id, b: next.a.callsign, gap: d, need, what: `${id} took off with ${next.a.callsign} ${d.toFixed(1)} NM out`, detail: `${id} started its take-off with ${next.a.callsign} ${d.toFixed(1)} NM from ${r}, ${(d - need).toFixed(1)} NM more than the ${need} NM needed.`, points: 0, margin: d - need }, this.closeCalls); }
  }
  protected wentAround(f: TowerFlight) { f.stage = 'around'; f.since = this.time; f.told.clear(); f.acts.clear(); this.add('goAround', POINTS.goAround); if (!this.ground) this.moment({ kind: 'goAround', a: f.a.callsign, what: `${f.a.callsign} went around: ${f.a.missed!.reason}`, points: POINTS.goAround }); this.write('pilot', `Going around, ${f.a.missed!.reason}, ${f.plan.spoken}.`, f.a.callsign); }
  protected late(f: TowerFlight) { const n = this.latePoints(f); if (n) { this.add('delay', -n); this.moment({ kind: 'late', a: f.a.callsign, time: f.due, what: `${f.a.callsign} was ${minutes(this.time - f.due)} late`, points: -n, cause: null }); } }
  protected lose(text: string, key: string, ids: string[], what: string) { if (this.seen.has(key)) return; this.seen.add(key); this.losses.push({ time: this.time, text }); this.moment({ kind: 'loss', a: ids[0], b: ids[1] ?? null, what, detail: text, points: POINTS.loss }); this.add('loss', POINTS.loss); this.write('alert', text); if (this.losses.length >= MAX_LOSSES) this.over = 'losses'; }

  protected everySecond() {
    this.parked = this.parked.filter(p => p.until > this.time);
    for (const f of [...this.flights]) {
      const a = f.a;
      if (f.stage === 'final') { const along = this.out(f), eta = along / Math.max(60, a.groundSpeed) * 3600, why = !f.acts.has('land') && along < 1.5 ? 'no landing clearance' as const : along < 1 && a.phase !== 'flare' && this.busyFor(f) > Math.max(0, eta - 2) ? 'runway still occupied' as const : null; if (why) { goAround(a, this.airport, why); this.wentAround(f); } }
      if (f.stage === 'airborne' && a.altitude > 1500) { this.done(f, 'in the air'); this.radio('Tower', `${f.plan.spoken}, contact ${this.airport.data.radio.departure}.`, a.callsign); this.flights = this.flights.filter(o => o !== f); }
      if (f.stage === 'around' && this.time - f.since > 75) this.again(f);
      f.paused = this.blocked(f); if (f.paused) f.due++;
    }
    this.incursions(); if (!this.over && this.empty) this.over = 'complete';
  }
  /** Is there nothing left to do? */
  protected get empty() { return !this.coming.length && !this.flights.length; }
  /** Is it at its runway, but could not be cleared for take-off now without breaking a rule? Then waiting is not the player's fault. */
  protected blocked(f: TowerFlight) { return !f.plan.arriving && f.due < Infinity && ['holding', 'lining up', 'lined up'].includes(f.stage) && !f.told.has('takeOff') && !!this.rule(f, { takeOff: true }); }
  /** Arrival takes a missed approach back and brings it round again, into the next gap that is long enough. */
  protected again(f: TowerFlight) {
    this.flights = this.flights.filter(o => o !== f); const p = f.plan, t = this.secondsOnFinal(p), others = [...this.flights.filter(o => o.stage === 'final' && o.plan.runway === p.runway).map(o => this.time + this.out(o) / 145 * 3600), ...this.coming.filter(c => c.plan.arriving && c.plan.runway === p.runway).map(c => c.plan.at)]; let at = this.time + t + 240;
    while (others.some(o => Math.abs(o - at) < 150)) at += 10; this.coming.push({ start: at - t, plan: { ...p, at, gate: '' } }); this.coming.sort((x, y) => x.start - y.start);
  }
  /** Seconds until the runway is clear for this landing. */
  protected busyFor(f: TowerFlight) {
    const rw = f.plan.runway; let t = 0; for (const o of this.flights) { if (o === f) continue; const m = o.mover, mine = o.plan.runway === rw;
      if (mine && (o.stage === 'lining up' || o.stage === 'lined up')) return Infinity; if (mine && o.stage === 'rolling') t = Math.max(t, (o.a.perf.approachKt + 5 - o.a.groundSpeed) * KT / 1.9);
      if (m && (mine && o.stage === 'landing' || this.crossing(o) === rw)) { const r = o.stage === 'landing' ? m.path.strips.find(r => r.runway === rw)! : this.across(o)!; t = Math.max(t, m.v < 0.5 && m.still > 4 ? Infinity : secondsBetween(m.path, m.s, r.s1 + m.half)); } } return t;
  }
  /** Someone on the runway in front of an aircraft taking off or landing. */
  protected incursions() {
    for (const fast of this.flights) { const rw = fast.plan.runway, speed = fast.a.groundSpeed, down = fast.stage === 'rolling' || fast.stage === 'landing'; if (!down || speed < 60) continue; const at = this.past(fast, rw);
      for (const o of this.flights) { if (o === fast || !onGround(o.a) || !this.usesNow(o, rw)) continue; const gap = this.past(o, rw) - at; if (gap < 0 || o.stage === 'rolling' && o.a.groundSpeed > speed - 5) continue;
        this.lose(`Runway incursion: ${o.a.callsign} was on ${rw} in front of ${fast.a.callsign}.`, `in ${[o.a.callsign, fast.a.callsign].sort().join(' ')}`, [o.a.callsign, fast.a.callsign], `Runway incursion on ${rw}`);
        if (distance(o.a.pos, fast.a.pos) * NM_M < (o.a.perf.lengthM + fast.a.perf.lengthM) / 2 + 5) { this.over = 'collision'; this.write('alert', `${o.a.callsign} and ${fast.a.callsign} collided on runway ${rw}.`); } } }
  }
  protected usesNow(f: TowerFlight, rw: string) { return f.mover ? this.onStrip(f, rw) : f.plan.runway === rw && f.stage === 'rolling'; }

  protected phrase(f: TowerFlight, i: FieldInstruction): string {
    const rw = spokenRunway(f.plan.runway); if ('land' in i) return `runway ${rw}, cleared to land`; if ('cross' in i) return `cross runway ${spokenRunway(this.ahead(f)?.runway ?? '')}`;
    return 'lineUp' in i ? `line up and wait runway ${rw}` : 'takeOff' in i ? `runway ${rw}, cleared for take-off` : 'goAround' in i ? 'go around' : 'hold position';
  }
}
/** Keeps the runways moving by itself: landings first, then take-offs, then crossings, and only what breaks no rule. */
export function runRunways(s: Tower, say: (f: TowerFlight, i: TowerInstruction) => boolean) {
  for (const r of s.runways) for (const f of s.final(r)) if (s.out(f) < 8) say(f, { land: true });
  const ready = s.flights.filter(f => !f.plan.arriving && ['holding', 'lining up', 'lined up'].includes(f.stage)).sort((a, b) => (a.stage === 'holding' ? 1 : 0) - (b.stage === 'holding' ? 1 : 0) || a.since - b.since);
  const crossing = s.flights.filter(f => f.plan.arriving && f.stage === 'holding' && !f.told.has('cross')), off = new Set<string>(), up = new Set<string>();
  for (const f of ready) { if (off.has(f.plan.runway) || crossing.some(c => s.time - c.since > 70 && s.ahead(c)?.runway === f.plan.runway) && f.stage !== 'lined up') continue; if (say(f, { takeOff: true })) off.add(f.plan.runway); }
  for (const f of crossing) say(f, { cross: true });
  for (const f of ready) if (!up.has(f.plan.runway) && say(f, { lineUp: true })) up.add(f.plan.runway);
}
