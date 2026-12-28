// Taxiways: the network, routes through it, and aircraft that taxi by themselves without ever blocking each other for good.
// Distances here are metres east and north of the airport reference point; speeds are metres per second.
import { approachFrame, pastStart, type Airport, type RunwayEnd } from './airport';
import { bearing, clamp, norm360, turn, NM_M, RAD, type Point } from './geo';

export interface GroundData {
  /** closed: on the map, but nobody taxies there. */
  credit: string; nodes: number[][]; edges: { a: number; b: number; name: string; runway?: boolean; closed?: boolean; pts: number[] }[];
  /** longest: the longest aircraft that leaves its taxilane free, in metres. */ stands: { id: string; terminal: string; node: number; end: number[]; longest?: number }[]; aprons: number[][]; terminals: number[][]; holds: number[][];
}
/** One direction along a piece of taxiway. The same piece the other way round is id ^ 1. */
interface Way { id: number; from: number; to: number; pts: Point[]; length: number; out: number; in: number; name: string; runway: boolean; stand: boolean; cell: number; cells: number }
/** A runway the path touches: from s0 to s1, and where to stop before it. */
export interface Strip { runway: string; s0: number; s1: number; hold: number }
/** Somewhere a route must pass: a taxiway by name, or one piece of it by number (a way's id without its direction). */
export type Via = string | number;
/** A route put together on the map: every way along it, in order, up to the gate or the runway. */
export interface Drawn { ways: number[] }
export type Route = Via[] | Drawn;
/** A taxiway an aircraft could turn onto next: where it begins, which way it leads, and the ways to get onto it. */
export interface Turning { name: string; ways: number[]; at: Point; heading: number; /** It leads against the usual flow of traffic, for the aircraft it is meant for. */ against?: boolean }
/** The usual direction of traffic at one place on the map. from: the scale, in pixels for each metre, from which there is room for it. */
export interface Arrow { at: Point; heading: number; from: number }
/** Is this the name of a taxiway, rather than a piece without one? */
export const isTaxiway = (name: string) => /^[A-Z]+\d*[A-Z]?$/.test(name);
/** What the buttons for these say: a taxiway that leads off to both sides needs its direction. */
export const turningNames = (next: Turning[]): string[] => next.map(t => next.filter(o => o.name === t.name).length > 1 ? `${t.name} ${['north', 'east', 'south', 'west'][Math.round(t.heading / 90) % 4]}` : t.name);
export const noRoute = (r: Route) => Array.isArray(r) && !r.length;
/** A route as evenly spaced points. At `cusp` an aircraft being pushed back stops and starts to taxi forwards. */
export interface Path { x: Float64Array; y: Float64Array; /** Highest speed at each point, with braking for what comes next. */ v: Float64Array; /** Seconds from the start to each point. */ t: Float64Array; length: number; cells: { id: number; s0: number; s1: number }[]; strips: Strip[]; cusp: number | null; names: string[];
  /** What is needed to change the route later. */ pts: Piece[]; /** Every way along it, in order, even those too short to have a point. */ ways: number[]; arriving: boolean; runway: string; brake: number; index?: Map<number, number[]> }

/** A search from a goal back over the whole airport. left: what each way still costs from its end to there. next: the way that follows on it, or -1. */
interface Tree { left: number[]; next: number[] }
/** So many searches back from a stand are kept, for the exits that are asked about next. */
const MOST_TREES = 6;
/** Arrows on the map: pixels from one to the next on the same taxiway, to one on another, and to the name of a taxiway, at least. FAR, NEAR: metres between those that are seen from far away, and between all of them. */
const ARROW_PX = 46, BESIDE_PX = 17, NAME_PX = 18, ARROW_FAR = 1600, ARROW_NEAR = 100;
const STEP = 4, CELL = 15, /** Metres between wingtips, and the widest distance between two centrelines that can matter: two A380s. */ WINGTIPS = 4, REACH = 85, /** Metres per second: on the exit from a runway, on the main taxiways, on the others, and while being pushed. */ OFF = 26, TAXI = 10.3, APRON = 7.5, PUSH = 1.6, BRAKE = 0.7, PUSH_M = 48, HALF_STRIP = 60, /** Runway that a heavy aircraft wants in front of it, in metres, unless the airport says otherwise. */ HEAVY_M = 3440, /** What a metre costs an arrival on a taxiway that leads onto the other runway, where it was told to cross by another one. */ ELSEWHERE = 50, /** The same against the usual flow of traffic, and along a runway, where nobody taxies if there is any other way. */ AGAINST = 2.5, ON_RUNWAY = 100, /** What each crossing costs in all, in metres, except the one an arrival was told to use, where traffic has a usual flow: without it, going over a runway and back would seem better than a stretch against the flow. */ CROSSING_M = 2000, /** A holding point this much further away than the nearest one is on the wrong side of the runway. */ FAR_SIDE_M = 1000;
const len = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
/** The runways in metres: centreline frame of a point. past: metres from where the runway begins. side: metres to the right. */
const onRunway = (e: RunwayEnd, p: Point) => { const q = { x: p.x / NM_M, y: p.y / NM_M }; return { past: pastStart(e, q), side: approachFrame(e, q).lateral * NM_M }; };

export class GroundNet {
  readonly ways: Way[] = []; readonly nodes: Point[]; readonly stands: Map<string, { id: string; terminal: string; way: number; end: Point; longest?: number }> = new Map();
  /** Taxiways are cut into pieces about 15 m long. For each piece: the others close to it, nearest first, and how far away they are. */
  readonly near: number[][] = []; readonly gaps: number[][] = []; private leaving: number[][]; private cache = new Map<string, number[] | null>(); private holds: Point[];
  /** Taxiways that lead onto the other runway, by the runway an aircraft uses. */ private others: Map<string, RegExp>; private fast: RegExp; private joins = new Map<string, { way: number; past: number }[]>();

  constructor(readonly data: GroundData, readonly airport: Airport) {
    this.nodes = data.nodes.map(([x, y]) => ({ x, y })); this.holds = data.holds.map(([x, y]) => ({ x, y })); this.leaving = this.nodes.map(() => []); const { taxi } = airport.data; this.fast = new RegExp(taxi.fast); this.others = new Map(Object.entries(taxi.across).map(([r, names]) => [r, new RegExp(names)]));
    const lines: Point[][] = [];
    const add = (from: number, to: number, pts: Point[], name: string, runway: boolean, stand: boolean) => {
      const length = pts.slice(1).reduce((s, p, i) => s + len(p, pts[i]), 0), cells = stand ? 2 : Math.max(1, Math.round(length / CELL)), cell = lines.length, back = [...pts].reverse(), id = this.ways.length;
      const end = (q: Point[]) => { let k = 1; while (k < q.length - 1 && len(q[0], q[k]) < 4) k++; return bearing(q[0], q[k]); };
      this.ways.push({ id, from, to, pts, length, out: end(pts), in: turn(180, end(back)), name, runway, stand, cell, cells }, { id: id + 1, from: to, to: from, pts: back, length, out: end(back), in: turn(180, end(pts)), name, runway, stand, cell, cells });
      for (let k = 0; k < cells; k++) lines.push(between(pts, length * k / cells, length * (k + 1) / cells)); // stand lines: the half by the taxilane, then the half by the terminal
      this.leaving[from].push(id); this.leaving[to].push(id + 1); return id;
    };
    for (const e of data.edges) if (!e.closed) add(e.a, e.b, [this.nodes[e.a], ...pairs(e.pts), this.nodes[e.b]], e.name, !!e.runway, false);
    for (const s of data.stands) { const end = { x: s.end[0], y: s.end[1] }, n = this.nodes.push(end) - 1; this.leaving.push([]); this.stands.set(s.id, { id: s.id, terminal: s.terminal, end, longest: s.longest, way: add(s.node, n, [this.nodes[s.node], end], '', false, true) }); }
    // Which pieces are too close together. The terminal half of a stand line is out of everyone's way, and so is the runway: the controller looks after that.
    const quiet = new Set(this.ways.filter(w => w.stand).map(w => w.cell + 1)), runway = new Set(this.ways.filter(w => w.runway).flatMap(w => Array.from({ length: w.cells }, (_, k) => w.cell + k)));
    const boxes = new Map<string, number[]>(), box = (p: Point, dx = 0, dy = 0) => `${Math.floor(p.x / REACH) + dx} ${Math.floor(p.y / REACH) + dy}`;
    lines.forEach((q, i) => { if (!quiet.has(i) && !runway.has(i)) for (const k of new Set(q.map(p => box(p)))) boxes.get(k)?.push(i) ?? boxes.set(k, [i]); });
    lines.forEach((q, i) => { const found = new Map<number, number>([[i, 0]]); if (!quiet.has(i) && !runway.has(i)) for (const p of q) for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) for (const j of boxes.get(box(p, dx, dy)) ?? []) if (j !== i) for (const o of lines[j]) { const d = len(p, o); if (d < Math.min(REACH, found.get(j) ?? Infinity)) found.set(j, d); }
      const list = [...found].sort((a, b) => a[1] - b[1] || a[0] - b[0]); this.near[i] = list.map(v => v[0]); this.gaps[i] = list.map(v => v[1]); });
  }
  get cellCount() { return this.near.length; }
  /** The name of the taxiway a piece belongs to. */
  placeOf(cell: number) { const w = this.ways.find(w => cell >= w.cell && cell < w.cell + w.cells); return w?.name || 'the apron'; }
  get names() { return new Set(this.ways.map(w => w.name).filter(Boolean)); }

  /** The shortest way from any of these starts to a goal, turning only where an airliner can, and passing each `via` in order. left: what each way still costs at least from its end to a goal, so that the search goes straight there. */
  private search(starts: { way: number; cost: number }[], goal: (w: Way) => boolean, avoid: (w: Way) => number, via: Via[] = [], most = Infinity, left?: number[]): number[] | null {
    // A state is a way and how many of the vias are behind it.
    const K = via.length + 1, reach = (w: Way, k: number) => { while (k < via.length && (typeof via[k] === 'string' ? w.name === via[k] : w.id >> 1 === via[k])) k++; return k; };
    const open = starts.map(s => ({ key: s.way * K + reach(this.ways[s.way], 0), cost: s.cost, all: s.cost + (left ? left[s.way] : 0) })), cost = new Map(open.map(s => [s.key, s.cost])), from = new Map<number, number>(), done = new Set<number>();
    while (open.length) {
      let i0 = 0; for (let i = 1; i < open.length; i++) if (open[i].all < open[i0].all) i0 = i; const at = open[i0]; open[i0] = open[open.length - 1]; open.pop(); if (done.has(at.key)) continue; done.add(at.key); const k = at.key % K, w = this.ways[(at.key - k) / K];
      if (k === via.length && goal(w)) { const out = [at.key]; while (from.has(out[0])) out.unshift(from.get(out[0])!); return out.map(v => Math.floor(v / K)); }
      for (const id of this.leaving[w.to]) { const n = this.ways[id], bend = Math.abs(turn(w.in, n.out)), key = id * K + reach(n, k); if (id === (w.id ^ 1) || done.has(key) || (n.stand ? !goal(n) : bend > 50) || w.stand) continue;
        const c = at.cost + n.length * (n.runway ? ON_RUNWAY : 1) * avoid(n) + (bend > 25 ? 60 : 0); const all = c + (left ? left[id] : 0); if (all < Infinity && c <= most && c < (cost.get(key) ?? Infinity)) { cost.set(key, c); from.set(key, at.key); open.push({ key, cost: c, all }); } }
    }
    return null;
  }
  private cached(key: string, find: () => number[] | null) { if (!this.cache.has(key)) this.cache.set(key, find()); return this.cache.get(key)!; }
  private onto = new Map<number, number | null>();
  /** The runway whose middle this joint is on, by its place in the airport's list, or null. */
  private runwayAt(node: number) {
    let on = this.onto.get(node); if (on === undefined) { const i = this.airport.data.runways.findIndex(r => { const e = this.airport.ends[r.ends[0].id], f = onRunway(e, this.nodes[node]); return Math.abs(f.side) < 8 && f.past > -20 && f.past < e.lengthNm * NM_M + 20; }); this.onto.set(node, on = i < 0 ? null : i); } return on;
  }
  /** Would a departure use a runway to get somewhere else? Once on one, only its entry may come next. */
  private strays(w: Way, entries: number[]) { return this.runwayAt(w.from) !== null && !entries.includes(w.id); }
  /** How well a heading on this taxiway fits the usual flow of traffic, for someone who uses this runway: 1 along it, -1 against it, and 0 where there is none. */
  private flow(runway: string, name: string, heading: number) { const flow = this.airport.data.taxi.flow?.[runway]?.[name]; return !flow ? 0 : Math.abs(flow) > 1 ? Math.cos((heading - flow) * RAD) : flow * Math.cos((heading - this.airport.ends[runway].course) * RAD); }
  /** Does this way go against the usual flow of traffic, for someone who uses this runway? */
  private against(runway: string, w: Way) { return this.flow(runway, w.name, w.out) < 0; }
  /** The same for a player who chooses it: only where it is plain to see, and not on a bend that leads across. */
  wrongWay(runway: string, way: number) { const w = this.ways[way]; return this.flow(runway, w.name, w.in) < -0.5; }
  /** Where arrows show the usual flow of traffic: on the taxiways that everyone who uses these runways goes along the same way. names: what is written on the map, and has to stay readable. */
  arrows(runways: string[], names: Point[]): Arrow[] {
    const places = new Map<string, { at: Point; heading: number }[]>(), out: Arrow[] = [];
    for (const w of this.ways) {
      if (w.runway || w.stand || !runways.length || !runways.every(r => this.flow(r, w.name, w.out) || this.flow(r, w.name, w.in))) continue; let next = 15;
      for (let i = 1; i < w.pts.length; i++) {
        const p = w.pts[i - 1], q = w.pts[i], long = len(p, q), heading = bearing(p, q), way = heading * RAD, fits = runways.every(r => this.flow(r, w.name, heading) > 0.7);
        for (; next < long; next += 30) if (fits) { const at = { x: p.x + Math.sin(way) * next, y: p.y + Math.cos(way) * next }, list = places.get(w.name), one = { at, heading }; if (list) list.push(one); else places.set(w.name, [one]); } next -= long;
      }
    }
    for (const list of places.values()) { const way = list[0].heading * RAD, along = (p: Point) => p.x * Math.sin(way) + p.y * Math.cos(way); list.sort((a, b) => along(a.at) - along(b.at)); }
    // First a few far apart, and then more and more between them: a map leaves out those it has no room for, and the others stay where they are.
    const taken = new Map<string, Point[]>(); for (const name of places.keys()) taken.set(name, []);
    for (let every = ARROW_FAR; every >= ARROW_NEAR; every /= 2) for (const [name, list] of places) {
      const mine = taken.get(name)!, clear = (p: Point, q: Point, px: number) => len(p, q) >= every * px / ARROW_PX;
      for (const { at, heading } of list) if (mine.every(p => clear(p, at, ARROW_PX)) && out.every(o => clear(o.at, at, BESIDE_PX)) && names.every(p => clear(p, at, NAME_PX))) { mine.push(at); out.push({ at, heading, from: ARROW_PX / every }); }
    }
    return out;
  }
  /** How far these ways go against the usual flow for this runway, in metres. */
  contraflow(runway: string, ways: number[]) { return ways.reduce((s, id) => s + (this.against(runway, this.ways[id]) ? this.ways[id].length : 0), 0); }
  /** The least seconds an arrival needs from an exit to its stand: in a straight line, or along these ways without slowing down for anything. The real path always takes at least 15 seconds longer. */
  atLeast(exit: number, stand: string, ways?: number[]) {
    const e = this.ways[exit]; if (ways) return ways.reduce((s, id, i) => s + this.ways[id].length / this.limitOf(this.ways[id], !i), 0);
    return e.length / OFF + Math.max(0, len(this.nodes[e.from], this.stands.get(stand)!.end) - e.length) / TAXI;
  }
  /** The highest speed on a way. off: it is the one by which an arrival leaves the runway. */
  private limitOf(w: Way, off: boolean) { return w.stand ? 4 : w.runway ? TAXI : off ? OFF : this.fast.test(w.name) ? TAXI : APRON; }
  /** What a metre costs on each taxiway for someone who uses this runway: as liked, and more against the flow. */
  private costs(runway: string, likes: Record<string, number>) { return (w: Way) => (likes[w.name] ?? 1) * (this.against(runway, w) ? AGAINST : 1); }
  /** The same for a departure, which goes over no runway on its way to one of these entries. */
  private costsOut(runway: string, goals: number[], likes = this.airport.data.taxi.leaving) { const cost = this.costs(runway, likes); return (w: Way) => this.strays(w, goals) ? Infinity : cost(w); }
  /** The same for an arrival, which never goes back onto the runway it has left. Of the taxiways that lead onto the other one it keeps to the one it was given, `crossing`; with an empty name it crosses nowhere. */
  private costsIn(runway: string, likes = this.airport.data.taxi.arriving, crossing?: string, elsewhere = ELSEWHERE) {
    const cost = this.costs(runway, likes), other = this.others.get(runway), own = this.airport.strip[runway], fee = this.airport.data.taxi.flow ? CROSSING_M : 0; return (w: Way) => { const on = this.runwayAt(w.to); return on === own && !w.runway || on !== null && crossing === '' ? Infinity : (other?.test(w.name) && w.name !== crossing ? elsewhere : cost(w)) + (on !== null && !w.runway && w.name !== crossing ? fee / w.length : 0); };
  }
  private once(key: string, find: () => { way: number; past: number }[]) { if (!this.joins.has(key)) this.joins.set(key, find()); return this.joins.get(key)!; }
  /** Taxiways that leave a runway in the landing direction, first one first. */
  exits(runway: string) {
    return this.once(`off ${runway}`, () => { const e = this.airport.ends[runway]; return this.ways.filter(w => !w.runway && !w.stand && Math.abs(onRunway(e, this.nodes[w.from]).side) < 8 && Math.abs(turn(e.course, w.out)) < 35).map(w => ({ way: w.id, past: onRunway(e, this.nodes[w.from]).past })).filter(x => x.past > 600).sort((a, b) => a.past - b.past); });
  }
  /** Taxiways on which an aircraft gets onto a runway to take off, turning it into the take-off direction. Heavy ones only take those with enough runway left. */
  entries(runway: string, heavy = false) {
    const e = this.airport.ends[runway], names = this.airport.data.taxi.entries?.[runway], all = this.once(`on ${runway}`, () => this.ways.filter(w => !w.runway && !w.stand && Math.abs(onRunway(e, this.nodes[w.to]).side) < 8 && Math.abs(turn(e.course, w.in)) < 35).map(w => ({ way: w.id, past: onRunway(e, this.nodes[w.to]).past })).filter(x => names ? names.includes(this.entryName(x.way)) : x.past > 120 && x.past < 400).sort((a, b) => a.past - b.past)); return heavy ? all.filter(x => e.lengthNm * NM_M - x.past >= (this.airport.data.taxi.heavyM ?? HEAVY_M)) : all;
  }
  /** Gates an aircraft can be pushed back from and still reach one of these runways. */
  gates(runways: string[]) { return [...this.stands.values()].filter(s => runways.some(r => this.entries(r).some(e => this.canReach(r, s.id, e.way)))); }
  private sources = new Map<string, Set<number>>();
  /** Is there a way from this stand to this entry of a runway, over no other one? Found once for each entry, by going back from it. */
  private canReach(runway: string, stand: string, entry: number) {
    const key = `${runway} ${entry}`; let from = this.sources.get(key);
    if (!from) { from = new Set([entry]); for (const id of from) { const n = this.ways[id]; for (const back of this.leaving[n.from]) { const w = this.ways[back ^ 1]; if (back !== id && !w.stand && !this.strays(n, [entry]) && Math.abs(turn(w.in, n.out)) <= 50) from.add(w.id); } } this.sources.set(key, from); }
    return this.lanes(stand).some(o => from.has(o.way));
  }
  /** The ways from an exit to the stand, crossing the next runway by this taxiway. An empty name: not at all, but round its end. Left out: wherever it is shortest. Null if there is no such way. */
  wayIn(runway: string, exit: number, stand: string, crossing?: string): number[] | null {
    return this.cached(`in ${exit} ${stand} ${crossing}`, () => {
      const key = `${runway} ${stand} ${crossing}`; let tree = this.inTrees.get(key); if (!tree) { tree = this.back([this.stands.get(stand)!.way], this.costsIn(runway, undefined, crossing)); if (this.inTrees.size >= MOST_TREES) this.inTrees.clear(); this.inTrees.set(key, tree); } return this.follow(tree, exit);
    });
  }
  /** To the stands that arrivals were sent to last. */ private inTrees = new Map<string, Tree>();
  /** For each way onto a runway, from everywhere. */ private outTrees = new Map<string, Tree>();
  /** The ways from the taxilane behind a stand to the runway, by this entry. */
  private wayOut(runway: string, stand: string, entry: number): number[] | null {
    const key = `${runway} ${entry}`; let tree = this.outTrees.get(key); if (!tree) this.outTrees.set(key, tree = this.back([entry], this.costsOut(runway, [entry]))); let from = -1, least = Infinity;
    for (const { way, cost } of this.lanes(stand)) if (cost + tree.left[way] < least) { least = cost + tree.left[way]; from = way; } return from < 0 ? null : this.follow(tree, from);
  }
  /** From touchdown: along the runway, off at this exit and on to the stand by those ways. Null if there are none. */
  arrive(runway: string, touchdown: Point, exit: number, stand: string, speed: number, brake: number, half: number, crossing?: string): Path | null {
    const e = this.airport.ends[runway], list = this.wayIn(runway, exit, stand, crossing); if (!list) return null;
    const start = this.nodes[this.ways[exit].from], line: Piece[] = [], at = onRunway(e, touchdown), far = onRunway(e, start);
    for (let d = at.past; d < far.past; d += 20) line.push({ ...place(e, d, at.side + (far.side - at.side) * Math.min(1, (d - at.past) / 300)), cell: -1, limit: speed, name: '', way: -1 });
    return this.build([...line, ...this.pieces(list, true)], null, runway, brake, half, true, list);
  }
  /** From the stand: pushed back onto the taxilane, then forwards to the runway, by one of these entries. Null if there is no way. */
  depart(runway: string, stand: string, entry: number | number[], half: number, via: Route = [], sketch = false): Path | null {
    const s = this.stands.get(stand)!, w = this.ways[s.way], goals = [entry].flat(), find = () => { if (!goals.some(g => this.canReach(runway, stand, g))) return null; const starts = this.lanes(stand); if (!Array.isArray(via)) return starts.some(o => o.way === via.ways[0]) && this.joined(via.ways) && goals.includes(via.ways[via.ways.length - 1]) ? via.ways : null; return this.search(starts, v => goals.includes(v.id), this.costsOut(runway, goals), via); }, list = !noRoute(via) ? find() : this.cached(`out ${stand} ${goals}`, () => goals.length > 1 ? find() : this.canReach(runway, stand, goals[0]) ? this.wayOut(runway, stand, goals[0]) : null); if (!list) return null;
    const tail = this.tail(list[0])!, push = [...this.pieces([s.way ^ 1], false), ...this.pieces(tail.ways, false)].map(p => ({ ...p, limit: PUSH })), back = trim(push, w.length + PUSH_M - tail.short);
    const out = trim([...back].reverse(), PUSH_M - tail.short).map(p => ({ ...p, limit: APRON, way: p.way ^ 1 }));
    return this.build([...back, ...out.slice(1), ...this.pieces(list, false), ...this.lineUp(runway, list[list.length - 1], half)], back.length - 1, runway, 0, half, false, [...tail.ways.map(w => w ^ 1).reverse(), ...list], sketch);
  }
  /** The ways from a stand to a runway, one for each holding point on the near side of it. */
  waysOut(runway: string, stand: string, half: number, heavy: boolean, sketch = false): Path[] { const all = this.entries(runway, heavy).flatMap(e => this.depart(runway, stand, e.way, half, [], sketch) ?? []), least = Math.min(...all.map(p => p.length)); return all.filter(p => p.length < least + FAR_SIDE_M); }
  private lineUp(runway: string, entry: number, half: number): Piece[] { const e = this.airport.ends[runway], last = onRunway(e, this.nodes[this.ways[entry].to]), line: Piece[] = []; for (let d = last.past + 10; d <= last.past + 70 + half; d += 20) line.push({ ...place(e, d, last.side), cell: -1, limit: APRON, name: '', way: -1 }); return line; }
  /** The ways out of a stand: along the taxilane to either side, where there is room to push back. */
  private lanes(stand: string) { const w = this.ways[this.stands.get(stand)!.way]; return this.leaving[w.from].filter(id => id !== w.id && !this.ways[id].stand).flatMap(id => { const tail = this.tail(id); return tail ? [{ way: id, cost: tail.short * 8 }] : []; }); }
  private joined(list: number[]) { return list.every((id, i) => { if (!i) return true; const a = this.ways[list[i - 1]], b = this.ways[id]; return a.to === b.from && b.id !== (a.id ^ 1) && (b.stand || Math.abs(turn(a.in, b.out)) <= 50); }); }
  /** Where an aircraft under way can first turn off its path: the way it is then on, and the points to keep. */
  private turnOff(p: Path, s: number, reach: number, half: number) {
    const i0 = Math.max(0, p.cusp === null ? 0 : p.cusp / STEP, Math.floor((s - half - 8) / STEP)); let j = Math.max(i0, Math.ceil(reach / STEP)); while (j < p.pts.length && p.pts[j].way < 0) j++; if (j >= p.pts.length) return null;
    const at = p.pts[j].way; while (p.pts[j + 1]?.way === at) j++; return len(p.pts[j], this.nodes[this.ways[at].to]) > 8 ? null : { i0, j, at }; // null: already turning onto its stand
  }
  /** Another route for an aircraft that is under way at s: it keeps what lies before `reach`, then goes on to a goal, past each via or along the ways chosen. Null if there is no such way. */
  change(p: Path, s: number, reach: number, half: number, goals: number[], via: Route, sketch = false): { path: Path; s: number } | null {
    const t = this.turnOff(p, s, reach, half), { taxi } = this.airport.data, cost = p.arriving ? this.costsIn(p.runway, { ...taxi.rerouted, ...taxi.arriving }, undefined, 1) : this.costsOut(p.runway, goals, { ...taxi.rerouted, ...taxi.leaving }); if (!t) return null; const drawn = Array.isArray(via) ? null : this.from(via.ways, t.at);
    const list = Array.isArray(via) ? this.search([{ way: t.at, cost: 0 }], w => goals.includes(w.id), cost, via) : drawn && this.joined(drawn) && goals.includes(drawn[drawn.length - 1]) ? drawn : null; if (!list) return null;
    const path = this.build([...p.pts.slice(t.i0, t.j + 1), ...this.pieces(list.slice(1), false), ...(p.arriving ? [] : this.lineUp(p.runway, list[list.length - 1], half))], null, p.runway, p.brake, half, p.arriving, list, sketch); return { path, s: s - t.i0 * STEP };
  }

  // Putting a route together by hand.
  /** A chosen route as seen from the way an aircraft is on now: what it has passed drops out. Null if it does not lead on from there. */
  from(ways: number[], at: number) { const i = ways.indexOf(at); return i >= 0 ? ways.slice(i) : ways.length && this.joined([at, ways[0]]) ? [at, ...ways] : null; }
  /** The way an aircraft under way is on where it can first turn off, and how far along its path that is. */
  startOf(p: Path, s: number, reach: number, half: number) { const t = this.turnOff(p, s, reach, half); return t && { way: t.at, s: t.j * STEP }; }
  /** The taxiways that can come next, nearest first: everything that joins the one it is on, or the stand it is parked at, with no other named taxiway in between. A goal counts as well, under its own name. `been`: pieces already on the route, which cannot be used again. */
  turnings(on: number | null, stand: string, goals: Map<number, string>, been: Set<number>): Turning[] {
    const here = on === null ? null : this.ways[on].name, out: Turning[] = [], ends: { id: number; c: number }[] = [], cost = new Map<number, number>(), from = new Map<number, number>(), open: { way: number; cost: number }[] = [], done = new Set<number>();
    const back = (id: number) => { const list = [id]; while (from.has(list[0])) list.unshift(from.get(list[0])!); return on === null ? list : list.slice(1); };
    const meet = (id: number, c: number, before: number | null) => {
      const w = this.ways[id], goal = goals.get(id); if (c >= (cost.get(id) ?? Infinity) || done.has(id)) return; cost.set(id, c); if (before !== null) from.set(id, before);
      if (goal === undefined && !(isTaxiway(w.name) && w.name !== here)) { open.push({ way: id, cost: c }); return; }
      ends.push({ id, c });
    };
    if (on !== null) { open.push({ way: on, cost: 0 }); cost.set(on, 0); } else for (const v of this.lanes(stand)) meet(v.way, 0, null);
    while (open.length) { let k = 0; for (let i = 1; i < open.length; i++) if (open[i].cost < open[k].cost) k = i; const { way } = open.splice(k, 1)[0], w = this.ways[way]; if (done.has(way)) continue; done.add(way);
      for (const id of this.leaving[w.to]) { const n = this.ways[id]; if (id === (way ^ 1) || been.has(id >> 1) || (n.stand ? !goals.has(id) : Math.abs(turn(w.in, n.out)) > 50)) continue; meet(id, cost.get(way)! + (way === on ? 0 : w.length), way); } }
    for (const { id, c } of ends.sort((a, b) => a.c - b.c)) if (c === cost.get(id)) { const w = this.ways[id]; out.push({ name: goals.get(id) ?? w.name, ways: back(id), at: this.nodes[w.from], heading: norm360(w.in) }); } return out;
  }
  /** The shortest way on from here to a goal, over as few runways as possible and over nothing it has used before. */
  length(ways: number[]) { return ways.reduce((t, w) => t + this.ways[w].length, 0); }
  onward(way: number, goals: number[], been: Set<number>, /** A departure goes over no runway. */ leaving = false) { const left = this.leftTo(goals, leaving); return left[way] < Infinity ? this.search([{ way, cost: 0 }], w => goals.includes(w.id), w => been.has(w.id >> 1) ? Infinity : this.touches(w) ? 4 : 1, [], Infinity, left) : null; }
  private lastGoals = ''; private lastTree: Tree | null = null;
  /** What each way costs `onward`, from its end to the nearest of these goals, if nothing has been used yet. Kept for the goals asked for last: one aircraft's route is put together in many steps. */
  private leftTo(goals: number[], leaving: boolean): number[] {
    const key = `${leaving} ${goals}`; if (key !== this.lastGoals || !this.lastTree) { this.lastTree = this.back(goals, w => leaving && this.strays(w, goals) ? Infinity : this.touches(w) ? 4 : 1); this.lastGoals = key; } return this.lastTree.left;
  }
  /** One search from these goals back over the whole airport, at these prices. It answers for every way at once what `search` finds out for one start. Some pieces of taxiway are in the data twice: of two that are as good, the one with a name is taken, or else the first. */
  private back(goals: number[], price: (w: Way) => number): Tree {
    const left: number[] = this.ways.map(() => Infinity), next: number[] = this.ways.map(() => -1), open: { way: number; cost: number }[] = [], done = new Set<number>(); for (const way of goals) { left[way] = 0; raise(open, { way, cost: 0 }); }
    while (open.length) {
      const { way, cost } = lowest(open); if (done.has(way)) continue; done.add(way); const n = this.ways[way], own = n.length * (n.runway ? ON_RUNWAY : 1) * price(n); if (own === Infinity) continue;
      for (const out of this.leaving[n.from]) { const id = out ^ 1, w = this.ways[id], bend = Math.abs(turn(w.in, n.out)); if (id === (way ^ 1) || w.stand || done.has(id) || !n.stand && bend > 50) continue; const c = cost + own + (bend > 25 ? 60 : 0); if (c < left[id]) { left[id] = c; next[id] = way; raise(open, { way: id, cost: c }); } else if (c === left[id] && next[id] >= 0 && this.rather(way, next[id])) next[id] = way; }
    }
    return { left, next };
  }
  private rather(a: number, b: number) { const p = this.ways[a].name, q = this.ways[b].name; return !p === !q ? a < b : !!p; }
  /** The ways from this one to the goal of such a search. */
  private follow(tree: Tree, way: number): number[] | null { if (tree.left[way] === Infinity) return null; const list = [way]; for (let w = tree.next[way]; w >= 0; w = tree.next[w]) list.push(w); return list; }
  private lines: { x: number; y: number; x0: number; y0: number; s: number; c: number; length: number }[] = [];
  /** Is this place within so many metres of a runway's centreline, by its place in the airport's list, or beyond its ends by less than that? */
  private onLine(k: number, p: Point, wide: number, beyond: number) {
    if (!this.lines.length) this.lines = this.airport.data.runways.map(r => { const e = this.airport.ends[r.ends[0].id]; return { x: e.threshold.x, y: e.threshold.y, x0: e.start.x, y0: e.start.y, s: Math.sin(e.course * RAD), c: Math.cos(e.course * RAD), length: e.lengthNm * NM_M }; });
    const l = this.lines[k], x = p.x / NM_M, y = p.y / NM_M; if (Math.abs(((x - l.x) * l.c - (y - l.y) * l.s) * NM_M) >= wide) return false; const past = ((x - l.x0) * l.s + (y - l.y0) * l.c) * NM_M; return past > -beyond && past < l.length + beyond;
  }
  private touching = new Map<number, boolean>();
  /** Does this way go onto a runway? */
  private touches(w: Way) { const e = w.id >> 1; let on = this.touching.get(e); if (on === undefined) { on = w.runway || between(w.pts, 0, w.length).some(p => this.airport.data.runways.some((_, k) => this.onLine(k, p, 45, 60))); this.touching.set(e, on); } return on; }
  /** The whole route, once a chosen one gets to one of these goals: a stand, or a way onto a runway from the holding point it has reached. Null while it stops short. */
  finish(ways: number[], goals: number[]): number[] | null {
    const last = this.ways[ways[ways.length - 1]]; if (!last) return null; if (goals.includes(last.id)) return ways;
    for (const g of goals) { const w = this.ways[g]; if (w.stand && last.to === w.from) return [...ways, g]; if (w.stand || last.name !== this.entryName(g)) continue; const list = this.search([{ way: last.id, cost: 0 }], v => v.id === g, () => 1, [], 320 + w.length); if (list) return [...ways, ...list.slice(1)]; } return null;
  }
  /** Does this arrival go over the next runway by this taxiway? */
  crossesBy(p: Path, name: string) { const r = p.strips[1]; return !!r && p.pts.slice(Math.floor(r.hold / STEP), Math.ceil(r.s1 / STEP) + 1).some(q => q.name === name); }
  /** The taxiway on which this path waits for that runway. */
  holdName(p: Path, r: Strip) { return p.pts.slice(0, Math.round(r.hold / STEP) + 1).filter(q => isTaxiway(q.name)).at(-1)?.name ?? ''; }
  /** The taxiway by which this path crosses the other runway, if it does. */
  crossing(p: Path) { const other = this.others.get(p.runway); return other && p.names.filter(n => other.test(n)).at(-1); }
  /** The name of the holding point before this way onto a runway. */
  entryName(entry: number) { const w = this.ways[entry]; return w.name || this.ways.find(v => v.to === w.from && v.name && Math.abs(turn(v.in, w.out)) < 50)?.name || ''; }
  /** The line along these ways. */
  trace(ways: number[]): Point[] { return ways.flatMap((id, i) => i ? this.ways[id].pts.slice(1) : this.ways[id].pts); }
  /** The lane behind a stand, opposite to the way the aircraft will leave, for its tail to be pushed onto. */
  private tail(forward: number) {
    const ways: number[] = []; let w = this.ways[forward ^ 1], at = this.ways[forward].from, got = 0, heading = turn(180, this.ways[forward].out);
    for (; ;) { const next: Way | undefined = this.leaving[at].map(i => this.ways[i]).filter(n => !n.stand && !n.runway && n.id !== forward && !ways.includes(n.id ^ 1) && Math.abs(turn(heading, n.out)) < 35).sort((a, b) => Math.abs(turn(heading, a.out)) - Math.abs(turn(heading, b.out)))[0]; if (!next) break; w = next; ways.push(w.id); got += w.length; at = w.to; heading = w.in; if (got >= PUSH_M) break; }
    return got < 34 ? null : { ways, short: Math.max(0, PUSH_M - got) };
  }
  private cut = new Map<number, Piece[]>();
  /** The points along these ways. Those of a way are made once: nobody changes them. */
  private pieces(list: number[], arriving: boolean): Piece[] { return list.flatMap((id, i) => { if (arriving && !i) return this.piecesOf(id, true); let q = this.cut.get(id); if (!q) this.cut.set(id, q = this.piecesOf(id, false)); return q; }); }
  private piecesOf(id: number, off: boolean): Piece[] {
    const w = this.ways[id], flip = id & 1, limit = this.limitOf(w, off), out: Piece[] = []; let s = 0;
    w.pts.forEach((p, k) => { if (k) { const q = w.pts[k - 1], d = len(p, q), n = Math.max(1, Math.ceil(d / 10)); for (let j = k === 1 ? 0 : 1; j <= n; j++) { const at = (s + d * j / n) / w.length, c = Math.min(w.cells - 1, Math.floor((flip ? 1 - at : at) * w.cells - (flip ? 1e-9 : 0))); out.push({ x: q.x + (p.x - q.x) * j / n, y: q.y + (p.y - q.y) * j / n, cell: w.runway ? -1 : w.cell + Math.max(0, c), limit, name: w.name, way: id }); } s += d; } }); return out;
  }
  private nearby = new Map<number, number[]>();
  /** The runways a way comes near, by their place in the airport's list, with more than enough room for the rounded corners. */
  private runwaysBy(way: number): number[] {
    const e = way >> 1; let list = this.nearby.get(e); if (!list) { const w = this.ways[way], pts = between(w.pts, 0, w.length); list = this.airport.data.runways.map((_, k) => k).filter(k => pts.some(p => this.onLine(k, p, HALF_STRIP + 80, 160))); this.nearby.set(e, list); } return list;
  }
  /** The runways that a line of n points touches, in order, and where it has to wait for each. */
  private stripsOf(n: number, at: (i: number) => Piece, wayAt: (i: number) => number, runway: string): Strip[] {
    // A runway it only crosses goes by the end that is in use when its own is.
    const strips: Strip[] = [], inUse = (id: string) => id === runway || Math.abs(turn(this.airport.ends[id].course, this.airport.ends[runway].course)) < 90, { runways } = this.airport.data, open: (Strip | null)[] = runways.map(() => null), every = runways.map((_, k) => k);
    let way = -2, by = every;
    for (let i = 0; i < n; i++) {
      const w = wayAt(i); if (w !== way) { way = w; const next = way < 0 ? every : this.runwaysBy(way); for (const k of by) if (!next.includes(k)) open[k] = null; by = next; } if (!by.length) continue;
      const p = at(i); for (const k of by) { if (this.onLine(k, p, HALF_STRIP, 80)) { let o = open[k]; if (!o) { o = open[k] = { runway: runways[k].ends.find(o => inUse(o.id))!.id, s0: i * STEP, s1: i * STEP, hold: 0 }; strips.push(o); } o.s1 = i * STEP; } else open[k] = null; }
    }
    strips.sort((a, b) => a.s0 - b.s0); strips.forEach((r, k) => { const low = Math.max(k ? strips[k - 1].s1 : 0, r.s0 - 200), from = at(r.s0 / STEP), near = this.holds.filter(h => len(h, from) < 220); let best = -1; for (let i = Math.ceil(low / STEP); i * STEP < r.s0; i++) { const p = at(i); if (near.some(h => len(h, p) < 9)) best = i * STEP; } r.hold = best >= 0 ? best : Math.max(low, r.s0 - 40); });
    return strips;
  }
  /** Smooths the corners, then works out speeds, times, the pieces of taxiway used and the runways touched. A sketch has only its length and the runways: enough to see whether a route is allowed. */
  private build(raw: Piece[], cuspAt: number | null, runway: string, brake: number, half: number, arriving: boolean, ways: number[], sketch = false): Path {
    const legs = (cuspAt === null ? [raw] : [raw.slice(0, cuspAt + 1), raw.slice(cuspAt)]).map(l => evenly(round(l))), first = legs[0].n, n = legs.reduce((s, l) => s + l.n, 1), cusp = cuspAt === null ? null : first * STEP;
    if (sketch) return { x: new Float64Array(0), y: new Float64Array(0), v: new Float64Array(0), t: new Float64Array(0), length: (n - 1) * STEP, cells: [], strips: this.stripsOf(n, i => i > first ? legs[1].at(i - first) : legs[0].at(i), i => i > first ? legs[1].way(i - first) : legs[0].way(i), runway), cusp, names: [], pts: [], ways, arriving, runway, brake };
    const all = legs.flatMap((l, k) => Array.from({ length: l.n + (k ? 0 : 1) }, (_, i) => l.at(i + (k ? 1 : 0))));
    const x = Float64Array.from(all, p => p.x), y = Float64Array.from(all, p => p.y), v = new Float64Array(n), t = new Float64Array(n), length = (n - 1) * STEP, dir = (i: number, j: number) => bearing({ x: x[i], y: y[i] }, { x: x[j], y: y[j] }), K = 3;
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - K), b = Math.min(n - 1, i + K), atCusp = cusp !== null && Math.abs(i * STEP - cusp) <= K * STEP, bend = a === i || b === i || atCusp ? 0 : Math.abs(turn(dir(a, i), dir(i, b))) * RAD; v[i] = Math.min(all[i].limit, bend < 0.005 ? Infinity : Math.max(3, Math.sqrt(1.4 * K * STEP / bend))); }
    if (cusp !== null) v[cusp / STEP] = 0; v[n - 1] = 0;
    for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * (all[i].cell < 0 && brake ? brake : BRAKE) * STEP));
    for (let i = 1; i < n; i++) t[i] = t[i - 1] + STEP / Math.max(0.8, (v[i] + v[i - 1]) / 2);
    const cells: Path['cells'] = []; all.forEach((p, i) => { const last = cells[cells.length - 1], s = i * STEP; if (p.cell < 0) return; if (last && last.id === p.cell && s - last.s1 <= STEP * 1.5) last.s1 = s; else cells.push({ id: p.cell, s0: s, s1: s }); });
    const strips = this.stripsOf(n, i => all[i], i => all[i].way, runway);
    return { x, y, v, t, length, cells, strips, cusp, names: [...new Set(all.map(p => p.name).filter(Boolean))], pts: all, ways, arriving, runway, brake };
  }
}
interface Piece extends Point { cell: number; limit: number; name: string; /** The way it is on, or -1 on a runway. */ way: number }
const index = (c: Path['cells']) => { const m = new Map<number, number[]>(); c.forEach((v, i) => m.get(v.id)?.push(i) ?? m.set(v.id, [i])); return m; };
/** A heap: the entry that costs least is always first, without looking through all of them. */
function raise<T extends { cost: number }>(heap: T[], e: T) { let i = heap.length; heap.push(e); while (i > 0) { const up = (i - 1) >> 1; if (heap[up].cost <= e.cost) break; heap[i] = heap[up]; i = up; } heap[i] = e; }
function lowest<T extends { cost: number }>(heap: T[]): T {
  const first = heap[0], e = heap.pop()!, n = heap.length; if (!n) return first; let i = 0; for (; ;) { let k = 2 * i + 1; if (k >= n) break; if (k + 1 < n && heap[k + 1].cost < heap[k].cost) k++; if (heap[k].cost >= e.cost) break; heap[i] = heap[k]; i = k; } heap[i] = e; return first;
}
const pairs = (v: number[]): Point[] => v.flatMap((x, i) => i % 2 ? [] : [{ x, y: v[i + 1] }]);
const place = (e: RunwayEnd, past: number, side: number): Point => { const s = Math.sin(e.course * RAD), c = Math.cos(e.course * RAD); return { x: e.start.x * NM_M + past * s + side * c, y: e.start.y * NM_M + past * c - side * s }; };
/** The part of a line between two distances along it, with a point at least every 12 m. */
function between(q: Point[], s0: number, s1: number): Point[] {
  const out: Point[] = [], n = Math.max(1, Math.ceil((s1 - s0) / 12)); for (let i = 0; i <= n; i++) { let s = s0 + (s1 - s0) * i / n, k = 1; while (k < q.length - 1 && s > len(q[k - 1], q[k])) s -= len(q[k - 1], q[k++]); const d = len(q[k - 1], q[k]) || 1, f = Math.min(1, s / d); out.push({ x: q[k - 1].x + (q[k].x - q[k - 1].x) * f, y: q[k - 1].y + (q[k].y - q[k - 1].y) * f }); } return out;
}
const trim = (q: Piece[], upTo: number) => { const out = [q[0]]; let s = 0; for (let i = 1; i < q.length; i++) { const d = len(q[i - 1], q[i]); if (s + d >= upTo) { const f = (upTo - s) / (d || 1); out.push({ ...q[i], x: q[i - 1].x + (q[i].x - q[i - 1].x) * f, y: q[i - 1].y + (q[i].y - q[i - 1].y) * f }); return out; } s += d; out.push(q[i]); } return out; };
/** Sharp corners, where a stand line meets its taxilane, become curves that start up to 32 m before. */
function round(q: Piece[]): Piece[] {
  q = q.filter((p, i) => !i || len(p, q[i - 1]) > 0.05); const out: Piece[] = [], to = q.map((p, i) => i < q.length - 1 ? bearing(p, q[i + 1]) : 0);
  for (let i = 0; i < q.length; i++) {
    const bend = i && i < q.length - 1 ? Math.abs(turn(to[i - 1], to[i])) : 0; if (bend < 40) { out.push(q[i]); continue; }
    const back = (k: 1 | -1) => { let j = i, s = 0; while (q[j + k] && s + len(q[j], q[j + k]) <= 32) { s += len(q[j], q[j + k]); j += k; } return j; }, a = back(-1), b = back(1), p = q[a], r = q[b];
    while (out.length && out.length > 0 && q.indexOf(out[out.length - 1]) > a) out.pop();
    for (let k = 1; k <= 8; k++) { const f = k / 9, m = (u: 'x' | 'y') => (1 - f) ** 2 * p[u] + 2 * f * (1 - f) * q[i][u] + f * f * r[u]; out.push({ x: m('x'), y: m('y'), cell: f < 0.5 ? p.cell : r.cell, limit: Math.min(p.limit, r.limit), name: '', way: f < 0.5 ? p.way : r.way }); } i = b - 1;
  }
  return out;
}
/** A line in even steps of about STEP metres: n of them, the point after i, and only the way it is on. */
function evenly(q: Piece[]): { n: number; at: (i: number) => Piece; way: (i: number) => number } {
  const upTo = [0]; for (let i = 1; i < q.length; i++) upTo.push(upTo[i - 1] + len(q[i - 1], q[i])); const total = upTo[q.length - 1], n = Math.max(1, Math.round(total / STEP)), step = total / n; let k = 1;
  /** Goes to the piece of line it is on, and says how far along that is. */
  const go = (i: number) => { const want = i * step; while (k > 1 && upTo[k - 1] >= want) k--; while (k < q.length - 1 && upTo[k] < want) k++; return clamp((want - upTo[k - 1]) / (len(q[k - 1], q[k]) || 1), 0, 1); };
  return { n, way: i => go(i) < 0.5 ? q[k - 1].way : q[k].way, at: i => { const f = go(i), a = q[k - 1], b = q[k], o = f < 0.5 ? a : b; return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, cell: o.cell, limit: o.limit, name: o.name, way: o.way }; } };
}

/** Two paths that come close: for each piece of one the pieces of the other that are too near, the last ones that have any, and for each piece the first one still under the tail when the nose is there. */
interface Touch { a: Path; b: Path; hits: number[][]; back: number[][]; lastA: number; lastB: number; ta: number[]; tb: number[]; /** The first and the last of those pieces. */ reach: number[][]; /** Could they lock each other in with the nose of a on this piece? */ maybe: boolean[] }
const NONE: number[] = [];

/** One aircraft on the ground, moving along its path. */
export interface Mover { id: string; path: Path; s: number; v: number; /** Half its length. */ half: number; span: number; /** Braking on the runway after landing. */ brake: number; /** Next piece of taxiway it does not have yet. */ next: number; held: number[]; /** Its nose may not pass this point, a runway, until told to. */ stop: number; /** Ground control stopped it here: how far its centre may go. */ pause: number; /** Told to hold, rather than just waiting for its route. */ halted: boolean; /** Seconds left standing still: being pushed, starting engines. */ wait: number; heading: number; still: number; last: Map<number, Int16Array> }

/** Moves everyone. An aircraft reserves the pieces of taxiway ahead of it, and gets the next one only if afterwards all of them can still reach the end of their routes one by one. That rule is what makes a deadlock impossible. */
export class GroundTraffic {
  /** Without this, aircraft go wherever the way ahead is free, and it is up to the player that they do not block each other. */ strict = true;
  /** Nobody is pushed back while someone has been held up for long. Only where no player decides about that. */ patient = true;
  movers: Mover[] = []; private owner: (Mover | null)[];
  constructor(readonly net: GroundNet) { this.owner = new Array(net.cellCount).fill(null); }
  add(id: string, path: Path, s: number, v: number, size: { lengthM: number; spanM: number }, brake: number): Mover { const m: Mover = { id, path, s, v, half: size.lengthM / 2, span: size.spanM, brake, next: 0, held: [], stop: Infinity, pause: Infinity, halted: false, wait: 0, heading: 0, still: 0, last: new Map() }; this.movers.push(m); m.heading = this.headingOf(m); return m; }
  remove(m: Mover) { for (const [key, t] of this.touching) if (t.a === m.path || t.b === m.path) this.touching.delete(key); for (const c of m.held) if (this.owner[c] === m) this.owner[c] = null; m.held = []; this.movers = this.movers.filter(o => o !== m); }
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
  private safe(first: Mover) { return !this.strict || this.clearToEnd(first) || !this.locked().length; }
  /** Those who could never reach the end of their route, whatever order they went in. */
  locked(without?: Mover): Mover[] {
    const gone = new Set<Mover>(without ? [without] : []); let left = this.movers.filter(m => m.held.length && m !== without);
    while (left.length) { const go = left.filter(m => this.clearToEnd(m, gone)); if (!go.length) break; for (const m of go) gone.add(m); left = left.filter(m => !gone.has(m)); } return left;
  }
  /** Who has the next piece of taxiway this one needs, or whom it lets pass first. */
  blockedBy(m: Mover): Mover | null {
    const c = m.path.cells[m.next]; if (!c) return null; const near = this.net.near[c.id], gaps = this.net.gaps[c.id]; for (let k = 0; k < near.length; k++) { const o = this.owner[near[k]]; if (o && o !== m && gaps[k] < (m.span + o.span) / 2 + WINGTIPS) return o; }
    if (!this.strict || this.owner[c.id] === m) return null; this.owner[c.id] = m; m.held.push(c.id); m.next++; const left = this.clearToEnd(m) ? [] : this.locked(); m.held.pop(); m.next--; this.owner[c.id] = null; return left.find(o => o !== m) ?? null;
  }
  /** Who has taxiway that this path needs before the given point. */
  inTheWay(p: Path, upTo: number, span: number): Mover | null { for (const c of p.cells) { if (c.s0 > upTo) break; const near = this.net.near[c.id], gaps = this.net.gaps[c.id]; for (let k = 0; k < near.length; k++) { const o = this.owner[near[k]]; if (o && gaps[k] < (span + o.span) / 2 + WINGTIPS) return o; } } return null; }
  /** How far along its path it has reserved. */
  reach(m: Mover) { return Math.max(m.s + m.half, m.held.length ? m.path.cells[m.next - 1].s1 + 1 : 0); }
  /** Puts an aircraft on another path, at s. Refuses, and changes nothing, if that could lock someone in. */
  change(m: Mover, path: Path, s: number, tryOnly = false): boolean {
    const old = { path: m.path, s: m.s, next: m.next, held: m.held, last: m.last }, ahead = this.reach(m) - m.s, put = (on: Mover | null) => { for (const c of m.held) this.owner[c] = on; };
    put(null); Object.assign(m, { path, s, next: 0, held: [], last: new Map() }); while (m.next < path.cells.length && path.cells[m.next].s1 + 1 < s - m.half) m.next++;
    const ok = this.reserve(m, s + ahead, true); if (ok && !tryOnly) return true; put(null); Object.assign(m, old); put(m); return ok;
  }
  /** Where the routes of two aircraft come too close, by the pieces of both. This stays the same until one of them gets another route. */
  private touching = new Map<string, Touch>();
  private touch(a: Mover, b: Mover): Touch {
    const key = `${a.id} ${b.id}`, known = this.touching.get(key); if (known && known.a === a.path && known.b === b.path) return known;
    const ca = a.path.cells, cb = b.path.cells, apart = (a.span + b.span) / 2 + WINGTIPS, at = b.path.index ??= index(cb), hits: number[][] = ca.map(() => NONE), back: number[][] = cb.map(() => NONE); let lastA = -1, lastB = -1;
    for (let i = 0; i < ca.length; i++) { const near = this.net.near[ca[i].id], gaps = this.net.gaps[ca[i].id]; for (let k = 0; k < near.length && gaps[k] < apart; k++) for (const j of at.get(near[k]) ?? NONE) { if (hits[i] === NONE) hits[i] = []; if (back[j] === NONE) back[j] = []; hits[i].push(j); back[j].push(i); lastA = i; lastB = Math.max(lastB, j); } }
    // The first piece still under the tail when the nose is on each piece.
    const tails = (c: Path['cells'], half: number) => { let t = 0; return c.map((v, i) => { while (t < i && c[t].s1 < v.s0 - 2 * half) t++; return t; }); }, made: Touch = { a: a.path, b: b.path, hits, back, lastA, lastB, ta: tails(ca, a.half), tb: tails(cb, b.half), reach: hits.map(h => h.length ? [Math.min(...h), Math.max(...h)] : NONE), maybe: [] };
    for (let i = 0; i < lastA; i++) made.maybe.push(this.facing(made, i, 0, 0).length > 0); this.touching.set(key, made); return made;
  }
  /** With the nose of a on its piece i: every piece of b where its nose would be stuck, because each needs next what the other one stands on, while they do not stand on the same yet. ja, jb: what is before these pieces has been left already. */
  private facing({ hits, ta, tb }: Touch, i: number, ja: number, jb: number): number[] {
    const taken: number[] = []; for (let v = Math.max(ja, ta[i]); v <= i; v++) for (const j of hits[v]) if (j >= jb && !taken.includes(j)) taken.push(j); if (!taken.length) return NONE; taken.sort((p, q) => p - q);
    const out: number[] = []; for (let k = 0; k < taken.length; k++) { const j = taken[k] - 1, rear = Math.max(jb, tb[Math.max(0, j)]); if (j >= jb && (!k || taken[k - 1] < rear) && hits[i + 1].some(u => u >= rear && u <= j)) out.push(j); } return out;
  }
  /** Every place where these two could end up blocking each other, each needing taxiway the other one stands on. For each: the pieces both need next, and the last ones of that stretch. */
  private locks(a: Mover, b: Mover, first: boolean): { i: number; j: number; i1: number; j1: number }[] {
    const t = this.touch(a, b), { hits, back, lastA, lastB, ta, tb, reach, maybe } = t, ja = Math.max(0, a.next - a.held.length), jb = Math.max(0, b.next - b.held.length), out: ReturnType<GroundTraffic['locks']> = []; if (lastA < ja || lastB < jb) return out;
    /** How far a stretch goes on in which every piece is close to one that the other still has before it. */
    const end = (h: number[][], i: number, from: number) => { while (h[i + 1]?.some(v => v >= from)) i++; return i; };
    // Up to here in b's path it matters where its tail is now. Further on, and as far from a's own tail, what can happen has been known from the start.
    let near = jb; while (near < lastB && tb[near] < jb) near++;
    for (let i = ja; i < lastA; i++) {
      if (!hits[i + 1].length || !maybe[i] && ta[i] >= ja && (reach[i + 1][0] >= near || reach[i + 1][1] < jb)) continue; const stuck = this.facing(t, i, ja, jb); if (!stuck.length) continue;
      for (const under of hits[i + 1]) { if (under < jb) continue; const j = stuck.find(j => j >= under && tb[j] <= under); if (j === undefined) continue; const i1 = end(hits, i + 1, jb), j1 = end(back, j + 1, ja); out.push({ i: i + 1, j: j + 1, i1, j1 }); if (first) return out; i = i1; break; }
    } return out;
  }
  /** Could these two ever lock each other in? */
  couldLock(a: Mover, b: Mover) { return this.locks(a, b, true).length > 0; }
  /** An aircraft that is pushed back is in the way before it moves forwards. The first piece of its pushback that is too close to pieces j to j1 of the other one's path, or else piece i. */
  private standsFrom(m: Mover, i: number, o: Mover, j: number, j1: number): number {
    const { cusp, cells } = m.path, first = Math.max(0, m.next - m.held.length), apart = (m.span + o.span) / 2 + WINGTIPS; if (cusp === null) return i; const theirs = new Set(o.path.cells.slice(j, j1 + 1).map(c => c.id));
    const meets = (id: number) => { const near = this.net.near[id], gaps = this.net.gaps[id]; for (let k = 0; k < near.length && gaps[k] < apart; k++) if (theirs.has(near[k])) return true; return false; };
    for (let k = first; k < i && cells[k].s0 <= cusp + PUSH_M; k++) if (meets(cells[k].id)) return k; return i;
  }
  /** Two aircraft that will meet nose to nose if they carry on as planned: in how many seconds, and on which piece. Neither gets through the stretch they share before the other one enters it. */
  meet(a: Mover, b: Mover): { seconds: number; cell: number } | null {
    const when = (m: Mover, s: number) => s <= m.s ? 0 : m.halted && s > m.pause + 1 ? Infinity : secondsBetween(m.path, m.s, s) + m.wait + (s > m.pause + 1 ? 15 : 0) + (s + m.half > m.stop ? 40 : 0);
    let best: { seconds: number; cell: number } | null = null; for (const k of this.locks(a, b, false)) { const ca = a.path.cells, cb = b.path.cells, inA = when(a, ca[this.standsFrom(a, k.i, b, k.j, k.j1)].s0 - a.half), outA = when(a, ca[k.i1].s1 + a.half), inB = when(b, cb[this.standsFrom(b, k.j, a, k.i, k.i1)].s0 - b.half), outB = when(b, cb[k.j1].s1 + b.half), seconds = Math.max(inA, inB); if (seconds < Infinity && inA < outB && inB < outA && (!best || seconds < best.seconds)) best = { seconds, cell: ca[k.i].id }; } return best;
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
  step(dt: number) { this.jam = this.patient && this.movers.some(m => m.still > 120 && m.pause === Infinity && m.s + m.half < m.stop - 5 && m.held.length && !this.atGate(m)); for (const m of this.movers) if (!this.jam || !this.atGate(m)) this.move(m, dt); }
  /** Someone has been held up for two minutes: nobody else is pushed back until they are moving again. */
  private jam = false; private atGate(m: Mover) { return m.path.cusp !== null && m.s < m.path.cusp && !m.held.length; }
  private move(m: Mover, dt: number) {
    const p = m.path, turnBack = p.cusp !== null && m.s < p.cusp; m.still = m.v < 0.2 ? m.still + dt : 0; if (m.wait > 0) { m.wait -= dt; return; }
    const brake = m.v > TAXI * 1.4 ? Math.max(BRAKE, m.brake) : BRAKE; this.reserve(m, Math.min(m.s + m.half + m.v * m.v / 2 / brake + 25, this.net.airport.data.taxi.tight ? Math.min(m.pause + m.half, m.stop) + 5 : Infinity));
    const free = m.next < p.cells.length ? p.cells[m.next].s0 - 4 : Infinity, end = Math.min(p.length - m.half, free - m.half, m.stop - m.half, m.pause, turnBack ? p.cusp! : Infinity), room = end - m.s;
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
