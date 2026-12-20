// One shift as Soekarno-Hatta Ground: pushbacks, taxi routes and who waits for whom. Tower runs the runways by itself.
import type { FieldInstruction, GroundInstruction, TowerInstruction } from './commands';
import { distance, NM_M } from './geo';
import { secondsBetween, type Mover, type Path, type Via } from './ground';
import { POINTS, spokenRunway } from './session';
import { runRunways, Tower, type TowerFlight, type TowerPlan } from './tower';

/** Two aircraft that will meet nose to nose on one taxiway, or already have. */
export interface Meeting { a: string; b: string; level: 'amber' | 'red'; /** Until they meet, or until a tug is called. */ seconds: number; place: string }
/** Warn this early, and call a tug after this long nose to nose. */
const WARN_S = 90, TUG_S = 60, IDLE = 0.3, /** Comfortable braking, m/s². */ SLOW = 0.6;

export class Ground extends Tower {
  meetings: Meeting[] = []; /** Arrivals that have had their route. */ private routed = new WeakSet<TowerFlight>(); private jams = new Map<string, number>();
  override get ground() { return true; }

  // Who calls, and when.
  protected override planDeparture(p: TowerPlan) { this.coming.push({ start: p.at, plan: p }); this.parked.push({ callsign: p.callsign, type: p.type, gate: p.gate, until: Infinity }); }
  protected override wake(f: TowerFlight) {
    const p = f.plan, gate = this.net.stands.get(p.gate)!, lane = this.net.nodes[this.net.ways[gate.way].from], half = this.fleet[p.type].lengthM / 2, L = Math.hypot(gate.end.x - lane.x, gate.end.y - lane.y), k = half / L;
    f.a = this.standing(p, { x: gate.end.x + (lane.x - gate.end.x) * k, y: gate.end.y + (lane.y - gate.end.y) * k }, Math.atan2(gate.end.x - lane.x, gate.end.y - lane.y) * 180 / Math.PI); f.stage = 'stand'; f.asks = 'push';
    const way = this.route(f, [])!.path; f.due = this.time + 25 + secondsBetween(way, half, way.strips[0].hold) + this.rules.allowance.taxiOutS; this.write('pilot', `Soekarno Ground, ${p.spoken}, gate ${p.gate}, request pushback, runway ${spokenRunway(p.runway)}.`, p.callsign);
  }
  protected override radio() { /* Tower's frequency: not heard here */ }
  protected override done(f: TowerFlight, step: 'landed' | 'at the runway' | 'in the air' | 'at the gate') {
    if (step === 'at the gate') { this.add('landed', POINTS.landed); this.late(f); }
    if (step === 'at the runway' && !f.reached) { f.reached = true; this.add('departed', POINTS.departed); this.late(f); this.write('Ground', `${f.plan.spoken}, contact Tower.`, f.a.callsign); } if (step === 'at the runway') f.due = Infinity;
  }
  /** An arrival stops clear of the runway until it has its route. */
  protected override leave(f: TowerFlight, options: ReturnType<Ground['ways']>) { super.leave(f, options); const m = f.mover!; if (!f.told.has('taxi') && !this.routed.has(f)) m.pause = this.offAt(m, f.plan.runway) + m.half + 8; }

  // Routes.
  /** Is it being pushed back? */
  pushing(f: TowerFlight) { const m = f.mover; return !!m && m.path.cusp !== null && m.s <= m.path.cusp; }
  /** The route a flight would take past these taxiways, without giving it: null if there is none. With no vias: the usual way, or the one it already has. */
  route(f: TowerFlight, via: Via[]): { path: Path; s: number } | null {
    const p = f.plan, m = f.mover, half = this.fleet[p.type].lengthM / 2; let way: { path: Path; s: number } | null = null;
    if (p.arriving) { if (!m) return null; way = !via.length && !this.routed.has(f) ? { path: m.path, s: m.s } : this.net.change(m.path, m.s, this.traffic.reach(m), half, [this.net.stands.get(p.gate)!.way], via); }
    else {
      const all = this.net.entries(p.runway).map(e => e.way), goals = this.fleet[p.type].wake === 'M' ? all : all.slice(0, 1); // heavy aircraft need the full runway
      if (!m) { if (via.length) { const path = this.net.depart(p.runway, p.gate, goals, half, via); way = path && { path, s: half }; } else way = this.usual(p, goals, half); }
      else if (!via.length && f.stage === 'push') way = { path: m.path, s: m.s };
      else { const s = this.pushing(f) ? m.path.cusp! + 0.01 : m.s; way = this.net.change(m.path, s, Math.max(this.traffic.reach(m), s + half + 25), half, goals, via); }
    }
    if (!way) return null; const over = p.arriving ? way.path.strips.filter(r => r.runway !== p.runway).length : way.path.strips.length; return over > 1 ? null : way; // nobody is sent across a runway without a reason
  }
  /** The way to the holding point with fewer aircraft on their way to it. */
  private usual(p: TowerPlan, goals: number[], half: number) {
    const ways = goals.flatMap(g => { const path = this.net.depart(p.runway, p.gate, g, half); return path ? [{ path, s: half }] : []; }), line = (v: Path) => this.flights.filter(o => o.point === v.names.at(-1) && !['rolling', 'airborne'].includes(o.stage)).length * 90 + v.t[v.t.length - 1]; return ways.sort((a, b) => line(a.path) - line(b.path))[0] ?? null;
  }
  /** The named taxiways still ahead of it, in order. */
  names(path: Path, s: number) { return [...new Set(path.pts.slice(Math.max(0, Math.floor(s / 4))).map(p => p.name).filter(n => /^[A-Z]+\d+M?$/.test(n)))]; }
  /** Who stands in its way, or goes first, when it has been standing for a moment. */
  waitsFor(f: TowerFlight): string | null { const m = f.mover; return !m || m.still < 5 || m.wait > 0 || m.s > m.pause - 1 || m.s + m.half > m.stop - 5 ? null : this.traffic.blockedBy(m)?.id ?? null; }

  // Clearances.
  override cannot(f: TowerFlight, i: FieldInstruction, all: FieldInstruction[] = []): string | null {
    const id = f.a.callsign, m = f.mover; if (!('push' in i || 'taxi' in i || 'hold' in i || 'go' in i)) return `That is for Tower to say.`;
    if (f.reached || ['final', 'around', 'holding', 'crossing', 'lining up', 'lined up', 'rolling', 'airborne'].includes(f.stage)) return `${id} is with Tower.`;
    if ('push' in i) return f.stage !== 'stand' ? `${id} has already left its gate.` : f.told.has('push') ? `${id} is already cleared to push back.` : this.route(f, i.push) ? null : `There is no such way out for ${id}.`;
    if ('taxi' in i) {
      if (f.stage === 'stand') return f.told.has('push') || all.some(o => 'push' in o) ? this.route(f, i.taxi) ? null : `There is no such way for ${id}.` : `${id} has to push back first.`;
      if (f.stage === 'landing' && f.asks !== 'taxi' && !this.routed.has(f)) return `${id} is still on the runway.`; if (f.want) return `${id} has only just been given its route.`; return this.route(f, i.taxi) ? null : `There is no such way for ${id} from here.`;
    }
    if ('hold' in i) return !m || f.asks || f.stage === 'landing' || f.told.has('hold') || f.stage === 'stand' ? `${id} is not moving.` : null;
    return f.told.has('hold') ? null : `${id} has not been told to hold.`;
  }
  override rule(f: TowerFlight, i: FieldInstruction): string | null {
    if ('push' in i) { const way = this.route(f, i.push)!.path, who = this.traffic.inTheWay(way, way.cusp!, f.a.perf.spanM); return who ? `${who.id} is behind it.` : null; }
    if ('taxi' in i) { if (!i.taxi.length || !f.mover || this.pushing(f)) return null; const way = this.route(f, i.taxi)!; return this.traffic.change(f.mover, way.path, way.s, true) ? null : 'Someone is coming the other way there.'; }
    return 'hold' in i || 'go' in i ? null : super.rule(f, i);
  }
  protected override send(f: TowerFlight, instructions: FieldInstruction[]) {
    if (!instructions.some(i => 'push' in i || 'taxi' in i || 'hold' in i || 'go' in i)) { super.send(f, instructions); return; }
    const text = instructions.map(i => this.phrase(f, i)).join(', '); for (const i of instructions as GroundInstruction[]) { if ('push' in i) { f.told.add('push'); f.asks = null; } if ('taxi' in i) { f.told.add('taxi'); f.asks = null; } if ('hold' in i) f.told.add('hold'); if ('go' in i) f.told.delete('hold'); }
    this.write('Ground', `${f.plan.spoken}, ${text}.`, f.a.callsign); this.enqueue(f, instructions);
  }
  protected override apply(f: TowerFlight, instructions: FieldInstruction[]) {
    if (!instructions.some(i => 'push' in i || 'taxi' in i || 'hold' in i || 'go' in i)) { super.apply(f, instructions); return; }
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
    if (via.length || !(f.stage === 'push' || f.told.has('taxi') && m.pause < Infinity && !f.told.has('hold'))) {
      const way = this.route(f, via); if (!way) { f.want = null; f.told.delete('taxi'); if (m.pause < Infinity && !f.told.has('hold')) f.asks = 'taxi'; this.write('pilot', `Unable, we cannot get there from here, ${f.plan.spoken}.`, f.a.callsign); return; }
      if (!this.traffic.change(m, way.path, way.s)) return;
    }
    this.routed.add(f); f.want = null; f.told.delete('taxi'); if (!f.told.has('hold')) m.pause = Infinity; f.since = this.time; if (f.stage === 'push') f.stage = 'taxi out';
    const next = this.ahead(f); m.stop = next?.hold ?? Infinity; f.point = f.plan.arriving ? m.path.names.filter(n => /^N\dM$/.test(n)).at(-1) ?? f.point : m.path.names.at(-1)!;
  }

  protected override taxi() {
    super.taxi();
    for (const f of this.flights) { const m = f.mover; if (!m || f.reached) continue; const id = f.a.callsign;
      if (f.want && this.ticks % 2 === 0) this.setOff(f);
      if (f.stage === 'landing' && f.asks !== 'taxi' && !f.told.has('taxi') && !f.want && !this.routed.has(f) && m.v < 26 && m.s + m.half > this.offAt(m, f.plan.runway) - 160 && m.held.length) { f.asks = 'taxi'; f.since = this.time; this.write('pilot', `Soekarno Ground, ${f.plan.spoken}, leaving runway ${spokenRunway(f.plan.runway)} at ${m.path.names[0]}, gate ${f.plan.gate}.`, id); }
      if (f.stage === 'push' && !f.want && !f.told.has('taxi') && f.asks !== 'taxi' && !this.pushing(f) && m.wait <= 0) { f.asks = 'taxi'; f.since = this.time; this.write('pilot', `${f.plan.spoken}, pushback complete, ready to taxi.`, id); }
      // Standing in line behind someone at the same holding point counts as having arrived: the rest is up to Tower.
      if (f.stage === 'taxi out' && m.v < IDLE && m.still > 3 && m.pause === Infinity) { const o = this.traffic.blockedBy(m), g = o && this.flights.find(v => v.mover === o); if (g?.reached && g.point === f.point && distance(g.a.pos, f.a.pos) * NM_M < g.mover!.half + m.half + 70) this.done(f, 'at the runway'); }
    }
  }
  protected override everySecond() {
    super.everySecond(); if (this.over) return;
    runRunways(this, (f, i: TowerInstruction) => { if (super.cannot(f, i) || super.rule(f, i)) return false; super.send(f, [i]); return true; });
    this.meetings = []; if (!this.realistic) return; const live = this.traffic.movers.filter(m => m.held.length);
    for (let i = 0; i < live.length; i++) for (let j = 0; j < i; j++) { const hit = this.traffic.meet(live[i], live[j]); if (hit && hit.seconds < WARN_S) this.meetings.push({ a: live[j].id, b: live[i].id, level: 'amber', seconds: Math.round(hit.seconds), place: this.net.placeOf(hit.cell) }); }
    this.jammed();
  }
  /** Aircraft that block each other in a ring. After a minute a tug takes one of them away, and that counts as a broken rule. */
  private jammed() {
    const left = new Set(this.traffic.locked()), rings = new Map<string, Mover[]>();
    for (const m of left) { const seen: Mover[] = []; let at: Mover | null = m; while (at && left.has(at) && !seen.includes(at)) { seen.push(at); at = at.still > 5 ? this.traffic.blockedBy(at) : null; } if (at && at === m) rings.set(seen.map(o => o.id).sort().join(' '), seen); }
    for (const k of this.jams.keys()) if (!rings.has(k)) this.jams.delete(k);
    for (const [k, ring] of rings) {
      const since = this.jams.get(k) ?? (this.jams.set(k, this.time), this.time), cell = ring[0].path.cells[ring[0].next]?.id, place = cell === undefined ? 'the taxiway' : this.net.placeOf(cell), [a, b] = [ring[0].id, (ring[1] ?? ring[0]).id];
      this.meetings = this.meetings.filter(v => !(ring.some(o => o.id === v.a) && ring.some(o => o.id === v.b))); this.meetings.push({ a, b, level: 'red', seconds: Math.ceil(TUG_S - (this.time - since)), place }); if (this.time - since < TUG_S) continue;
      // The tug takes whoever frees the most others.
      const gone = ring.map(m => ({ m, n: this.traffic.locked(m).length })).sort((p, q) => p.n - q.n || q.m.path.length - q.m.s - (p.m.path.length - p.m.s))[0].m, f = this.flights.find(v => v.mover === gone)!; this.jams.delete(k); this.traffic.remove(gone); this.flights = this.flights.filter(v => v !== f);
      this.lose(`${ring.map(o => o.id).join(' and ')} met nose to nose on ${place}. A tug had to take ${gone.id} away.`, `jam ${this.time} ${k}`); break;
    }
  }

  protected override phrase(f: TowerFlight, i: FieldInstruction): string {
    if ('push' in i) return `pushback approved${i.push.length ? `, for ${this.road(f, i.push)}` : ''}`;
    if ('taxi' in i) return `taxi to ${f.plan.arriving ? `gate ${f.plan.gate}` : `runway ${spokenRunway(f.plan.runway)}`}${this.road(f, i.taxi) ? ` via ${this.road(f, i.taxi)}` : ''}`;
    return 'hold' in i ? 'hold position' : 'go' in i ? 'continue taxi' : super.phrase(f, i);
  }
  private road(f: TowerFlight, via: Via[]) { const way = this.route(f, via); return way ? this.names(way.path, Math.max(way.s, way.path.cusp ?? 0)).join(', ') : ''; }
}
