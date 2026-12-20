// The airport map for Tower: taxiways, stands and everyone on the ground. x is east, y is north, in metres.
import { approachFrame, clamp, NM_M, norm360, onGround, RAD, type Airport, type Meeting, type Path, type GroundData, type Point, type Tower, type TowerFlight } from '../../sim/src';
import { alpha, fit, FONT, type Colors } from './colors';
import { airliner, drawRunway, placeLabels, type Label } from './shapes';

type G = CanvasRenderingContext2D;
const LABEL: [number, number] = [74, 30], SPOTS = [[12, -36], [12, 8], [-86, -36], [-86, 8], [18, -14], [-92, -14], [-37, -46], [-37, 16], [26, -62], [26, 34], [-100, -62], [-100, 34]];
/** Names worth showing at this many pixels per metre, so the map is not full of text. Ground works with them, so it sees them earlier. */
const NAME_FROM = 0.3, GROUND_NAME_FROM = 0.19, GATE_FROM = 0.45;
/** What Ground adds to the map: the route being planned, with the points it was pulled through, and who is about to meet. */
export interface Overlay { routes: boolean; plan: { path: Path; s: number; through: Point[] } | null; meetings: Meeting[] }

export class Field {
  private center: Point = { x: -400, y: 1000 }; private scale = 0.25; private whole = true; follow = false; private ready = false; private w = 0; private h = 0; private view = [-2650, 1750, 0, 2350];
  private labels = new Map<string, Label>(); private planes = new Map<string, [number, number]>(); private lines: { pts: Point[]; name: string; runway?: boolean }[]; private names: { name: string; at: Point; main: boolean }[] = []; private overlay: Overlay | null = null; private line: [number, number][] = [];
  constructor(private canvas: HTMLCanvasElement, private airport: Airport, private data: GroundData, private colors: { now: Colors }, private on: { select(id: string): void; moved(): void; /** A route pulled to a place on the map, or a tap on a taxiway. */ route(p: Point, done: boolean): void }) {
    const node = (i: number) => ({ x: data.nodes[i][0], y: data.nodes[i][1] }), pts = (v: number[]) => v.flatMap((x, i) => i % 2 ? [] : [{ x, y: v[i + 1] }]);
    this.lines = data.edges.filter(e => !e.runway).map(e => ({ name: e.name, pts: [node(e.a), ...pts(e.pts), node(e.b)] }));
    const size = (l: { pts: Point[] }) => l.pts.slice(1).reduce((t, p, i) => t + Math.hypot(p.x - l.pts[i].x, p.y - l.pts[i].y), 0), middle = (q: Point[]) => { const i = Math.floor((q.length - 1) / 2); return { x: (q[i].x + q[i + 1].x) / 2, y: (q[i].y + q[i + 1].y) / 2 }; };
    for (const name of new Set(this.lines.map(l => l.name).filter(n => /^[A-Z]+\d*M?$/.test(n)))) { const longest = this.lines.filter(l => l.name === name).sort((a, b) => size(b) - size(a))[0]; this.names.push({ name, at: middle(longest.pts), main: /^[NSM]P?\d+M?$|^[EW]C\d$/.test(name) }); }
    this.listen();
  }
  /** Shows the part of the airport this shift uses. */
  reset(runways: string[]) { const north = runways.some(r => r !== '25L'), south = runways.includes('25L'); this.view = [-2650, 1950, south ? -2150 : 0, north ? 2350 : 150]; this.ready = false; this.labels.clear(); this.home(); }
  home() { this.whole = true; this.follow = false; }
  manualZoom(k: number) { this.manual(); this.zoom(k); }
  /** Where an aircraft is on the screen. */
  where(id: string) { return this.planes.get(id); }
  /** Is its label below it? */
  labelBelow(id: string) { const l = this.labels.get(id), p = this.planes.get(id); return !!l && !!p && l.y > p[1]; }
  private manual() { this.whole = this.follow = false; this.on.moved(); }
  private at = (p: Point): [number, number] => [this.w / 2 + (p.x - this.center.x) * this.scale, this.h / 2 - (p.y - this.center.y) * this.scale];
  private ground = (x: number, y: number): Point => ({ x: this.center.x + (x - this.w / 2) / this.scale, y: this.center.y - (y - this.h / 2) / this.scale });
  private zoom(k: number, px = this.w / 2, py = this.h / 2) { const s = clamp(this.scale * k, 0.08, 4), x = this.center.x + (px - this.w / 2) / this.scale, y = this.center.y - (py - this.h / 2) / this.scale; this.scale = s; this.center = { x: x - (px - this.w / 2) / s, y: y + (py - this.h / 2) / s }; }
  private hit(x: number, y: number) {
    let best: string | null = null, gap = 22; for (const [id, [px, py]] of this.planes) { const d = Math.hypot(px - x, py - y); if (d < gap) { gap = d; best = id; } } if (best) return best;
    for (const l of this.labels.values()) if (x > l.x - 4 && x < l.x + l.w && y > l.y - 4 && y < l.y + l.h + 4) return l.id; return null;
  }
  private listen() {
    const c = this.canvas, pts = new Map<number, [number, number]>(); let gap = 0, start: [number, number] | null = null, moved = false, pulling = false;
    c.addEventListener('pointerdown', e => { if (e.button) return; pts.set(e.pointerId, [e.offsetX, e.offsetY]); try { c.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } gap = 0; moved = pts.size > 1; start = [e.offsetX, e.offsetY]; pulling = false; if (!this.overlay || moved) return;
      // Ground pulls a route from an aircraft, or from the route already planned.
      const id = this.hit(e.offsetX, e.offsetY); if (id) { this.on.select(id); pulling = true; } else pulling = this.line.some(([x, y]) => Math.hypot(x - e.offsetX, y - e.offsetY) < 9); });
    c.addEventListener('pointermove', e => {
      const old = pts.get(e.pointerId); if (!old) return; if (!moved && start && Math.hypot(e.offsetX - start[0], e.offsetY - start[1]) < 7) return; moved = true; pts.set(e.pointerId, [e.offsetX, e.offsetY]);
      if (pts.size === 1 && pulling) { this.on.route(this.ground(e.offsetX, e.offsetY), false); return; }
      if (pts.size === 1) { this.manual(); this.center = { x: this.center.x - (e.offsetX - old[0]) / this.scale, y: this.center.y + (e.offsetY - old[1]) / this.scale }; return; }
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) { this.manual(); this.zoom(d / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); } gap = d;
    });
    c.addEventListener('pointerup', e => { const alone = pts.size === 1; pts.delete(e.pointerId); gap = 0; if (moved) { if (pulling && alone) this.on.route(this.ground(e.offsetX, e.offsetY), true); return; } const id = this.hit(e.offsetX, e.offsetY); if (id) this.on.select(id); else if (this.overlay) this.on.route(this.ground(e.offsetX, e.offsetY), true); }); c.addEventListener('pointercancel', e => { pts.delete(e.pointerId); gap = 0; });
    c.addEventListener('wheel', e => { e.preventDefault(); this.manual(); this.zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
  }
  private ease(center: Point, want: number, dt: number) { const k = this.ready ? 1 - Math.exp(-dt * 2.5) : 1; this.ready = true; this.scale *= (want / this.scale) ** k; this.center = { x: this.center.x + (center.x - this.center.x) * k, y: this.center.y + (center.y - this.center.y) * k }; }

  draw(tower: Tower, selected: string | null, waits: (f: TowerFlight) => boolean, dt: number, overlay: Overlay | null = null) {
    this.overlay = overlay;
    const { g, w, h } = fit(this.canvas), c = this.colors.now; this.w = w; this.h = h; if (!w || !h) return; const picked = tower.find(selected);
    if (this.follow && picked) this.ease({ x: picked.a.pos.x * NM_M, y: picked.a.pos.y * NM_M }, 0.9, dt); else if (this.whole) { const [x0, x1, y0, y1] = this.view; this.ease({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, Math.min(w / (x1 - x0), (h - 60) / (y1 - y0)), dt); }
    const m = this.scale; g.fillStyle = c.land; g.fillRect(0, 0, w, h); g.lineJoin = g.lineCap = 'round';
    const shape = (v: number[]) => { g.beginPath(); for (let i = 0; i < v.length; i += 2) g.lineTo(...this.at({ x: v[i], y: v[i + 1] })); g.closePath(); g.fill(); }, line = (pts: Point[]) => { pts.forEach((p, i) => { const q = this.at(p); i ? g.lineTo(...q) : g.moveTo(...q); }); };
    g.fillStyle = alpha(c.ink, 0.1); for (const a of this.data.aprons) shape(a); g.strokeStyle = alpha(c.ink, 0.17); g.lineWidth = Math.max(1.5, 23 * m); g.beginPath(); for (const l of this.lines) line(l.pts); g.stroke();
    if (m > 0.35) { g.strokeStyle = alpha(c.amber, 0.7); g.lineWidth = 1; g.beginPath(); for (const l of this.lines) line(l.pts); g.stroke(); }
    g.fillStyle = alpha(c.ink, 0.42); for (const t of this.data.terminals) shape(t);
    for (const r of this.airport.data.runways) { const [p, q] = r.ends.map(e => { const v = this.airport.proj.toXY(e.lat, e.lon); return this.at({ x: v.x * NM_M, y: v.y * NM_M }); }), len = Math.hypot(q[0] - p[0], q[1] - p[1]), ang = Math.atan2(q[1] - p[1], q[0] - p[0]), real = r.widthM * m; drawRunway(g, c, p[0], p[1], len, ang, real, Math.max(3, real), m);
      for (const [i, at, dir] of [[0, p, -1], [1, q, 1]] as const) this.text(g, r.ends[i].id, at[0] + Math.cos(ang) * 22 * dir, at[1] + Math.sin(ang) * 22 * dir + 5, c.ink, 14, 'center', true); }
    for (const n of this.names) { if (m < (overlay ? GROUND_NAME_FROM * (n.main ? 1 : 1.5) : n.main ? NAME_FROM : Infinity)) continue; const [x, y] = this.at(n.at); this.text(g, n.name, x, y + 4, c.soft, 11, 'center'); }
    if (m > GATE_FROM) for (const s of this.data.stands) { const [x, y] = this.at({ x: s.end[0], y: s.end[1] }); this.text(g, s.id, x, y + 4, c.soft, 10, 'center'); }
    for (const k of tower.parked) { const s = tower.net.stands.get(k.gate)!, n = tower.net.nodes[tower.net.ways[s.way].from], half = tower.fleet[k.type].lengthM / 2, way = Math.atan2(s.end.x - n.x, s.end.y - n.y); this.plane(g, { x: s.end.x - Math.sin(way) * half, y: s.end.y - Math.cos(way) * half }, way / RAD, half * 2, alpha(c.ink, 0.35), null, 9); }
    const list = tower.flights.filter(f => onGround(f.a) || approachFrame(this.airport.ends[f.plan.runway], f.a.pos).along < 3 || f.stage !== 'final'); this.planes = new Map(list.map(f => [f.a.callsign, this.at({ x: f.a.pos.x * NM_M, y: f.a.pos.y * NM_M })] as [string, [number, number]]).filter(([, [x, y]]) => x > -30 && y > -30 && x < w + 30 && y < h + 30));
    const trace = (p: Path, s: number) => { const out: [number, number][] = []; for (let i = Math.floor(s / 4); i < p.x.length; i += 2) out.push(this.at({ x: p.x[i], y: p.y[i] })); g.beginPath(); out.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); return out; };
    if (overlay?.routes) for (const f of list) if (f.mover && f !== picked && !f.asks && !f.reached && f.stage !== 'landing') { trace(f.mover.path, f.mover.s); g.strokeStyle = alpha(c.ink, 0.5); g.lineWidth = 1.5; g.setLineDash(f.plan.arriving ? [] : [7, 5]); g.stroke(); g.setLineDash([]); }
    this.line = []; if (picked?.mover && !picked.reached) { const q = trace(picked.mover.path, picked.mover.s); g.strokeStyle = alpha(c.mag, overlay?.plan ? 0.3 : 0.6); g.lineWidth = 2.5; g.stroke(); if (!overlay?.plan) this.line = q; }
    if (overlay?.plan) { this.line = trace(overlay.plan.path, overlay.plan.path.cusp ?? overlay.plan.s); g.strokeStyle = c.paper; g.lineWidth = 6; g.stroke(); g.strokeStyle = c.mag; g.lineWidth = 3; g.setLineDash([9, 6]); g.stroke(); g.setLineDash([]); for (const p of overlay.plan.through) { g.beginPath(); g.arc(...this.at(p), 5, 0, 7); g.fillStyle = c.paper; g.fill(); g.strokeStyle = c.mag; g.lineWidth = 2.5; g.stroke(); } }
    for (const f of list) if (f.stage === 'holding') this.bar(g, c, tower, f);
    for (const f of list) { const id = f.a.callsign, at = this.planes.get(id); if (!at) continue; const mine = id === selected, color = mine ? c.mag : c.ink; if (!onGround(f.a)) { const d = clamp(f.a.altitude / 60, 3, 22); this.plane(g, { x: f.a.pos.x * NM_M + d / m, y: f.a.pos.y * NM_M - d / m }, f.a.heading, f.a.perf.lengthM, alpha(c.ink, 0.22), null, 19); }
      this.plane(g, { x: f.a.pos.x * NM_M, y: f.a.pos.y * NM_M }, norm360(f.a.heading), f.a.perf.lengthM, color, c.paper, 19); if (waits(f)) { g.beginPath(); g.arc(...at, Math.max(15, f.a.perf.lengthM * m / 2 + 6), 0, 7); g.strokeStyle = c.amber; g.lineWidth = 2.5; g.stroke(); } }
    // Two aircraft about to meet: a dashed ring soon, a square once they stand nose to nose.
    for (const v of overlay?.meetings ?? []) { const p = this.planes.get(v.a), q = this.planes.get(v.b), red = v.level === 'red', color = red ? c.red : c.amber; for (const at of [p, q]) if (at) { g.strokeStyle = color; g.lineWidth = red ? 3 : 2.5; g.beginPath(); if (red) g.rect(at[0] - 17, at[1] - 17, 34, 34); else { g.setLineDash([4, 3]); g.arc(...at, 18, 0, 7); } g.stroke(); g.setLineDash([]); }
      if (p && q) { g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.strokeStyle = color; g.lineWidth = 1.5; g.setLineDash([4, 4]); g.stroke(); g.setLineDash([]); this.text(g, red ? `tug in ${v.seconds} s` : `meet in ${v.seconds} s`, (p[0] + q[0]) / 2, Math.min(p[1], q[1]) - 26, color, 13, 'center', true); } }
    placeLabels(this.labels, this.planes, SPOTS, LABEL, w, h, 0.3);
    for (const f of list) { const l = this.labels.get(f.a.callsign); if (!l) continue; const [px, py] = this.planes.get(f.a.callsign)!, ex = clamp(px, l.x - 3, l.x + l.w), ey = clamp(py, l.y, l.y + l.h), d = Math.hypot(ex - px, ey - py); if (d > 16) { g.beginPath(); g.moveTo(px + (ex - px) * 11 / d, py + (ey - py) * 11 / d); g.lineTo(ex, ey); g.strokeStyle = alpha(c.ink, 0.45); g.lineWidth = 1; g.stroke(); }
      const mine = f.a.callsign === selected, busy = waits(f), color = mine ? c.mag : busy ? c.ink : c.soft; this.text(g, f.a.callsign, l.x, l.y + 12, color, 12, 'left', mine || busy); this.text(g, this.note(tower, f), l.x, l.y + 25, color, 11); }
    this.scaleBar(g, c); this.text(g, this.data.credit.split(',')[0], w - 10, 18, c.soft, 11, 'right');
  }
  private note(tower: Tower, f: TowerFlight) { return tower.ground && f.told.has('hold') ? 'holding' : f.stage === 'stand' ? `gate ${f.plan.gate}` : f.stage === 'push' ? f.asks ? 'ready to taxi' : 'pushing back' : f.stage === 'final' ? `${Math.max(0, tower.out(f)).toFixed(1)} NM` : f.stage === 'holding' ? f.told.size ? 'cleared' : f.point : f.stage === 'taxi out' ? `to ${f.point}` : f.stage === 'taxi in' || f.stage === 'landing' || f.stage === 'crossing' ? `gate ${f.plan.gate}` : f.stage === 'around' ? 'going around' : f.stage === 'lined up' && f.told.has('takeOff') ? 'cleared' : f.stage; }
  /** The stop bar in front of a waiting aircraft: solid while it must hold, dashed once it is cleared. */
  private bar(g: G, c: Colors, tower: Tower, f: TowerFlight) {
    const r = tower.ahead(f); if (!r) return; const p = f.mover!.path, i = clamp(Math.round(r.hold / 4), 1, p.x.length - 2), [x, y] = this.at({ x: p.x[i], y: p.y[i] }), [x1, y1] = this.at({ x: p.x[i + 1], y: p.y[i + 1] }), [x0, y0] = this.at({ x: p.x[i - 1], y: p.y[i - 1] }), L = Math.hypot(x1 - x0, y1 - y0) || 1, k = Math.max(10, 20 * this.scale) / L, go = f.told.size > 0;
    g.beginPath(); g.moveTo(x - (y1 - y0) * k, y + (x1 - x0) * k); g.lineTo(x + (y1 - y0) * k, y - (x1 - x0) * k); g.strokeStyle = go ? c.ink : c.red; g.lineWidth = 3.5; g.setLineDash(go ? [2, 6] : []); g.stroke(); g.setLineDash([]);
  }
  private plane(g: G, p: Point, heading: number, lengthM: number, fill: string, edge: string | null, least: number) { const [x, y] = this.at(p), L = Math.max(least, lengthM * this.scale); g.save(); g.translate(x, y); g.rotate(heading * RAD); g.scale(L, L); airliner(g); if (edge) { g.strokeStyle = edge; g.lineWidth = 2.5 / L; g.lineJoin = 'round'; g.stroke(); } g.fillStyle = fill; g.fill(); g.restore(); }
  private text(g: G, s: string, x: number, y: number, color: string, size: number, align: CanvasTextAlign = 'left', bold = false) { g.font = `${bold ? '700 ' : ''}${size}px ${FONT}`; g.textAlign = align; g.lineJoin = 'round'; g.strokeStyle = alpha(this.colors.now.paper, 0.8); g.lineWidth = 3; g.strokeText(s, x, y); g.fillStyle = color; g.fillText(s, x, y); }
  private scaleBar(g: G, c: Colors) { const d = [100, 200, 500, 1000].find(v => v * this.scale > 55) ?? 1000, L = d * this.scale, y = this.h - 16; g.strokeStyle = c.ink; g.lineWidth = 1.5; g.beginPath(); g.moveTo(14, y - 5); g.lineTo(14, y); g.lineTo(14 + L, y); g.lineTo(14 + L, y - 5); g.stroke(); this.text(g, d === 1000 ? '1 km' : `${d} m`, 14, y - 9, c.ink, 13); }
}
