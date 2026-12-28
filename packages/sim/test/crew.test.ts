// A shift for a whole crew: how aircraft go from desk to desk, who gets the points, and what happens at an empty desk.
import { describe, expect, it } from 'vitest';
import { DESKS, established, type Crew, type Desk } from '../src';
import { crewOf, playCrew, player } from './crew-play';

const until = (c: Crew, test: () => unknown, look?: () => void, limit = 3600) => { while (!test() && !c.over && c.time < limit) { if (look && c.ticks % 4 === 0) look(); c.step(); } return test(); };
const heard = (c: Crew, desk: Desk, id: string) => c.log(desk).filter(l => l.callsign === id).map(l => `${l.from}: ${l.text}`).join('\n');

describe('a crew', () => {
  it('begins with work for every desk', () => {
    const c = crewOf('cgk', '4', false); expect(c.time).toBe(0); expect(c.total).toBe(0);
    expect(c.air.flights.filter(f => established(f.a)).length, 'on final for Radar to hand over').toBeGreaterThan(0); expect(c.field.atRunway.length, 'at the runway for Tower').toBeGreaterThan(0); expect(c.log('tower').some(l => /ready for departure/.test(l.text))).toBe(true);
    expect(until(c, () => c.log('ground').some(l => /request pushback/.test(l.text)), undefined, 90), 'a pushback for Ground').toBe(true);
  });
  it('hands an arrival from Radar to Tower to Ground', () => {
    const c = crewOf('cgk', '1', false); for (const d of DESKS) c.staff(d, true); const f = c.air.flights[0], id = f.a.callsign; c.step();
    expect(c.field.find(id)?.early, 'Tower sees it coming').toBe(true); expect(c.command('tower', id, [{ land: true }])).toBe(`${id} is still with Radar.`); expect(c.command('radar', id, [{ tower: true }])).toBeNull();
    until(c, () => f.tower); expect(c.command('radar', id, [{ heading: 90 }])).toBe(`${id} is with Tower now.`); expect(heard(c, 'tower', id)).toMatch(/^pilot: Soekarno Tower, .* runway 25 left\.$/); expect(c.command('ground', id, [{ land: true }])).toBe('That is for Tower to say.'); expect(c.command('tower', id, [{ land: true }])).toBeNull();
    until(c, () => !c.air.find(id)); expect(c.points('radar')).toBeGreaterThan(90); expect(c.points('tower')).toBe(100); expect(c.points('ground')).toBe(0);
    expect(until(c, () => c.field.find(id)?.asks === 'taxi')).toBe(true); expect(heard(c, 'ground', id)).toMatch(/leaving runway 25 left/); const t = c.field.find(id)!; expect(c.command('tower', id, [{ taxi: [] }])).toBe('That is for Ground to say.'); expect(c.command('ground', id, [{ taxi: c.field.shortest(t, [])! }])).toBeNull();
    expect(until(c, () => !c.field.find(id))).toBe(true); expect(c.points('ground')).toBe(100); expect(c.field.parked.some(p => p.callsign === id)).toBe(true);
  });
  it('hands a departure from Ground to Tower to Radar', () => {
    const c = crewOf('cgk', '1', false); c.staff('radar', true); c.staff('ground', true); until(c, () => c.field.flights.some(f => f.asks === 'push')); const f = c.field.flights.find(o => o.asks === 'push')!, id = f.a.callsign;
    expect(c.command('ground', id, [{ push: c.field.shortest(f, [])! }, { taxi: [] }])).toBeNull(); expect(until(c, () => f.reached)).toBe(true); expect(c.score('ground').departed.count).toBe(1); expect(c.command('ground', id, [{ hold: true }])).toBe(`${id} is with Tower.`);
    expect(until(c, () => c.air.find(id)), 'Tower is empty, so it goes by itself').toBeTruthy(); expect(c.command('radar', id, [{ heading: 90 }])).toMatch(/still on the runway/); expect(until(c, () => /airborne, climbing to 5,000 feet/.test(heard(c, 'radar', id)))).toBe(true); expect(c.air.find(id)!.a, 'one aircraft for all').toBe(f.a);
    expect(c.points('tower'), 'nobody sits at Tower').toBe(0);
  });
  it('lets a desk without a player run by itself, for no points', () => {
    const c = crewOf('dxb', '2', false); playCrew(c, []); expect(c.over).toBe('complete'); expect(c.total).toBe(0); expect(c.playerLog.filter(e => e.desk !== 'radar'), 'only the stand-in at Radar uses messages').toEqual([]); expect(c.field.parked.length).toBeGreaterThan(0);
  }, 180000);
  it('charges a go-around to the desk that could have prevented it', () => {
    const c = crewOf('cgk', '1', false); for (const d of DESKS) c.staff(d, true); const [f, g] = c.air.flights;
    until(c, () => f.a.missed); expect(f.a.missed?.reason).toBe('no landing clearance'); expect(c.score('radar').goAround.count, 'never handed over').toBe(1); expect(c.score('tower').goAround.count).toBe(0); expect(c.air.find(f.a.callsign), 'Radar has it back').toBe(f);
    c.command('radar', g.a.callsign, [{ tower: true }]); until(c, () => g.a.missed); expect(c.score('tower').goAround.count, 'never cleared to land').toBe(1); expect(c.score('radar').goAround.count).toBe(1); expect(g.tower).toBe(false); expect(c.command('radar', g.a.callsign, [{ heading: 180 }])).toBeNull();
  });
  it('ends when one desk has broken three rules, and says whose they were', () => {
    const c = crewOf('cgk', '8', true); c.staff('tower', true); const p = player(c); until(c, () => c.over, () => { p.auto.think(); p.auto.act(); for (const f of c.field.flights) if (f.stage === 'final') c.command('tower', f.a.callsign, [{ land: true }]); else if (!f.plan.arriving) c.command('tower', f.a.callsign, [{ takeOff: true }]); }, 2 * 3600);
    expect(c.over).toBe('losses'); expect(c.fault).toBe('tower'); expect(c.losses('tower').length).toBe(3); expect(c.losses('radar').length + c.losses('ground').length).toBe(0); expect(c.moments('tower')[0].what).toMatch(/started its take-off too early|Runway incursion/); expect(c.refuses('tower', 'GIA1', [{ land: true }])).toBe('The shift is over.');
  }, 180000);
  it('blames Tower, and not Radar, for a conflict right after a take-off that was too early', () => {
    const c = crewOf('cgk', '3', true); c.staff('radar', true); c.staff('tower', true); until(c, () => c.log('radar').filter(l => /^Separation lost/.test(l.text)).length, () => { for (const f of c.field.atRunway) if (c.losses('tower').length < 2) c.command('tower', f.a.callsign, [{ takeOff: true }]); }, 400);
    expect(c.log('radar').some(l => /^Separation lost/.test(l.text)), 'Radar sees it').toBe(true); expect(c.losses('radar')).toEqual([]); expect(c.losses('tower').length).toBeGreaterThan(0);
  });
  it('goes on after three conflicts in relaxed mode, for a lot of points', () => {
    const c = crewOf('cgk', '3', false); c.staff('radar', true); let n = 0; const lose = () => { const [a, b] = c.air.flights.filter(f => !f.a.missed && f.a.phase === 'vectors'); if (a && b && n < 4 && c.time > 300 && c.time % 40 === 0) { n++; b.a.pos = { x: a.a.pos.x + 1, y: a.a.pos.y }; b.a.altitude = b.a.cleared.altitude = a.a.altitude; b.a.heading = b.a.cleared.heading = a.a.heading + 90; } };
    until(c, () => c.losses('radar').length >= 4, lose, 2400); expect(c.losses('radar').length).toBeGreaterThanOrEqual(4); expect(c.over).toBeNull(); expect(c.score('radar').loss.points).toBeLessThanOrEqual(-2000);
  });
  it('does not mind who comes and goes, and plays the same again from its log', () => {
    const c = crewOf('cgk', '7', false), p = player(c), marks: number[] = []; let k = 0;
    while (!c.over && c.time < 2 * 3600) { if (c.ticks % 700 === 0) { const d = DESKS[k++ * 2 % 3]; c.staff(d, !c.on[d]); } if (c.ticks % 4 === 0) p.look(); if (c.ticks % 400 === 0) marks.push(c.mark); c.step(); }
    expect(c.over).toBe('complete'); for (const d of DESKS) expect(c.losses(d), d).toEqual([]); expect(c.total).toBeGreaterThan(0);
    const again = crewOf('cgk', '7', false), log = [...c.playerLog], seen: number[] = []; while (!again.over) { while (log[0]?.tick === again.ticks) again.replay(log.shift()!); if (again.ticks % 400 === 0) seen.push(again.mark); again.step(); } expect(seen).toEqual(marks); expect(again.total).toBe(c.total); expect(again.ticks).toBe(c.ticks);
  }, 180000);
  it('asks why before it sends', () => {
    const c = crewOf('dxb', '4', false); for (const d of DESKS) c.staff(d, true); c.step(); const id = c.field.atRunway[0].a.callsign, was = c.playerLog.length;
    expect(c.refuses('tower', id, [{ land: true }])).toBe(`${id} is not on final.`); expect(c.refuses('tower', id, [{ lineUp: true }])).toBeNull(); expect(c.refuses('radar', 'GIA1', [{ speed: 200 }])).toBe('GIA1 is not on the radar.'); expect(c.playerLog.length).toBe(was);
  });
});

describe('a crew at Los Angeles', () => {
  const side = (id: string) => /^(SWA|JBU|DAL)/.test(id);
  it('sends each airline to the runway on the side of its terminal, before a change of wind and after it', () => {
    const c = crewOf('lax', '7', false), p = player(c); for (const d of c.leaving.values()) expect(['24L', '06R'].includes(d.runway), `${d.callsign} from ${d.runway}`).toBe(side(d.callsign)); expect(new Set([...c.leaving.values()].map(d => d.runway)).size).toBe(4); expect(c.field.runways).toEqual(['24R', '24L', '25R', '25L']);
    until(c, () => c.time > 1501, p.look); expect(c.field.runways).toEqual(expect.arrayContaining(['06R', '07L'])); expect(c.field.runways).not.toContain('24L'); expect(c.log('ground').some(l => /Take-offs are from 07L and 06R now, landings on 06L and 07R\./.test(l.text))).toBe(true);
    for (const f of c.field.flights) if (f.stage === 'stand') expect(f.plan.runway, f.a.callsign).toBe(side(f.a.callsign) ? '06R' : '07L');
  }, 60000);
  it('lets a take-off go from one side right behind one from the other, but not from the same runway', () => {
    const c = crewOf('lax', '2', false); c.staff('tower', true); const all = () => c.field.atRunway, [n, o] = [all().find(f => f.plan.runway === '24L')!, all().find(f => f.plan.runway === '25R')!]; expect(n && o, 'one waits on each side').toBeTruthy();
    const go = (f: typeof n) => { if (f.stage === 'holding' && !f.told.has('lineUp')) c.command('tower', f.a.callsign, [{ lineUp: true }]); if (!f.told.has('takeOff')) c.command('tower', f.a.callsign, [{ takeOff: true }]); }; let first = 0; const off = (f: typeof n) => ['rolling', 'airborne'].includes(f.stage) || !c.field.find(f.a.callsign);
    until(c, () => { if (!first && (off(n) || off(o))) first = c.time; return off(n) && off(o); }, () => { go(n); go(o); }, 400); expect(off(n) && off(o)).toBe(true); expect(c.time - first, 'seconds between the two').toBeLessThan(45); expect(c.losses('tower')).toEqual([]); expect(c.losses('radar')).toEqual([]);
  });
});

describe('a departure on an old runway after a change of wind', () => {
  // With this traffic one lines up on 12R at Dubai just after the wind has turned. Everyone for 30L then came towards it, went around and came back, for ever.
  it('gets away, because Radar clears nobody for the runway meanwhile', () => {
    const c = crewOf('dxb', '7', false, 15), p = player(c); c.staff('tower', true); expect(until(c, () => c.air.keepClear('30L'), p.look, 1800)).toBeTruthy(); const id = c.air.keepClear('30L')!, f = c.field.find(id)!; expect(f.plan.runway).toBe('12R');
    const cleared = () => c.air.flights.filter(o => o.a.cleared.approach === '30L').length, before = cleared(); until(c, () => !c.air.keepClear('30L'), () => { p.look(); expect(cleared(), 'nobody is cleared for it meanwhile').toBeLessThanOrEqual(before); }, 2400); expect(['rolling', 'airborne']).toContain(f.stage);
    playCrew(c, ['tower']); expect(c.over).toBe('complete'); expect(c.losses('tower')).toEqual([]); expect(c.score('tower').goAround.count + c.log('radar').filter(l => /going around/i.test(l.text)).length).toBe(0);
  }, 60000);
  it('is announced to a player at Radar', () => {
    const c = crewOf('dxb', '7', false, 15), p = player(c); c.staff('tower', true); until(c, () => c.air.keepClear('30L'), p.look, 1800); const id = c.air.keepClear('30L')!, g = c.air.flights.find(o => !o.exit && o.a.phase === 'vectors')!; g.a.cleared.approach = '30L'; g.a.pos = { x: c.airport.ends['30L'].threshold.x + 9, y: c.airport.ends['30L'].threshold.y };
    until(c, () => c.field.find(id)?.stage === 'lined up', undefined, 1800); for (let i = 0; i < 20; i++) c.step(); expect(heard(c, 'radar', id)).toMatch(/still has to leave from 12R, against the landings\. Clear nobody for an approach within 15 NM until it has gone\./);
  }, 60000);
});
