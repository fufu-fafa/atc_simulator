// Plays Ground in realistic mode the way an attentive person does: everyone gets the shortest route at once, unless it would soon meet someone, and when a warning comes up,
// whoever can still stop short of the stretch the two share, and gets there later, holds until the other one is through.
import { Ground, GroundNet, makeTowerTraffic, secondsBetween, type Airport, type Fleet, type Mover, type TowerFlight, type TowerRules, type TowerShiftData } from '../src';

/** Seconds ahead that matter for a new route, how long a pushback and an arrival beside its runway wait at most, and how early a warning is acted on. */
const AHEAD_S = 400, PUSH_WAIT_S = 300, EXIT_WAIT_S = 25, ACT_S = 75;
export function watchGround(airport: Airport, net: GroundNet, rules: TowerRules, data: TowerShiftData, fleet: Fleet, airlines: Record<string, string>, seed: number, watch?: (s: Ground) => void, limit = 100 * 60) {
  const s = new Ground(airport, net, rules, data, fleet, makeTowerTraffic(data, airport, fleet, rules, airlines, net.gates(data.departures.map(d => d.runway)), seed), seed, true), sent = new Set<string>(); let stuck = 0, stuckWho = '';
  /** Who holds, and for whom. */ const held = new Map<string, string>(); /** When a pair was last let go. */ const freed = new Map<string, number>(), pair = (a: string, b: string) => [a, b].sort().join(' ');
  /** This flight as it will taxi on a route it has not been given yet. */
  const planned = (f: TowerFlight, way: NonNullable<ReturnType<Ground['route']>>) => ({ path: way.path, s: way.s, next: 0, held: [], half: f.a.perf.lengthM / 2, span: f.a.perf.spanM, stop: way.path.strips.find(r => r.s0 > way.s && r.hold > way.s)?.hold ?? Infinity, pause: Infinity, wait: f.mover ? 0 : 70, halted: false }) as unknown as Mover;
  /** Does whatever holds this one up lead, one after another, to that one? */
  const waitsFor = (from: Mover, to: Mover) => { let at: Mover | null = from; for (let k = 0; at && k < 8; k++) { at = s.traffic.blockedBy(at); if (at === to) return true; } return false; };
  /** Metres left before the stretch these two share, and seconds until it gets there. */
  const before = (m: Mover, o: Mover) => { let room = Infinity; const c = m.path.cells, near = (id: number) => net.near[id].some((n, k) => net.gaps[id][k] < (m.span + o.span) / 2 + 4 && ahead.has(n)), ahead = new Set(o.path.cells.slice(Math.max(0, o.next - o.held.length)).map(v => v.id)); for (let i = Math.max(0, m.next - m.held.length); i < c.length; i++) if (near(c[i].id)) { room = c[i].s0 - m.half - m.s; break; } return { room, seconds: room < Infinity ? secondsBetween(m.path, m.s, m.s + Math.max(0, room)) + m.wait : Infinity }; };
  while (!s.over && s.time < limit) {
    s.step(); if (s.ticks % 4) continue; watch?.(s);
    for (const f of s.flights) if (f.mover && ['taxi in', 'taxi out', 'crossing'].includes(f.stage) && !f.asks && !f.reached && f.mover.still > stuck) { stuck = f.mover.still; stuckWho = `${f.a.callsign} ${f.stage} at ${Math.round(s.time)} s`; }
    for (const [id, other] of held) {
      const f = s.find(id), o = s.find(other); if (!f?.mover || !f.told.has('hold')) { held.delete(id); continue; }
      if (!o?.mover || o.reached || !s.traffic.couldLock(f.mover, o.mover) || waitsFor(o.mover, f.mover)) { s.command(id, [{ go: true }]); held.delete(id); freed.set(pair(id, other), s.time); }
    }
    for (const m of s.meetings) {
      const a = s.find(m.a), b = s.find(m.b); if (m.level !== 'amber' || m.seconds >= ACT_S || !a?.mover || !b?.mover || held.get(m.a) === m.b || held.get(m.b) === m.a || s.time - (freed.get(pair(m.a, m.b)) ?? -Infinity) < 20) continue;
      const can = ([[a, b], [b, a]] as const).map(([f, o]) => ({ f, o, ...before(f.mover!, o.mover!) })).filter(v => v.f.stage !== 'push' && !held.has(v.f.a.callsign) && v.room > v.f.mover!.v ** 2 / 1.2 + 12).sort((p, q) => q.seconds - p.seconds)[0];
      if (can && !s.command(can.f.a.callsign, [{ hold: true }])) held.set(can.f.a.callsign, can.o.a.callsign);
    }
    if (s.time % 3) continue;
    for (const f of [...s.flights].sort((a, b) => Number(b.plan.arriving) - Number(a.plan.arriving) || a.since - b.since)) {
      if (!f.asks || f.want) continue; const id = f.a.callsign, push = f.asks === 'push'; if (!push && sent.has(id)) { s.command(id, [{ taxi: [] }]); continue; }
      const drawn = s.shortest(f, []), way = drawn && s.route(f, drawn); if (!drawn || !way || push && s.rule(f, { push: drawn })) continue;
      if (s.time - f.since < (push ? PUSH_WAIT_S : EXIT_WAIT_S)) { const me = planned(f, way); if (s.flights.some(o => o !== f && o.mover && !o.reached && s.hasRoute(o) && (s.traffic.meet(me, o.mover)?.seconds ?? Infinity) < AHEAD_S)) continue; }
      if (!s.command(id, [push ? { push: drawn } : { taxi: drawn }])) sent.add(id);
    }
  }
  return { s, stuck, stuckWho };
}
