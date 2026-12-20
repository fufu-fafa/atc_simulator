// Taxiways: the network, routes through it, and aircraft that taxi by themselves without ever blocking each other for good.
// Distances here are metres east and north of the airport reference point; speeds are metres per second.
import { approachFrame, type Airport, type RunwayEnd } from './airport';
import { bearing, clamp, norm360, turn, NM_M, RAD, type Point } from './geo';

export interface GroundData {
  credit: string; nodes: number[][]; edges: { a: number; b: number; name: string; runway?: boolean; pts: number[] }[];
  stands: { id: string; terminal: string; node: number; end: number[] }[]; aprons: number[][]; terminals: number[][]; holds: number[][];
}
/** One direction along a piece of taxiway. The same piece the other way round is id ^ 1. */
interface Way { id: number; from: number; to: number; pts: Point[]; length: number; out: number; in: number; name: string; runway: boolean; stand: boolean; cell: number; cells: number }
/** A runway the path touches: from s0 to s1, and where to stop before it. */
export interface Strip { runway: string; s0: number; s1: number; hold: number }
/** A route as evenly spaced points. At `cusp` an aircraft being pushed back stops and starts to taxi forwards. */
export interface Path { x: Float64Array; y: Float64Array; /** Highest speed at each point, with braking for what comes next. */ v: Float64Array; /** Seconds from the start to each point. */ t: Float64Array; length: number; cells: { id: number; s0: number; s1: number }[]; strips: Strip[]; cusp: number | null; names: string[] }

const STEP = 4, CELL = 15, /** Metres between wingtips, and the widest distance between two centrelines that can matter: two A380s. */ WINGTIPS = 4, REACH = 85, TAXI = 10.3, APRON = 7.5, PUSH = 1.6, BRAKE = 0.7, PUSH_M = 48, HALF_STRIP = 60;
/** Extra cost per metre. Arrivals keep to one of each pair of parallel taxiways and departures to the other, and nobody cuts through an apron. */
const ARRIVING: Record<string, number> = { NP2: 1.3, SP2: 1.3, NPW: 2 }, LEAVING: Record<string, number> = { NP1: 1.3, SP1: 1.3, NPW: 2 };
const len = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
/** The runways in metres: centreline frame of a point. past: metres beyond the threshold. side: metres to the right. */
const onRunway = (e: RunwayEnd, p: Point) => { const f = approachFrame(e, { x: p.x / NM_M, y: p.y / NM_M }); return { past: -f.along * NM_M, side: f.lateral * NM_M }; };

export class GroundNet {
  readonly ways: Way[] = []; readonly nodes: Point[]; readonly stands: Map<string, { id: string; terminal: string; way: number; end: Point }> = new Map();
  /** Taxiways are cut into pieces about 15 m long. For each piece: the others close to it, nearest first, and how far away they are. */
  readonly near: number[][] = []; readonly gaps: number[][] = []; private leaving: number[][]; private cache = new Map<string, number[] | null>(); private holds: Point[];

  constructor(readonly data: GroundData, readonly airport: Airport) {
    this.nodes = data.nodes.map(([x, y]) => ({ x, y })); this.holds = data.holds.map(([x, y]) => ({ x, y })); this.leaving = this.nodes.map(() => []);
    const lines: Point[][] = [];
    const add = (from: number, to: number, pts: Point[], name: string, runway: boolean, stand: boolean) => {
      const length = pts.slice(1).reduce((s, p, i) => s + len(p, pts[i]), 0), cells = stand ? 2 : Math.max(1, Math.round(length / CELL)), cell = lines.length, back = [...pts].reverse(), id = this.ways.length;
      const end = (q: Point[]) => { let k = 1; while (k < q.length - 1 && len(q[0], q[k]) < 4) k++; return bearing(q[0], q[k]); };
      this.ways.push({ id, from, to, pts, length, out: end(pts), in: turn(180, end(back)), name, runway, stand, cell, cells }, { id: id + 1, from: to, to: from, pts: back, length, out: end(back), in: turn(180, end(pts)), name, runway, stand, cell, cells });
      for (let k = 0; k < cells; k++) lines.push(between(pts, length * k / cells, length * (k + 1) / cells)); // stand lines: the half by the taxilane, then the half by the terminal
      this.leaving[from].push(id); this.leaving[to].push(id + 1); return id;
    };
    for (const e of data.edges) add(e.a, e.b, [this.nodes[e.a], ...pairs(e.pts), this.nodes[e.b]], e.name, !!e.runway, false);
    for (const s of data.stands) { const end = { x: s.end[0], y: s.end[1] }, n = this.nodes.push(end) - 1; this.leaving.push([]); this.stands.set(s.id, { id: s.id, terminal: s.terminal, end, way: add(s.node, n, [this.nodes[s.node], end], '', false, true) }); }
    // Which pieces are too close together. The terminal half of a stand line is out of everyone's way, and so is the runway: the controller looks after that.
    const quiet = new Set(this.ways.filter(w => w.stand).map(w => w.cell + 1)), runway = new Set(this.ways.filter(w => w.runway).flatMap(w => Array.from({ length: w.cells }, (_, k) => w.cell + k)));
    const boxes = new Map<string, number[]>(), box = (p: Point, dx = 0, dy = 0) => `${Math.floor(p.x / REACH) + dx} ${Math.floor(p.y / REACH) + dy}`;
    lines.forEach((q, i) => { if (!quiet.has(i) && !runway.has(i)) for (const k of new Set(q.map(p => box(p)))) boxes.get(k)?.push(i) ?? boxes.set(k, [i]); });
    lines.forEach((q, i) => { const found = new Map<number, number>([[i, 0]]); if (!quiet.has(i) && !runway.has(i)) for (const p of q) for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const j of boxes.get(box(p, dx, dy)) ?? []) if (j !== i) for (const o of lines[j]) { const d = len(p, o); if (d < Math.min(REACH, found.get(j) ?? Infinity)) found.set(j, d); }
      const list = [...found].sort((a, b) => a[1] - b[1] || a[0] - b[0]); this.near[i] = list.map(v => v[0]); this.gaps[i] = list.map(v => v[1]); });
  }
  get cellCount() { return this.near.length; }

  /** The shortest way from any of these starts to a goal, turning only where an airliner can. */
  private search(starts: { way: number; cost: number }[], goal: (w: Way) => boolean, avoid: (w: Way) => number): number[] | null {
    const cost = new Map<number, number>(), from = new Map<number, number>(), open = starts.map(s => ({ way: s.way, cost: s.cost })), done = new Set<number>(); for (const s of open) cost.set(s.way, s.cost);
    while (open.length) {
      let k = 0; for (let i = 1; i < open.length; i++) if (open[i].cost < open[k].cost) k = i; const at = open.splice(k, 1)[0], w = this.ways[at.way]; if (done.has(w.id)) continue; done.add(w.id);
      if (goal(w)) { const out = [w.id]; while (from.has(out[0])) out.unshift(from.get(out[0])!); return out; }
      for (const id of this.leaving[w.to]) { const n = this.ways[id], bend = Math.abs(turn(w.in, n.out)); if (id === (w.id ^ 1) || done.has(id) || (n.stand ? !goal(n) : bend > 50) || w.stand) continue;
        const c = at.cost + n.length * (n.runway ? 4 : 1) * avoid(n) + (bend > 25 ? 60 : 0); if (c < (cost.get(id) ?? Infinity)) { cost.set(id, c); from.set(id, w.id); open.push({ way: id, cost: c }); } }
    }
    return null;
  }
  private cached(key: string, find: () => number[] | null) { if (!this.cache.has(key)) this.cache.set(key, find()); return this.cache.get(key)!; }
  /** Taxiways that leave a runway in the landing direction, first one first. */
  exits(runway: string) {
    const e = this.airport.ends[runway]; return this.ways.filter(w => !w.runway && !w.stand && Math.abs(onRunway(e, this.nodes[w.from]).side) < 8 && Math.abs(turn(e.course, w.out)) < 35).map(w => ({ way: w.id, past: onRunway(e, this.nodes[w.from]).past })).filter(x => x.past > 600).sort((a, b) => a.past - b.past);
  }
  /** Taxiways that join a runway near its threshold, turning the aircraft into the take-off direction. */
  entries(runway: string) {
    const e = this.airport.ends[runway], all = this.ways.filter(w => !w.runway && !w.stand && Math.abs(onRunway(e, this.nodes[w.to]).side) < 8 && Math.abs(turn(e.course, w.in)) < 35).map(w => ({ way: w.id, past: onRunway(e, this.nodes[w.to]).past })).filter(x => x.past > 120 && x.past < 400).sort((a, b) => a.past - b.past); return all;
  }
  /** Gates an aircraft can be pushed back from and still reach one of these runways. */
  gates(runways: string[]) { return [...this.stands.values()].filter(s => runways.some(r => this.entries(r).some(e => this.depart(r, s.id, e.way, 20)))); }
  /** From touchdown: along the runway, off at this exit and on to the stand, crossing the next runway where told to. */
  arrive(runway: string, touchdown: Point, exit: number, stand: string, speed: number, brake: number, half: number, crossing?: string): Path | null {
    const s = this.stands.get(stand)!, e = this.airport.ends[runway], list = this.cached(`in ${exit} ${stand} ${crossing}`, () => this.search([{ way: exit, cost: 0 }], w => w.id === s.way, w => /^N\dM$/.test(w.name) && w.name !== crossing ? 50 : ARRIVING[w.name] ?? 1)); if (!list) return null;
    const start = this.nodes[this.ways[exit].from], line: Piece[] = [], at = onRunway(e, touchdown), far = onRunway(e, start);
    for (let d = at.past; d < far.past; d += 20) line.push({ ...place(e, d, at.side + (far.side - at.side) * Math.min(1, (d - at.past) / 300)), cell: -1, limit: speed, name: '' });
    return this.build([...line, ...this.pieces(list, true)], null, runway, brake, half);
  }
  /** From the stand: pushed back onto the taxilane, then forwards to the runway, by whichever entry is asked for. */
  depart(runway: string, stand: string, entry: number, half: number): Path | null {
    const s = this.stands.get(stand)!, w = this.ways[s.way], list = this.cached(`out ${stand} ${entry}`, () => { const starts = this.leaving[w.from].filter(id => id !== s.way && !this.ways[id].stand).flatMap(id => { const tail = this.tail(id); return tail ? [{ way: id, cost: tail.short * 8 }] : []; }); return this.search(starts, v => v.id === entry, v => LEAVING[v.name] ?? 1); }); if (!list) return null;
    const tail = this.tail(list[0])!, push = [...this.pieces([s.way ^ 1], false), ...this.pieces(tail.ways, false)].map(p => ({ ...p, limit: PUSH })), back = trim(push, w.length + PUSH_M - tail.short), e = this.airport.ends[runway], last = onRunway(e, this.nodes[this.ways[entry].to]);
    const out = trim([...back].reverse(), PUSH_M - tail.short).map(p => ({ ...p, limit: APRON })), line: Piece[] = []; for (let d = last.past + 10; d <= last.past + 70 + half; d += 20) line.push({ ...place(e, d, last.side), cell: -1, limit: APRON, name: '' });
    return this.build([...back, ...out.slice(1), ...this.pieces(list, false), ...line], back.length - 1, runway, 0, half);
  }
  /** The lane behind a stand, opposite to the way the aircraft will leave, for its tail to be pushed onto. */
  private tail(forward: number) {
    const ways: number[] = []; let w = this.ways[forward ^ 1], at = this.ways[forward].from, got = 0, heading = turn(180, this.ways[forward].out);
    for (; ;) { const next: Way | undefined = this.leaving[at].map(i => this.ways[i]).filter(n => !n.stand && !n.runway && n.id !== forward && !ways.includes(n.id ^ 1) && Math.abs(turn(heading, n.out)) < 35).sort((a, b) => Math.abs(turn(heading, a.out)) - Math.abs(turn(heading, b.out)))[0]; if (!next) break; w = next; ways.push(w.id); got += w.length; at = w.to; heading = w.in; if (got >= PUSH_M) break; }
    return got < 34 ? null : { ways, short: Math.max(0, PUSH_M - got) };
  }
  private pieces(list: number[], arriving: boolean): Piece[] {
    return list.flatMap((id, i) => { const w = this.ways[id], flip = id & 1, limit = w.stand ? 4 : w.runway ? TAXI : arriving && !i ? 26 : /^(N|S|W|E|M)(P|C)?\d|^NP|^SP/.test(w.name) ? TAXI : APRON, out: Piece[] = []; let s = 0;
      w.pts.forEach((p, k) => { if (k) { const q = w.pts[k - 1], d = len(p, q), n = Math.max(1, Math.ceil(d / 10)); for (let j = k === 1 ? 0 : 1; j <= n; j++) { const at = (s + d * j / n) / w.length, c = Math.min(w.cells - 1, Math.floor((flip ? 1 - at : at) * w.cells - (flip ? 1e-9 : 0))); out.push({ x: q.x + (p.x - q.x) * j / n, y: q.y + (p.y - q.y) * j / n, cell: w.runway ? -1 : w.cell + Math.max(0, c), limit, name: w.name }); } s += d; } }); return out; });
  }
  /** Smooths the corners, then works out speeds, times, the pieces of taxiway used and the runways touched. */
  private build(raw: Piece[], cuspAt: number | null, runway: string, brake: number, half: number): Path {
    const legs = cuspAt === null ? [raw] : [raw.slice(0, cuspAt + 1), raw.slice(cuspAt)], even = legs.map(l => spread(round(l))), all = even.flatMap((l, i) => i ? l.slice(1) : l), n = all.length, cusp = cuspAt === null ? null : (even[0].length - 1) * STEP;
    const x = Float64Array.from(all, p => p.x), y = Float64Array.from(all, p => p.y), v = new Float64Array(n), t = new Float64Array(n), length = (n - 1) * STEP, dir = (i: number, j: number) => bearing({ x: x[i], y: y[i] }, { x: x[j], y: y[j] }), K = 3;
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - K), b = Math.min(n - 1, i + K), atCusp = cusp !== null && Math.abs(i * STEP - cusp) <= K * STEP, bend = a === i || b === i || atCusp ? 0 : Math.abs(turn(dir(a, i), dir(i, b))) * RAD; v[i] = Math.min(all[i].limit, bend < 0.005 ? Infinity : Math.max(3, Math.sqrt(1.4 * K * STEP / bend))); }
    if (cusp !== null) v[cusp / STEP] = 0; v[n - 1] = 0;
    for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * (all[i].cell < 0 && brake ? brake : BRAKE) * STEP));
    for (let i = 1; i < n; i++) t[i] = t[i - 1] + STEP / Math.max(0.8, (v[i] + v[i - 1]) / 2);
    const cells: Path['cells'] = []; all.forEach((p, i) => { const last = cells[cells.length - 1], s = i * STEP; if (p.cell < 0) return; if (last && last.id === p.cell && s - last.s1 <= STEP * 1.5) last.s1 = s; else cells.push({ id: p.cell, s0: s, s1: s }); });
    const strips: Strip[] = []; for (const r of this.airport.data.runways) { const e = this.airport.ends[r.ends[0].id], L = e.lengthNm * NM_M; let open: Strip | null = null;
      for (let i = 0; i < n; i++) { const f = onRunway(e, { x: x[i], y: y[i] }); if (Math.abs(f.side) < HALF_STRIP && f.past > -80 && f.past < L + 80) { if (!open) strips.push(open = { runway: r.ends.some(o => o.id === runway) ? runway : r.ends.map(o => o.id).sort().at(-1)!, s0: i * STEP, s1: i * STEP, hold: 0 }); open.s1 = i * STEP; } else open = null; } }
    strips.sort((a, b) => a.s0 - b.s0); strips.forEach((r, k) => { const low = Math.max(k ? strips[k - 1].s1 : 0, r.s0 - 200); let best = -1; for (const h of this.holds) for (let i = Math.ceil(low / STEP); i * STEP < r.s0; i++) if (Math.hypot(x[i] - h.x, y[i] - h.y) < 9) best = Math.max(best, i * STEP); r.hold = best >= 0 ? best : Math.max(low, r.s0 - 40); });
    return { x, y, v, t, length, cells, strips, cusp, names: [...new Set(all.map(p => p.name).filter(Boolean))] };
  }
}
interface Piece extends Point { cell: number; limit: number; name: string }
const pairs = (v: number[]): Point[] => v.flatMap((x, i) => i % 2 ? [] : [{ x, y: v[i + 1] }]);
const place = (e: RunwayEnd, past: number, side: number): Point => { const s = Math.sin(e.course * RAD), c = Math.cos(e.course * RAD); return { x: e.threshold.x * NM_M + past * s + side * c, y: e.threshold.y * NM_M + past * c - side * s }; };
/** The part of a line between two distances along it, with a point at least every 12 m. */
function between(q: Point[], s0: number, s1: number): Point[] {
  const out: Point[] = [], n = Math.max(1, Math.ceil((s1 - s0) / 12)); for (let i = 0; i <= n; i++) { let s = s0 + (s1 - s0) * i / n, k = 1; while (k < q.length - 1 && s > len(q[k - 1], q[k])) s -= len(q[k - 1], q[k++]); const d = len(q[k - 1], q[k]) || 1, f = Math.min(1, s / d); out.push({ x: q[k - 1].x + (q[k].x - q[k - 1].x) * f, y: q[k - 1].y + (q[k].y - q[k - 1].y) * f }); } return out;
}
const trim = (q: Piece[], upTo: number) => { const out = [q[0]]; let s = 0; for (let i = 1; i < q.length; i++) { const d = len(q[i - 1], q[i]); if (s + d >= upTo) { const f = (upTo - s) / (d || 1); out.push({ ...q[i], x: q[i - 1].x + (q[i].x - q[i - 1].x) * f, y: q[i - 1].y + (q[i].y - q[i - 1].y) * f }); return out; } s += d; out.push(q[i]); } return out; };
/** Sharp corners, where a stand line meets its taxilane, become curves that start up to 32 m before. */
function round(q: Piece[]): Piece[] {
  q = q.filter((p, i) => !i || len(p, q[i - 1]) > 0.05); const out: Piece[] = [];
  for (let i = 0; i < q.length; i++) {
    const bend = i && i < q.length - 1 ? Math.abs(turn(bearing(q[i - 1], q[i]), bearing(q[i], q[i + 1]))) : 0; if (bend < 40) { out.push(q[i]); continue; }
    const back = (k: 1 | -1) => { let j = i, s = 0; while (q[j + k] && s + len(q[j], q[j + k]) <= 32) { s += len(q[j], q[j + k]); j += k; } return j; }, a = back(-1), b = back(1), p = q[a], r = q[b];
    while (out.length && out.length > 0 && q.indexOf(out[out.length - 1]) > a) out.pop();
    for (let k = 1; k <= 8; k++) { const f = k / 9, m = (u: 'x' | 'y') => (1 - f) ** 2 * p[u] + 2 * f * (1 - f) * q[i][u] + f * f * r[u]; out.push({ x: m('x'), y: m('y'), cell: f < 0.5 ? p.cell : r.cell, limit: Math.min(p.limit, r.limit), name: '' }); } i = b - 1;
  }
  return out;
}
function spread(q: Piece[]): Piece[] {
  const total = q.slice(1).reduce((s, p, i) => s + len(p, q[i]), 0), n = Math.max(1, Math.round(total / STEP)), step = total / n, out: Piece[] = []; let k = 1, s = 0;
  for (let i = 0; i <= n; i++) { const want = i * step; while (k < q.length - 1 && s + len(q[k - 1], q[k]) < want) { s += len(q[k - 1], q[k]); k++; } const f = clamp((want - s) / (len(q[k - 1], q[k]) || 1), 0, 1); out.push({ ...q[f < 0.5 ? k - 1 : k], x: q[k - 1].x + (q[k].x - q[k - 1].x) * f, y: q[k - 1].y + (q[k].y - q[k - 1].y) * f }); }
  return out;
}

/** One aircraft on the ground, moving along its path. */
export interface Mover { id: string; path: Path; s: number; v: number; /** Half its length. */ half: number; span: number; /** Braking on the runway after landing. */ brake: number; /** Next piece of taxiway it does not have yet. */ next: number; held: number[]; /** It may not pass this point until told to. */ stop: number; /** Seconds left standing still: being pushed, starting engines. */ wait: number; heading: number; still: number; last: Map<number, Int16Array> }

/** Moves everyone. An aircraft reserves the pieces of taxiway ahead of it, and gets the next one only if afterwards all of them can still reach the end of their routes one by one. That rule is what makes a deadlock impossible. */
export class GroundTraffic {
  movers: Mover[] = []; private owner: (Mover | null)[];
  constructor(readonly net: GroundNet) { this.owner = new Array(net.cellCount).fill(null); }
  add(id: string, path: Path, s: number, v: number, size: { lengthM: number; spanM: number }, brake: number): Mover { const m: Mover = { id, path, s, v, half: size.lengthM / 2, span: size.spanM, brake, next: 0, held: [], stop: Infinity, wait: 0, heading: 0, still: 0, last: new Map() }; this.movers.push(m); m.heading = this.headingOf(m); return m; }
  remove(m: Mover) { for (const c of m.held) if (this.owner[c] === m) this.owner[c] = null; m.held = []; this.movers = this.movers.filter(o => o !== m); }
  /** Another way to go, for an aircraft that has not reserved any taxiway yet. */
  reroute(m: Mover, path: Path) { if (m.held.length) return; m.path = path; m.s = 0; m.next = 0; m.last.clear(); }
  /** Can it use this piece: would its wings stay clear of everyone who has a piece nearby? */
  private free(cell: number, m: Mover) {
    const near = this.net.near[cell], gaps = this.net.gaps[cell]; for (let k = 0; k < near.length; k++) { const o = this.owner[near[k]]; if (o && o !== m && gaps[k] < (m.span + o.span) / 2 + WINGTIPS) return false; } return true;
  }
  /** Is the rest of its path clear of everything the others have reserved? */
  private clearToEnd(m: Mover, gone?: Set<Mover>) {
    for (const o of this.movers) { if (o === m || !o.held.length || gone?.has(o)) continue; const last = this.lastUse(m, o.span); for (const c of o.held) if (last[c] >= m.next) return false; } return true;
  }
  /** For each piece of taxiway: the last step of this path that comes too close to it, for another aircraft of this wingspan. */
  private lastUse(m: Mover, span: number) {
    let last = m.last.get(span); if (last) return last; last = new Int16Array(this.net.cellCount).fill(-1); m.last.set(span, last); const apart = (m.span + span) / 2 + WINGTIPS;
    m.path.cells.forEach((c, i) => { const near = this.net.near[c.id], gaps = this.net.gaps[c.id]; for (let k = 0; k < near.length && gaps[k] < apart; k++) last![near[k]] = i; }); return last;
  }
  /** Could everyone still get to the end of their route, one after another? */
  private safe(first: Mover) {
    if (this.clearToEnd(first)) return true; const gone = new Set<Mover>(); let left = this.movers.filter(m => m.held.length);
    while (left.length) { const go = left.filter(m => this.clearToEnd(m, gone)); if (!go.length) return false; for (const m of go) gone.add(m); left = left.filter(m => !gone.has(m)); } return true;
  }
  /** Reserves taxiway up to this point. With `all`, either the whole stretch or nothing. */
  reserve(m: Mover, upTo: number, all = false): boolean {
    const c = m.path.cells, from = m.next, had = m.held.length;
    while (m.next < c.length && c[m.next].s0 < upTo) {
      const id = c[m.next].id, mine = this.owner[id] === m; if (!mine && !this.free(id, m)) break; if (!mine) this.owner[id] = m; m.held.push(id); m.next++;
      if (!mine && !this.safe(m)) { m.held.pop(); m.next--; this.owner[id] = null; break; }
    }
    const ok = m.next >= c.length || c[m.next].s0 >= upTo;
    if (!ok && all) { for (const id of m.held.splice(had)) if (!m.held.includes(id)) this.owner[id] = null; m.next = from; } return ok;
  }
  /** Could it get through to this point now? Nothing is reserved. */
  roomTo(m: Mover, upTo: number) { const from = m.next, had = m.held.length, ok = this.reserve(m, upTo, true); if (ok) { for (const id of m.held.splice(had)) if (!m.held.includes(id)) this.owner[id] = null; m.next = from; } return ok; }
  step(dt: number) { this.jam = this.movers.some(m => m.still > 120 && m.s + m.half < m.stop - 5 && m.held.length && !this.atGate(m)); for (const m of this.movers) if (!this.jam || !this.atGate(m)) this.move(m, dt); }
  /** Someone has been held up for two minutes: nobody else is pushed back until they are moving again. */
  private jam = false; private atGate(m: Mover) { return m.path.cusp !== null && m.s < m.path.cusp && !m.held.length; }
  private move(m: Mover, dt: number) {
    const p = m.path, turnBack = p.cusp !== null && m.s < p.cusp; m.still = m.v < 0.2 ? m.still + dt : 0; if (m.wait > 0) { m.wait -= dt; return; }
    const brake = m.v > TAXI * 1.4 ? Math.max(BRAKE, m.brake) : BRAKE; this.reserve(m, m.s + m.half + m.v * m.v / 2 / brake + 25);
    const free = m.next < p.cells.length ? p.cells[m.next].s0 - 4 : Infinity, end = Math.min(p.length - m.half, free - m.half, m.stop - m.half, turnBack ? p.cusp! : Infinity), room = end - m.s;
    const i = clamp(m.s / STEP, 0, p.v.length - 1), k = Math.floor(i), top = p.v[k] + (p.v[Math.min(k + 1, p.v.length - 1)] - p.v[k]) * (i - k), want = room <= 0.05 ? 0 : Math.min(Math.max(top, 0.8), Math.sqrt(2 * brake * 0.85 * room) + 0.15, turnBack ? Math.sqrt(2 * 0.3 * Math.max(0, p.cusp! - m.s)) + 0.15 : Infinity);
    m.v = want >= m.v ? Math.min(want, m.v + 0.5 * dt) : room <= 0.05 ? 0 : Math.max(want, m.v - (m.v > TAXI * 1.4 ? m.brake : 1.6) * dt); m.s = Math.min(m.s + m.v * dt, Math.max(m.s, end));
    if (turnBack && m.s >= p.cusp! - 0.3) { m.s = p.cusp! + 0.01; m.v = 0; m.wait = 25; }
    // Give back what the tail has left.
    while (m.held.length && this.passed(m)) { const id = m.held.shift()!; if (!m.held.includes(id)) this.owner[id] = null; }
    m.heading = this.headingOf(m);
  }
  private passed(m: Mover) { const c = m.path.cells[m.next - m.held.length]; return c.s1 + 1 < m.s - m.half; }
  position(m: Mover): Point { return along(m.path, m.s); }
  private headingOf(m: Mover) {
    const p = m.path, back = p.cusp !== null && m.s < p.cusp, lo = back || p.cusp === null ? 0 : p.cusp, hi = back ? p.cusp! : p.length, a = clamp(m.s - m.half * 0.3, lo, hi - 1), b = clamp(m.s + m.half * 0.5, lo + 1, hi), h = b - a < 2 ? m.heading : bearing(along(p, a), along(p, b)); return back ? norm360(h + 180) : h;
  }
}
export function along(p: Path, s: number): Point { const i = clamp(s / STEP, 0, p.x.length - 1), k = Math.min(Math.floor(i), p.x.length - 2), f = i - k; return { x: p.x[k] + (p.x[k + 1] - p.x[k]) * f, y: p.y[k] + (p.y[k + 1] - p.y[k]) * f }; }
/** Seconds to taxi from one point of a path to another at normal speed. */
export const secondsBetween = (p: Path, s0: number, s1: number) => { const at = (s: number) => { const i = clamp(s / STEP, 0, p.t.length - 1), k = Math.min(Math.floor(i), p.t.length - 2); return p.t[k] + (p.t[k + 1] - p.t[k]) * (i - k); }; return Math.max(0, at(s1) - at(s0)); };
