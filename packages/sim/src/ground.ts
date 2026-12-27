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
export interface Turning { name: string; ways: number[]; at: Point; heading: number }
/** Is this the name of a taxiway, rather than a piece without one? */
export const isTaxiway = (name: string) => /^[A-Z]+\d*[A-Z]?$/.test(name);
export const noRoute = (r: Route) => Array.isArray(r) && !r.length;
/** A route as evenly spaced points. At `cusp` an aircraft being pushed back stops and starts to taxi forwards. */
export interface Path { x: Float64Array; y: Float64Array; /** Highest speed at each point, with braking for what comes next. */ v: Float64Array; /** Seconds from the start to each point. */ t: Float64Array; length: number; cells: { id: number; s0: number; s1: number }[]; strips: Strip[]; cusp: number | null; names: string[];
  /** What is needed to change the route later. */ pts: Piece[]; /** Every way along it, in order, even those too short to have a point. */ ways: number[]; arriving: boolean; runway: string; brake: number; index?: Map<number, number[]> }

const STEP = 4, CELL = 15, /** Metres between wingtips, and the widest distance between two centrelines that can matter: two A380s. */ WINGTIPS = 4, REACH = 85, TAXI = 10.3, APRON = 7.5, PUSH = 1.6, BRAKE = 0.7, PUSH_M = 48, HALF_STRIP = 60, /** Runway that a heavy aircraft wants in front of it, in metres, unless the airport says otherwise. */ HEAVY_M = 3440, /** What a metre costs an arrival on a taxiway that leads onto the other runway, where it was told to cross by another one. */ ELSEWHERE = 50, /** The same against the usual flow of traffic, and along a runway, where nobody taxies if there is any other way. */ AGAINST = 2.5, ON_RUNWAY = 100, /** What each crossing costs in all, in metres, except the one an arrival was told to use, where traffic has a usual flow: without it, going over a runway and back would seem better than a stretch against the flow. */ CROSSING_M = 2000, /** A holding point this much further away than the nearest one is on the wrong side of the runway. */ FAR_SIDE_M = 1000;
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

  /** The shortest way from any of these starts to a goal, turning only where an airliner can, and passing each `via` in order. */
  private search(starts: { way: number; cost: number }[], goal: (w: Way) => boolean, avoid: (w: Way) => number, via: Via[] = [], most = Infinity): number[] | null {
    // A state is a way and how many of the vias are behind it.
    const K = via.length + 1, reach = (w: Way, k: number) => { while (k < via.length && (typeof via[k] === 'string' ? w.name === via[k] : w.id >> 1 === via[k])) k++; return k; };
    const open = starts.map(s => ({ key: s.way * K + reach(this.ways[s.way], 0), cost: s.cost })), cost = new Map(open.map(s => [s.key, s.cost])), from = new Map<number, number>(), done = new Set<number>();
    while (open.length) {
      let i0 = 0; for (let i = 1; i < open.length; i++) if (open[i].cost < open[i0].cost) i0 = i; const at = open[i0]; open[i0] = open[open.length - 1]; open.pop(); if (done.has(at.key)) continue; done.add(at.key); const k = at.key % K, w = this.ways[(at.key - k) / K];
      if (k === via.length && goal(w)) { const out = [at.key]; while (from.has(out[0])) out.unshift(from.get(out[0])!); return out.map(v => Math.floor(v / K)); }
      for (const id of this.leaving[w.to]) { const n = this.ways[id], bend = Math.abs(turn(w.in, n.out)), key = id * K + reach(n, k); if (id === (w.id ^ 1) || done.has(key) || (n.stand ? !goal(n) : bend > 50) || w.stand) continue;
        const c = at.cost + n.length * (n.runway ? ON_RUNWAY : 1) * avoid(n) + (bend > 25 ? 60 : 0); if (c <= most && c < (cost.get(key) ?? Infinity)) { cost.set(key, c); from.set(key, at.key); open.push({ key, cost: c }); } }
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
  /** Does this way go against the usual flow of traffic, for someone who uses this runway? */
  private against(runway: string, w: Way) { const flow = this.airport.data.taxi.flow?.[runway]?.[w.name]; return !!flow && (Math.abs(flow) > 1 ? Math.cos((w.out - flow) * RAD) : flow * Math.cos((w.out - this.airport.ends[runway].course) * RAD)) < 0; }
  /** How far a path goes against the usual flow, in metres. */
  contraflow(p: Path) { return p.ways.reduce((s, id) => s + (this.against(p.runway, this.ways[id]) ? this.ways[id].length : 0), 0); }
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
  /** From touchdown: along the runway, off at this exit and on to the stand, crossing the next runway by this taxiway. An empty name: not at all, but round its end. Left out: wherever it is shortest. Null if there is no such way. */
  arrive(runway: string, touchdown: Point, exit: number, stand: string, speed: number, brake: number, half: number, crossing?: string): Path | null {
    const s = this.stands.get(stand)!, e = this.airport.ends[runway], list = this.cached(`in ${exit} ${stand} ${crossing}`, () => this.search([{ way: exit, cost: 0 }], w => w.id === s.way, this.costsIn(runway, undefined, crossing))); if (!list) return null;
    const start = this.nodes[this.ways[exit].from], line: Piece[] = [], at = onRunway(e, touchdown), far = onRunway(e, start);
    for (let d = at.past; d < far.past; d += 20) line.push({ ...place(e, d, at.side + (far.side - at.side) * Math.min(1, (d - at.past) / 300)), cell: -1, limit: speed, name: '', way: -1 });
    return this.build([...line, ...this.pieces(list, true)], null, runway, brake, half, true, list);
  }
  /** From the stand: pushed back onto the taxilane, then forwards to the runway, by one of these entries. Null if there is no way. */
  depart(runway: string, stand: string, entry: number | number[], half: number, via: Route = []): Path | null {
    const s = this.stands.get(stand)!, w = this.ways[s.way], goals = [entry].flat(), find = () => { if (!goals.some(g => this.canReach(runway, stand, g))) return null; const starts = this.lanes(stand); if (!Array.isArray(via)) return starts.some(o => o.way === via.ways[0]) && this.joined(via.ways) && goals.includes(via.ways[via.ways.length - 1]) ? via.ways : null; return this.search(starts, v => goals.includes(v.id), this.costsOut(runway, goals), via); }, list = !noRoute(via) ? find() : this.cached(`out ${stand} ${goals}`, find); if (!list) return null;
    const tail = this.tail(list[0])!, push = [...this.pieces([s.way ^ 1], false), ...this.pieces(tail.ways, false)].map(p => ({ ...p, limit: PUSH })), back = trim(push, w.length + PUSH_M - tail.short);
    const out = trim([...back].reverse(), PUSH_M - tail.short).map(p => ({ ...p, limit: APRON, way: p.way ^ 1 }));
    return this.build([...back, ...out.slice(1), ...this.pieces(list, false), ...this.lineUp(runway, list[list.length - 1], half)], back.length - 1, runway, 0, half, false, [...tail.ways.map(w => w ^ 1).reverse(), ...list]);
  }
  /** The ways from a stand to a runway, one for each holding point on the near side of it. */
  waysOut(runway: string, stand: string, half: number, heavy: boolean): Path[] { const all = this.entries(runway, heavy).flatMap(e => this.depart(runway, stand, e.way, half) ?? []), least = Math.min(...all.map(p => p.length)); return all.filter(p => p.length < least + FAR_SIDE_M); }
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
  change(p: Path, s: number, reach: number, half: number, goals: number[], via: Route): { path: Path; s: number } | null {
    const t = this.turnOff(p, s, reach, half), { taxi } = this.airport.data, cost = p.arriving ? this.costsIn(p.runway, { ...taxi.rerouted, ...taxi.arriving }, undefined, 1) : this.costsOut(p.runway, goals, { ...taxi.rerouted, ...taxi.leaving }); if (!t) return null; const drawn = Array.isArray(via) ? null : this.from(via.ways, t.at);
    const list = Array.isArray(via) ? this.search([{ way: t.at, cost: 0 }], w => goals.includes(w.id), cost, via) : drawn && this.joined(drawn) && goals.includes(drawn[drawn.length - 1]) ? drawn : null; if (!list) return null;
    const path = this.build([...p.pts.slice(t.i0, t.j + 1), ...this.pieces(list.slice(1), false), ...(p.arriving ? [] : this.lineUp(p.runway, list[list.length - 1], half))], null, p.runway, p.brake, half, p.arriving, list); return { path, s: s - t.i0 * STEP };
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
  onward(way: number, goals: number[], been: Set<number>, /** A departure goes over no runway. */ leaving = false) { return this.search([{ way, cost: 0 }], w => goals.includes(w.id), w => been.has(w.id >> 1) || leaving && this.strays(w, goals) ? Infinity : this.touches(w) ? 4 : 1); }
  private touching = new Map<number, boolean>();
  /** Does this way go onto a runway? */
  private touches(w: Way) { const e = w.id >> 1; let on = this.touching.get(e); if (on === undefined) { on = w.runway || between(w.pts, 0, w.length).some(p => this.airport.data.runways.some(r => { const end = this.airport.ends[r.ends[0].id], f = onRunway(end, p); return Math.abs(f.side) < 45 && f.past > -60 && f.past < end.lengthNm * NM_M + 60; })); this.touching.set(e, on); } return on; }
  /** The whole route, once a chosen one gets to one of these goals: a stand, or a way onto a runway from the holding point it has reached. Null while it stops short. */
  finish(ways: number[], goals: number[]): number[] | null {
    const last = this.ways[ways[ways.length - 1]]; if (!last) return null; if (goals.includes(last.id)) return ways;
    for (const g of goals) { const w = this.ways[g]; if (w.stand && last.to === w.from) return [...ways, g]; if (w.stand || last.name !== this.entryName(g)) continue; const list = this.search([{ way: last.id, cost: 0 }], v => v.id === g, () => 1, [], 320 + w.length); if (list) return [...ways, ...list.slice(1)]; } return null;
  }
  /** Does this arrival go over the next runway by this taxiway? */
  crossesBy(p: Path, name: string) { const r = p.strips[1]; return !!r && p.pts.slice(Math.floor(r.hold / STEP), Math.ceil(r.s1 / STEP) + 1).some(q => q.name === name); }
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
  private pieces(list: number[], arriving: boolean): Piece[] {
    return list.flatMap((id, i) => { const w = this.ways[id], flip = id & 1, limit = w.stand ? 4 : w.runway ? TAXI : arriving && !i ? 26 : this.fast.test(w.name) ? TAXI : APRON, out: Piece[] = []; let s = 0;
      w.pts.forEach((p, k) => { if (k) { const q = w.pts[k - 1], d = len(p, q), n = Math.max(1, Math.ceil(d / 10)); for (let j = k === 1 ? 0 : 1; j <= n; j++) { const at = (s + d * j / n) / w.length, c = Math.min(w.cells - 1, Math.floor((flip ? 1 - at : at) * w.cells - (flip ? 1e-9 : 0))); out.push({ x: q.x + (p.x - q.x) * j / n, y: q.y + (p.y - q.y) * j / n, cell: w.runway ? -1 : w.cell + Math.max(0, c), limit, name: w.name, way: id }); } s += d; } }); return out; });
  }
  /** Smooths the corners, then works out speeds, times, the pieces of taxiway used and the runways touched. */
  private build(raw: Piece[], cuspAt: number | null, runway: string, brake: number, half: number, arriving: boolean, ways: number[]): Path {
    const legs = cuspAt === null ? [raw] : [raw.slice(0, cuspAt + 1), raw.slice(cuspAt)], even = legs.map(l => spread(round(l))), all = even.flatMap((l, i) => i ? l.slice(1) : l), n = all.length, cusp = cuspAt === null ? null : (even[0].length - 1) * STEP;
    const x = Float64Array.from(all, p => p.x), y = Float64Array.from(all, p => p.y), v = new Float64Array(n), t = new Float64Array(n), length = (n - 1) * STEP, dir = (i: number, j: number) => bearing({ x: x[i], y: y[i] }, { x: x[j], y: y[j] }), K = 3;
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - K), b = Math.min(n - 1, i + K), atCusp = cusp !== null && Math.abs(i * STEP - cusp) <= K * STEP, bend = a === i || b === i || atCusp ? 0 : Math.abs(turn(dir(a, i), dir(i, b))) * RAD; v[i] = Math.min(all[i].limit, bend < 0.005 ? Infinity : Math.max(3, Math.sqrt(1.4 * K * STEP / bend))); }
    if (cusp !== null) v[cusp / STEP] = 0; v[n - 1] = 0;
    for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * (all[i].cell < 0 && brake ? brake : BRAKE) * STEP));
    for (let i = 1; i < n; i++) t[i] = t[i - 1] + STEP / Math.max(0.8, (v[i] + v[i - 1]) / 2);
    const cells: Path['cells'] = []; all.forEach((p, i) => { const last = cells[cells.length - 1], s = i * STEP; if (p.cell < 0) return; if (last && last.id === p.cell && s - last.s1 <= STEP * 1.5) last.s1 = s; else cells.push({ id: p.cell, s0: s, s1: s }); });
    // A runway it only crosses goes by the end that is in use when its own is.
    const strips: Strip[] = [], inUse = (id: string) => id === runway || Math.abs(turn(this.airport.ends[id].course, this.airport.ends[runway].course)) < 90; for (const r of this.airport.data.runways) { const e = this.airport.ends[r.ends[0].id], L = e.lengthNm * NM_M; let open: Strip | null = null;
      for (let i = 0; i < n; i++) { const f = onRunway(e, { x: x[i], y: y[i] }); if (Math.abs(f.side) < HALF_STRIP && f.past > -80 && f.past < L + 80) { if (!open) strips.push(open = { runway: r.ends.find(o => inUse(o.id))!.id, s0: i * STEP, s1: i * STEP, hold: 0 }); open.s1 = i * STEP; } else open = null; } }
    strips.sort((a, b) => a.s0 - b.s0); strips.forEach((r, k) => { const low = Math.max(k ? strips[k - 1].s1 : 0, r.s0 - 200); let best = -1; for (const h of this.holds) for (let i = Math.ceil(low / STEP); i * STEP < r.s0; i++) if (Math.hypot(x[i] - h.x, y[i] - h.y) < 9) best = Math.max(best, i * STEP); r.hold = best >= 0 ? best : Math.max(low, r.s0 - 40); });
    return { x, y, v, t, length, cells, strips, cusp, names: [...new Set(all.map(p => p.name).filter(Boolean))], pts: all, ways, arriving, runway, brake };
  }
}
interface Piece extends Point { cell: number; limit: number; name: string; /** The way it is on, or -1 on a runway. */ way: number }
const index = (c: Path['cells']) => { const m = new Map<number, number[]>(); c.forEach((v, i) => m.get(v.id)?.push(i) ?? m.set(v.id, [i])); return m; };
const pairs = (v: number[]): Point[] => v.flatMap((x, i) => i % 2 ? [] : [{ x, y: v[i + 1] }]);
const place = (e: RunwayEnd, past: number, side: number): Point => { const s = Math.sin(e.course * RAD), c = Math.cos(e.course * RAD); return { x: e.start.x * NM_M + past * s + side * c, y: e.start.y * NM_M + past * c - side * s }; };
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
    for (let k = 1; k <= 8; k++) { const f = k / 9, m = (u: 'x' | 'y') => (1 - f) ** 2 * p[u] + 2 * f * (1 - f) * q[i][u] + f * f * r[u]; out.push({ x: m('x'), y: m('y'), cell: f < 0.5 ? p.cell : r.cell, limit: Math.min(p.limit, r.limit), name: '', way: f < 0.5 ? p.way : r.way }); } i = b - 1;
  }
  return out;
}
function spread(q: Piece[]): Piece[] {
  const total = q.slice(1).reduce((s, p, i) => s + len(p, q[i]), 0), n = Math.max(1, Math.round(total / STEP)), step = total / n, out: Piece[] = []; let k = 1, s = 0;
  for (let i = 0; i <= n; i++) { const want = i * step; while (k < q.length - 1 && s + len(q[k - 1], q[k]) < want) { s += len(q[k - 1], q[k]); k++; } const f = clamp((want - s) / (len(q[k - 1], q[k]) || 1), 0, 1); out.push({ ...q[f < 0.5 ? k - 1 : k], x: q[k - 1].x + (q[k].x - q[k - 1].x) * f, y: q[k - 1].y + (q[k].y - q[k - 1].y) * f }); }
  return out;
}

/** One aircraft on the ground, moving along its path. */
export interface Mover { id: string; path: Path; s: number; v: number; /** Half its length. */ half: number; span: number; /** Braking on the runway after landing. */ brake: number; /** Next piece of taxiway it does not have yet. */ next: number; held: number[]; /** Its nose may not pass this point, a runway, until told to. */ stop: number; /** Ground control stopped it here: how far its centre may go. */ pause: number; /** Told to hold, rather than just waiting for its route. */ halted: boolean; /** Seconds left standing still: being pushed, starting engines. */ wait: number; heading: number; still: number; last: Map<number, Int16Array> }

/** Moves everyone. An aircraft reserves the pieces of taxiway ahead of it, and gets the next one only if afterwards all of them can still reach the end of their routes one by one. That rule is what makes a deadlock impossible. */
export class GroundTraffic {
  /** Without this, aircraft go wherever the way ahead is free, and it is up to the player that they do not block each other. */ strict = true;
  /** Nobody is pushed back while someone has been held up for long. Only where no player decides about that. */ patient = true;
  movers: Mover[] = []; private owner: (Mover | null)[];
  constructor(readonly net: GroundNet) { this.owner = new Array(net.cellCount).fill(null); }
  add(id: string, path: Path, s: number, v: number, size: { lengthM: number; spanM: number }, brake: number): Mover { const m: Mover = { id, path, s, v, half: size.lengthM / 2, span: size.spanM, brake, next: 0, held: [], stop: Infinity, pause: Infinity, halted: false, wait: 0, heading: 0, still: 0, last: new Map() }; this.movers.push(m); m.heading = this.headingOf(m); return m; }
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
  /** Every place where these two could end up blocking each other, each needing taxiway the other one stands on. For each: the pieces both need next, and the last ones of that stretch. */
  private locks(a: Mover, b: Mover, first: boolean): { i: number; j: number; i1: number; j1: number }[] {
    const ca = a.path.cells, cb = b.path.cells, apart = (a.span + b.span) / 2 + WINGTIPS, at = b.path.index ??= index(cb), ja = Math.max(0, a.next - a.held.length), jb = Math.max(0, b.next - b.held.length), out: ReturnType<GroundTraffic['locks']> = [];
    const hits: number[][] = ca.map(() => []), back: number[][] = cb.map(() => []); for (let i = ja; i < ca.length; i++) { const near = this.net.near[ca[i].id], gaps = this.net.gaps[ca[i].id]; for (let k = 0; k < near.length && gaps[k] < apart; k++) for (const j of at.get(near[k]) ?? []) if (j >= jb) { hits[i].push(j); back[j].push(i); } }
    // The first piece still under the tail when the nose is on each piece.
    const tails = (c: Path['cells'], half: number, from: number) => { let t = from; return c.map((v, i) => { while (t < i && c[t].s1 < v.s0 - 2 * half) t++; return Math.min(t, i); }); }, ta = tails(ca, a.half, ja), tb = tails(cb, b.half, jb), end = (h: number[][], i: number) => { while (h[i + 1]?.length) i++; return i; };
    next: for (let i = ja; i < ca.length - 1; i++) for (const under of hits[i + 1]) for (let j = under; j < cb.length - 1 && tb[j] <= under; j++) {
      if (!back[j + 1].some(v => v <= i && v >= ta[i])) continue; let free = true; for (let v = ta[i]; free && v <= i; v++) if (hits[v].some(h => h <= j && h >= tb[j])) free = false; if (!free) continue;
      const i1 = end(hits, i + 1), j1 = end(back, j + 1); out.push({ i: i + 1, j: j + 1, i1, j1 }); if (first) return out; i = i1; continue next; } return out;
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
