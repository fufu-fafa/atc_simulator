// What stands around the runways in the Roblox version (data/airports/*/scenery.json, made by tools/build-scenery.mjs). Nothing of it may be in the way
// of the aircraft, which taxi where the simulation says.
import { describe, expect, it } from 'vitest';
import cgkAirport from '../../../data/airports/wiii/airport.json';
import cgkGround from '../../../data/airports/wiii/ground.json';
import cgk from '../../../data/airports/wiii/scenery.json';
import dxbAirport from '../../../data/airports/omdb/airport.json';
import dxbGround from '../../../data/airports/omdb/ground.json';
import dxb from '../../../data/airports/omdb/scenery.json';
import laxAirport from '../../../data/airports/klax/airport.json';
import laxGround from '../../../data/airports/klax/ground.json';
import lax from '../../../data/airports/klax/scenery.json';
import places from '../../roblox/src/shared/Places.luau?raw';
import { NM_M, projection } from '../src';

type P = [number, number];
const pairs = (v: number[]) => Array.from({ length: v.length / 2 }, (_, i): P => [v[2 * i], v[2 * i + 1]]), rows = (v: number[], n: number) => Array.from({ length: v.length / n }, (_, i) => v.slice(i * n, i * n + n));
const offLine = (p: P, a: P, b: P) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
const away = (p: P, line: P[]) => Math.min(...line.slice(1).map((b, i) => offLine(p, line[i], b)));
/** Corners, sides and middle of a box: its middle, length, width and heading. */
const spots = ([x, y, l, w, h]: number[], more = 0) => { const a = h * Math.PI / 180, f = [Math.sin(a), Math.cos(a)]; return [-1, -0.5, 0, 0.5, 1].flatMap(u => [-1, 0, 1].map((v): P => [x + f[0] * u * (l / 2 + more) + f[1] * v * (w / 2 + more), y + f[1] * u * (l / 2 + more) - f[0] * v * (w / 2 + more)])); };

for (const [name, airport, ground, scenery, wing] of [['Jakarta', cgkAirport, cgkGround, cgk, 32.4], ['Dubai', dxbAirport, dxbGround, dxb, 39.9], ['Los Angeles', laxAirport, laxGround, lax, 39.9]] as const) describe(`the scenery of ${name}`, () => {
  const nodes = ground.nodes as P[], edges = (ground.edges as { a: number; b: number; name: string; runway?: boolean; closed?: boolean; pts: number[] }[]).filter(e => !e.closed), way = (e: typeof edges[0]) => [nodes[e.a], ...pairs(e.pts), nodes[e.b]];
  const taxiways = edges.filter(e => e.name && !e.runway).map(way), stands = ground.stands.map(s => [s.end as P, nodes[s.node]]), proj = projection(...airport.reference as [number, number]);
  const runways = airport.runways.map(r => r.ends.map((e): P => { const q = proj.toXY(e.lat, e.lon); return [q.x * NM_M, q.y * NM_M]; })), near = rows(scenery.near, 8), far = rows(scenery.far, 6), buildings = [...near, ...far];
  it('leaves room for the largest wing on every taxiway, stand and runway', () => {
    for (const b of buildings) for (const p of spots(b)) {
      if (Math.min(...runways.map(r => offLine(p, r[0], r[1]))) < 60) expect.fail(`${b} stands beside a runway`);
      if (taxiways.some(t => Math.hypot(t[0][0] - p[0], t[0][1] - p[1]) < 900 && away(p, t) < wing - 1.5)) expect.fail(`${b} stands beside a taxiway`);
      if (stands.some(s => offLine(p, s[0], s[1]) < 15)) expect.fail(`${b} stands on a stand`);
    }
  });
  it('grows trees and parks cars only where no aircraft comes', () => { for (const [x, y] of [...rows(scenery.trees, 3), ...rows(scenery.palms, 2), ...rows(scenery.cars, 3)] as unknown as P[]) { expect(Math.min(...taxiways.map(t => away([x, y], t))), `${x}, ${y}`).toBeGreaterThan(25); expect(Math.min(...stands.map(s => offLine([x, y], s[0], s[1])))).toBeGreaterThan(18); } });
  it('keeps the roads open: no car drives through a building, and the fence has a gate wherever a road goes through', () => {
    const roofs = 6; for (const [x, y] of rows(scenery.driving, 3)) for (const b of buildings) { if (b.length === 8 && b[6] === roofs) continue; const a = b[4] * Math.PI / 180, dx = x - b[0], dy = y - b[1]; if (Math.abs(dx * Math.sin(a) + dy * Math.cos(a)) < b[2] / 2 && Math.abs(dx * Math.cos(a) - dy * Math.sin(a)) < b[3] / 2) expect.fail(`a car at ${x}, ${y} is in the building ${b}`); }
    const crossed = (a: P, b: P, c: P, d: P) => { const side = (p: P, q: P, r: P) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])); return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0; };
    let shut = 0; for (const line of (scenery.fence as number[][]).map(pairs)) for (let i = 1; i < line.length; i++) for (const r of scenery.roads) { const p = pairs(r.p); for (let k = 1; k < p.length; k++) if (crossed(line[i - 1], line[i], p[k - 1], p[k])) shut++; } expect(shut).toBeLessThan(3); // where a road touches a corner of the fence
  });
  it('has aircraft standing for good only where nobody taxies', () => {
    // They are listed with the looks of the airport, in Places.luau.
    const text = places.split('place({')[{ Jakarta: 1, Dubai: 2, 'Los Angeles': 3 }[name]], parked = [...text.matchAll(/\{ "([A-Z0-9]{4})", "[A-Z]{3}", (-?\d+), (-?\d+), (\d+) \}/g)].map(m => ({ kind: m[1], at: [+m[2], +m[3]] as P })), half: Record<string, number> = { A320: 18, B738: 18, A333: 30.2, A359: 32.4, B77W: 32.4, B748: 34.2, A388: 39.9 };
    expect(parked.length).toBeGreaterThan(5); for (const a of parked) { expect(Math.min(...edges.map(e => away(a.at, way(e)))) - half[a.kind], `${a.kind} at ${a.at}`).toBeGreaterThan(25); for (const b of parked) if (a !== b) expect(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]), `${a.at} and ${b.at}`).toBeGreaterThan(half[a.kind] + half[b.kind]); }
  });
  it('is complete: whole lists, known kinds of buildings, and outlines that are quick to cut into triangles', () => {
    expect(scenery.credit).toContain('OpenStreetMap'); expect(scenery.near.length % 8 + scenery.far.length % 6 + scenery.skyline.length % 6 + scenery.trees.length % 3 + scenery.cars.length % 3 + scenery.driving.length % 3).toBe(0);
    for (const v of Object.values(scenery.pads)) expect(v.length % 5).toBe(0); expect([...scenery.near, ...scenery.far, ...scenery.skyline].every(Number.isFinite)).toBe(true); for (const b of near) { expect(b[6]).toBeGreaterThanOrEqual(0); expect(b[6]).toBeLessThan(10); expect(b[5]).toBeGreaterThan(0); }
    for (const q of scenery.water) { expect(q.length / 2).toBeGreaterThan(2); expect(q.length / 2).toBeLessThanOrEqual(60); }
  });
  it('has railway lines that go by the stations of the airport', () => {
    const lines = scenery.rails as Record<string, { p: number[] }>, stops = name === 'Los Angeles' ? { skylink: ['Rental Car Center', 'LAX/Metro Transit Center'], north: ['LAX/Metro Transit Center', 'Aviation/Century'], south: ['Mariposa', 'El Segundo'] } : name === 'Jakarta' ? { skytrain: ['Terminal 1', 'Airport Railway Station', 'Terminal 2', 'Terminal 3'], train: ['Bandara Soekarno Hatta'] } : { metro: ['Al Garhoud', 'Airport Terminal 1', 'Airport Terminal 3', 'Emirates', 'Centrepoint'], green: ['Al Qiyadah', 'Al Nahda'], shuttle: ['Terminal 1', 'Concourse D'] };
    for (const [line, names] of Object.entries(stops)) for (const n of names) { const s = (scenery.stations as { name: string; at: number[] }[]).find(s => s.name === n); expect(s, n).toBeDefined(); expect(away(s!.at as P, pairs(lines[line].p)), `${line} at ${n}`).toBeLessThan(line === 'shuttle' ? 130 : 75); } // Concourse D is marked in its middle
  });
});
