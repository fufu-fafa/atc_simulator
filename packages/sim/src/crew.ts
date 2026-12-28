// One shift for a whole crew: Radar, Tower and Ground each have a desk and a frequency of their own, and the same aircraft go from one to the next.
// A desk without a player runs by itself, and earns and costs nothing. Everything in the air is flown by the radar shift, everything on the ground moves on the field.
import { fromFrame, glideAltitude, otherEnd, takeOffsApart, type Airport } from './airport';
import { trueAirspeed, type Aircraft, type AircraftEvent } from './aircraft';
import type { FieldInstruction, GroundInstruction, Instruction } from './commands';
import { distance, move, turn } from './geo';
import type { GroundNet } from './ground';
import { Ground, isGround } from './ground-control';
import { established, onGround, wakeGap } from './rules';
import { MAX_LOSSES, minutes, pickMoments, POINTS, type Moment, type ScoreKind, type Session, type ShiftLine, TICK } from './session';
import { Shift, type Flight, type Loss } from './shift';
import { openGates, terminalOf, type TowerFlight, type TowerPlan, type TowerRules } from './tower';
import { allRunways, makeDepartures, makeTraffic, newTakeOffs, random, takeOffRunways, takeOffsAt, takesOffFrom, tooBigFor, type Arrival, type Departure, type Fleet, type ShiftData } from './traffic';

export type Desk = 'radar' | 'tower' | 'ground';
export const DESKS: Desk[] = ['radar', 'tower', 'ground'];
/** What a desk said and when, or that a player took it or left it: the same list on the same seed gives the same shift. */
export interface CrewEntry { tick: number; desk: Desk; callsign: string; instructions: (Instruction | FieldInstruction)[]; /** Only where a desk changes hands: has a player got it now? */ on?: boolean }
/** What a radar shift needs besides its own traffic to keep three desks busy. waiting: departures already at their runway when the shift begins. landing: how many aircraft the crew before has left on final, at most. */
export interface CrewExtra { waiting: number; landing: number; /** Where the radar shift has none. */ departures?: ShiftData['departures']; brief: string[] }
export interface CrewTraffic { arrivals: Arrival[]; /** at: when it asks for its pushback. Before 0 for those that wait at their runway when the shift begins. */ departures: Departure[]; /** On final at the start, nearest first, and how far out. */ landing: { plan: Arrival; along: number }[] }

/** OPENING_S: how long before the shift the first departures begin to move. TAXI_S: from asking for a pushback to the runway, more or less. NEW_FROM_S: departures at the runway this soon before a change already go to the new one. */
const OPENING_S = 900, TAXI_S = 480, NEW_FROM_S = 240;
/** On final, Tower sees everyone from here on. FIRST_NM, FAR_NM: where the first and the last of those left on final are when the shift begins. LEVEL_FT: their height until the glide path. */
const NEAR_NM = 14, FIRST_NM = 9, FAR_NM = 24, LEVEL_FT = 3000;
/** Handed over later than this many seconds before it goes around for want of a clearance, that is not Tower's fault. CROSS_S: how long a crossing may wait before it counts as late. ROLL_S: from the start of a take-off until it is in the air. REPLY_S: until a crew acts on a clearance. SPARE_S: a crew that is cleared does not wait for less than this. RUSHED_S: how long a take-off that was too early explains a conflict. WARN_S: how long before a runway change Tower and Ground hear of it. TURNED_S: how long after it whoever has lined up on an old runway can still get away. LEFT_S: after so long at an old runway a departure gets a gap in the landings, but not later than GAP_S after the change. */
const SOON_S = 20, CROSS_S = 60, ROLL_S = 35, REPLY_S = 6, SPARE_S = 5, RUSHED_S = 240, WARN_S = 300, TURNED_S = 30, LEFT_S = 60, GAP_S = 900;
/** Seconds between take-offs from two runways, and where the second climbs faster. */
const OTHER_RUNWAY_S = 60, OTHER_FASTER_S = 120;

/** The radar shift with what a crew needs around it. */
export const crewShift = (data: ShiftData, extra: CrewExtra): ShiftData => ({ ...data, brief: extra.brief, departures: data.departures ?? extra.departures });

/** The arrivals are those of the radar shift. Its departures ask for their pushback at the times they would be ready at the runway there. */
export function makeCrewTraffic(data: ShiftData, extra: CrewExtra, airport: Airport, fleet: Fleet, airlines: Record<string, string>, seed: number): CrewTraffic {
  const arrivals = makeTraffic(data, airport, fleet, airlines, seed), out = makeDepartures(data, arrivals, airlines, seed), c = data.change, begin = out[extra.waiting]?.at ?? 0;
  const departures = out.map((p, i) => { const at = i < extra.waiting ? 10 + 45 * i - OPENING_S : p.at - begin + 20; return { ...p, at, runway: takesOffFrom(data, p.callsign.slice(0, 3), !!c && at + TAXI_S >= c.at - NEW_FROM_S) }; });
  const rnd = random(seed * 3571 + 41), numbers = new Set([...arrivals, ...out].map(p => Number(p.callsign.slice(3)))), landing: CrewTraffic['landing'] = [], gap = Math.min(10, Math.max(data.fog ? data.fog.finalNm + 2 : airport.arrivals!.close?.length || data.runways.length < 2 ? 8 : 6, 160 / data.perHour)); // they close up by 3 NM on the way down
  for (let i = 0, along = FIRST_NM; i < extra.landing && along <= FAR_NM; i++, along += gap) {
    const runway = data.runways[i % data.runways.length], fits = data.mix.filter(m => fleet[m.type].wake === 'M' && !tooBigFor(airport, runway, 'M')); let r = rnd() * fits.reduce((s, m) => s + m.weight, 0);
    const kind = fits.find(m => (r -= m.weight) < 0) ?? fits[fits.length - 1], airline = kind.airlines[Math.floor(rnd() * kind.airlines.length)]; let n; do n = 100 + Math.floor(rnd() * 899); while (numbers.has(n)); numbers.add(n);
    landing.push({ along, plan: { at: 0, callsign: `${airline}${n}`, spoken: `${airlines[airline]} ${n}`, type: kind.type, runway, entry: '', altitudeFt: LEVEL_FT, ias: 180 } });
  }
  return { arrivals, departures, landing };
}

const none = () => ({ count: 0, points: 0 }), scores = (): Record<ScoreKind, { count: number; points: number }> => ({ landed: none(), departed: none(), tight: none(), delay: none(), commands: none(), goAround: none(), loss: none(), left: none(), storm: none() });

/** The radar desk: the shift as it is for one player, but what happens at the runways comes from the field. */
export class CrewAir extends Shift {
  constructor(readonly crew: Crew, traffic: CrewTraffic) { super(crew.airport, crew.data, crew.fleet, traffic.arrivals, crew.seed, crew.realistic); for (const l of traffic.landing) this.leftOnFinal(l.plan, l.along); }
  /** The crew before has cleared it for the approach. */
  private leftOnFinal(p: Arrival, along: number) {
    const end = this.airport.ends[p.runway], glide = glideAltitude(this.airport, end, along), down = glide < LEVEL_FT, altitude = Math.min(glide, LEVEL_FT), speed = along > 11 ? 210 : 180;
    const a: Aircraft = { callsign: p.callsign, perf: this.fleet[p.type], pos: fromFrame(end, along, 0), altitude, ias: speed, heading: end.course, bank: 0, vs: down ? -800 : 0, groundSpeed: trueAirspeed(speed, altitude), track: end.course, phase: down ? 'glide' : 'localizer', levelNm: 3, cleared: { heading: end.course, altitude: LEVEL_FT, speed, approach: p.runway } };
    this.flights.push({ a, plan: p, due: along / 140 * 3600 + 60, runway: p.runway, tower: false, asked: false, sighted: true, messages: 0, touchdown: null, queue: [] });
  }
  get idle() { return !this.waiting && !this.flights.length; }
  /** Departures at their runway, first in line first. */
  override get queue(): Departure[] { return this.crew.field.atRunway.map(f => ({ ...this.crew.leaving.get(f.a.callsign)!, runway: f.plan.runway })); }
  override blocked() { return this.queue.length ? 'Tower decides' : 'No one is waiting'; }
  override linedUp(runway: string) { return this.crew.field.atRunway.find(f => f.plan.runway === runway && f.stage !== 'holding')?.a.callsign ?? null; }
  /** How far out a landing keeps a take-off from this runway waiting. */
  override landingsFor(runway: string) { const { field } = this.crew, link = this.airport.arrivals!.departures.linked[runway]; return [{ runway, nm: field.needNm(runway, runway) }, ...link ? [{ runway: link.runway, nm: field.needNm(runway, link.runway) }] : []]; }
  override refuses(callsign: string, instructions: Instruction[]) { return this.find(callsign)?.tower ? `${callsign} is with Tower now.` : super.refuses(callsign, instructions); }

  /** It rolls: from here on it is a flight of the shift, and Radar's as soon as it is in the air. */
  takes(f: TowerFlight) {
    const d = this.crew.leaving.get(f.a.callsign)!, exit = this.airport.arrivals!.departures.exits.find(e => e.id === d.exit)!, c = this.data.change, normal = c && newTakeOffs(c).includes(f.plan.runway) ? c.exitMinutes[d.exit] : this.data.exitMinutes?.[d.exit];
    this.flights.push({ a: f.a, plan: { ...d, runway: f.plan.runway }, due: this.time + (normal ?? exit.minutes) * 60, exit: exit.beacon, runway: f.plan.runway, tower: false, asked: false, sighted: false, messages: 0, touchdown: null, queue: [] });
  }
  /** A missed approach that Radar could have prevented, and any other one. */
  missed(f: Flight) { this.wentAround(f); }
  returns(f: Flight) { this.back(f); }
  /** Who would meet a take-off from this runway in the air. lined: it stands on the runway already, where it is in everyone's way. After a change it goes before the first landing the other way is cleared for its approach, or that one could never land. */
  inTheWay(runway: string, lined = false): string | null {
    const head = this.against(runway, lined); if (head) return `${head.f.a.callsign} is landing the other way, on ${head.runway}.`; const end = this.airport.ends[runway], ahead = move(end.far, end.course, 3);
    const near = this.flights.find(f => !f.exit && !onGround(f.a) && !established(f.a) && f.a.altitude < 6000 && distance(f.a.pos, ahead) < 4); return near ? `${near.a.callsign} is in the way.` : null;
  }

  /** Who is cleared to land the other way, and will be too close for a take-off this many seconds from now. */
  clearedAgainst(runway: string, seconds: number) { const { ends } = this.airport; return this.flights.find(f => { const rw = f.a.cleared.approach; return rw && !f.exit && !onGround(f.a) && Math.abs(turn(ends[rw].course, ends[runway].course)) > 90 && distance(f.a.pos, ends[rw].threshold) - f.a.groundSpeed / 3600 * seconds < this.headOnNm; })?.a.callsign ?? null; }
  /** Has the other end of this runway taken landings since a change of wind? Then whoever still has to leave from here is in their way, and would wait for ever for a gap. */
  turned(runway: string) { const c = this.data.change; return !!c && this.time >= c.at && c.runways.includes(otherEnd(this.airport, runway)); }
  /** Who needs a gap before anyone is cleared for this runway: someone who has lined up on an old one, against the landings, or who has waited there for a while since the change. */
  override keepClear(runway: string) {
    const c = this.data.change, t = this.time; if (!c || t < c.at || !c.runways.includes(runway)) return null; const { ends } = this.airport;
    return this.crew.field.atRunway.find(f => { const rw = f.plan.runway; return !newTakeOffs(c).includes(rw) && Math.abs(turn(ends[rw].course, ends[runway].course)) > 90 && (f.stage !== 'holding' || otherEnd(this.airport, rw) === runway && t - Math.max(c.at, f.since) > LEFT_S && t < c.at + GAP_S); })?.a.callsign ?? null;
  }
  /** Tells whoever sits here. */
  note(text: string, callsign: string) { this.write('note', text, callsign); }

  protected override toTower(f: Flight) { if (!f.tower) { f.tower = true; this.crew.field.handed(f); } }
  protected override onEvent(f: Flight, e: AircraftEvent) { super.onEvent(f, e); if (e === 'touchdown') { this.flights = this.flights.filter(o => o !== f); this.crew.field.down(f); } }
  /** Whether the runway is free is for the field to say. */
  protected override whyAround() { return null; }
  protected override get empty() { return false; }
  protected override add(k: ScoreKind, points: number) { if (this.crew.on.radar) super.add(k, points); }
  /** Two that Tower let go too close together are Tower's, and have cost it points already. In relaxed mode a conflict does not end everyone's shift. */
  protected override lost(loss: Loss) { const { field, on } = this.crew; if (!on.radar || field.rushed(loss.a) || field.rushed(loss.b)) return; super.lost(loss); if (!this.realistic) this.over = null; }
  protected override moment(kind: Moment['kind'], a: string, what: string, points: number, time?: number, cause?: string | null) { if (this.crew.on.radar) super.moment(kind, a, what, points, time, cause); }
}

/** The tower and ground desks: one field with two frequencies. The log and the score that every position has are Ground's here; Tower's are beside them. */
export class CrewField extends Ground {
  towerLog: ShiftLine[] = []; readonly towerScore = scores(); private towerEvents: Moment[] = []; private towerClose: Moment[] = [];
  /** Whose business is being done, and so whose points these are. */ private by: 'tower' | 'ground' = 'ground';
  /** The last landing on each runway, and how long crossings have waited although they could have gone. */ private lastDown = new Map<string, number>(); private waited = new Map<TowerFlight, number>(); /** When those rolled that Tower had cleared too early. */ private early = new Map<string, number>(); /** Those on an old runway that Radar has been asked to make room for. */ private asked = new Set<string>();
  constructor(readonly crew: Crew, plans: TowerPlan[]) {
    const { data, airport, net, rules, fleet, seed, realistic } = crew, stream = (runway: string) => ({ runway, flights: 0, perHour: data.perHour, mix: data.mix });
    super(airport, net, rules, { id: data.id, name: data.name, position: '', teaches: '', brief: [], wind: data.wind, seed, arrivals: allRunways(data).map(stream), departures: takeOffRunways(data).map(stream) }, fleet, plans.filter(p => p.at >= 0), seed, realistic);
    const early = plans.filter(p => p.at < 0); for (const p of early) this.planDeparture(p); this.coming.sort((a, b) => a.start - b.start); if (early.length) this.ticks = -OPENING_S / TICK; this.strictly();
  }
  /** In realistic mode a player at Ground has to see to it that nobody meets nose to nose. Without one, nobody is let into a taxiway that could lock. */
  strictly() { this.traffic.strict = !this.realistic || !this.crew.on.ground; }
  get idle() { return !this.waiting && !this.flights.length; }
  /** Departures that Tower has at a runway. */
  get atRunway() { return this.flights.filter(f => !f.plan.arriving && ['holding', 'lining up', 'lined up'].includes(f.stage)).sort((a, b) => a.since - b.since); }
  override get runways() { const { air, data } = this.crew; return [...new Set([...air.shownRunways, ...takeOffsAt(data, this.time)])].sort((a, b) => this.airport.ends[b].threshold.y - this.airport.ends[a].threshold.y); }
  override get planned() { return { arrivals: this.crew.planned.arrivals, departures: this.crew.planned.departures }; }
  /** For Radar's picture: where a flight of the shift is, and who else moves on the ground. */
  place(s: Flight): { pos: Aircraft['pos']; heading: number; gate: string | null } { return { pos: s.a.pos, heading: s.a.heading, gate: null }; }
  get others() { return this.flights.filter(f => f.mover && !this.crew.air.find(f.a.callsign)); }
  /** Take-offs wait for a landing that is this close, or further out in fog. */
  override needNm(runway: string, lands: string | null) { return Math.max(super.needNm(runway, lands), this.crew.data.fog?.takeOffNm ?? 0); }

  // Two frequencies, two scores.
  protected override get auto() { return !this.crew.on.tower && this.ticks > 0; }
  protected override radio(from: ShiftLine['from'], text: string, callsign?: string) { this.towerLog.push({ time: this.time, from, text, callsign }); }
  protected override write(from: ShiftLine['from'], text: string, callsign?: string) { super.write(from, text, callsign); if (from === 'alert' || from === 'note') this.radio(from, text, callsign); }
  protected override get newest() { return (this.by === 'tower' ? this.towerLog : this.log).at(-1); }
  private as(desk: 'tower' | 'ground', run: () => void) { const was = this.by; this.by = desk; run(); this.by = was; }
  protected override add(k: ScoreKind, points: number) { if (!this.crew.on[this.by]) return; const s = this.by === 'tower' ? this.towerScore : this.score; s[k].count++; s[k].points += points; }
  protected override moment(m: Partial<Moment> & Pick<Moment, 'kind' | 'a' | 'what' | 'points'>, list = this.events) { if (!this.crew.on[this.by]) return; super.moment(m, this.by === 'ground' ? list : list === this.events ? this.towerEvents : list === this.closeCalls ? this.towerClose : list); }
  get towerMoments() { return pickMoments(this.towerEvents, this.towerClose); }
  /** Tower's message or Ground's. Returns why it could not be sent, or null. */
  say(desk: 'tower' | 'ground', callsign: string, instructions: FieldInstruction[]) { let no: string | null = null; this.as(desk, () => { no = this.command(callsign, instructions); }); return no; }
  override cannot(f: TowerFlight, i: FieldInstruction, all: FieldInstruction[] = []) { return isGround(i) ? this.cannotGround(f, i, all) : this.cannotTower(f, i); }
  protected override cannotTower(f: TowerFlight, i: FieldInstruction) {
    if (f.early) return `${f.a.callsign} is still with Radar.`; const { air } = this.crew, rw = f.plan.runway;
    if (('lineUp' in i || 'takeOff' in i) && !f.plan.arriving && !air.opensFor(rw, 30)) return `${rw} opens at ${minutes(air.data.change!.at)}.`; return super.cannotTower(f, i);
  }

  // From desk to desk.
  /** Everyone established on a final is on Tower's list, with Radar until it hands them over. */
  private follow() {
    const { air } = this.crew; for (const s of air.flights) if (!s.exit && established(s.a) && air.frame(s).along < NEAR_NM && !this.find(s.a.callsign)) this.inbound(s);
    for (const f of this.flights.filter(o => o.stage === 'final')) { const s = air.find(f.a.callsign); if (s && established(s.a) && s.a.cleared.approach === f.plan.runway) continue; if (s?.a.missed) { if (!f.early) this.radio('pilot', `Going around, ${s.a.missed.reason}, ${f.plan.spoken}.`, f.a.callsign); this.goes(f); } else this.flights = this.flights.filter(o => o !== f); }
  }
  private inbound(s: Flight) { const id = s.a.callsign, p: TowerPlan = { at: Math.round(this.time), callsign: id, spoken: s.plan.spoken, type: s.plan.type, runway: s.a.cleared.approach!, terminal: terminalOf(this.rules, id.slice(0, 3)), arriving: true, gate: '' }, f = this.flight({ ...p, gate: this.freeGate(p) }); f.a = s.a; f.early = true; this.flights.push(f); return f; }
  /** Radar has sent it over. */
  handed(s: Flight) { const f = this.find(s.a.callsign) ?? this.inbound(s); f.early = false; f.since = this.time; f.messages = 0; this.checkIn(f); }
  /** It has touched down. */
  down(s: Flight) {
    const f = this.find(s.a.callsign) ?? this.inbound(s), options = this.waysFrom(f); f.early = false; this.lastDown.set(f.plan.runway, this.time);
    if (options.best()) { this.touchdown(f, options); f.messages = 0; return; }
    this.done(f, 'landed'); f.due = Infinity; this.done(f, 'at the gate'); this.flights = this.flights.filter(o => o !== f); // no exit it can still take: nobody has to wait for it
  }
  private goes(f: TowerFlight) { f.stage = 'around'; f.since = this.time; f.told.clear(); f.acts.clear(); }
  protected override wentAround(f: TowerFlight) {
    const { air } = this.crew, id = f.a.callsign, why = f.a.missed!.reason, s = air.find(id)!, rw = f.plan.runway;
    // Radar pays if it was not handed over in time, or came in too close behind another landing. Everything else is Tower's.
    const radar = f.early || why === 'no landing clearance' && this.time - f.since < SOON_S || why === 'runway still occupied' && this.flights.some(o => o.stage === 'landing' && o.plan.runway === rw);
    this.goes(f); this.radio('pilot', `Going around, ${why}, ${f.plan.spoken}.`, id); if (radar) { air.missed(s); return; }
    this.as('tower', () => { this.add('goAround', POINTS.goAround); this.moment({ kind: 'goAround', a: id, what: `${id} went around: ${why}`, points: POINTS.goAround }); }); air.returns(s);
  }
  /** Radar has it again. */
  protected override again(f: TowerFlight) { this.flights = this.flights.filter(o => o !== f); }
  /** Did it take off a moment ago although it should have waited? */
  rushed(callsign: string) { return this.time - (this.early.get(callsign) ?? -Infinity) < RUSHED_S; }
  /** Tower's own rules come first. Whatever else is wrong, the crew notices by itself. */
  protected override roll(f: TowerFlight) {
    const held = this.heldBy(f, true), broken = this.takeOffRule(f, 0, 3, 0.2), near = broken ? null : held.seconds > SPARE_S ? held.why : this.crew.air.inTheWay(f.plan.runway, true); if (near) { f.told.delete('takeOff'); f.acts.delete('takeOff'); this.radio('pilot', `${f.plan.spoken}, holding position, ${near.replace(/\.$/, '')}.`, f.a.callsign); return; }
    this.as('tower', () => super.roll(f)); if (f.stage !== 'rolling') return; if (broken) this.early.set(f.a.callsign, this.time); this.crew.air.takes(f);
  }
  /** The shift flies everyone in the air. */
  protected override fly(f: TowerFlight) { if (f.stage === 'rolling' && f.a.phase !== 'takeoff') { f.stage = 'airborne'; f.since = this.time; } }
  protected override done(f: TowerFlight, step: 'landed' | 'at the runway' | 'in the air' | 'at the gate') {
    if (step === 'landed') this.as('tower', () => this.add('landed', POINTS.landed));
    if (step === 'in the air') this.as('tower', () => { this.add('departed', POINTS.departed); this.late(f); });
    if (step === 'at the gate') this.as('ground', () => { this.add('landed', POINTS.landed); this.late(f); });
    if (step !== 'at the runway') return;
    if (!f.reached) { f.reached = true; this.as('ground', () => { this.add('departed', POINTS.departed); this.late(f); }); this.write('Ground', `${f.plan.spoken}, contact Tower.`, f.a.callsign); f.due = Infinity; f.messages = 0; }
    if (f.stage === 'holding') { f.due = this.time + this.rules.allowance.readyS; this.checkIn(f); }
  }

  // Runway rules, with what only a crew can get wrong.
  /** Someone on the same runway, or about to be, who uses it from the other end: only around a runway change. */
  private otherWay(runway: string): string | null {
    if (!this.crew.data.change) return null; const other = otherEnd(this.airport, runway), next = this.final(other)[0];
    for (const o of this.flights) if (o.plan.runway === other && (['lining up', 'lined up', 'rolling', 'landing'].includes(o.stage) || o.stage === 'airborne' && o.a.altitude < 1500) || this.crossing(o) === other || o.stage === 'holding' && o.told.size && this.ahead(o)?.runway === other) return `${o.a.callsign} is on the runway.`;
    return next && this.out(next) < this.rules.takeOffNm + 1 ? `${next.a.callsign} is landing the other way.` : null;
  }
  protected override crossRule(f: TowerFlight, now = false) { return super.crossRule(f, now) ?? this.otherWay(this.ahead(f)!.runway); }
  protected override lineUpRule(f: TowerFlight, extra?: number) { return super.lineUpRule(f, extra) ?? this.tooLate(f) ?? this.otherWay(f.plan.runway) ?? this.crew.air.inTheWay(f.plan.runway, this.crew.air.turned(f.plan.runway)); }
  /** Would it still stand on an old runway when landings come the other way? It would be in their way, and they in its. */
  private tooLate(f: TowerFlight) {
    const c = this.crew.data.change, rw = f.plan.runway; if (!c || newTakeOffs(c).includes(rw)) return null; const from = this.freeBeside(rw, Math.max(REPLY_S + this.toLineUp(f), this.freeIn(f)));
    if (this.time < c.at) return this.time + from > c.at + TURNED_S ? `${rw} closes at ${minutes(c.at)}, too soon for this one.` : null; const next = this.crew.air.clearedAgainst(rw, from); return next ? `${next} will be landing the other way by then.` : null;
  }
  /** What else keeps this one on the ground, and for how many seconds: the take-off before is still close, another runway has just been used, or in fog the last landing has not reported the runway clear. Before it is cleared (now is false), so does whoever goes first from another runway. */
  private heldBy(f: TowerFlight, now = false): { seconds: number; why: string } {
    const rw = f.plan.runway, { air, data } = this.crew; let seconds = -Infinity, why = ''; const hold = (s: number, text: string) => { if (s > seconds) { seconds = s; why = text; } }, apart = (o: Aircraft) => f.a.perf.climbFpm > o.perf.climbFpm * 1.2 ? OTHER_FASTER_S : OTHER_RUNWAY_S;
    if (data.fog) hold((this.lastDown.get(rw) ?? -Infinity) + data.fog.runwayS - this.time, `The last landing has not reported ${rw} clear.`);
    for (const [r, l] of this.lastOff) { const a = l.f.a; if (l.f === f || !air.find(a.callsign) || takeOffsApart(this.airport, r, rw)) continue; if (r !== rw) { hold(l.at + apart(a) - this.time, `${a.callsign} has just left ${r}.`); continue; }
      const near = wakeGap(a.perf.wake, f.a.perf.wake, this.airport) + 1 - distance(a.pos, this.airport.ends[rw].start); hold(near / Math.max(120, a.groundSpeed) * 3600 - ROLL_S, `${a.callsign} has just left.`); }
    for (const o of now ? [] : this.flights) { const r = o.plan.runway; if (o.plan.arriving || r === rw || takeOffsApart(this.airport, r, rw) || !o.told.has('lineUp') || !['holding', 'lining up', 'lined up'].includes(o.stage)) continue;
      // Of two that are lined up, whoever stands where landings come goes first, or it would still be there when the next one arrives.
      const lands = (id: string) => allRunways(data).includes(id), first = o.told.has('takeOff') || f.stage === 'holding' || lands(r) && (!lands(rw) || o.since < f.since); if (first) hold(this.toLineUp(o) + REPLY_S + apart(o.a), `${o.a.callsign} goes first, from ${r}.`); }
    return { seconds, why };
  }
  protected override freeIn(f: TowerFlight) { return Math.max(super.freeIn(f), this.heldBy(f).seconds); }
  /** At the start of the roll (slack) only what Tower alone answers for: the crew looks after the rest, and holds its position. */
  protected override takeOffRule(f: TowerFlight, late: number, soon: number, slack = 0) {
    const rw = f.plan.runway, own = super.takeOffRule(f, late, soon, slack) ?? this.otherWay(rw); if (own || slack) return own; const held = this.heldBy(f); return held.seconds > soon + this.toLineUp(f, true) ? held.why : this.crew.air.inTheWay(rw, f.stage === 'lined up' || f.stage === 'lining up');
  }
  protected override busyFor(f: TowerFlight) {
    const rw = f.plan.runway, fog = this.crew.data.fog; if (this.otherWay(rw)) return Infinity; return Math.max(super.busyFor(f), fog ? (this.lastDown.get(rw) ?? -Infinity) + fog.runwayS - this.time : 0);
  }
  protected override lose(text: string, key: string, ids: string[], what: string) {
    if (this.seen.has(key)) return; this.seen.add(key); this.write('alert', text); const desk = key.startsWith('jam') ? 'ground' : 'tower'; if (!this.crew.on[desk]) return;
    this.as(desk, () => { this.losses.push({ time: this.time, text, desk }); this.moment({ kind: 'loss', a: ids[0], b: ids[1] ?? null, what, detail: text, points: POINTS.loss }); this.add('loss', POINTS.loss); }); if (this.losses.filter(l => l.desk === desk).length >= MAX_LOSSES) this.over = 'losses';
  }

  protected override get empty() { return false; }
  override step() { if (this.ticks >= 0) this.follow(); super.step(); if (this.ticks === 0) this.opened(); }
  /** The shift begins: what was said before is forgotten, and whoever is at a runway, or in line for it, is Tower's. */
  private opened() { this.log = []; this.towerLog = []; for (const f of this.flights) { f.messages = 0; f.reached = !!f.mover; f.due = f.reached ? Infinity : f.due; if (f.stage === 'holding') { f.since = 0; f.due = this.rules.allowance.readyS; this.checkIn(f); } } this.follow(); }
  protected override everySecond() {
    super.everySecond(); if (this.over) return; const { on, data } = this.crew, c = data.change, t = this.time;
    if (!on.ground && this.ticks % 8 === 0) runGround(this, (f, i) => { if (this.cannotGround(f, i, [i]) || this.rule(f, i)) return false; this.send(f, [i]); return true; });
    for (const f of this.flights) { if (!f.plan.arriving || f.stage !== 'holding' && f.stage !== 'crossing') continue; f.due++; const n = this.waited.get(f) ?? 0; // with Tower: Ground's clock stands still
      if (f.stage === 'holding') { if (!f.told.has('cross') && !this.rule(f, { cross: true })) this.waited.set(f, n + 1); continue; }
      this.waited.delete(f); if (n >= CROSS_S + 10) this.as('tower', () => { const lost = Math.floor((n - CROSS_S) / 10); this.add('delay', -lost); this.moment({ kind: 'late', a: f.a.callsign, what: `${f.a.callsign} waited ${minutes(n)} to cross`, points: -lost }); }); }
    if (c && t === c.at) { const now = (p: TowerPlan) => ({ ...p, runway: takesOffFrom(data, p.callsign.slice(0, 3), true) }); for (const k of this.coming) k.plan = now(k.plan); for (const f of this.flights) if (f.stage === 'stand' && !f.told.has('push')) f.plan = now(f.plan); }
    const off = c ? newTakeOffs(c).join(' and ') : ''; if (c && t === Math.max(0, c.at - WARN_S)) this.write('note', `The wind is turning. At ${minutes(c.at)} landings change to ${c.runways.join(' and ')}, and take-offs to ${off}.`);
    if (c && t >= c.at) for (const f of this.flights) if (f.stage === 'lined up' && !this.asked.has(f.a.callsign) && !newTakeOffs(c).includes(f.plan.runway) && this.crew.air.inTheWay(f.plan.runway, true)) { this.asked.add(f.a.callsign); this.crew.air.note(`${f.a.callsign} still has to leave from ${f.plan.runway}, against the landings. Clear nobody for an approach within ${this.crew.air.headOnNm} NM until it has gone.`, f.a.callsign); }
    if (c && t === c.at) this.write('note', `Take-offs are from ${off} now, landings on ${c.runways.join(' and ')}. The last ones for ${data.runways.join(' and ')} may come until ${minutes(c.at + c.graceS)}.`);
  }
}
/** Keeps the taxiways moving by itself: everyone gets the shortest way, and arrivals beside their runway come first. */
export function runGround(s: Ground, say: (f: TowerFlight, i: GroundInstruction) => boolean) {
  const list = s.flights.filter(f => f.asks && !f.want || f.told.has('hold')).sort((a, b) => Number(b.plan.arriving) - Number(a.plan.arriving) || a.since - b.since), late = list.some(f => f.plan.arriving && f.asks === 'taxi' && s.time - f.since > 20);
  for (const f of list) {
    if (f.told.has('hold')) { say(f, { go: true }); continue; } if (f.asks === 'taxi' && s.hasRoute(f)) { say(f, { taxi: [] }); continue; }
    if (f.asks === 'push' && late) continue; const way = s.shortest(f, []); if (way) say(f, f.asks === 'push' ? { push: way } : { taxi: way });
  }
}

export class Crew {
  /** The desks that a player has. */ readonly on: Record<Desk, boolean> = { radar: false, tower: false, ground: false };
  readonly playerLog: CrewEntry[] = []; over: Session<never>['over'] = null; /** Whose mistakes ended the shift. */ fault: Desk | null = null;
  readonly leaving: Map<string, Departure>; readonly planned: { arrivals: number; departures: number }; readonly air: CrewAir; readonly field: CrewField;
  constructor(readonly airport: Airport, readonly net: GroundNet, readonly rules: TowerRules, readonly data: ShiftData, readonly fleet: Fleet, traffic: CrewTraffic, readonly seed: number, readonly realistic: boolean) {
    this.leaving = new Map(traffic.departures.map(d => [d.callsign, d])); this.planned = { arrivals: traffic.arrivals.length + traffic.landing.length, departures: traffic.departures.length };
    const gates = net.gates([...new Set([...traffic.departures.map(d => d.runway), ...data.change ? newTakeOffs(data.change) : []])]), rnd = random(seed * 9341 + 23), plans: TowerPlan[] = [];
    for (const d of traffic.departures) { const terminal = terminalOf(rules, d.callsign.slice(0, 3)), list = openGates(gates, plans, d.type, terminal, fleet); plans.push({ at: d.at, callsign: d.callsign, spoken: d.spoken, type: d.type, runway: d.runway, terminal, arriving: false, gate: list[Math.floor(rnd() * list.length)].id }); }
    this.air = new CrewAir(this, traffic); this.field = new CrewField(this, plans);
  }
  /** Before 0 the first departures are still on their way to the runway: step until then before anyone takes a desk. */
  get ticks() { return this.field.ticks; }
  get time() { return this.field.time; }
  /** One step for everyone. */
  step() {
    if (this.over) return; if (this.ticks < 0) { this.field.step(); return; }
    this.air.step(); this.field.step(); this.over = this.air.over ?? this.field.over ?? (this.air.idle && this.field.idle ? 'complete' : null);
    if (this.over && this.over !== 'complete') this.fault = this.air.over ? 'radar' : this.field.losses.at(-1)?.desk ?? 'tower';
  }
  /** A player takes a desk, or leaves it to run by itself. */
  staff(desk: Desk, on: boolean) {
    if (this.on[desk] === on || this.over) return; this.playerLog.push({ tick: this.ticks, desk, callsign: '', instructions: [], on }); this.on[desk] = on;
    if (desk === 'radar') for (const f of this.air.flights) f.messages = 0; else for (const f of this.field.flights) f.messages = 0; if (desk === 'ground') this.field.strictly();
  }
  /** Why this desk cannot send that now, or null when it can. */
  refuses(desk: Desk, callsign: string, instructions: (Instruction | FieldInstruction)[]): string | null {
    if (this.over) return 'The shift is over.'; if (desk === 'radar') return this.air.refuses(callsign, instructions as Instruction[]);
    const list = instructions as FieldInstruction[]; return list.some(i => isGround(i) !== (desk === 'ground')) ? `That is for ${desk === 'ground' ? 'Tower' : 'Ground'} to say.` : this.field.refuses(callsign, list);
  }
  /** Puts it on that desk's frequency. Returns why it could not be sent, or null. */
  command(desk: Desk, callsign: string, instructions: (Instruction | FieldInstruction)[]): string | null {
    const no = this.refuses(desk, callsign, instructions); if (no) return no; this.playerLog.push({ tick: this.ticks, desk, callsign, instructions });
    return desk === 'radar' ? this.air.command(callsign, instructions as Instruction[]) : this.field.say(desk, callsign, instructions as FieldInstruction[]);
  }
  /** Plays one line of a log again. */
  replay(e: CrewEntry) { if (e.on === undefined) this.command(e.desk, e.callsign, e.instructions); else this.staff(e.desk, e.on); }

  log(desk: Desk) { return desk === 'radar' ? this.air.log : desk === 'tower' ? this.field.towerLog : this.field.log; }
  score(desk: Desk) { return desk === 'radar' ? this.air.score : desk === 'tower' ? this.field.towerScore : this.field.score; }
  points(desk: Desk) { return Math.round(Object.values(this.score(desk)).reduce((s, v) => s + v.points, 0)); }
  get total() { return DESKS.reduce((s, d) => s + this.points(d), 0); }
  losses(desk: Desk): { time: number }[] { return desk === 'radar' ? this.air.losses : this.field.losses.filter(l => l.desk === desk); }
  moments(desk: Desk): Moment[] { return desk === 'radar' ? this.air.moments : desk === 'tower' ? this.field.towerMoments : this.field.moments; }
  /** A number that is the same wherever the same shift stands at the same step: for noticing that two copies have parted. */
  get mark() { let n = 0; for (const f of this.air.flights) n += Math.floor(Math.abs(f.a.pos.x * 7 + f.a.pos.y * 13) * 1e5 + f.a.altitude * 10); for (const f of this.field.flights) if (f.mover) n += Math.floor(f.mover.s * 1000); return n % 1e9 + this.total; }
}
