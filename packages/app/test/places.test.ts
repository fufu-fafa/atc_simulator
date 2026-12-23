import { describe, expect, it } from 'vitest';
import airlines from '../../../data/aircraft/airlines.json';
import { allRunways, type ShiftData, type TowerShiftData } from '../../sim/src';
import { fleet, PLACES } from '../src/places';

const spoken = airlines as Record<string, string>;
describe('the airports to choose from', () => {
  it('are Jakarta and Dubai, Jakarta first', () => { expect(PLACES.map(p => p.id)).toEqual(['cgk', 'dxb']); expect(PLACES.map(p => p.airport.data.iata)).toEqual(['CGK', 'DXB']); });
  for (const p of PLACES) describe(p.airport.data.city, () => {
    const { airport, rules } = p, ends = Object.keys(airport.ends), { entries, departures } = airport.arrivals!;
    const flies = (mix: ShiftData['mix'], at: string) => { for (const m of mix) { expect(Object.keys(fleet), at).toContain(m.type); for (const a of m.airlines) { expect(spoken[a], `${at}: ${a} has a callsign`).toBeTruthy(); expect(Object.values(rules.terminals).flat(), `${at}: ${a} has a terminal`).toContain(a); } } };
    it('has a full set of shifts, numbered in order', () => { expect(p.shifts.map(s => s.id)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']); expect(p.towers.map(s => s.id)).toEqual(['T1', 'T2', 'T3', 'T4', 'T5']); expect(p.grounds.map(s => s.id)).toEqual(['G1', 'G2', 'G3', 'G4']); for (const s of [...p.shifts, ...p.towers, ...p.grounds]) { expect(s.name && s.teaches).toBeTruthy(); expect(s.brief.length).toBeGreaterThan(2); } });
    it('uses only its own runways, entries, exits, airlines and terminals', () => {
      for (const s of p.shifts) {
        const at = `shift ${s.id}`; for (const r of [...allRunways(s), ...s.departures ? [s.departures.runway, ...Object.values(s.departures.byAirline ?? {})] : [], ...s.change ? [s.change.departures] : []]) expect(ends, at).toContain(r); for (const r of allRunways(s)) expect(airport.arrivals!.approaches[r], `${at}: approach to ${r}`).toBeDefined();
        for (const e of [...Object.keys(s.entries), ...Object.keys(s.minutes ?? {}), ...Object.keys(s.change?.minutes ?? {})]) expect(entries.map(v => v.id), at).toContain(e); for (const e of [...Object.keys(s.departures?.exits ?? {}), ...Object.keys(s.exitMinutes ?? {}), ...Object.keys(s.change?.exitMinutes ?? {})]) expect(departures.exits.map(v => v.id), at).toContain(e); flies(s.mix, at);
      }
      for (const s of [...p.towers, ...p.grounds] as TowerShiftData[]) for (const v of [...s.arrivals, ...s.departures]) { expect(ends, s.id).toContain(v.runway); expect(rules.views[v.runway], `${s.id}: what to show for ${v.runway}`).toHaveLength(4); flies(v.mix, s.id); }
    });
    it('names no runway of the other airport in its briefings', () => { for (const s of [...p.shifts, ...p.towers, ...p.grounds]) for (const [r] of [s.teaches, ...s.brief].join(' ').matchAll(/\b\d\d[LR]\b/g)) expect(ends, `${s.id}: ${r}`).toContain(r); });
    it('shows examples that can really be typed', () => { const e = p.examples; expect(Object.keys(airport.beacons)).toContain(e.fix); expect(ends).toContain(e.runway); expect(ends).toContain(e.cross.slice(1)); for (const t of e.route.split(' ')) expect([...p.net.names]).toContain(t); });
    it('has a fix for every way in and out, and a runway where each way in ends', () => { for (const e of entries) { expect(airport.beacons[e.beacon]).toBeDefined(); expect(ends).toContain(e.join.runway); } for (const e of departures.exits) expect(airport.beacons[e.beacon]).toBeDefined(); });
  });
});
