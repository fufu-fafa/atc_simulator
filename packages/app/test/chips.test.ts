import { describe, expect, it } from 'vitest';
import airportData from '../../../data/airports/wiii/airport.json';
import arrivals from '../../../data/airports/wiii/arrivals.json';
import groundData from '../../../data/airports/wiii/ground.json';
import towerRules from '../../../data/airports/wiii/tower.json';
import a320 from '../../../data/aircraft/a320.json';
import ground3 from '../../../data/scenarios/ground3.json';
import { Chips, middle, tangled, touch, under, type Anchor, type Box } from '../src/chips';
import { Ground, GroundNet, loadAirport, random, type Fleet, type GroundData, type TowerPlan, type TowerRules, type TowerShiftData, type Turning } from '../../sim/src';
import * as dubai from '../../sim/test/dubai';

const airport = loadAirport(airportData, arrivals), net = new GroundNet(groundData as unknown as GroundData, airport), W = 620, H = 470;
/** What is wrong with these buttons: lines that cross or look like one, lines under another button, and buttons on top of each other. */
const faults = (list: Anchor[], boxes: Box[], taken: Box[] = []) => list.flatMap((p, i) => {
  const a: [number, number] = [p.x, p.y], m = middle(boxes[i]), out = taken.some(t => touch(boxes[i], t)) ? [`${p.id} is on something`] : [];
  list.forEach((q, j) => { if (i === j) return; if (under(a, m, boxes[j])) out.push(`line of ${p.id} under ${q.id}`); if (j < i && tangled(a, m, [q.x, q.y], middle(boxes[j]))) out.push(`lines of ${p.id} and ${q.id}`); if (j < i && touch(boxes[i], boxes[j])) out.push(`${p.id} on ${q.id}`); }); return out; });
/** Builds a route for the only flight of this shift, one random taxiway after another, and looks at the buttons of every step at three zooms. */
function tour(g: Ground, rnd: () => number, label: string, wrong: string[]) {
  let views = 0; for (let ways: number[] = [], n = 0; n < 30; n++) {
    const next: Turning[] = g.turnings(g.flights[0], ways); if (!next.length) break; const t = next[Math.floor(rnd() * next.length)];
    for (const scale of [0.15, 0.3, 0.7]) {
      const list = next.map((v, i) => ({ id: `${v.name} ${i}`, x: W / 2 + (v.at.x - t.at.x) * scale, y: H / 2 - (v.at.y - t.at.y) * scale, heading: v.heading, w: v.name.length * 9 + 16 })).filter(p => p.x > -20 && p.y > -20 && p.x < W + 20 && p.y < H + 20);
      views++; wrong.push(...faults(list, new Chips().place(list, [], [], W, H)).map(v => `${label} at ${scale}: ${v}`));
    } ways = t.ways; } return views;
}

describe('buttons for the next taxiways', () => {
  it('keep their lines apart where S1 and S2 join 25L', () => {
    const list: Anchor[] = [['SC3', 14, 262, 20, 46], ['SC2', 142, 210, -20, 46], ['S2', 147, 225, 150, 37], ['SC1', 184, 192, 250, 46], ['S1', 194, 214, 160, 37]].map(([id, x, y, heading, w]) => ({ id, x: Number(x) + 150, y: Number(y), heading, w }) as Anchor);
    expect(faults(list, new Chips().place(list, [], [], W, H))).toEqual([]);
  });
  it('keep their lines apart on every route from a gate, at any zoom', () => {
    const rnd = random(5); let views = 0; const wrong: string[] = [];
    for (const gate of net.gates(['25R', '25L'])) for (const runway of ['25R', '25L']) {
      if (!net.entries(runway).some(e => net.depart(runway, gate.id, e.way, 20))) continue;
      const g = new Ground(airport, net, towerRules as TowerRules, ground3 as unknown as TowerShiftData, { A320: a320 } as Fleet, [{ at: 1, callsign: 'GIA1', spoken: 'x', type: 'A320', runway, terminal: gate.terminal, arriving: false, gate: gate.id }], 1, true); while (!g.flights[0]) g.step();
      views += tour(g, rnd, `${gate.id} to ${runway}`, wrong);
    } expect(views).toBeGreaterThan(1000); expect(wrong).toEqual([]);
  }, 60000);
  it('keep their lines apart at Dubai too, where a taxiway can have twenty others leading off it', () => {
    const { airport, net, rules, fleet, grounds } = dubai, rnd = random(5), wrong: string[] = []; let views = 0;
    for (const [i, gate] of net.gates(['30R']).entries()) for (const arriving of i % 3 ? [false] : [false, true]) {
      const p: TowerPlan = { at: arriving ? 60 : 1, callsign: 'FDB1', spoken: 'x', type: 'B738', runway: arriving ? '30L' : '30R', terminal: gate.terminal, arriving, gate: arriving ? '' : gate.id }, g = new Ground(airport, net, rules, grounds[2], fleet, [p], 1, true);
      while (!g.flights[0] || arriving && g.flights[0].asks !== 'taxi') g.step(); g.flights[0].plan.gate = gate.id; views += tour(g, rnd, arriving ? `30L to ${gate.id}` : `${gate.id} to 30R`, wrong);
    } expect(views).toBeGreaterThan(1000); expect(wrong).toEqual([]);
  }, 60000);
  it('stay clear of what lies over the map, like the radio on a phone and the zoom buttons', () => {
    const w = 830, h = 386, over: Box[] = [{ x: 8, y: h - 102, w: 500, h: 60 }, { x: w - 312, y: h - 50, w: 300, h: 38 }], rnd = random(3); let behind = 0, buttons = 0; const wrong: string[] = [];
    for (const gate of net.gates(['25L'])) { const g = new Ground(airport, net, towerRules as TowerRules, ground3 as unknown as TowerShiftData, { A320: a320 } as Fleet, [{ at: 1, callsign: 'GIA1', spoken: 'x', type: 'A320', runway: '25L', terminal: gate.terminal, arriving: false, gate: gate.id }], 1, true); while (!g.flights[0]) g.step();
      for (let ways: number[] = [], n = 0; n < 30; n++) { const next: Turning[] = g.turnings(g.flights[0], ways); if (!next.length) break; const t = next[Math.floor(rnd() * next.length)], x = rnd() * w, y = rnd() * h; ways = t.ways;
        for (const scale of [0.15, 0.6]) { const list = next.map((v, i) => ({ id: `${v.name} ${i}`, x: x + (v.at.x - t.at.x) * scale, y: y - (v.at.y - t.at.y) * scale, heading: v.heading, w: v.name.length * 9 + 16 })).filter(p => p.x > -20 && p.y > -20 && p.x < w + 20 && p.y < h + 20);
          const on = (taken: Box[]) => faults(list, new Chips().place(list, taken, [], w, h), over).filter(v => v.endsWith('on something')); buttons += list.length; behind += on([]).length; wrong.push(...on(over).map(v => `${gate.id} at ${scale}: ${v}`)); } } }
    expect(buttons).toBeGreaterThan(1000); expect(behind).toBeGreaterThan(50); expect(wrong).toEqual([]);
  }, 60000);
  it('find their places anew after they were broken off halfway', () => {
    const list = (shift: number): Anchor[] => Array.from({ length: 9 }, (_, i) => ({ id: `K${i} ${shift}`, x: 200 + i * 14 + shift, y: 200 + i * 9, heading: i * 40, w: 44 })), c = new Chips(); c.place(list(5), [], [], W, H); let n = 0;
    expect(() => c.place(list(0), [], [], W, H, () => { if (++n > 6) throw new Error('enough'); })).toThrow('enough'); expect(c.place(list(0), [], [], W, H)).toEqual(new Chips().place(list(0), [], [], W, H));
  });
  it('make do with the best places so far when time is up', () => {
    const list: Anchor[] = Array.from({ length: 16 }, (_, i) => ({ id: `K${i}`, x: 260 + (i >> 1) * 9, y: 200 + (i >> 1) * 6, heading: i % 2 * 180 + 30, w: 70 })), places = (most: number) => { let n = 0; return new Chips().place(list, [], [], W, H, () => {}, () => ++n > most); }, wrong = [0, 5, 1000].map(n => faults(list, places(n)).length);
    expect(wrong[0]).toBeGreaterThan(wrong[2]); expect(wrong[1]).toBeLessThanOrEqual(wrong[0]); expect(places(1000)).toEqual(new Chips().place(list, [], [], W, H));
  });
  it('stay where they are while the map moves a little', () => {
    const at = (dx: number): Anchor[] => [['A', 200, 200, 0], ['B', 230, 210, 40], ['C', 215, 230, 200]].map(([id, x, y, heading]) => ({ id, x: Number(x) + dx, y, heading, w: 40 }) as Anchor), c = new Chips(), first = c.place(at(0), [], [], W, H).map(b => ({ ...b }));
    for (let dx = 1; dx <= 60; dx++) c.place(at(dx), [], [], W, H).forEach((b, i) => { expect(b.x - dx).toBeCloseTo(first[i].x); expect(b.y).toBeCloseTo(first[i].y); });
  });
});
