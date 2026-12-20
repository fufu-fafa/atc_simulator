// Plays Tower the way a careful person would: it sends only clearances that break no rule, take-offs first, then crossings.
import { GroundNet, makeTowerTraffic, Tower, type Airport, type Fleet, type TowerFlight, type TowerInstruction, type TowerRules, type TowerShiftData } from '../src';

export interface TowerRun { s: Tower; /** The longest anyone stood still although the player had nothing to clear for them, in seconds. */ stuck: number; stuckWho: string; most: number }
export function playTower(airport: Airport, net: GroundNet, rules: TowerRules, data: TowerShiftData, fleet: Fleet, airlines: Record<string, string>, seed: number, realistic: boolean, limit = 4 * 3600, watch?: (s: Tower) => void): TowerRun {
  const gates = net.gates(data.departures.map(d => d.runway)), s = new Tower(airport, net, rules, data, fleet, makeTowerTraffic(data, airport, fleet, rules, airlines, gates, seed), seed, realistic); let stuck = 0, stuckWho = '', most = 0;
  const say = (f: TowerFlight, i: TowerInstruction) => !s.cannot(f, i) && !s.rule(f, i) && !s.command(f.a.callsign, [i]);
  while (!s.over && s.time < limit) {
    s.step(); if (s.ticks % 4) continue; watch?.(s); most = Math.max(most, s.traffic.movers.length);
    for (const f of s.flights) if (f.mover && ['taxi in', 'taxi out', 'landing', 'crossing'].includes(f.stage) && f.mover.still > stuck) { const behind = s.flights.some(o => o !== f && o.stage === 'holding'); if (!behind || f.mover.still > 600) { stuck = f.mover.still; stuckWho = `${f.a.callsign} ${f.stage} at ${Math.round(s.time)} s`; } }
    for (const f of s.final('24').concat(s.final('25L'))) if (s.out(f) < 8) say(f, { land: true });
    const ready = s.flights.filter(f => !f.plan.arriving && ['holding', 'lining up', 'lined up'].includes(f.stage)).sort((a, b) => (a.stage === 'holding' ? 1 : 0) - (b.stage === 'holding' ? 1 : 0) || a.since - b.since);
    const crossing = s.flights.filter(f => f.plan.arriving && f.stage === 'holding' && !f.told.has('cross'));
    for (const f of ready) { if (crossing.some(c => s.time - c.since > 70) && f.stage !== 'lined up') break; if (say(f, { takeOff: true })) break; }
    for (const f of crossing) say(f, { cross: true });
    for (const f of ready) if (say(f, { lineUp: true })) break;
  }
  return { s, stuck, stuckWho, most };
}
