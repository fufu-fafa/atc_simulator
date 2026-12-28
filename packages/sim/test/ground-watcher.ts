// Plays Ground in realistic mode the way an attentive person does: everyone gets the shortest route at once, unless it would soon meet someone, and when a warning comes up,
// whoever can still stop short of the stretch the two share, and gets there later, holds until the other one is through.
import { Ground, GroundNet, makeTowerTraffic, secondsBetween, type Airport, type Fleet, type GroundInstruction, type Mover, type TowerFlight, type TowerRules, type TowerShiftData } from '../src';

/** Seconds ahead that matter for a new route, and how few still do once a pushback or an arrival beside its runway has waited this long, and how early a warning is acted on. */
const AHEAD_S = 400, SOON_S = 150, PUSH_WAIT_S = 300, EXIT_WAIT_S = 25, ACT_S = 75, REPLY_S = 6, START_S = 70;
export function watchGround(airport: Airport, net: GroundNet, rules: TowerRules, data: TowerShiftData, fleet: Fleet, airlines: Record<string, string>, seed: number, watch?: (s: Ground) => void, limit = 100 * 60) {
  const s = new Ground(airport, net, rules, data, fleet, makeTowerTraffic(data, airport, fleet, rules, airlines, net.gates(data.departures.map(d => d.runway)), seed), seed, true), look = watcher(s, (id, list) => s.command(id, list)); let stuck = 0, stuckWho = '';
  while (!s.over && s.time < limit) {
    s.step(); if (s.ticks % 4) continue; watch?.(s);
    for (const f of s.flights) if (f.mover && ['taxi in', 'taxi out', 'crossing'].includes(f.stage) && !f.asks && !f.reached && f.mover.still > stuck) { stuck = f.mover.still; stuckWho = `${f.a.callsign} ${f.stage} at ${Math.round(s.time)} s`; }
    look();
  }
  return { s, stuck, stuckWho };
}
/** The same player for a field that someone else keeps going: call what it returns once a second. */
export function watcher(s: Ground, say: (callsign: string, list: GroundInstruction[]) => string | null) {
  const { net } = s, sent = new Set<string>();
  /** Who holds, and for whom. */ const held = new Map<string, string>(); /** When a pair was last let go. */ const freed = new Map<string, number>(), pair = (a: string, b: string) => [a, b].sort().join(' ');
  /** This flight as it will taxi on a route it has not been given yet. A pushback is in the lane within seconds, but it may be a minute longer until it moves off: both have to go well. */
  const planned = (f: TowerFlight, way: NonNullable<ReturnType<Ground['route']>>) => (f.mover ? [0] : [REPLY_S, START_S]).map(wait => ({ path: way.path, s: way.s, next: 0, held: [], half: f.a.perf.lengthM / 2, span: f.a.perf.spanM, stop: way.path.strips.find(r => r.s0 > way.s && r.hold > way.s)?.hold ?? Infinity, pause: Infinity, wait, halted: false }) as unknown as Mover);
  /** Someone who has been told to hold will go on later, all the same. */
  const going = (m: Mover): Mover => m.halted ? { ...m, halted: false, pause: Infinity } : m;
  /** Does whatever holds this one up lead, one after another, to that one? */
  const waitsFor = (from: Mover, to: Mover) => { let at: Mover | null = from; for (let k = 0; at && k < 8; k++) { at = s.traffic.blockedBy(at); if (at === to) return true; } return false; };
  /** Metres left before the stretch these two share, and seconds until it gets there. */
  const before = (m: Mover, o: Mover) => { let room = Infinity; const c = m.path.cells, near = (id: number) => net.near[id].some((n, k) => net.gaps[id][k] < (m.span + o.span) / 2 + 4 && ahead.has(n)), ahead = new Set(o.path.cells.slice(Math.max(0, o.next - o.held.length)).map(v => v.id)); for (let i = Math.max(0, m.next - m.held.length); i < c.length; i++) if (near(c[i].id)) { room = c[i].s0 - m.half - m.s; break; } return { room, seconds: room < Infinity ? secondsBetween(m.path, m.s, m.s + Math.max(0, room)) + m.wait : Infinity }; };
  return () => {
    for (const [id, other] of held) {
      const f = s.find(id), o = s.find(other); if (!f?.mover || !f.told.has('hold')) { held.delete(id); continue; }
      if (!o?.mover || o.reached || !s.traffic.couldLock(f.mover, o.mover) || waitsFor(o.mover, f.mover)) { say(id, [{ go: true }]); held.delete(id); freed.set(pair(id, other), s.time); }
    }
    for (const m of s.meetings) {
      const a = s.find(m.a), b = s.find(m.b); if (m.level !== 'amber' || m.seconds >= ACT_S || !a?.mover || !b?.mover || held.get(m.a) === m.b || held.get(m.b) === m.a || s.time - (freed.get(pair(m.a, m.b)) ?? -Infinity) < 20) continue;
      const can = ([[a, b], [b, a]] as const).map(([f, o]) => ({ f, o, ...before(f.mover!, o.mover!) })).filter(v => v.f.stage !== 'push' && !held.has(v.f.a.callsign) && v.room > v.f.mover!.v ** 2 / 1.2 + 12).sort((p, q) => q.seconds - p.seconds)[0];
      if (can && !say(can.f.a.callsign, [{ hold: true }])) held.set(can.f.a.callsign, can.o.a.callsign);
    }
    if (s.time % 3) return;
    for (const f of [...s.flights].sort((a, b) => Number(b.plan.arriving) - Number(a.plan.arriving) || a.since - b.since)) {
      if (!f.asks || f.want) continue; const id = f.a.callsign, push = f.asks === 'push'; if (!push && sent.has(id)) { say(id, [{ taxi: [] }]); continue; }
      let drawn = s.shortest(f, []), way = drawn && s.route(f, drawn); if (!drawn || !way || push && s.rule(f, { push: drawn })) continue; const far = s.time - f.since < (push ? PUSH_WAIT_S : EXIT_WAIT_S) ? AHEAD_S : push ? SOON_S : 0, long = way.path.length - way.s;
      const meets = (w: typeof way, seconds: number) => { const me = planned(f, w!); return s.flights.some(o => o !== f && o.mover && !o.reached && s.hasRoute(o) && me.some(m => (s.traffic.meet(m, going(o.mover!))?.seconds ?? Infinity) < seconds)); };
      // Someone comes the other way: go by one of the taxiways that have a usual direction, as the arrows on the map say, if that is not much longer.
      if (meets(way, AHEAD_S)) { const round = Object.keys(s.airport.data.taxi.flow?.[f.plan.runway] ?? {}).map(by => s.shortest(f, [by])).find(d => { const w = d && s.route(f, d); return !!w && w.path.length - w.s < long * 1.5 && !(push && s.rule(f, { push: d! })) && !meets(w, AHEAD_S); }); if (round) drawn = round; else if (meets(way, far)) continue; }
      if (!say(id, [push ? { push: drawn } : { taxi: drawn }])) sent.add(id);
    }
  };
}
