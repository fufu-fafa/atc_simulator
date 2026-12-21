import { describe, expect, it } from 'vitest';
import airportData from '../../../data/airports/wiii/airport.json';
import arrivals from '../../../data/airports/wiii/arrivals.json';
import groundData from '../../../data/airports/wiii/ground.json';
import towerRules from '../../../data/airports/wiii/tower.json';
import airlines from '../../../data/aircraft/airlines.json';
import a320 from '../../../data/aircraft/a320.json';
import b738 from '../../../data/aircraft/b738.json';
import at76 from '../../../data/aircraft/at76.json';
import a333 from '../../../data/aircraft/a333.json';
import b77w from '../../../data/aircraft/b77w.json';
import a388 from '../../../data/aircraft/a388.json';
import ground1 from '../../../data/scenarios/ground1.json';
import ground2 from '../../../data/scenarios/ground2.json';
import ground3 from '../../../data/scenarios/ground3.json';
import ground4 from '../../../data/scenarios/ground4.json';
import { playGround } from './ground-bot';
import { Ground, GroundNet, loadAirport, NM_M, parseGround, type Aircraft, type Fleet, type GroundData, type Path, type Point, type TowerFlight, type TowerPlan, type TowerRules, type TowerShiftData } from '../src';

const airport = loadAirport(airportData, arrivals), net = new GroundNet(groundData as unknown as GroundData, airport), rules = towerRules as TowerRules, fleet: Fleet = { A320: a320, B738: b738, AT76: at76, A333: a333, B77W: b77w, A388: a388 }, shifts = [ground1, ground2, ground3, ground4] as unknown as TowerShiftData[];
/** at: touchdown, or the time it asks for its pushback. */
const plan = (callsign: string, type: string, runway: string, at: number, gate = ''): TowerPlan => ({ callsign, type, runway, at, arriving: !gate, gate, spoken: callsign, terminal: runway === '25L' ? 'T1' : 'T3' });
const open = (plans: TowerPlan[], realistic = false) => new Ground(airport, net, rules, shifts[1], fleet, plans, 1, realistic);
const until = (s: Ground, done: () => unknown, limit = 1500) => { const end = s.time + limit; while (!done() && s.time < end && !s.over) s.step(); expect(done(), `at ${s.time} s: ${s.flights.map(f => `${f.a.callsign} ${f.stage} ${f.asks}`)}`).toBeTruthy(); };
const run = (s: Ground, seconds: number) => { for (let i = 0; i < seconds * 4 && !s.over; i++) s.step(); };
/** Gives a flight the shortest route past these taxiways, spelled out in full. */
const go = (s: Ground, id: string, via: string[] = []) => s.command(id, [{ taxi: s.shortest(s.find(id)!, via)! }]);
const push = (s: Ground, id: string, via: string[] = []) => s.command(id, [{ push: s.shortest(s.find(id)!, via)! }, { taxi: [] }]);
const jump = (p: Path) => Math.max(...Array.from(p.x.slice(1), (x, i) => Math.hypot(x - p.x[i], p.y[i + 1] - p.y[i])));
const road = (s: Ground, f: TowerFlight) => s.names(f.mover!.path, f.mover!.s);

describe('ground clearances', () => {
  it('take a departure from its gate to its runway, step by step', () => {
    const s = open([plan('GIA1', 'A320', '25R', 5, '12')]); until(s, () => s.find('GIA1')?.asks === 'push'); const f = s.find('GIA1')!; run(s, 60); expect(f.stage).toBe('stand'); expect(s.command('GIA1', [{ taxi: [] }])).toMatch(/push back first/); expect(s.command('GIA1', [{ hold: true }])).toMatch(/not moving/);
    expect(s.command('GIA1', [{ push: [] }])).toBeNull(); until(s, () => f.asks === 'taxi'); const at = { ...f.a.pos }; run(s, 40); expect(Math.hypot(f.a.pos.x - at.x, f.a.pos.y - at.y) * NM_M).toBeLessThan(1);
    expect(go(s, 'GIA1')).toBeNull(); until(s, () => f.reached); expect(s.score.departed).toEqual({ count: 1, points: 100 }); expect(s.command('GIA1', [{ hold: true }])).toMatch(/with Tower/); until(s, () => s.over === 'complete'); expect(s.log.some(l => /cleared for take-off|cleared to land/.test(l.text))).toBe(false);
  });
  it('can be given in one go', () => { const s = open([plan('GIA1', 'A320', '25R', 5, '12')]); until(s, () => s.find('GIA1')); expect(push(s, 'GIA1')).toBeNull(); until(s, () => s.find('GIA1')?.reached); expect(s.playerLog).toHaveLength(1); });
  it('keep an arrival clear of the runway until it has a route, then take it to its gate', () => {
    const s = open([plan('BTK2', 'A320', '24', 100)]); until(s, () => s.find('BTK2')?.asks === 'taxi'); const f = s.find('BTK2')!; run(s, 90); expect(f.stage).toBe('taxi in'); expect(f.mover!.v).toBeLessThan(0.1); expect(s.score.landed.count).toBe(0);
    expect(go(s, 'BTK2')).toBeNull(); until(s, () => !f.want && !f.told.size); const [told, back] = s.log.slice(-2).map(l => /via (.*?)(, BTK2)?\.$/.exec(l.text)?.[1]); expect(told).toBeTruthy(); expect(back).toBe(told); for (const n of road(s, f)) expect(told).toContain(n); // what is said, read back and flown is one route
    until(s, () => s.over === 'complete'); expect(s.score.landed).toEqual({ count: 1, points: 100 });
  });
  it('hold an aircraft and let it go on', () => { const s = open([plan('GIA1', 'A320', '25R', 5, 'D5')]); until(s, () => s.find('GIA1')); push(s, 'GIA1'); const f = s.find('GIA1')!; until(s, () => f.stage === 'taxi out' && f.mover!.v > 5); s.command('GIA1', [{ hold: true }]); run(s, 40); expect(f.mover!.v).toBe(0); const at = f.mover!.s; run(s, 60); expect(f.mover!.s).toBe(at); s.command('GIA1', [{ go: true }]); until(s, () => f.reached); });
  it('are read from the command line', () => {
    const c = { callsigns: ['GIA412', 'LNI620'], selected: 'GIA412', taxiways: net.names }; expect(parseGround('620 push', c)).toEqual({ callsign: 'LNI620', instructions: [{ push: [] }] }); expect(parseGround('TAXI NP2 N1 X25R', c)).toEqual({ callsign: 'GIA412', instructions: [{ taxi: ['NP2', 'N1'] }] }); expect(parseGround('PUSH TAXI N2', c)).toEqual({ callsign: 'GIA412', instructions: [{ push: ['N2'] }, { taxi: [] }] });
    expect(parseGround('TAXI ZZ9', c)).toEqual({ error: expect.stringContaining('not a taxiway') }); expect(parseGround('LAND', c)).toEqual({ error: expect.stringContaining('not a Ground command') });
  });
});

describe('routes the player chooses', () => {
  it('pass the taxiways asked for, in order, and end where they should', () => {
    const s = open([plan('GIA1', 'A320', '25R', 5, '12'), plan('BTK2', 'A320', '24', 100)]); until(s, () => s.find('BTK2')?.asks === 'taxi'); const a = s.find('BTK2')!, d = s.find('GIA1')!;
    for (const via of [['N6M'], ['N8M'], ['N7M', 'NP2'], ['N8M', 'NC7']]) { const p = s.route(a, via)!.path, names = s.names(p, 0); expect(via.map(v => names.indexOf(v)), `${names}`).toEqual(via.map(v => names.indexOf(v)).sort((x, y) => x - y)); expect(via.every(v => names.includes(v))).toBe(true); expect(jump(p)).toBeLessThan(8); const g = net.stands.get(a.plan.gate)!.end; expect(Math.hypot(p.x.at(-1)! - g.x, p.y.at(-1)! - g.y)).toBeLessThan(3); expect(p.strips.filter(r => r.runway === '25R')).toHaveLength(1); }
    for (const via of [['N1'], ['N2'], ['NP1', 'N2'], ['NP2', 'N1']]) { const p = s.route(d, via)!.path; expect(p.names.at(-1)).toBe(via.at(-1)); expect(jump(p)).toBeLessThan(8); } expect(s.route(d, ['N6M'])).toBeNull(); // that would take it over the runway and back
  });
  it('can change under way, without a jump, as often as wanted', () => {
    for (const gate of ['14', 'E4', 'F3']) { const s = open([plan('BTK2', 'A320', '24', 100)]); until(s, () => s.find('BTK2')?.asks === 'taxi'); const f = s.find('BTK2')!; f.plan.gate = gate; expect(go(s, 'BTK2', ['N7M'])).toBeNull(); until(s, () => f.told.size === 0 && !f.want); expect(road(s, f)).toContain('N7M'); expect(go(s, 'BTK2', ['N6M'])).toBeNull();
      let last = { ...f.a.pos }, most = 0; const seen: string[] = []; while (!s.over && s.time < 3600) { s.step(); if (f.mover && s.flights.includes(f)) { most = Math.max(most, Math.hypot(f.a.pos.x - last.x, f.a.pos.y - last.y) * NM_M); last = { ...f.a.pos }; if (!seen.includes(f.point)) seen.push(f.point); } } expect(seen).toContain('N6M'); expect(most).toBeLessThan(26 * 0.25 + 1); expect(s.over).toBe('complete'); }
  });
  it('are refused once it is too late, and heavy aircraft only take the full runway', () => {
    const s = open([plan('BTK2', 'A320', '24', 100), plan('GIA1', 'A333', '25R', 5, '12')]); until(s, () => s.find('BTK2')?.asks === 'taxi'); go(s, 'BTK2', ['N7M']); const f = s.find('BTK2')!; until(s, () => f.stage === 'taxi in' && road(s, f)[0] === 'NP1' || !road(s, f).includes('N7')); expect(s.command('BTK2', [{ taxi: ['N8M'] }])).toMatch(/no such way/); expect(s.command('GIA1', [{ push: ['N2'] }])).toMatch(/no such way/);
  });
});

describe('picking a route, one taxiway after another', () => {
  /** Presses these taxiways in turn. An entry such as NP1 E asks for one direction. */
  const press = (s: Ground, f: TowerFlight, names: string[]) => names.reduce<number[]>((ways, name) => { const [n, way] = name.split(' '), next = s.turnings(f, ways), t = next.find(t => t.name === n && (!way || 'NESW'[Math.round(t.heading / 90) % 4] === way)); expect(t, `${name} among ${next.map(t => t.name)}`).toBeDefined(); return t!.ways; }, []);
  it('is needed in both modes before anyone taxies', () => {
    for (const realistic of [false, true]) { const s = open([plan('GIA1', 'A320', '25R', 5, '12'), plan('BTK2', 'A320', '24', 100)], realistic); until(s, () => s.find('GIA1')); expect(s.command('GIA1', [{ push: [] }])).toBeNull(); until(s, () => s.find('GIA1')!.asks === 'taxi' && s.find('BTK2')?.asks === 'taxi'); for (const id of ['GIA1', 'BTK2']) { expect(s.hasRoute(s.find(id)!)).toBe(false); expect(s.command(id, [{ taxi: [] }])).toMatch(/needs a route/); } run(s, 120); expect(s.find('GIA1')!.stage).toBe('push'); expect(s.meetings).toEqual([]); }
  });
  it('leads to the gate, and is no use while it stops short', () => {
    const s = open([plan('BTK2', 'A320', '24', 100)]); until(s, () => s.find('BTK2')?.asks === 'taxi'); const f = s.find('BTK2')!; f.plan.gate = '1B'; expect(s.turnings(f, []).map(t => t.name).sort()).toEqual(['N7M', 'NP3', 'NP3']); expect(s.finished(f, press(s, f, ['N7M', 'N7', 'NC7', 'NP1 E']))).toBeNull();
    const ways = press(s, f, ['N7M', 'N7', 'NC7', 'NP1 E', 'NC5 S', '1B']), all = s.finished(f, ways); expect(all).not.toBeNull(); expect(s.turnings(f, ways)).toEqual([]); expect(s.names(s.route(f, all!)!.path, 0)).toEqual(['M7', 'N7M', 'N7', 'NC7', 'NP1', 'NC5']); expect(s.command('BTK2', [{ taxi: all! }])).toBeNull(); until(s, () => s.over === 'complete'); expect(s.score.landed.count).toBe(1);
  });
  it('works from the gate, and sets which way the pushback goes', () => {
    const back = new Set<number>(); for (const [way, names, point] of [['E', ['NC2 E', 'N2'], 'N2'], ['W', ['NC2 W', 'NC3 N', 'NP2 E', 'N1'], 'N1']] as const) { const s = open([plan('GIA1', 'A320', '25R', 5, '12')]); until(s, () => s.find('GIA1')); const f = s.find('GIA1')!; expect(s.targets(f).map(t => t.name).sort()).toEqual(['N1', 'N2']); const all = s.finished(f, press(s, f, [...names])); expect(all, way).not.toBeNull(); expect(s.command('GIA1', [{ push: all! }])).toBeNull(); until(s, () => f.asks === 'taxi'); back.add(Math.round(f.a.heading)); expect(s.command('GIA1', [{ taxi: [] }])).toBeNull(); until(s, () => f.reached); expect(f.point).toBe(point); }
    const [p, q] = [...back]; expect(Math.abs(p - q)).toBeGreaterThan(150); // facing opposite ways
  });
  it('gives an aircraft under way another route', () => {
    const s = open([plan('BTK2', 'A320', '24', 100)]); until(s, () => s.find('BTK2')?.asks === 'taxi'); const f = s.find('BTK2')!; f.plan.gate = 'E4'; go(s, 'BTK2', ['N7M']); until(s, () => s.hasRoute(f)); let ways = press(s, f, ['NP3 E', 'N6M', 'N6']); for (let k = 0; k < 10 && !s.finished(f, ways); k++) ways = s.turnings(f, ways)[0].ways; expect(s.command('BTK2', [{ taxi: s.finished(f, ways)! }])).toBeNull(); until(s, () => !f.want && !f.told.size); expect(f.point).toBe('N6M');
  });
  it('offers only taxiways from which the aircraft can still get there', () => {
    let runs = 0, stuck = 0, steps = 0; for (const g of net.gates(['25R']).filter((g, i) => g.terminal !== 'T1' && i % 3 === 0)) for (const arriving of [true, false]) { const s = open([arriving ? plan('X1', 'A320', '24', 100) : plan('X1', 'A320', '25R', 5, g.id)]); until(s, () => s.find('X1')?.asks); const f = s.find('X1')!; f.plan.gate = g.id;
      for (const choose of [0, 1, 2]) { let ways: number[] = []; runs++; for (let k = 0; k < 40 && !s.finished(f, ways); k++) { const next = s.turnings(f, ways); if (!next.length) { stuck++; break; } ways = next[(choose * (k + 1)) % next.length].ways; steps++; } } } expect(runs).toBeGreaterThan(60); expect(stuck / runs).toBeLessThan(0.03); expect(steps / runs).toBeLessThan(15);
  }, 60000);
  it('can be typed, with every taxiway named', () => {
    const s = open([plan('BTK2', 'A320', '24', 100)]); until(s, () => s.find('BTK2')?.asks === 'taxi'); const f = s.find('BTK2')!, way = s.route(f, ['N7M'])!, all = s.names(way.path, way.s); expect(all.length, `${all}`).toBeGreaterThan(3); expect(s.command('BTK2', [{ taxi: ['N7M'] }])).toMatch(/one is missing after/); expect(s.command('BTK2', [{ taxi: all.slice(1) }])).toBeNull();
  });
});

describe('aircraft that meet', () => {
  /** Two flights around one apron, both cleared without a thought. */
  const careless = (realistic: boolean) => playGround(airport, net, rules, shifts[1], fleet, airlines, 2, realistic, false);
  it('let each other pass in relaxed mode', () => { const { s } = careless(false); expect(s.over).toBe('complete'); expect(s.losses).toEqual([]); expect(s.meetings).toEqual([]); });
  it('warn first and need a tug in realistic mode', () => {
    let warned = 0, jams = 0; for (const seed of [1, 2, 3, 4, 5, 6]) { const first = new Map<string, { amber?: number; red?: number }>(), { s } = playGround(airport, net, rules, shifts[1], fleet, airlines, seed, true, false, 7200, s => { for (const m of s.meetings) { const k = [m.a, m.b].sort().join(' '), v = first.get(k) ?? {}; v[m.level] ??= s.time; first.set(k, v); } });
      const lost = s.moments.filter(m => m.kind === 'loss'); expect(lost.length).toBe(Math.min(5, s.losses.length)); for (const m of lost) { expect(m.b).not.toBeNull(); expect(m.what).toMatch(/met nose to nose$/); } for (const m of s.moments.filter(m => m.kind === 'close')) expect(lost.some(l => [l.a, l.b].sort().join() === [m.a, m.b].sort().join() && l.time > m.time - 60)).toBe(false);
      for (const l of s.losses) { jams++; const [a, b] = l.text.split(' met ')[0].split(' and '), v = first.get([a, b].sort().join(' ')); expect(v?.red, l.text).toBeGreaterThan(0); expect(l.time - v!.red!).toBeGreaterThan(55); if (v?.amber !== undefined && v.amber < v.red!) warned++; } expect(s.score.loss.points).toBe(0 - 500 * s.losses.length); expect(s.score.landed.count + s.score.departed.count).toBeGreaterThanOrEqual(s.over === 'complete' ? s.planned.arrivals + s.planned.departures - s.losses.length : 0); }
    expect(jams).toBeGreaterThan(3); expect(warned / jams).toBeGreaterThan(0.9);
  }, 60000);
});

describe('ground shifts', () => {
  const R = Math.PI / 180, outline = (a: Aircraft) => { const s = Math.sin(a.heading * R), c = Math.cos(a.heading * R), p: number[][] = []; for (let k = -1; k <= 1.01; k += 0.2) { const L = a.perf.lengthM / 2 * k, W = a.perf.spanM / 2 * k, back = Math.abs(k) * a.perf.lengthM / 8; p.push([a.pos.x * NM_M + s * L, a.pos.y * NM_M + c * L], [a.pos.x * NM_M + c * W - s * back, a.pos.y * NM_M - s * W - c * back]); } return p; };
  for (const data of shifts) it(`${data.id} can be finished in both modes with no jam, no go-around and nobody touching`, () => {
    for (const [seed, realistic] of [[data.seed, false], [data.seed, true], [11, false], [12, true]] as const) {
      let near = Infinity; const { s, stuck, stuckWho } = playGround(airport, net, rules, data, fleet, airlines, seed, realistic, realistic, 4 * 3600, s => { const l = s.flights.filter(f => f.mover); for (let i = 0; i < l.length; i++) for (let j = 0; j < i; j++) { const a = l[i].a, b = l[j].a; if (Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) * NM_M < 90) for (const p of outline(a)) for (const q of outline(b)) near = Math.min(near, Math.hypot(p[0] - q[0], p[1] - q[1])); } });
      const at = `seed ${seed} ${realistic ? 'realistic' : 'relaxed'}`; expect(s.over, at).toBe('complete'); expect(s.losses, at).toEqual([]); expect(s.score.goAround.count, at).toBe(0); expect(s.score.landed.count, at).toBe(s.planned.arrivals); expect(s.score.departed.count, at).toBe(s.planned.departures); expect(stuck, `${at} ${stuckWho}`).toBeLessThan(900); expect(near, at).toBeGreaterThan(3);
    }
  }, 120000);
  it('replay exactly from the same seed and commands', () => {
    const a = playGround(airport, net, rules, shifts[1], fleet, airlines, 4, false).s, b = playGround(airport, net, rules, shifts[1], fleet, airlines, 4, false, false, 0).s, log = [...a.playerLog]; while (!b.over && b.ticks <= a.ticks) { while (log[0]?.tick === b.ticks) { const c = log.shift()!; expect(b.command(c.callsign, c.instructions)).toBeNull(); } b.step(); } expect(b.log).toEqual(a.log); expect(b.total).toBe(a.total); expect(b.moments).toEqual(a.moments);
  });
});
