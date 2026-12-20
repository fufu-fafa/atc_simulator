// Where the buttons for the next taxiways go: each near its own place on the map, with a line to it. Lines never cross or run under another button if that can be avoided.
import { clamp, RAD } from '../../sim/src';

export interface Box { x: number; y: number; w: number; h: number }
/** A place on the screen that needs a button: the direction its taxiway goes, and the width of the button. */
export interface Anchor { id: string; x: number; y: number; heading: number; w: number }
type P = [number, number];
export const CHIP_H = 26;
/** Distance from the place, and degrees to the side of its taxiway. */
const SPOTS = [26, 40, 56, 74, 94, 118, 145].flatMap(far => [0, 20, -20, 40, -40, 65, -65, 90, -90, 120, -120, 150, -150, 180].map(side => ({ far, side })));
/** What a fault costs, next to pixels of distance. STAY: how much better another spot must be before a button moves there. */
const HARD = 1000, COVERS = 150, SOFT = 60, STAY = 12, /** Lines closer than this look like one. */ APART = 7;

export const touch = (a: Box, b: Box, gap = 3) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
export const middle = (b: Box): P => [b.x + b.w / 2, b.y + b.h / 2];
const inside = ([x, y]: P, b: Box) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h;
const cross = (a: P, b: P, c: P) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const meet = (a: P, b: P, c: P, d: P) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
const toLine = (p: P, a: P, b: P) => { const x = b[0] - a[0], y = b[1] - a[1], k = clamp(((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1), 0, 1); return Math.hypot(p[0] - a[0] - x * k, p[1] - a[1] - y * k); };
/** Does the line from a to b run through this box? */
export const under = (a: P, b: P, box: Box) => { const { x, y, w, h } = box; return inside(a, box) || inside(b, box) || meet(a, b, [x, y], [x + w, y + h]) || meet(a, b, [x + w, y], [x, y + h]); };
/** Do two lines cross, or run so close together that they look like one? Two that start at the same place may, but not in the same direction. */
export function tangled(a: P, b: P, c: P, d: P): boolean {
  if (meet(a, b, c, d)) return true; const start = Math.hypot(a[0] - c[0], a[1] - c[1]);
  if (start < APART * 1.5) { const u = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(d[1] - c[1], d[0] - c[0]); return Math.cos(u) > 0.87; }
  return Math.min(toLine(a, c, d), toLine(b, c, d), toLine(c, a, b), toLine(d, a, b)) < APART;
}

export class Chips {
  private last = new Map<string, number>(); private key = ''; private boxes: Box[] = [];
  /** One box for each place. `taken` has to stay free, `soft` should if there is room. */
  place(list: Anchor[], taken: Box[], soft: Box[], width: number, height: number): Box[] {
    const key = JSON.stringify([list, taken, soft, width, height]); if (key === this.key) return this.boxes; this.key = key;
    const spots = list.map(p => SPOTS.map(({ far, side }) => { const a = (p.heading + side) * RAD, s = Math.sin(a); return { x: clamp(p.x + s * (far + p.w / 4 * Math.abs(s)) - p.w / 2, 4, width - p.w - 4), y: clamp(p.y - Math.cos(a) * far - CHIP_H / 2, 4, height - CHIP_H - 4), w: p.w, h: CHIP_H }; }));
    const at = list.map((p): P => [p.x, p.y]), alone = list.map((_, i) => spots[i].map((b, k) => {
      let cost = SPOTS[k].far + Math.abs(SPOTS[k].side) * 0.4; const end = middle(b); for (const t of taken) cost += touch(b, t) ? HARD : !inside(at[i], t) && under(at[i], end, t) ? HARD / 2 : 0; for (const t of soft) if (touch(b, t, 0)) cost += SOFT; at.forEach((q, j) => { if (inside(q, b)) cost += COVERS; else if (j !== i && Math.hypot(q[0] - at[i][0], q[1] - at[i][1]) > APART && toLine(q, at[i], end) < 5) cost += SOFT; }); return cost; }));
    const both = (i: number, k: number, j: number, l: number) => { const a = spots[i][k], b = spots[j][l], p = middle(a), q = middle(b); return (touch(a, b) ? HARD : 0) + (tangled(at[i], p, at[j], q) ? HARD / 2 : 0) + (under(at[i], p, b) ? HARD / 2 : 0) + (under(at[j], q, a) ? HARD / 2 : 0); };
    const faults = (s: number[]) => { let t = 0; for (let i = 0; i < s.length; i++) for (let j = 0; j < i; j++) t += both(i, s[i], j, s[j]); return t; }, total = (s: number[]) => faults(s) + s.reduce((t, k, i) => t + alone[i][k], 0);
    /** Moves one button at a time to its best spot, until none wants to move. */
    const settle = (s: number[], order: number[], stay: number) => {
      for (let round = 0, moved = true; moved && round < 8; round++) { moved = false; for (const i of order) { const cost = (k: number) => { let t = alone[i][k]; for (let j = 0; j < s.length && t < best; j++) if (j !== i && s[j] >= 0) t += both(i, k, j, s[j]); return t; }; let best = Infinity, spot = s[i]; if (spot >= 0) best = cost(spot) - stay; for (let k = 0; k < SPOTS.length; k++) { const t = cost(k); if (t < best) { best = t; spot = k; } } if (spot !== s[i]) { s[i] = spot; moved = true; } } } return s;
    };
    const order = list.map((_, i) => i), old = list.map(p => this.last.get(p.id) ?? -1); let best = settle([...old], order, STAY), low = total(best);
    // Someone is still in the way: start again with another one choosing first each time.
    if (faults(best)) for (const turn of order) for (const way of [1, -1]) { const s = settle(order.map(() => -1), order.map((_, i) => (turn + way * i + order.length) % order.length), 0), t = total(s); if (t < low - STAY) { low = t; best = s; } }
    this.last = new Map(list.map((p, i) => [p.id, best[i]])); return this.boxes = best.map((k, i) => spots[i][k]);
  }
}
