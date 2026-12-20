// Plays Tower the way a careful person would: it sends only clearances that break no rule, take-offs first, then crossings.
import { GroundNet, makeTowerTraffic, runRunways, Tower, type Airport, type Fleet, type TowerFlight, type TowerInstruction, type TowerRules, type TowerShiftData } from '../src';

export interface TowerRun { s: Tower; /** The longest anyone stood still although the player had nothing to clear for them, in seconds. */ stuck: number; stuckWho: string; most: number }
export function playTower(airport: Airport, net: GroundNet, rules: TowerRules, data: TowerShiftData, fleet: Fleet, airlines: Record<string, string>, seed: number, realistic: boolean, limit = 4 * 3600, watch?: (s: Tower) => void): TowerRun {
  const gates = net.gates(data.departures.map(d => d.runway)), s = new Tower(airport, net, rules, data, fleet, makeTowerTraffic(data, airport, fleet, rules, airlines, gates, seed), seed, realistic); let stuck = 0, stuckWho = '', most = 0;
  const say = (f: TowerFlight, i: TowerInstruction) => !s.cannot(f, i) && !s.rule(f, i) && !s.command(f.a.callsign, [i]);
  while (!s.over && s.time < limit) {
    s.step(); if (s.ticks % 4) continue; watch?.(s); most = Math.max(most, s.traffic.movers.length);
    for (const f of s.flights) if (f.mover && ['taxi in', 'taxi out', 'landing', 'crossing'].includes(f.stage) && f.mover.still > stuck) { const behind = s.flights.some(o => o !== f && o.stage === 'holding'); if (!behind || f.mover.still > 600) { stuck = f.mover.still; stuckWho = `${f.a.callsign} ${f.stage} at ${Math.round(s.time)} s`; } }
    runRunways(s, say);
  }
  return { s, stuck, stuckWho, most };
}
