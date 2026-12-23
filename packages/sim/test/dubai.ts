// What the tests about Dubai share.
import airportData from '../../../data/airports/omdb/airport.json';
import arrivals from '../../../data/airports/omdb/arrivals.json';
import groundData from '../../../data/airports/omdb/ground.json';
import towerRules from '../../../data/airports/omdb/tower.json';
import a320 from '../../../data/aircraft/a320.json';
import b738 from '../../../data/aircraft/b738.json';
import a333 from '../../../data/aircraft/a333.json';
import a359 from '../../../data/aircraft/a359.json';
import b77w from '../../../data/aircraft/b77w.json';
import a388 from '../../../data/aircraft/a388.json';
import { GroundNet, loadAirport, NM_M, type Aircraft, type Fleet, type GroundData, type Point, type ShiftData, type TowerRules, type TowerShiftData } from '../src';

const files = import.meta.glob('../../../data/scenarios/dxb/*.json', { eager: true, import: 'default' }) as Record<string, unknown>, all = (kind: string) => Object.keys(files).filter(f => f.includes(`/${kind}`)).sort().map(f => files[f]);
export const airport = loadAirport(airportData, arrivals), net = new GroundNet(groundData as unknown as GroundData, airport), rules = towerRules as TowerRules;
export const fleet: Fleet = { A320: a320, B738: b738, A333: a333, A359: a359, B77W: b77w, A388: a388 };
export const shifts = all('shift') as ShiftData[], towers = all('tower') as TowerShiftData[], grounds = all('ground') as TowerShiftData[];

const R = Math.PI / 180;
/** Nose, tail and wingtips of an aircraft, and points between them, in metres. */
export function outline(pos: Point, heading: number, type: string) {
  const { lengthM, spanM } = fleet[type], s = Math.sin(heading * R), c = Math.cos(heading * R), p: number[][] = [];
  for (let k = -1; k <= 1.01; k += 0.2) { const L = lengthM / 2 * k, W = spanM / 2 * k, back = Math.abs(k) * lengthM / 8; p.push([pos.x * NM_M + s * L, pos.y * NM_M + c * L], [pos.x * NM_M + c * W - s * back, pos.y * NM_M - s * W - c * back]); } return p;
}
/** How close the nearest two of these aircraft on the ground are, in metres, up to the distance at which two A380s could touch. */
export function nearest(list: Pick<Aircraft, 'pos' | 'heading' | 'perf'>[]) {
  let near = Infinity; for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) { const a = list[i], b = list[j]; if (Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y) * NM_M > 95) continue; for (const p of outline(a.pos, a.heading, a.perf.type)) for (const q of outline(b.pos, b.heading, b.perf.type)) near = Math.min(near, Math.hypot(p[0] - q[0], p[1] - q[1])); } return near;
}
