// Drawing shared by the radar and the airport map.
import { RAD, type GroundData, type Point, type Tower } from '../../sim/src';
import { alpha, type Colors } from './colors';

type G = CanvasRenderingContext2D;
export interface Label { id: string; x: number; y: number; w: number; h: number; spot: number }
/** Give each label a spot that does not cover another aircraft or label, and keep it there while it stays clear. */
export function placeLabels(labels: Map<string, Label>, planes: Map<string, [number, number]>, spots: number[][], [w, h]: [number, number], width: number, height: number, /** How strongly a label stays where it is. */ stay = 1) {
  for (const id of [...labels.keys()]) if (!planes.has(id)) labels.delete(id);
  const done: Label[] = [];
  for (const [id, [x, y]] of planes) {
    const old = labels.get(id)?.spot ?? 0; let best: Label | null = null, low = Infinity;
    for (const spot of [old, ...spots.keys()]) {
      const l: Label = { id, x: x + spots[spot][0], y: y + spots[spot][1], w, h, spot }; let cost = spot * 0.05 - (spot === old ? stay : 0);
      if (l.x < 4 || l.x + l.w > width || l.y < 4 || l.y + l.h > height - 4) cost += 20;
      for (const o of done) if (l.x < o.x + o.w && o.x < l.x + l.w && l.y < o.y + o.h && o.y < l.y + l.h) cost += 10;
      for (const [other, [px, py]] of planes) if (other !== id && px > l.x - 10 && px < l.x + l.w + 4 && py > l.y - 10 && py < l.y + l.h + 10) cost += 6;
      if (cost < low) { low = cost; best = l; }
    }
    done.push(best!); labels.set(id, best!);
  }
}
/** A runway from one end at (x, y), with its markings once it is wide enough. `real` is its true width on screen, `m` is pixels per metre. */
export function drawRunway(g: G, c: Colors, x: number, y: number, len: number, angle: number, real: number, W: number, m: number) {
  g.save(); g.translate(x, y); g.rotate(angle); g.fillStyle = c.runway; g.fillRect(0, -W / 2, len, W);
  if (real > 7) { g.fillStyle = c.mark;
    for (let d = 300 * m; d < len - 300 * m; d += 60 * m) g.fillRect(d, -0.6, 32 * m, 1.2);
    for (const s of [6 * m, len - 36 * m]) for (let i = -4; i < 4; i++) g.fillRect(s, (i + 0.25) * W / 9, 30 * m, W / 18);
    for (const s of [400 * m, len - 460 * m]) for (const k of [-0.28, 0.16]) g.fillRect(s, k * W, 60 * m, W * 0.12); }
  g.restore();
}
export interface Taxiway { pts: Point[]; name: string }
/** Every piece of taxiway, in metres. */
export function taxiways(data: GroundData): Taxiway[] {
  const node = (i: number) => ({ x: data.nodes[i][0], y: data.nodes[i][1] }), pts = (v: number[]) => v.flatMap((x, i) => i % 2 ? [] : [{ x, y: v[i + 1] }]);
  return data.edges.filter(e => !e.runway).map(e => ({ name: e.name, pts: [node(e.a), ...pts(e.pts), node(e.b)] }));
}
/** Aprons, taxiways and terminals. `at` turns metres into a place on the screen, `m` is pixels per metre. */
export function drawGround(g: G, c: Colors, data: GroundData, lines: Taxiway[], at: (p: Point) => [number, number], m: number) {
  const shape = (v: number[]) => { g.beginPath(); for (let i = 0; i < v.length; i += 2) g.lineTo(...at({ x: v[i], y: v[i + 1] })); g.closePath(); g.fill(); }, trace = () => { g.beginPath(); for (const l of lines) l.pts.forEach((p, i) => { const q = at(p); i ? g.lineTo(...q) : g.moveTo(...q); }); g.stroke(); };
  g.save(); g.lineJoin = g.lineCap = 'round'; g.fillStyle = alpha(c.ink, 0.1); for (const a of data.aprons) shape(a);
  g.strokeStyle = alpha(c.ink, 0.17); g.lineWidth = Math.max(1.5, 23 * m); trace(); if (m > 0.35) { g.strokeStyle = alpha(c.amber, 0.7); g.lineWidth = 1; trace(); }
  g.fillStyle = alpha(c.ink, 0.42); for (const t of data.terminals) shape(t); g.restore();
}
/** Where an aircraft parked at a gate stands, in metres, with its heading and length. */
export function parkedAt(tower: Tower, k: { gate: string; type: string }) {
  const s = tower.net.stands.get(k.gate)!, n = tower.net.nodes[tower.net.ways[s.way].from], lengthM = tower.fleet[k.type].lengthM, way = Math.atan2(s.end.x - n.x, s.end.y - n.y);
  return { at: { x: s.end.x - Math.sin(way) * lengthM / 2, y: s.end.y - Math.cos(way) * lengthM / 2 }, heading: way / RAD, lengthM };
}
/** A generic twin-jet outline, nose up, one unit long. */
export function airliner(g: G) {
  g.beginPath(); g.moveTo(0, -0.5); g.bezierCurveTo(0.06, -0.47, 0.065, -0.38, 0.065, -0.3); g.lineTo(0.065, -0.16); g.lineTo(0.47, 0.12); g.lineTo(0.47, 0.2); g.lineTo(0.065, 0.11);
  g.lineTo(0.05, 0.31); g.lineTo(0.19, 0.42); g.lineTo(0.19, 0.49); g.lineTo(0, 0.45);
  g.lineTo(-0.19, 0.49); g.lineTo(-0.19, 0.42); g.lineTo(-0.05, 0.31); g.lineTo(-0.065, 0.11); g.lineTo(-0.47, 0.2); g.lineTo(-0.47, 0.12); g.lineTo(-0.065, -0.16); g.lineTo(-0.065, -0.3); g.bezierCurveTo(-0.065, -0.38, -0.06, -0.47, 0, -0.5); g.closePath();
}
