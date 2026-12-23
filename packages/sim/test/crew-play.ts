// What the tests about a whole crew share: the shifts, and a player for every desk.
import airlines from '../../../data/aircraft/airlines.json';
import a320 from '../../../data/aircraft/a320.json';
import a333 from '../../../data/aircraft/a333.json';
import a359 from '../../../data/aircraft/a359.json';
import a388 from '../../../data/aircraft/a388.json';
import at76 from '../../../data/aircraft/at76.json';
import b738 from '../../../data/aircraft/b738.json';
import b77w from '../../../data/aircraft/b77w.json';
import { expect, it } from 'vitest';
import { AutoRadar, Crew, crewShift, DESKS, GroundNet, loadAirport, makeCrewTraffic, runGround, runRunways, type AirportData, type ArrivalData, type CrewExtra, type Desk, type Fleet, type GroundData, type ShiftData, type TowerRules } from '../src';
import { groundPlayer } from './ground-bot';
import { watcher } from './ground-watcher';

const fleet: Fleet = { A320: a320, A333: a333, A359: a359, A388: a388, AT76: at76, B738: b738, B77W: b77w };
const maps = import.meta.glob('../../../data/airports/*/{airport,arrivals,ground,tower}.json', { eager: true, import: 'default' }) as Record<string, unknown>, files = import.meta.glob('../../../data/scenarios/**/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const made = (icao: string, sub: string) => { const map = <T>(f: string) => maps[`../../../data/airports/${icao}/${f}.json`] as T, airport = loadAirport(map<AirportData>('airport'), map<ArrivalData>('arrivals')); return { airport, net: new GroundNet(map<GroundData>('ground'), airport), rules: map<TowerRules>('tower'), sub, extra: files[`../../../data/scenarios/${sub}crew.json`] as Record<string, CrewExtra> }; };
let kept: Record<string, ReturnType<typeof made>> = {}; const place = (id: 'cgk' | 'dxb') => kept[id] ??= id === 'cgk' ? made('wiii', '') : made('omdb', 'dxb/');

/** A crew's shift, at the moment it begins. */
export function crewOf(id: 'cgk' | 'dxb', n: string, realistic: boolean) {
  const p = place(id), extra = p.extra[n], data = crewShift(files[`../../../data/scenarios/${p.sub}shift${n}.json`] as ShiftData, extra), c = new Crew(p.airport, p.net, p.rules, data, fleet, makeCrewTraffic(data, extra, p.airport, fleet, airlines, data.seed), data.seed, realistic); while (c.ticks < 0) c.step(); return c;
}
/** Plays every desk that has a player, once a second. Radar's also stands in while that desk is empty, as in the game. */
export function player(c: Crew) {
  const auto = new AutoRadar(c.air, (id, list) => c.command('radar', id, list)), say = (id: string, list: Parameters<Crew['command']>[2]) => c.command('ground', id, list), look = c.realistic ? c.airport.data.icao === 'WIII' ? groundPlayer(c.field, true, say) : watcher(c.field, say) : () => runGround(c.field, (f, i) => !c.command('ground', f.a.callsign, [i]));
  return { auto, look: () => { auto.think(); auto.act(); if (c.on.tower) runRunways(c.field, (f, i) => !(c.realistic && c.field.rule(f, i)) && !c.command('tower', f.a.callsign, [i])); if (c.on.ground) look(); } };
}
/** Plays it to the end with these desks taken. */
export function playCrew(c: Crew, desks: Desk[] = DESKS, limit = 2 * 3600) { for (const d of desks) c.staff(d, true); const p = player(c); while (!c.over && c.time < limit) { if (c.ticks % 4 === 0) p.look(); c.step(); } return p.auto; }

/** Careful players finish it without breaking a rule. waiting: those that Ground no longer has to bring to the runway. */
export function crewPlays(id: 'cgk' | 'dxb', n: string) {
  for (const realistic of [false, true]) it(`${id} ${n} can be finished by a crew in ${realistic ? 'realistic' : 'relaxed'} mode without a conflict or a go-around`, () => {
    const c = crewOf(id, n, realistic), auto = playCrew(c), { arrivals, departures } = c.planned, waiting = place(id).extra[n].waiting; expect(c.over).toBe('complete'); expect(c.losses('radar'), 'conflicts').toEqual([]); expect(c.losses('tower'), 'runway rules').toEqual([]); expect(auto.stuck).toEqual([]);
    // At Dubai the player that only watches for warnings does not see every jam coming; a person with a plan does.
    if (id === 'cgk' || !realistic) expect(c.losses('ground'), 'jams').toEqual([]); const gone = c.losses('ground').length; expect(gone).toBeLessThanOrEqual(1);
    expect(c.score('radar').landed.count).toBe(arrivals); expect(c.score('radar').departed.count).toBeGreaterThanOrEqual(departures - gone); expect(c.score('tower').landed.count).toBe(arrivals); expect(c.score('ground').landed.count).toBeGreaterThanOrEqual(arrivals - gone); expect(c.score('ground').departed.count).toBeGreaterThanOrEqual(departures - waiting - gone);
    for (const d of DESKS) { expect(c.score(d).goAround.count, d).toBe(0); expect(c.score(d).left.count + c.score(d).storm.count).toBe(0); } expect(c.score('radar').delay.points + c.score('tower').delay.points, 'late').toBeGreaterThan(-6 * (arrivals + departures));
  }, 180000);
}
