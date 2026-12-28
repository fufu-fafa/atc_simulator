// One shift as Ground: pushbacks, taxi routes and who waits for whom. Tower runs the runways by itself.
import type { FieldInstruction, GroundInstruction, TowerInstruction } from './commands';
import { distance, NM_M, type Point } from './geo';
import { noRoute, secondsBetween, isTaxiway, type Drawn, type Mover, type Path, type Route, type Turning } from './ground';
import { POINTS, spokenRunway, type Moment, type ShiftLine } from './session';
import { runRunways, Tower, type TowerFlight, type TowerPlan } from './tower';

/** Two aircraft that will meet nose to nose on one taxiway, or already have. */
export interface Meeting { a: string; b: string; level: 'amber' | 'red'; /** Until they meet, or until a tug is called. */ seconds: number; place: string }
/** Warn this early, and call a tug after this long nose to nose. */
/** CLOSE_END_S: seconds without a warning after which a near meeting is over. */
const CLOSE_END_S = 15;
const WARN_S = 90, TUG_S = 60, IDLE = 0.3, /** Longest way round, beyond the shortest, that is worth offering. */ DETOUR_M = 1200, /** Most metres of the runway it landed on that an arrival may use again: straight over it, and not along it. */ OVER_M = 200, /** Comfortable braking, m/s². */ SLOW = 0.6;

/** Is this for Ground to say? */
export const isGround = (i: FieldInstruction): i is GroundInstruction => 'push' in i || 'taxi' in i || 'hold' in i || 'go' in i;

export class Ground extends Tower {
  meetings: Meeting[] = []; /** Flights whose route the player has given. The others have one too, which keeps the traffic rules working, but nobody sees it or taxies along it. */ private routed = new WeakSet<TowerFlight>(); /** Pairs warned about now, and pairs that jammed, which are losses and not near meetings. */ private warned = new Map<string, { m: Moment; seen: number }>(); private jamPairs = new Set<string>(); private jams = new Map<string, number>(); private holds = new Map<number, { name: string; at: Point }>(); private entriesFor = new Map<string, number[]>();
  override get ground() { return true; }

  // Who calls, and when.
  protected override planDeparture(p: TowerPlan) { this.coming.push({ start: p.at, plan: p }); this.parked.push({ callsign: p.callsign, type: p.type, gate: p.gate, until: Infinity }); }
  protected override wake(f: TowerFlight) {
    const p = f.plan, gate = this.net.stands.get(p.gate)!, lane = this.net.nodes[this.net.ways[gate.way].from], half = this.fleet[p.type].lengthM / 2, L = Math.hypot(gate.end.x - lane.x, gate.end.y - lane.y), k = half / L;
    f.a = this.standing(p, { x: gate.end.x + (lane.x - gate.end.x) * k, y: gate.end.y + (lane.y - gate.end.y) * k }, Math.atan2(gate.end.x - lane.x, gate.end.y - lane.y) * 180 / Math.PI); f.stage = 'stand'; f.asks = 'push';
    const way = this.route(f, [])!.path; f.due = this.time + 25 + secondsBetween(way, half, way.strips[0].hold) + this.rules.allowance.taxiOutS; this.write('pilot', `${this.airport.data.radio.ground}, ${p.spoken}, gate ${p.gate}, request pushback, runway ${spokenRunway(p.runway)}.`, p.callsign);
  }
  protected override radio(_from: ShiftLine['from'], _text: string, _callsign?: string) { /* Tower's frequency: not heard here */ }
  protected override done(f: TowerFlight, step: 'landed' | 'at the runway' | 'in the air' | 'at the gate') {
    if (step === 'at the gate') { this.add('landed', POINTS.landed); this.late(f); }
    if (step === 'at the runway' && !f.reached) { f.reached = true; this.add('departed', POINTS.departed); this.late(f); this.write('Ground', `${f.plan.spoken}, contact Tower.`, f.a.callsign); } if (step === 'at the runway') f.due = Infinity;
  }
  /** An arrival stops clear of the runway until it has its route. */
  protected override leave(f: TowerFlight, options: ReturnType<Ground['ways']>) { super.leave(f, options); const m = f.mover!; if (!f.told.has('taxi') && !this.routed.has(f)) m.pause = this.offAt(m, f.plan.runway) + m.half + 8; }

  /** Where the runways lie close together, it waits for its route right in front of the next one. Until it has it, it is still Ground's. */
  protected override knowsWay(f: TowerFlight) { return this.routed.has(f); }

  // Routes.
  /** Is it being pushed back? */
  pushing(f: TowerFlight) { const m = f.mover; return !!m && m.path.cusp !== null && m.s <= m.path.cusp; }
  /** Has the player given it a route? */
  hasRoute(f: TowerFlight) { return this.routed.has(f); }
  /** Where its route has to end: ways onto its stand, or onto its runway. Heavy aircraft need the full runway. */
  private goals(f: TowerFlight) { const p = f.plan; if (p.arriving) return [this.net.stands.get(p.gate)!.way]; const key = `${p.runway} ${p.gate} ${p.type}`; let g = this.entriesFor.get(key); if (!g) this.entriesFor.set(key, g = this.net.waysOut(p.runway, p.gate, this.fleet[p.type].lengthM / 2, this.fleet[p.type].wake !== 'M', true).map(w => w.ways.at(-1)!)); return g; }
  /** The same as places on the map: its gate, or the holding points it may use. */
  targets(f: TowerFlight): { name: string; at: Point }[] {
    const p = f.plan; if (p.arriving) return [{ name: p.gate, at: this.net.stands.get(p.gate)!.end }];
    return this.goals(f).flatMap(g => { let h = this.holds.get(g); if (!h) { const way = this.net.depart(p.runway, p.gate, g, 19); if (!way) return []; const i = Math.round(way.strips[0].hold / 4); this.holds.set(g, h = { name: this.net.entryName(g), at: { x: way.x[i], y: way.y[i] } }); } return [h]; });
  }
  /** Where a new route for it begins: s along its path, and how much of that it can no longer change. */
  private begin(f: TowerFlight, m: Mover) { const s = this.pushing(f) ? m.path.cusp! + 0.01 : m.s, at = this.traffic.reach(m); return f.plan.arriving ? { s, reach: at } : { s, reach: Math.max(at, s + m.half + 25) }; }
  /** The ways chosen so far, from where the aircraft is now. Null once it has gone another way. */
  chosen(f: TowerFlight, ways: number[]): number[] | null { const m = f.mover; if (!m) return ways; const b = this.begin(f, m), start = this.net.startOf(m.path, b.s, b.reach, m.half); return start && this.net.from(ways.length ? ways : [start.way], start.way); }
  /** The taxiways the route can go on with, nearest first, each with the ways chosen once it is added. Only those from which the aircraft can still get where it has to go, without coming back the same way. */
  turnings(f: TowerFlight, ways: number[]): Turning[] {
    const have = this.chosen(f, ways); if (!have || this.finished(f, have)) return []; const goals = this.goals(f), ends = new Map(f.plan.arriving ? [[goals[0], f.plan.gate] as [number, string]] : goals.map(g => [g, this.net.entryName(g)] as [number, string])), been = new Set(have.map(w => w >> 1));
    const ok = this.net.turnings(have.at(-1) ?? null, f.plan.gate, ends, been).flatMap(t => { const all = [...have, ...t.ways], rest = this.net.onward(all[all.length - 1], goals, new Set(all.map(w => w >> 1)), !f.plan.arriving)?.slice(1); return rest ? [{ ...t, ways: all, rest, far: this.net.length(t.ways) + this.net.length(rest) }] : []; });
    // Of two ways onto the same taxiway in the same direction the nearer one will do, and nobody needs to see the long way round the airport.
    const tried = new Map<typeof ok[number], boolean>(), leads = (t: typeof ok[number]) => { let yes = tried.get(t); if (yes === undefined) tried.set(t, yes = !!this.route(f, { ways: [...t.ways, ...t.rest] }, true)); return yes; }, least = [...ok].sort((a, b) => a.far - b.far).find(leads)?.far ?? Infinity, seen = new Set<string>(); return ok.filter(t => { const key = `${t.name} ${Math.round(t.heading / 90) % 4}`; if (t.far > least + DETOUR_M || seen.has(key) || !leads(t)) return false; seen.add(key); return true; }).map(({ name, ways, at, heading }) => ({ name, ways, at, heading, against: this.net.wrongWay(f.plan.runway, ways[ways.length - 1]) }));
  }
  /** The chosen route as it can be given, or null while it stops short of the gate or the holding point. */
  finished(f: TowerFlight, ways: number[]): Drawn | null { const have = this.chosen(f, ways), all = have && this.net.finish(have, this.goals(f)); return all && this.route(f, { ways: all }, true) ? { ways: all } : null; }
  /** The shortest route past these taxiways, as if it had been chosen step by step. */
  shortest(f: TowerFlight, via: Route): Drawn | null { const way = this.route(f, via); if (!way) return null; const all = way.path.ways, lane = this.net.ways[this.net.stands.get(f.plan.gate)!.way].from; return { ways: f.mover ? all : all.slice(all.findIndex(w => this.net.ways[w].from === lane)) }; }
  /** The taxiway after which a typed route leaves one out, or null if it names them all. The one it stands on goes without saying. */
  private gap(f: TowerFlight, via: Route): string | null { if (!Array.isArray(via) || !via.length) return null; const way = this.route(f, via); if (!way) return null; const names = this.names(way.path, Math.max(way.s, way.path.cusp ?? 0)), i = names.findIndex((n, k) => k > 0 && !via.includes(n)); return i < 0 ? null : names[i - 1]; }

  /** The route a flight would take past these taxiways, without giving it: null if there is none. With no vias: the usual way, or the one it already has. */
  route(f: TowerFlight, via: Route, /** Only to see whether there is one: its path is a sketch. */ sketch = false): { path: Path; s: number } | null {
    const p = f.plan, m = f.mover, half = this.fleet[p.type].lengthM / 2; let way: { path: Path; s: number } | null = null;
    if (p.arriving) { if (!m) return null; way = noRoute(via) && !this.routed.has(f) ? { path: m.path, s: m.s } : this.net.change(m.path, m.s, this.traffic.reach(m), half, this.goals(f), via, sketch); }
    else {
      const goals = this.goals(f); if (!m) { if (!noRoute(via)) { const path = this.net.depart(p.runway, p.gate, goals, half, via, sketch); way = path && { path, s: half }; } else way = this.usual(p, goals, half); }
      else if (noRoute(via) && f.stage === 'push') way = { path: m.path, s: m.s };
      else { const b = this.begin(f, m); way = this.net.change(m.path, b.s, b.reach, half, goals, via, sketch); }
    }
    if (!way) return null; const { strips } = way.path, over = p.arriving ? strips.filter(r => r.runway !== p.runway).length : strips.length, again = p.arriving ? strips.filter(r => r.runway === p.runway && r.s0 > 0) : []; if (over > 1 || again.length > 1) return null; // nobody is sent across a runway without a reason
    // Back over the runway it landed on only straight across, and only while it can still stop in front of it.
    return again.some(r => r.s1 - r.s0 > OVER_M || r.hold - half < way!.s + this.traffic.reach(m!) - m!.s) ? null : way;
  }
  /** The way to the holding point with fewer aircraft on their way to it. */
  private usual(p: TowerPlan, goals: number[], half: number) {
    const ways = goals.flatMap(g => { const path = this.net.depart(p.runway, p.gate, g, half); return path ? [{ path, s: half }] : []; }), line = (v: Path) => this.flights.filter(o => o.point === v.names.at(-1) && !['rolling', 'airborne'].includes(o.stage)).length * 90 + v.t[v.t.length - 1]; return ways.sort((a, b) => line(a.path) - line(b.path))[0] ?? null;
  }
  /** The named taxiways still ahead of it, in order. */
  names(path: Path, s: number) { return [...new Set(path.pts.slice(Math.max(0, Math.floor(s / 4))).map(p => p.name).filter(isTaxiway))]; }
  /** Who stands in its way, or goes first, when it has been standing for a moment. */
  waitsFor(f: TowerFlight): string | null { const m = f.mover; return !m || m.still < 5 || m.wait > 0 || m.s > m.pause - 1 || m.s + m.half > m.stop - 5 ? null : this.traffic.blockedBy(m)?.id ?? null; }

  // Clearances.
  override cannot(f: TowerFlight, i: FieldInstruction, all: FieldInstruction[] = []): string | null { return isGround(i) ? this.cannotGround(f, i, all) : 'That is for Tower to say.'; }
  /** The same for what Tower says. */
  protected cannotTower(f: TowerFlight, i: FieldInstruction) { return super.cannot(f, i); }
  protected cannotGround(f: TowerFlight, i: GroundInstruction, all: FieldInstruction[] = []): string | null {
    const id = f.a.callsign, m = f.mover;
    if (f.reached || ['final', 'around', 'holding', 'crossing', 'lining up', 'lined up', 'rolling', 'airborne'].includes(f.stage)) return `${id} is with Tower.`;
    if ('push' in i) return f.stage !== 'stand' ? `${id} has already left its gate.` : f.told.has('push') ? `${id} is already cleared to push back.` : this.route(f, i.push) ? this.leftOut(f, i.push) : `There is no such way out for ${id}.`;
    if ('taxi' in i) {
      const push = all.find(o => 'push' in o); if (f.stage === 'stand' && !f.told.has('push') && !push) return `${id} has to push back first.`;
      if (noRoute(i.taxi)) return ['stand', 'push'].includes(f.stage) && (this.routed.has(f) || push && !noRoute(push.push)) ? null : `${id} needs a route: pick it on the map, or type its taxiways.`;
      if (f.stage === 'stand') return this.route(f, i.taxi) ? this.leftOut(f, i.taxi) : `There is no such way for ${id}.`;
      if (f.stage === 'landing' && f.asks !== 'taxi' && !this.routed.has(f)) return `${id} is still on the runway.`; if (f.want) return `${id} has only just been given its route.`; return this.route(f, i.taxi) ? this.leftOut(f, i.taxi) : `There is no such way for ${id} from here.`;
    }
    if ('hold' in i) return !m || f.asks || f.stage === 'landing' || f.told.has('hold') || f.stage === 'stand' ? `${id} is not moving.` : null;
    return f.told.has('hold') ? null : `${id} has not been told to hold.`;
  }
  private leftOut(f: TowerFlight, via: Route) { const after = this.gap(f, via); return after ? `Name every taxiway: one is missing after ${after}.` : null; }
  override rule(f: TowerFlight, i: FieldInstruction): string | null {
    if ('push' in i) { const way = this.route(f, i.push)!.path, who = this.traffic.inTheWay(way, way.cusp!, f.a.perf.spanM); return who ? `${who.id} is behind it.` : null; }
    if ('taxi' in i) { if (noRoute(i.taxi) || !f.mover || this.pushing(f)) return null; const way = this.route(f, i.taxi)!; return this.traffic.change(f.mover, way.path, way.s, true) ? null : 'Someone is coming the other way there.'; }
    return 'hold' in i || 'go' in i ? null : super.rule(f, i);
  }
  protected override send(f: TowerFlight, instructions: FieldInstruction[]) {
    if (!instructions.some(isGround)) { super.send(f, instructions); return; }
    const text = instructions.map(i => this.phrase(f, i)).join(', '); for (const i of instructions as GroundInstruction[]) { if ('push' in i) { f.told.add('push'); f.asks = null; if (!noRoute(i.push)) this.routed.add(f); } if ('taxi' in i) { f.told.add('taxi'); f.asks = null; } if ('hold' in i) f.told.add('hold'); if ('go' in i) f.told.delete('hold'); }
    this.write('Ground', `${f.plan.spoken}, ${text}.`, f.a.callsign); this.enqueue(f, instructions);
  }
  protected override apply(f: TowerFlight, instructions: FieldInstruction[]) {
    if (!instructions.some(isGround)) { super.apply(f, instructions); return; }
    const done: string[] = []; for (const i of instructions as GroundInstruction[]) {
      const words = this.phrase(f, i), m = f.mover;
      if ('push' in i) { const way = f.stage === 'stand' && this.route(f, i.push); if (!way) { done.push('unable'); continue; } const add = this.traffic.add(f.a.callsign, way.path, way.s, 0, f.a.perf, 0); f.mover = add; add.stop = way.path.strips[0].hold; add.pause = way.path.cusp! + 0.02; f.point = way.path.names.at(-1)!; f.stage = 'push'; f.since = this.time; f.told.delete('push'); }
      if ('taxi' in i) { if (f.reached || !m && f.stage !== 'push') { done.push('unable'); continue; } f.want = i.taxi; }
      if ('hold' in i) { if (!m || f.reached || !f.told.has('hold')) { done.push('unable'); continue; } m.pause = Math.min(m.pause, m.s + m.v * m.v / 2 / SLOW + 1); m.halted = true; }
      if ('go' in i && m && !f.told.has('hold')) { m.halted = false; m.pause = f.stage === 'push' && !f.told.has('taxi') ? m.path.cusp! + 0.02 : f.asks === 'taxi' ? m.pause : Infinity; }
      done.push(words);
    }
    const text = done.join(', '); this.write('pilot', `${text[0].toUpperCase()}${text.slice(1)}, ${f.plan.spoken}.`, f.a.callsign);
  }
  /** Starts a route that has been given, as soon as the pushback is over and, in relaxed mode, nobody would be locked in by it. */
  private setOff(f: TowerFlight) {
    const m = f.mover!, via = f.want!; if (this.pushing(f) || m.wait > 0 || f.stage === 'holding' || f.stage === 'crossing') return;
    if (!noRoute(via) || !(f.stage === 'push' || f.told.has('taxi') && m.pause < Infinity && !f.told.has('hold'))) {
      const way = this.route(f, via); if (!way) { f.want = null; f.told.delete('taxi'); if (m.pause < Infinity && !f.told.has('hold')) f.asks = 'taxi'; this.write('pilot', `Unable, we cannot get there from here, ${f.plan.spoken}.`, f.a.callsign); return; }
      if (!this.traffic.change(m, way.path, way.s)) return;
    }
    this.routed.add(f); f.want = null; f.told.delete('taxi'); if (!f.told.has('hold')) m.pause = Infinity; f.since = this.time; if (f.stage === 'push') f.stage = 'taxi out';
    const next = this.ahead(f); m.stop = next?.hold ?? Infinity; f.point = f.plan.arriving ? this.net.crossing(m.path) ?? f.point : m.path.names.at(-1)!;
  }

  protected override taxi() {
    super.taxi();
    for (const f of this.flights) { const m = f.mover; if (!m || f.reached) continue; const id = f.a.callsign;
      if (f.want && this.ticks % 2 === 0) this.setOff(f);
      if (f.stage === 'landing' && f.asks !== 'taxi' && !f.told.has('taxi') && !f.want && !this.routed.has(f) && m.v < 26 && m.s + m.half > this.offAt(m, f.plan.runway) - 160 && m.held.length) { f.asks = 'taxi'; f.since = this.time; this.write('pilot', `${this.airport.data.radio.ground}, ${f.plan.spoken}, leaving runway ${spokenRunway(f.plan.runway)} at ${m.path.names[0]}, gate ${f.plan.gate}.`, id); }
      if (f.stage === 'push' && !f.want && !f.told.has('taxi') && f.asks !== 'taxi' && !this.pushing(f) && m.wait <= 0) { f.asks = 'taxi'; f.since = this.time; this.write('pilot', `${f.plan.spoken}, pushback complete, ready to taxi.`, id); }
      // Standing in line behind someone at the same holding point counts as having arrived: the rest is up to Tower.
      if (f.stage === 'taxi out' && m.v < IDLE && m.still > 3 && m.pause === Infinity) { const o = this.traffic.blockedBy(m), g = o && this.flights.find(v => v.mover === o); if (g?.reached && g.point === f.point && distance(g.a.pos, f.a.pos) * NM_M < g.mover!.half + m.half + 70) this.done(f, 'at the runway'); }
    }
  }
  protected override everySecond() {
    super.everySecond(); if (this.over) return;
    if (this.auto) runRunways(this, (f, i: TowerInstruction) => { if (this.cannotTower(f, i) || super.rule(f, i)) return false; super.send(f, [i]); return true; });
    this.meetings = []; if (!this.realistic) return; const live = this.traffic.strict ? [] : this.known().filter(m => m.held.length); // nobody can say where an aircraft without a route will go
    for (let i = 0; i < live.length; i++) for (let j = 0; j < i; j++) { const hit = this.traffic.meet(live[i], live[j]); if (hit && hit.seconds < WARN_S) this.meetings.push({ a: live[j].id, b: live[i].id, level: 'amber', seconds: Math.round(hit.seconds), place: this.net.placeOf(hit.cell) }); }
    this.jammed(); this.nearMeetings();
  }
  /** Warnings that never became a jam: each pair's closest one is kept once they have been clear for CLOSE_END_S. */
  private nearMeetings() {
    for (const v of this.meetings) { const key = [v.a, v.b].sort().join(' '), o = this.warned.get(key); if (v.level === 'red') { this.warned.delete(key); this.jamPairs.add(key); continue; } if (this.jamPairs.has(key)) continue;
      if (o) o.seen = this.time; if (o && v.seconds >= o.m.margin!) continue; const [a, b] = key.split(' '), m: Moment[] = []; this.moment({ kind: 'close', a, b, what: `${a} and ${b} nearly met nose to nose`, detail: `${a} and ${b} came within ${v.seconds} seconds of meeting nose to nose on ${v.place}.`, points: 0, margin: v.seconds }, m); if (o) o.m = m[0]; else this.warned.set(key, { m: m[0], seen: this.time }); }
    for (const [key, o] of this.warned) if (this.time - o.seen > CLOSE_END_S) { this.closeCalls.push(o.m); this.warned.delete(key); }
  }
  protected override stillClose() { return [...this.warned.values()].map(o => o.m); }
  private known() { return this.flights.flatMap(f => f.mover && this.routed.has(f) ? [f.mover] : []); }
  /** Aircraft that block each other in a ring. After a minute a tug takes one of them away, and that counts as a broken rule. */
  private jammed() {
    const known = new Set(this.known()), left = new Set(this.traffic.locked().filter(m => known.has(m))), rings = new Map<string, Mover[]>();
    for (const m of left) { const seen: Mover[] = []; let at: Mover | null = m; while (at && left.has(at) && !seen.includes(at)) { seen.push(at); at = at.still > 5 ? this.traffic.blockedBy(at) : null; } if (at && at === m) rings.set(seen.map(o => o.id).sort().join(' '), seen); }
    for (const k of this.jams.keys()) if (!rings.has(k)) this.jams.delete(k);
    for (const [k, ring] of rings) {
      const since = this.jams.get(k) ?? (this.jams.set(k, this.time), this.time), cell = ring[0].path.cells[ring[0].next]?.id, place = cell === undefined ? 'the taxiway' : this.net.placeOf(cell), [a, b] = [ring[0].id, (ring[1] ?? ring[0]).id];
      this.meetings = this.meetings.filter(v => !(ring.some(o => o.id === v.a) && ring.some(o => o.id === v.b))); this.meetings.push({ a, b, level: 'red', seconds: Math.ceil(TUG_S - (this.time - since)), place }); if (this.time - since < TUG_S) continue;
      // The tug takes whoever frees the most others.
      const gone = ring.map(m => ({ m, n: this.traffic.locked(m).length })).sort((p, q) => p.n - q.n || q.m.path.length - q.m.s - (p.m.path.length - p.m.s))[0].m, f = this.flights.find(v => v.mover === gone)!; this.jams.delete(k); this.traffic.remove(gone); this.flights = this.flights.filter(v => v !== f);
      this.lose(`${ring.map(o => o.id).join(' and ')} met nose to nose on ${place}. A tug had to take ${gone.id} away.`, `jam ${this.time} ${k}`, ring.map(o => o.id), `${ring.map(o => o.id).join(' and ')} met nose to nose`); break;
    }
  }

  protected override phrase(f: TowerFlight, i: FieldInstruction): string {
    if ('push' in i) return `pushback approved${!noRoute(i.push) ? `, for ${this.road(f, i.push)}` : ''}`;
    if ('taxi' in i) return `taxi to ${f.plan.arriving ? `gate ${f.plan.gate}` : `runway ${spokenRunway(f.plan.runway)}`}${noRoute(i.taxi) && !f.mover ? '' : this.road(f, i.taxi) ? ` via ${this.road(f, i.taxi)}` : ''}`;
    return 'hold' in i ? 'hold position' : 'go' in i ? 'continue taxi' : super.phrase(f, i);
  }
  private road(f: TowerFlight, via: Route) { const way = this.route(f, via); return way ? this.names(way.path, Math.max(way.s, way.path.cusp ?? 0)).join(', ') : ''; }
}
