// Plays Ground. In relaxed mode it approves whatever may go. In realistic mode it plans: an aircraft leaves only if its route can lock with nobody who is under way, with another route or a short wait otherwise.
import { Ground, GroundNet, makeTowerTraffic, type Airport, type Fleet, type GroundInstruction, type Mover, type TowerFlight, type TowerRules, type TowerShiftData, type Route, type Via } from '../src';

/** Seconds an arrival may wait by its runway for a route before new pushbacks wait for it. */
const EXIT_WAIT_S = 20;

export interface GroundRun { s: Ground; /** The longest anyone under way stood still, in seconds. */ stuck: number; stuckWho: string; most: number }
export function playGround(airport: Airport, net: GroundNet, rules: TowerRules, data: TowerShiftData, fleet: Fleet, airlines: Record<string, string>, seed: number, realistic: boolean, careful = realistic, limit = 4 * 3600, watch?: (s: Ground) => void): GroundRun {
  const gates = net.gates(data.departures.map(d => d.runway)), s = new Ground(airport, net, rules, data, fleet, makeTowerTraffic(data, airport, fleet, rules, airlines, gates, seed), seed, realistic); let stuck = 0, stuckWho = '', most = 0; const look = groundPlayer(s, careful, (id, list) => s.command(id, list));
  while (!s.over && s.time < limit) {
    s.step(); if (s.ticks % 4) continue; watch?.(s); most = Math.max(most, s.traffic.movers.length);
    for (const f of s.flights) if (f.mover && ['taxi in', 'taxi out', 'crossing'].includes(f.stage) && !f.asks && !f.reached && f.mover.still > stuck) { stuck = f.mover.still; stuckWho = `${f.a.callsign} ${f.stage} at ${Math.round(s.time)} s`; }
    look();
  }
  return { s, stuck, stuckWho, most };
}
/** The same player for a field that someone else keeps going: call what it returns once a second. */
export function groundPlayer(s: Ground, careful: boolean, say: (callsign: string, list: GroundInstruction[]) => string | null) {
  /** Who has been sent off, and past which taxiways. */ const under = new Map<string, Route>();
  const choices = (f: TowerFlight): Via[][] => f.plan.arriving ? f.plan.runway === '24' ? [[], ['N7M'], ['N6M'], ['N8M'], ['N7M', 'NP2'], ['N8M', 'NP2']] : [[], ['SP2'], ['SP1']] : f.plan.runway === '25R' ? [[], ['NP1'], ['NP2'], ['N2'], ['N1'], ['NP1', 'N2']] : [[], ['SP1'], ['SP2'], ['S1'], ['S2']];
  /** Would this route oppose anyone under way? */
  const ahead = (f: TowerFlight, via: Route) => { const way = s.route(f, via); return way && { path: way.path, s: way.s, next: 0, held: [], half: f.a.perf.lengthM / 2, span: f.a.perf.spanM, stop: Infinity, pause: Infinity, wait: 0 } as unknown as Mover; };
  const clash = (f: TowerFlight, via: Via[]) => { const me = ahead(f, via); return !me || s.flights.some(o => { const sent = under.get(o.a.callsign); if (o === f || !sent || o.reached) return false; const other = o.mover ?? ahead(o, sent); return !!other && s.traffic.couldLock(me, other); }); }; // a crew that has not answered yet counts too
  return () => {
    // An arrival kept waiting by its runway comes first: no new pushback until it has its route, or more traffic would get in its way and it would hold up the next landing.
    const exitWaits = careful && s.flights.some(f => f.plan.arriving && f.asks === 'taxi' && s.time - f.since > EXIT_WAIT_S);
    for (const f of [...s.flights].sort((a, b) => Number(b.plan.arriving) - Number(a.plan.arriving) || a.since - b.since)) {
      if (exitWaits && f.asks === 'push') continue;
      if (!f.asks || f.want || careful && (s.ticks / 4 + Math.round(f.plan.at)) % 4) continue; const id = f.a.callsign;
      if (f.asks === 'taxi' && under.has(id)) { if (s.hasRoute(f)) { say(id, [{ taxi: [] }]); continue; } under.delete(id); } // a crew that was past the turn by the time it answered needs another route
      const via = careful ? choices(f).find(v => !clash(f, v)) : []; if (!via) continue;
      const drawn = s.shortest(f, via); if (drawn && !say(id, [f.asks === 'push' ? { push: drawn } : { taxi: drawn }])) under.set(id, drawn); // it spells out every route, as a player has to
    }
  };
}
