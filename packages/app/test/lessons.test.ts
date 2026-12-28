import { describe, expect, it } from 'vitest';
import airlines from '../../../data/aircraft/airlines.json';
import { Ground, norm360, Shift, TICK, Tower, turningNames, type FieldInstruction, type Instruction, type TowerFlight } from '../../sim/src';
import { Coach, LESSONS, road, type Hands, type Lesson } from '../src/lessons';
import { fleet, PLACES } from '../src/places';

const [cgk, dxb] = PLACES, variation = cgk.airport.data.variationDeg;
type Say = Instruction | FieldInstruction;
/** One lesson under way, without a screen. */
function open(l: Lesson) {
  const { airport, net, rules } = cgk, s: Shift | Tower = l.radar ? new Shift(airport, l.radar, fleet, l.radar.traffic, 1, false) : new (l.field!.ground ? Ground : Tower)(airport, net, rules, l.field!, fleet, l.field!.traffic, 1, false);
  const hands: Hands = { drafted: [], route: false }, coach = new Coach(l, () => s, () => hands), said: string[] = []; s.step();
  const say = (id: string, says: Say[]) => { const no = coach.refuses(id, says) ?? s.command(id, says as never); if (no) return no; coach.heard(says); return null; };
  return { s, coach, hands, say, said };
}
/** Values at one end or the other of what a step allows, or the ones it suggests. */
type Taste = 'low' | 'high' | 'as told';
const TOLD: Record<string, number> = { '320': 330, '265': 275, '3000': 3000, '200': 210 };
/** Does what the card says, and in the solo part what the tip says, a few seconds after it appears, or as many seconds of the shift as this player needs. */
function play(l: Lesson, taste: Taste = 'as told', slow = 0) {
  const run = open(l), { s, coach, say } = run, seen: string[] = []; let at = -1, asked = 0, watching = 0, kind = '', since = 0;
  while (!coach.finished && s.time < 3000) {
    if (coach.i !== at) { at = coach.i; seen.push(coach.step.title); }
    const { step } = coach; expect(coach.text, step.title).not.toMatch(/undefined|NaN|null/); expect(coach.broken, `${step.title} at ${s.time} s`).toBe(false);
    if (coach.reads) { coach.next(); continue; }
    if (step.wants) {
      const f = s.find(step.who!)!; expect(f, `${step.who} is there for “${step.title}”`).toBeTruthy();
      const says = Object.entries(step.wants).map(([k, v]) => { const n = Array.isArray(v) ? taste === 'low' ? v[0] : taste === 'high' ? v[1] : TOLD[v[0]] : v; return { [k]: k === 'heading' ? norm360(Number(n) + variation) : s instanceof Ground ? s.hasRoute(f as never) ? [] : s.shortest(f as never, [])! : n } as unknown as Say; });
      if (s instanceof Tower) for (const i of says as FieldInstruction[]) expect(s.rule(f as never, i), `${step.title}: its button can be pressed`).toBeNull();
      expect(say(step.who!, says), step.title).toBeNull(); expect(coach.i, `${step.title} is done`).toBe(at + 1); continue;
    }
    s.step(); watching += TICK / (step.speed ?? 2); if (coach.watch() || !step.solo || s.ticks % 20 || s.time - asked < 8) continue;
    // The numbers in a tip change all the time: it is a new one when its words do.
    const tip = coach.text; if (kind !== tip.replace(/\d+/g, '')) { kind = tip.replace(/\d+/g, ''); since = s.time; } if (s.time - since < slow) continue; run.said.push(tip); const id = /[A-Z]{3}\d{3}/.exec(tip)?.[0] ?? step.who!, f = s.find(id), to = /(?:heading|to about) (\d+)/.exec(tip)?.[1]; let says: Say[] = [];
    if (/down to 3,000/.test(tip)) says = [{ altitude: 3000 }]; else if (to) says = [{ heading: norm360(Number(to) + variation) }, ...tip.includes('Clear 25L') ? [{ approach: '25L' }] : []]; else if (/Press To Tower/.test(tip)) says = [{ tower: true }];
    else if (/^Clear .* to land/.test(tip)) says = [{ land: true }]; else if (/can cross/.test(tip)) says = [{ cross: true }]; else if (/can take off/.test(tip)) says = [{ takeOff: true }]; else if (/it can line up/.test(tip)) says = [{ lineUp: true }];
    else if (s instanceof Ground && f && /press (Push back|Taxi)/i.test(tip)) { const g = f as never, way = s.hasRoute(g) ? [] : s.shortest(g, [])!; says = [/Push back/.test(tip) ? { push: way } : { taxi: way }]; }
    if (says.length) { expect(say(id, says), tip).toBeNull(); asked = s.time; kind = ''; }
  }
  return { ...run, seen, watching };
}

/** The road the card names for a flight, pressed button by button: does it get there? */
function press(g: Ground, f: TowerFlight) {
  const names = road({ tower: g, radar: g as never, drafted: [], route: false }, f.a.callsign).split(' → '); let ways: number[] = [];
  for (const n of names) { const next = g.turnings(f, ways), on = turningNames(next); expect(on.filter(o => o === n), `${f.a.callsign}: ${n} of ${names.join(' ')} is on one button of ${on.join(' ')}`).toHaveLength(1); ways = next[on.indexOf(n)].ways; }
  expect(g.finished(f, ways), `${f.a.callsign}: ${names.join(' ')}`).toBeTruthy(); return names;
}

describe('the tutorial', () => {
  it('is at Jakarta: radar, tower, ground', () => { expect(cgk.lessons.map(l => l.id)).toEqual(['L1', 'L2', 'L3']); expect(dxb.lessons).toEqual([]); });
  it('has traffic that fits the airport, and leads on to shifts there are', () => {
    const spoken = airlines as Record<string, string>, shifts = [...cgk.shifts, ...cgk.towers, ...cgk.grounds].map(s => s.id);
    for (const l of LESSONS) { expect(shifts).toContain(l.shift); expect(shifts).not.toContain(l.id); const all = (l.radar ?? l.field)!.traffic; expect((l.radar ?? l.field)!.id).toBe(l.id);
      for (const p of all) { expect(p.spoken).toBe(`${spoken[p.callsign.slice(0, 3)]} ${p.callsign.slice(3)}`); expect(Object.keys(fleet)).toContain(p.type); if ('terminal' in p) { expect(cgk.rules.terminals[p.terminal]).toContain(p.callsign.slice(0, 3)); if (p.gate) expect(cgk.net.stands.get(p.gate)?.terminal).toBe(p.terminal); } }
      if (l.field) { expect(l.field.traffic.filter(p => p.arriving)).toHaveLength(l.field.arrivals[0].flights); expect(l.field.traffic.filter(p => !p.arriving)).toHaveLength(l.field.departures[0].flights); } else expect(all).toHaveLength(l.radar!.flights); }
  });
  for (const l of LESSONS) for (const taste of (l.radar ? ['as told', 'low', 'high'] : ['as told']) as Taste[]) it(`${l.name}: whoever does what it says gets to the end${taste === 'as told' ? '' : `, with the ${taste}est values`}`, () => {
    const { s, coach, seen, said, watching } = play(l, taste); expect(coach.finished, `${seen.at(-1)} at ${s.time} s, ${said.at(-1)}`).toBe(true); expect(seen).toHaveLength(l.steps.length - 1); expect(said.length).toBeGreaterThan(0);
    expect(s.losses).toHaveLength(0); expect(s.score.goAround.count).toBe(0); expect(s.score.commands.count).toBe(0); expect(s.score.delay.count).toBe(0); expect(watching, 'leaves time to read within the minutes the menu gives').toBeLessThan(l.minutes * 60 * 0.8);
    if (!(s instanceof Ground)) expect(s.score.landed.count).toBe(2); if (s instanceof Tower) expect(s.score.departed.count).toBeGreaterThan(0);
  });
  it('Radar lesson: the tips bring the second aircraft down without a go-around, however slowly one follows them', () => {
    for (const slow of [20, 40, 60, 80, 100]) { const { s, coach, said } = play(LESSONS[0], 'as told', slow), at = `${slow} s, ${said.at(-1)}`; expect(coach.finished, at).toBe(true); expect(s.score.landed.count, at).toBe(2); expect(s.score.goAround.count, at).toBe(0); }
  });
  it('stops time while a step is read or asks for something', () => { for (const l of LESSONS) { const { coach } = open(l); expect(coach.reads && coach.holds).toBe(true); for (const [i, step] of l.steps.entries()) { coach.to(i); expect(coach.holds, step.title).toBe(!step.until); } expect(coach.finished).toBe(true); expect(coach.reads).toBe(false); } });
  it('holds back what a step has no use for, and says what to do instead', () => {
    const { coach, say, s } = open(LESSONS[0]), to = (deg: number) => [{ heading: norm360(deg + variation) }]; expect(say('GIA412', to(330))).toMatch(/Next/); coach.to(2);
    expect(say('GIA412', to(200))).toMatch(/320 and 340/); expect(say('GIA412', [{ altitude: 3000 }])).toMatch(/heading/); expect(s.playerLog).toHaveLength(0); expect(say('GIA412', to(325))).toBeNull(); expect(coach.i).toBe(3); expect(s.playerLog).toHaveLength(1);
  });
  it('takes two messages one after the other where a step wants both', () => { const { coach, say } = open(LESSONS[0]); coach.to(6); expect(say('GIA412', [{ approach: '25L' }])).toBeNull(); expect(coach.i).toBe(6); expect(say('GIA412', [{ heading: norm360(270 + variation) }])).toBeNull(); expect(coach.i).toBe(7); });
  it('lets a flight be pushed back without a route, and asks for one then', () => {
    const { s, coach, say } = open(LESSONS[2]), g = s as Ground; coach.next(); expect(say('CTV149', [{ push: [] }])).toBeNull(); while (coach.i === 2) { s.step(); coach.watch(); } expect(coach.text).toMatch(/without a route/); expect(coach.text).toContain(press(g, g.find('CTV149')!).join(' → '));
    expect(say('CTV149', [{ taxi: g.shortest(g.find('CTV149')!, [])! }])).toBeNull(); expect(coach.i).toBe(4);
  });
  it('names routes by what is on the buttons, which can be pressed one after the other', () => {
    const { s } = open(LESSONS[2]), g = s as Ground, done = new Set<string>(), named: string[] = [];
    while (s.time < 900 && done.size < 4) { s.step(); for (const f of g.flights) { const id = f.a.callsign; if (!f.asks || done.has(id)) continue; named.push(...press(g, f)); const drawn = g.shortest(f, [])!; if (!g.command(id, f.asks === 'push' ? [{ push: drawn }, { taxi: [] }] : [{ taxi: drawn }])) done.add(id); } }
    expect([...done].sort()).toEqual(['CTV149', 'CTV382', 'LNI614', 'LNI823']); expect(named).toContain('SP2 east');
  });
  it('says so when the shift ends before the lesson', () => { const { s, coach } = open(LESSONS[0]); expect(coach.broken).toBe(false); s.over = 'losses'; expect(coach.broken).toBe(true); });
});
