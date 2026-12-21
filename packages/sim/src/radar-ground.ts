// The ground traffic of a radar shift: arrivals taxi to a gate, departures taxi out and line up. It only follows the shift and never changes it, so scores and replays stay the same.
import { approachFrame, otherEnd } from './airport';
import { copyAircraft } from './aircraft';
import { clamp, NM_M, type Point } from './geo';
import { secondsBetween, type GroundNet } from './ground';
import { onGround } from './rules';
import type { Flight, Shift } from './shift';
import { openGates, Tower, type TowerFlight, type TowerPlan, type TowerRules } from './tower';
import { allRunways, type Departure, type Plan } from './traffic';

/** EARLY: departures reach the runway this many seconds before they are ready, so the first in line has time to line up. EARLY_MIXED: the same for a runway that also takes landings, whose arrivals leave it onto the departures' taxiways and hold them up. SPARE: seconds kept between a crossing and the next take-off. A take-off rolls from where it lined up, about 100 m from where the shift starts it. Once it is fast, from HOLD seconds on, that difference fades away over BLEND seconds. */
const EARLY = 240, EARLY_MIXED = 300, SPARE = 20, HOLD = 15, BLEND = 20;
/** How long before a runway opens after a change the first departure may line up on it. */
const LINE_UP_EARLY = 30;
const planOf = (p: Plan, runway: string, arriving: boolean, rules: TowerRules): TowerPlan => ({ at: p.at, callsign: p.callsign, spoken: p.spoken, type: p.type, runway, arriving, gate: '', terminal: Object.keys(rules.terminals).find(t => rules.terminals[t].includes(p.callsign.slice(0, 3))) ?? 'T3' });

/** A departure, with how many seconds early it should reach the runway. */
type RadarPlan = TowerPlan & { early: number };

export class RadarGround extends Tower {
  private noticed = new Set<string>(); private offs = new Map<string, { by: Point; at: number }>();
  /** Take-offs so far, and how many of them were lined up in time. */ readonly count = { off: 0, linedUp: 0 };
  /** Pairs of callsigns that changed aircraft, in order. */ readonly swaps: [string, string][] = [];
  constructor(readonly shift: Shift, net: GroundNet, rules: TowerRules, departures: Departure[]) {
    const { data, airport, fleet, seed } = shift;
    super(airport, net, rules, { id: data.id, name: data.name, position: '', teaches: '', brief: [], wind: data.wind, seed, arrivals: [], departures: [] }, fleet, departures.map((d): RadarPlan => ({ ...planOf(d, d.runway, false, rules), early: allRunways(data).includes(d.runway) ? EARLY_MIXED : EARLY })), seed, false);
    this.traffic.patient = false; // lines at the holding points are normal here, and must not hold up every pushback
  }
  protected override radio() { /* nobody hears it */ }
  protected override done() { /* the shift keeps the score */ }
  /** Departures start at a gate and wait at whichever holding point has fewer before them, as in the tower, so the next one in the shift's order can always get past; heavy ones take the full runway. */
  protected override planDeparture(p: TowerPlan, queued: Record<string, number>) {
    const list = openGates(this.net.gates([p.runway]), this.parked, p.type, p.terminal, this.fleet), gate = list[Math.floor(this.rnd() * list.length)]?.id; if (!gate) return;
    const ways = this.net.entries(p.runway).flatMap((e, i) => { const path = (this.fleet[p.type].wake === 'M' || !i) && this.net.depart(p.runway, gate, e.way, this.fleet[p.type].lengthM / 2); return path ? [path] : []; }).sort((a, b) => (queued[a.names.at(-1)!] ?? 0) - (queued[b.names.at(-1)!] ?? 0)), path = ways[0]; if (!path) return; queued[path.names.at(-1)!] = (queued[path.names.at(-1)!] ?? 0) + 1;
    this.coming.push({ start: p.at - secondsBetween(path, 0, path.strips[0].hold) - (p as RadarPlan).early, plan: { ...p, gate }, path, point: path.names.at(-1)! }); this.parked.push({ callsign: p.callsign, type: p.type, gate, until: Infinity });
  }

  /** Call this after every step of the shift. */
  override step() {
    this.arrivals();
    for (const f of this.shift.flights) { if (this.noticed.has(f.a.callsign)) continue; if (f.a.phase === 'rollout') this.landed(f); else if (f.a.phase === 'takeoff') this.rolls(f); }
    this.taxi(); this.ticks++; if (this.ticks % 4 === 0) this.parked = this.parked.filter(p => p.until > this.time);
  }
  private landed(s: Flight) {
    this.noticed.add(s.a.callsign); const a = copyAircraft(s.a), p = planOf(s.plan, a.cleared.approach ?? s.runway, true, this.rules), f = this.flight({ ...p, gate: this.freeGate(p) }); f.a = a;
    if (!this.ways(f, { x: a.pos.x * NM_M, y: a.pos.y * NM_M }, a.groundSpeed * 0.514444).length) return; // no exit it can still take: it stays where the shift has it
    this.flights.push(f); this.touchdown(f);
  }
  private rolls(s: Flight) {
    this.noticed.add(s.a.callsign); this.count.off++; const f = this.find(s.a.callsign); this.coming = this.coming.filter(c => c.plan.callsign !== s.a.callsign); this.parked = this.parked.filter(k => k.callsign !== s.a.callsign); if (!f) return;
    if (f.stage === 'lined up') { this.count.linedUp++; this.offs.set(s.a.callsign, { by: { x: f.a.pos.x - s.a.pos.x, y: f.a.pos.y - s.a.pos.y }, at: this.time }); }
    this.traffic.remove(f.mover!); this.flights = this.flights.filter(o => o !== f);
  }
  protected override taxi() {
    // On each runway, the one the shift lets go next lines up as soon as the one before has gone.
    for (const rw of new Set(this.flights.filter(f => !f.plan.arriving).map(f => f.plan.runway))) {
      const out = this.flights.filter(f => !f.plan.arriving && f.plan.runway === rw); if (out.some(f => f.stage === 'lining up' || f.stage === 'lined up')) continue;
      let next = out.find(f => f.stage === 'holding' && this.clearToLineUp(f));
      // The one the shift wants may be stuck in the line behind: the first in line takes its callsign instead.
      const want = this.wanted(rw), first = out.filter(f => f.stage === 'holding').sort((a, b) => a.since - b.since)[0]; if (!next && want && first && first.plan.callsign !== want && this.swap(first, want)) next = first;
      if (next && !this.rolling(next)) next.acts.add('lineUp');
    }
    for (const f of this.flights) if (f.plan.arriving && f.stage === 'holding') { if (this.mayCross(f)) f.acts.add('cross'); else f.acts.delete('cross'); }
    super.taxi();
  }
  /** Tower in the shift says who lines up on a runway that also takes landings; on the others, the next one it will let go. */
  private wanted(rw: string) { const s = this.shift; return !s ? null : s.allRunways.includes(rw) ? s.linedUp(rw) : s.nextFrom(rw); }
  /** A runway that opens after a change takes nobody onto it until shortly before. */
  private clearToLineUp(f: TowerFlight) { if (!this.shift) return !this.flights.some(o => o !== f && !o.plan.arriving && o.plan.runway === f.plan.runway && o.stage === 'holding' && o.since < f.since); return this.shift.opensFor(f.plan.runway, LINE_UP_EARLY) && this.wanted(f.plan.runway) === f.plan.callsign; }
  /** Gives this aircraft the callsign the shift wants next, and that one's callsign to it, wherever it is: at its gate or taxiing. Each keeps its own size and route on the ground; only the names change, and the departure is drawn at its real size once it rolls. */
  private swap(f: TowerFlight, id: string) {
    const g = this.flights.find(o => o.plan.callsign === id), c = g ? null : this.coming.find(o => o.plan.callsign === id); if (!g && !c) return false;
    const other = (g?.plan ?? c!.plan); if (g && ['lining up', 'lined up', 'rolling'].includes(g.stage)) return false;
    const mine = { callsign: f.plan.callsign, spoken: f.plan.spoken }, theirs = { callsign: other.callsign, spoken: other.spoken };
    f.plan = { ...f.plan, ...theirs }; f.a.callsign = theirs.callsign; if (f.mover) f.mover.id = theirs.callsign;
    if (g) { g.plan = { ...g.plan, ...mine }; g.a.callsign = mine.callsign; if (g.mover) g.mover.id = mine.callsign; } else c!.plan = { ...c!.plan, ...mine };
    for (const k of this.parked) k.callsign = k.callsign === mine.callsign ? theirs.callsign : k.callsign === theirs.callsign ? mine.callsign : k.callsign;
    this.swaps.push([mine.callsign, theirs.callsign]); return true;
  }
  /** Is a take-off still near the start of the runway? */
  private rolling(f: TowerFlight) { return !!this.shift?.flights.some(o => o.exit && o.runway === f.plan.runway && onGround(o.a) && this.beyond(o, f.plan.runway) < 500); }
  private beyond(o: Flight, runway: string) { return -approachFrame(this.airport.ends[runway], o.a.pos).along * NM_M; }
  /** Nobody is taking off towards it, from either end of the runway, and it will be across before the next one can. */
  private mayCross(f: TowerFlight) {
    const r = this.ahead(f), m = f.mover!; if (!r) return false; const at = this.pastAt(m.path, (r.s0 + r.s1) / 2, r.runway);
    for (const rw of [r.runway, otherEnd(this.airport, r.runway)]) {
      const here = rw === r.runway ? at : this.pastAt(m.path, (r.s0 + r.s1) / 2, rw);
      if (this.shift.flights.some(o => o.exit && o.runway === rw && o.a.altitude < 1500 && this.beyond(o, rw) < here + 150)) return false;
      if (this.shift.time + secondsBetween(m.path, m.s, r.s1 + 2 * m.half) + SPARE >= this.shift.offFrom(rw)) return false;
    }
    return true;
  }

  /** Where an aircraft of the shift is drawn: on its way to the gate once it has landed, otherwise where the shift has it. */
  place(s: Flight): { pos: Point; heading: number; gate: string | null } {
    const f = onGround(s.a) ? this.find(s.a.callsign) : undefined; if (f?.mover && f.plan.arriving) return { pos: f.a.pos, heading: f.a.heading, gate: f.stage === 'landing' ? null : f.plan.gate };
    const o = this.offs.get(s.a.callsign), k = o ? clamp((HOLD + BLEND - this.time + o.at) / BLEND, 0, 1) : 0; return { pos: o && k > 0 ? { x: s.a.pos.x + o.by.x * k, y: s.a.pos.y + o.by.y * k } : s.a.pos, heading: s.a.heading, gate: null };
  }
  /** Everyone on the ground that the shift does not have: not called yet, or finished with. */
  get others() { return this.flights.filter(f => f.mover && !this.shift.find(f.a.callsign)); }
}
