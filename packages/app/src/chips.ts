// Where the buttons for the next taxiways go: each near its own place on the map, with a line to it. Lines never cross or run under another button if that can be avoided.
import { clamp, RAD, random } from '../../sim/src';

export interface Box { x: number; y: number; w: number; h: number }
/** A place on the screen that needs a button: the direction its taxiway goes, and the width of the button. */
export interface Anchor { id: string; x: number; y: number; heading: number; w: number }
type P = [number, number];
export const CHIP_H = 26;
/** Distance from the place, and degrees to the side of its taxiway. */
export const SPOTS = [26, 42, 64, 96, 145].flatMap(far => [0, 20, -20, 40, -40, 65, -65, 90, -90, 120, -120, 150, -150, 180].map(side => ({ far, side })));
/** What a fault costs, next to pixels of distance. STAY: how much better another spot must be before a button moves there. */
export const HARD = 1000, /** On something that hides it, nobody can press a button: that is worse than several lines that cross. */ HIDES = 3000, COVERS = 150, SOFT = 60, STAY = 12, /** Lines closer than this look like one. */ APART = 7;
/** How often buttons that are in each other's way may change places, and after how many times without any gain it is as good as it gets. */
const TRIES = 120, IDLE = 50;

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
  if (start < NEAR) { const u = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(d[1] - c[1], d[0] - c[0]); return Math.cos(u) > 0.87; }
  return Math.min(toLine(a, c, d), toLine(b, c, d), toLine(c, a, b), toLine(d, a, b)) < APART;
}

/** A rectangle: from left to right, and from top to bottom. */
type Room = [number, number, number, number];
/** Further apart than this, in pixels, two buttons and their lines have nothing to do with each other. */
const NEAR = APART * 1.5;
const close = (a: Room, b: Room) => a[0] < b[1] + NEAR && b[0] < a[1] + NEAR && a[2] < b[3] + NEAR && b[2] < a[3] + NEAR;

/** Where the buttons of one picture could go, and what would be in the way of what. In Roblox fastchips.luau does this part. */
export class Scene {
  private readonly spots: Box[][]; private readonly at: P[]; private readonly ends: P[][]; private readonly known: Map<number, number[]>[];
  /** The room that a button takes together with its line, and all the room that the button of one place could ever take. */ private readonly room: Room[][]; private readonly all: Room[];
  /** For each button: what each spot costs it, whatever the others do. */ readonly alone: number[][]; /** And the others it could meet at all. */ readonly others: number[][];
  constructor(list: Anchor[], taken: Box[], soft: Box[], width: number, height: number, pause: () => void) {
    this.spots = list.map(p => SPOTS.map(({ far, side }) => { const a = (p.heading + side) * RAD, s = Math.sin(a); return { x: clamp(p.x + s * (far + p.w / 4 * Math.abs(s)) - p.w / 2, 4, width - p.w - 4), y: clamp(p.y - Math.cos(a) * far - CHIP_H / 2, 4, height - CHIP_H - 4), w: p.w, h: CHIP_H }; }));
    const at = this.at = list.map((p): P => [p.x, p.y]); this.ends = this.spots.map(l => l.map(middle)); this.room = this.spots.map((l, i) => l.map((b): Room => [Math.min(b.x, at[i][0]), Math.max(b.x + b.w, at[i][0]), Math.min(b.y, at[i][1]), Math.max(b.y + b.h, at[i][1])]));
    this.all = this.room.map((l): Room => [Math.min(...l.map(r => r[0])), Math.max(...l.map(r => r[1])), Math.min(...l.map(r => r[2])), Math.max(...l.map(r => r[3]))]); this.others = this.all.map((r, i) => list.map((_, j) => j).filter(j => j !== i && close(r, this.all[j]))); this.known = list.map(() => new Map());
    this.alone = this.spots.map((l, i) => { pause(); return l.map((b, k) => {
      let cost = SPOTS[k].far + Math.abs(SPOTS[k].side) * 0.4; const end = this.ends[i][k], [x0, x1, y0, y1] = this.room[i][k]; for (const t of taken) cost += touch(b, t) ? HIDES : !inside(at[i], t) && under(at[i], end, t) ? HARD / 2 : 0; for (const t of soft) if (touch(b, t, 0)) cost += SOFT;
      for (let j = 0; j < at.length; j++) { const q = at[j]; if (q[0] < x0 - 5 || q[0] > x1 + 5 || q[1] < y0 - 5 || q[1] > y1 + 5) continue; if (inside(q, b)) cost += COVERS; else if (j !== i && Math.hypot(q[0] - at[i][0], q[1] - at[i][1]) > APART && toLine(q, at[i], end) < 5) cost += SOFT; } return cost; }); });
  }
  box(i: number, k: number) { return this.spots[i][k]; }
  /** Which spots of button i are in the way of button j at its spot l, and how much: a spot, its cost, the next spot, its cost, and so on. Worked out once: the same spots come up again and again. */
  clash(i: number, j: number, l: number): number[] { const key = j * SPOTS.length + l; let c = this.known[i].get(key); if (!c) this.known[i].set(key, c = close(this.all[i], this.room[j][l]) ? SPOTS.flatMap((_, k) => { const cost = this.both(i, k, j, l); return cost ? [k, cost] : []; }) : []); return c; }
  private both(i: number, k: number, j: number, l: number) {
    if (!close(this.room[i][k], this.room[j][l])) return 0; const a = this.spots[i][k], b = this.spots[j][l], p = this.ends[i][k], q = this.ends[j][l], from = this.at[i], to = this.at[j];
    return (touch(a, b) ? HARD : 0) + (tangled(from, p, to, q) ? HARD / 2 : 0) + (under(from, p, b) ? HARD / 2 : 0) + (under(to, q, a) ? HARD / 2 : 0);
  }
}

export class Chips {
  private last = new Map<string, number>(); private key = ''; private boxes: Box[] = [];
  /** One box for each place. `taken` has to stay free, `soft` should if there is room. For slow devices: pause is called again and again meanwhile, to spread the work over several frames, and once late says so, the best places so far have to do. */
  place(list: Anchor[], taken: Box[], soft: Box[], width: number, height: number, pause: () => void = () => {}, late: () => boolean = () => false): Box[] {
    const key = JSON.stringify([list, taken, soft, width, height]); if (key === this.key) return this.boxes;
    const S = SPOTS.length, order = list.map((_, i) => i), scene = new Scene(list, taken, soft, width, height, pause), { alone, others } = scene;
    // Where the buttons are now (-1: nowhere yet), what each of their spots has against it from the others, and whose others have moved since it last looked for a better one.
    let s = order.map(() => -1); const load = list.map(() => SPOTS.map(() => 0)), stirred = order.map(() => true);
    const add = (i: number, spot: number, sign: number) => { for (const j of others[i]) { const c = scene.clash(j, i, spot), t = load[j]; stirred[j] = true; for (let n = 0; n < c.length; n += 2) t[c[n]] += sign * c[n + 1]; } };
    const move = (i: number, spot: number) => { if (s[i] >= 0) add(i, s[i], -1); if (spot >= 0) add(i, spot, 1); s[i] = spot; };
    /** The best spot for a button as things are. It keeps the one it has unless another is better by more than `stay`. */
    const spotFor = (i: number, stay: number) => { const own = alone[i], more = load[i]; let spot = s[i], best = spot < 0 ? Infinity : own[spot] + more[spot] - stay; for (let k = 0; k < S; k++) { const t = own[k] + more[k]; if (t < best) { best = t; spot = k; } } return spot; };
    /** Moves one button at a time to its best spot, until none wants to move. */
    const settle = (turns: number[], stay: number) => { for (let round = 0, moved = true; moved && round < 8; round++) { moved = false; for (const i of turns) { if (!stirred[i] && s[i] >= 0) continue; stirred[i] = false; const spot = spotFor(i, stay); if (spot !== s[i]) { move(i, spot); moved = true; pause(); } } } };
    const total = () => s.reduce((t, k, i) => t + alone[i][k] + load[i][k] / 2, 0), busy = () => order.filter(i => load[i][s[i]] > 0);

    list.forEach((p, i) => { const k = this.last.get(p.id) ?? -1; if (k >= 0) move(i, k); }); settle(order, STAY); const first = [...s], low = total();
    if (busy().length && !late()) {
      // Someone is still in the way. Start again with those first that have the most around them, and go on from whichever is better.
      for (const i of order) move(i, -1); settle([...order].sort((a, b) => others[b].length - others[a].length), 0); let now = total(); if (now >= low) { order.forEach(i => move(i, first[i])); now = low; }
      // Then take out one that is in the way, with those it is in the way of and sometimes a neighbour, and put them back in another order. That stays if it is no worse.
      const rnd = random(7), any = (n: number) => Math.floor(rnd() * n);
      for (let n = 0, idle = 0; n < TRIES && idle < IDLE && !late(); n++) {
        pause(); const bad = busy(); if (!bad.length) break; const i = bad[any(bad.length)], before = [...s], near = others[i], group = [i, ...near.filter(j => scene.clash(i, j, s[j]).some((k, n) => n % 2 === 0 && k === s[i]))]; for (let e = 1 + any(2); e > 0; e--) { const j = near[any(near.length)]; if (!group.includes(j)) group.push(j); }
        for (const j of group) move(j, -1); for (let k = group.length - 1; k > 0; k--) { const r = any(k + 1), t = group[k]; group[k] = group[r]; group[r] = t; } for (const j of group) move(j, spotFor(j, 0)); settle(order, 0);
        const t = total(); if (t > now) { order.forEach(j => { if (s[j] !== before[j]) move(j, before[j]); }); idle++; } else { idle = t < now - 0.01 ? 0 : idle + 1; now = t; }
      }
      if (now > low - STAY) s = first;
    }
    this.last = new Map(list.map((p, i) => [p.id, s[i]])); this.key = key; return this.boxes = s.map((k, i) => scene.box(i, k)); // only now: it may have been broken off in a pause
  }
}
