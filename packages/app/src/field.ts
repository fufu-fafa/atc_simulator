// The airport map for Tower: taxiways, stands and everyone on the ground. x is east, y is north, in metres.
import { approachFrame, clamp, isTaxiway, NM_M, norm360, onGround, RAD, type Airport, type Arrow, type GroundNet, type Meeting, type Moment, type Path, type Performance, type GroundData, type Point, type Tower, type TowerFlight } from '../../sim/src';
import { Chips, CHIP_H, middle, touch, type Box } from './chips';
import { alpha, fit, FONT, type Colors } from './colors';
import { drawPlane, reachOf, sizeOf } from './planes';
import { drawGround, drawRunway, parkedAt, placeLabels, taxiways, type Label, type Taxiway } from './shapes';

type G = CanvasRenderingContext2D;
const LABEL: [number, number] = [74, 30], SPOTS = [[12, -36], [12, 8], [-86, -36], [-86, 8], [18, -14], [-92, -14], [-37, -46], [-37, 16], [26, -62], [26, 34], [-100, -62], [-100, 34]];
/** Names worth showing at this many pixels per metre, so the map is not full of text. Ground works with them, so it sees them earlier: from the scale in the airport's data. */
const NAME_FROM = 0.3, GATE_FROM = 0.45, /** Pixels from nose to tail for a jet the size of a 737, at least. */ ICON = 20;
/** A taxiway that can come next on the route, and the place and direction in which it begins. */
export interface Pick { label: string; at: Point; heading: number; /** Against the usual flow of traffic: the button says so. */ against?: boolean }
/** Goes behind the name on a button that leads against the usual flow. The second character asks for a plain sign in the colour of the text, and not a picture. */
export const AGAINST = ' \u26a0\ufe0e';
/** What Ground adds to the map: the route being put together and whether it gets there, what can come next, where it has to go, who has a route already, and who is about to meet. */
export interface Overlay { plan: { line: Point[]; done: boolean } | null; picks: Pick[]; /** The waypoint placed before, where a button takes the last step back, and the part of the screen it has to leave free. */ back: { at: Point; clear: Box | null } | null; /** Parts of the map that something else lies on, where a button could not be pressed. */ covers: Box[]; targets: { name: string; at: Point }[]; hasRoute(f: TowerFlight): boolean; meetings: Meeting[] }

export class Field {
  private center: Point = { x: -400, y: 1000 }; private scale = 0.25; private whole = true; follow = false; /** In a replay: keep the aircraft of the moment in view. */ watch = false; private ready = false; private w = 0; private h = 0; private view = [-2000, 2000, -2000, 2000];
  private airport!: Airport; private data!: GroundData; private labels = new Map<string, Label>(); private planes = new Map<string, [number, number]>(); private lines: Taxiway[] = []; private names: { name: string; at: Point; main: boolean }[] = []; /** The usual directions, for the runways in use. */ private arrows: Arrow[] = []; private flow = ''; private overlay: Overlay | null = null; private chips: Box[] = []; private placer = new Chips(); private backChip: Box | null = null;
  constructor(private canvas: HTMLCanvasElement, private colors: { now: Colors }, private on: { select(id: string): void; moved(): void; /** One of the next taxiways was pressed. */ pick(index: number): void; /** The way back was pressed. */ back(): void }) { this.listen(); }
  /** The airport to show. */
  private load(airport: Airport, data: GroundData) {
    if (this.airport === airport) return; this.airport = airport; this.data = data; this.lines = taxiways(data); this.names = []; this.arrows = []; this.flow = ''; const { names, everyM = Infinity } = airport.data.taxi.main, first = new RegExp(names);
    const size = (l: { pts: Point[] }) => l.pts.slice(1).reduce((t, p, i) => t + Math.hypot(p.x - l.pts[i].x, p.y - l.pts[i].y), 0), middle = (q: Point[]) => { const i = Math.floor((q.length - 1) / 2); return { x: (q[i].x + q[i + 1].x) / 2, y: (q[i].y + q[i + 1].y) / 2 }; };
    for (const name of new Set(this.lines.map(l => l.name).filter(isTaxiway))) { const put: Point[] = []; for (const l of this.lines.filter(l => l.name === name).sort((a, b) => size(b) - size(a))) { const at = middle(l.pts); if (put.every(p => Math.hypot(p.x - at.x, p.y - at.y) > everyM)) { put.push(at); this.names.push({ name, at, main: first.test(name) }); } } }
  }
  /** Shows the part of the airport this shift uses. */
  reset(tower: Tower) { this.load(tower.airport, tower.net.data); const box = tower.data.view ? [tower.data.view] : tower.runways.map(r => tower.rules.views[r]), side = (i: number, most: (...v: number[]) => number) => most(...box.map(b => b[i])); this.view = [side(0, Math.min), side(1, Math.max), side(2, Math.min), side(3, Math.max)]; this.ready = false; this.labels.clear(); this.home(); }
  home() { this.whole = true; this.follow = this.watch = false; }
  manualZoom(k: number) { this.manual(); this.zoom(k); }
  /** Where an aircraft is on the screen. */
  where(id: string) { return this.planes.get(id); }
  /** Where a place on the ground is on the screen, and where the middle of one of the next-taxiway buttons is on the ground. */
  onScreen(p: Point) { return this.at(p); }
  chipAt(i: number): Point | null { const v = this.chips[i]; return v?.w ? { x: this.center.x + (v.x + v.w / 2 - this.w / 2) / this.scale, y: this.center.y - (v.y + v.h / 2 - this.h / 2) / this.scale } : null; }
  /** Is its label below it? */
  labelBelow(id: string) { const l = this.labels.get(id), p = this.planes.get(id); return !!l && !!p && l.y > p[1]; }
  private manual() { this.whole = this.follow = this.watch = false; this.on.moved(); }
  private at = (p: Point): [number, number] => [this.w / 2 + (p.x - this.center.x) * this.scale, this.h / 2 - (p.y - this.center.y) * this.scale];
  private zoom(k: number, px = this.w / 2, py = this.h / 2) { const s = clamp(this.scale * k, 0.08, 4), x = this.center.x + (px - this.w / 2) / this.scale, y = this.center.y - (py - this.h / 2) / this.scale; this.scale = s; this.center = { x: x - (px - this.w / 2) / s, y: y + (py - this.h / 2) / s }; }
  private hit(x: number, y: number) {
    let best: string | null = null, gap = 22; for (const [id, [px, py]] of this.planes) { const d = Math.hypot(px - x, py - y); if (d < gap) { gap = d; best = id; } } if (best) return best;
    for (const l of this.labels.values()) if (x > l.x - 4 && x < l.x + l.w && y > l.y - 4 && y < l.y + l.h + 4) return l.id; return null;
  }
  private listen() {
    const c = this.canvas, pts = new Map<number, [number, number]>(); let gap = 0, start: [number, number] | null = null, moved = false;
    c.addEventListener('pointerdown', e => { if (e.button) return; pts.set(e.pointerId, [e.offsetX, e.offsetY]); try { c.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } gap = 0; moved = pts.size > 1; start = [e.offsetX, e.offsetY]; });
    c.addEventListener('pointermove', e => {
      const old = pts.get(e.pointerId); if (!old) return; if (!moved && start && Math.hypot(e.offsetX - start[0], e.offsetY - start[1]) < 7) return; moved = true; pts.set(e.pointerId, [e.offsetX, e.offsetY]);
      if (pts.size === 1) { this.manual(); this.center = { x: this.center.x - (e.offsetX - old[0]) / this.scale, y: this.center.y + (e.offsetY - old[1]) / this.scale }; return; }
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) { this.manual(); this.zoom(d / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); } gap = d;
    });
    c.addEventListener('pointerup', e => { pts.delete(e.pointerId); gap = 0; if (moved) return;
      const x = e.offsetX, y = e.offsetY, on = (v: Box, edge: number) => x > v.x - edge && x < v.x + v.w + edge && y > v.y - edge && y < v.y + v.h + edge; if (this.backChip && on(this.backChip, 3)) { this.on.back(); return; } const chip = this.chips.findIndex(v => on(v, 5)); if (chip >= 0) { this.on.pick(chip); return; } const id = this.hit(x, y); if (id) this.on.select(id); }); c.addEventListener('pointercancel', e => { pts.delete(e.pointerId); gap = 0; });
    c.addEventListener('wheel', e => { e.preventDefault(); this.manual(); this.zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
  }
  /** The aircraft of a replayed moment, ringed, and for a pair the distance between them now. */
  private focus(g: G, c: Colors, tower: Tower, m: Moment) {
    const ids = [m.a, m.b].filter((id): id is string => !!id), at = ids.map(id => this.planes.get(id)); g.strokeStyle = c.mag; g.lineWidth = 2.5;
    for (const p of at) if (p) { g.beginPath(); g.arc(p[0], p[1], 26, 0, 7); g.stroke(); }
    const [p, q] = at, a = tower.find(m.a)?.a, b = m.b ? tower.find(m.b)?.a : undefined; if (!p || !q || !a || !b) return;
    g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.setLineDash([2, 5]); g.stroke(); g.setLineDash([]);
    const d = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y); this.text(g, d < 1 ? `${Math.round(d * NM_M / 10) * 10} m apart` : `${d.toFixed(1)} NM apart`, (p[0] + q[0]) / 2, Math.max(p[1], q[1]) + 44, c.mag, 13, 'center', true);
  }
  /** The usual direction of traffic as small arrows along the taxiways. They turn round with the runways in use. */
  private directions(g: G, c: Colors, net: GroundNet, runways: string[]) {
    const m = this.scale, now = runways.join(' '); if (now !== this.flow) { this.flow = now; this.arrows = net.arrows(runways, this.names.filter(n => n.main).map(n => n.at)); }
    const wide = clamp(11 * m, 3.4, 8), long = wide * 0.6; g.beginPath();
    for (const { at, heading, from } of this.arrows) { if (m < from) continue; const [x, y] = this.at(at); if (x < -9 || y < -9 || x > this.w + 9 || y > this.h + 9) continue; const s = Math.sin(heading * RAD), k = Math.cos(heading * RAD), point = (ahead: number, right: number): [number, number] => [x + s * ahead + k * right, y - k * ahead + s * right]; g.moveTo(...point(-long, -wide)); g.lineTo(...point(long, 0)); g.lineTo(...point(-long, wide)); }
    g.strokeStyle = alpha(c.ink, 0.6); g.lineWidth = clamp(3 * m, 1.4, 2.4); g.stroke();
  }
  private ease(center: Point, want: number, dt: number) { const k = this.ready ? 1 - Math.exp(-dt * 2.5) : 1; this.ready = true; this.scale *= (want / this.scale) ** k; this.center = { x: this.center.x + (center.x - this.center.x) * k, y: this.center.y + (center.y - this.center.y) * k }; }

  draw(tower: Tower, selected: string | null, waits: (f: TowerFlight) => boolean, dt: number, overlay: Overlay | null = null, moment: Moment | null = null) {
    this.overlay = overlay;
    const { g, w, h } = fit(this.canvas), c = this.colors.now; this.w = w; this.h = h; if (!w || !h) return; const picked = tower.find(selected);
    const pair = moment ? [moment.a, moment.b].map(id => id ? tower.find(id) : undefined).filter((f): f is TowerFlight => !!f).map(f => ({ x: f.a.pos.x * NM_M, y: f.a.pos.y * NM_M })) : [];
    if (this.watch && pair.length) { const xs = pair.map(p => p.x), ys = pair.map(p => p.y), x0 = Math.min(...xs) - 350, x1 = Math.max(...xs) + 350, y0 = Math.min(...ys) - 350, y1 = Math.max(...ys) + 350; this.ease({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, clamp(Math.min(w / (x1 - x0), (h - 60) / (y1 - y0)), 0.08, 1.2), dt); }
    else if (this.follow && picked) this.ease({ x: picked.a.pos.x * NM_M, y: picked.a.pos.y * NM_M }, 0.9, dt); else if (this.whole) { const [x0, x1, y0, y1] = this.view; this.ease({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, Math.min(w / (x1 - x0), (h - 60) / (y1 - y0)), dt); }
    const m = this.scale; g.fillStyle = c.land; g.fillRect(0, 0, w, h); g.lineJoin = g.lineCap = 'round';
    drawGround(g, c, this.data, this.lines, this.at, m); if (overlay) this.directions(g, c, tower.net, tower.runways);
    for (const r of this.airport.data.runways) { const [p, q] = r.ends.map(e => { const v = this.airport.proj.toXY(e.lat, e.lon); return this.at({ x: v.x * NM_M, y: v.y * NM_M }); }), len = Math.hypot(q[0] - p[0], q[1] - p[1]), ang = Math.atan2(q[1] - p[1], q[0] - p[0]), real = r.widthM * m; drawRunway(g, c, p[0], p[1], len, ang, real, Math.max(3, real), m, r.ends.map(e => e.displacedM ?? 0));
      for (const [i, at, dir] of [[0, p, -1], [1, q, 1]] as const) this.text(g, r.ends[i].id, at[0] + Math.cos(ang) * 22 * dir, at[1] + Math.sin(ang) * 22 * dir + 5, c.ink, 14, 'center', true); }
    const { from } = this.airport.data.taxi.main; for (const n of this.names) { if (m < (overlay ? from * (n.main ? 1 : 1.5) : n.main ? NAME_FROM : Infinity)) continue; const [x, y] = this.at(n.at); this.text(g, n.name, x, y + 4, c.soft, 11, 'center'); }
    if (m > GATE_FROM) for (const s of this.data.stands) { const [x, y] = this.at({ x: s.end[0], y: s.end[1] }); this.text(g, s.id, x, y + 4, c.soft, 10, 'center'); }
    for (const k of tower.parked) { const p = parkedAt(tower, k); this.plane(g, p.at, p.heading, p.perf, alpha(c.ink, 0.45), null, 12); }
    const list = tower.flights.filter(f => onGround(f.a) || approachFrame(this.airport.ends[f.plan.runway], f.a.pos).along < 3 || f.stage !== 'final'); this.planes = new Map(list.map(f => [f.a.callsign, this.at({ x: f.a.pos.x * NM_M, y: f.a.pos.y * NM_M })] as [string, [number, number]]).filter(([, [x, y]]) => x > -30 && y > -30 && x < w + 30 && y < h + 30));
    const trace = (p: Path, s: number) => { const out: [number, number][] = []; for (let i = Math.floor(s / 4); i < p.x.length; i += 2) out.push(this.at({ x: p.x[i], y: p.y[i] })); g.beginPath(); out.forEach((q, i) => i ? g.lineTo(...q) : g.moveTo(...q)); return out; };
    if (overlay) for (const f of list) if (f.mover && f !== picked && overlay.hasRoute(f) && !f.reached) { trace(f.mover.path, f.mover.s); g.strokeStyle = alpha(c.ink, 0.5); g.lineWidth = 1.5; g.setLineDash(f.plan.arriving ? [] : [7, 5]); g.stroke(); g.setLineDash([]); }
    if (picked?.mover && !picked.reached && (!overlay || overlay.hasRoute(picked))) { trace(picked.mover.path, picked.mover.s); g.strokeStyle = alpha(c.mag, overlay?.plan ? 0.3 : 0.6); g.lineWidth = 2.5; g.stroke(); }
    if (overlay?.plan) { g.beginPath(); overlay.plan.line.forEach((p, i) => { const v = this.at(p); i ? g.lineTo(...v) : g.moveTo(...v); }); g.strokeStyle = c.paper; g.lineWidth = 7; g.stroke(); g.strokeStyle = c.mag; g.lineWidth = 3.5; if (!overlay.plan.done) g.setLineDash([9, 6]); g.stroke(); g.setLineDash([]); }
    for (const f of list) if (f.stage === 'holding') this.bar(g, c, tower, f);
    for (const f of list) { const id = f.a.callsign, at = this.planes.get(id); if (!at) continue; const mine = id === selected, color = mine ? c.mag : c.ink; if (!onGround(f.a)) { const d = clamp(f.a.altitude / 60, 3, 22); this.plane(g, { x: f.a.pos.x * NM_M + d / m, y: f.a.pos.y * NM_M - d / m }, f.a.heading, f.a.perf, alpha(c.ink, 0.22), null, ICON); }
      this.plane(g, { x: f.a.pos.x * NM_M, y: f.a.pos.y * NM_M }, norm360(f.a.heading), f.a.perf, color, c.paper, ICON); if (waits(f)) { g.beginPath(); g.arc(...at, Math.max(15, this.reach(f) + 6), 0, 7); g.strokeStyle = c.amber; g.lineWidth = 2.5; g.stroke(); } }
    // Two aircraft about to meet: a dashed ring soon, a square once they stand nose to nose.
    for (const v of overlay?.meetings ?? []) { const p = this.planes.get(v.a), q = this.planes.get(v.b), red = v.level === 'red', color = red ? c.red : c.amber; for (const at of [p, q]) if (at) { g.strokeStyle = color; g.lineWidth = red ? 3 : 2.5; g.beginPath(); if (red) g.rect(at[0] - 17, at[1] - 17, 34, 34); else { g.setLineDash([4, 3]); g.arc(...at, 18, 0, 7); } g.stroke(); g.setLineDash([]); }
      if (p && q) { g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.strokeStyle = color; g.lineWidth = 1.5; g.setLineDash([4, 4]); g.stroke(); g.setLineDash([]); this.text(g, red ? `tug in ${v.seconds} s` : `meet in ${v.seconds} s`, (p[0] + q[0]) / 2, Math.min(p[1], q[1]) - 26, color, 13, 'center', true); } }
    if (moment) this.focus(g, c, tower, moment);
    placeLabels(this.labels, this.planes, SPOTS, LABEL, w, h, 0.3, id => this.reach(tower.find(id)));
    for (const f of list) { const l = this.labels.get(f.a.callsign); if (!l) continue; const [px, py] = this.planes.get(f.a.callsign)!, ex = clamp(px, l.x - 3, l.x + l.w), ey = clamp(py, l.y, l.y + l.h), d = Math.hypot(ex - px, ey - py), from = Math.max(11, this.reach(f)); if (d > from + 5) { g.beginPath(); g.moveTo(px + (ex - px) * from / d, py + (ey - py) * from / d); g.lineTo(ex, ey); g.strokeStyle = alpha(c.ink, 0.45); g.lineWidth = 1; g.stroke(); }
      const mine = f.a.callsign === selected, busy = waits(f), color = mine ? c.mag : busy ? c.ink : c.soft; this.text(g, f.a.callsign, l.x, l.y + 12, color, 12, 'left', mine || busy); this.text(g, this.note(tower, f), l.x, l.y + 25, color, 11); }
    // Holding points can be so close together that their names have to go to different sides.
    const names: Box[] = []; if (overlay) for (const t of overlay.targets) { const [x, y] = this.at(t.at); g.font = `700 14px ${FONT}`; const wide = g.measureText(t.name).width, spots = [[0, -17], [0, 28], [wide / 2 + 16, 5], [-wide / 2 - 16, 5]].map(([dx, dy]) => ({ x: x + dx - wide / 2, y: y + dy - 11, w: wide, h: 13 })), name = spots.find(s => !names.some(o => touch(s, o, 0))) ?? spots[0]; names.push(name); g.beginPath(); g.arc(x, y, 11, 0, 7); g.strokeStyle = c.paper; g.lineWidth = 6; g.stroke(); g.strokeStyle = c.mag; g.lineWidth = 2.5; g.stroke(); this.text(g, t.name, name.x, name.y + 11, c.mag, 14, 'left', true); }
    this.choices(g, c, overlay?.picks ?? [], overlay?.back ?? null, overlay?.covers ?? [], (overlay?.targets ?? []).map(t => this.at(t.at)), picked && this.planes.get(picked.a.callsign));
    this.scaleBar(g, c); this.text(g, this.data.credit.split(',')[0], w - 10, 18, c.soft, 11, 'right');
  }
  /** The next taxiways as buttons, each a little way along the taxiway it stands for. */
  private choices(g: G, c: Colors, picks: Pick[], back: Overlay['back'], covers: Box[], targets: [number, number][], plane?: [number, number]) {
    const taken: Box[] = [...covers, ...plane ? [{ x: plane[0] - 15, y: plane[1] - 15, w: 30, h: 30 }] : []]; g.font = `700 13px ${FONT}`;
    // The way back keeps its place on the waypoint, or as near to it as there is room, and the others make way for it.
    this.backChip = null; if (back) { const [x, y] = this.at(back.at), w = g.measureText('← Back').width + 16, h = CHIP_H, busy = back.clear ? [...taken, back.clear] : taken; if (x > -w && y > -h && x < this.w + w && y < this.h + h) { const spots = [[0, 0], [0, 34], [0, -34], [-70, 0], [70, 0], [-60, 34], [60, 34], [-60, -34], [60, -34], [0, 64], [0, -64], [-110, 0], [110, 0], [0, 96], [0, -96], [0, 130], [0, -130]].map(([dx, dy]) => ({ x: clamp(x + dx - w / 2, 4, this.w - w - 4), y: clamp(y + dy - h / 2, 4, this.h - h - 4), w, h })); this.backChip = spots.find(v => !busy.some(o => touch(v, o))) ?? spots[0]; taken.push(this.backChip); } }
    if (back?.clear) taken.push(back.clear); const says = (p: Pick) => p.label + (p.against ? AGAINST : ''), color = (p: Pick) => p.against ? c.amber : c.mag, seen = picks.map((p, i) => ({ id: p.label, i, at: this.at(p.at), heading: p.heading, w: g.measureText(says(p)).width + 16, color: color(p) })).filter(({ at: [x, y] }) => x > -20 && y > -20 && x < this.w + 20 && y < this.h + 20);
    const boxes = this.placer.place(seen.map(({ id, at: [x, y], heading, w }) => ({ id, x, y, heading, w })), taken, targets.map(([x, y]) => ({ x: x - 13, y: y - 30, w: 26, h: 43 })), this.w, this.h); this.chips = picks.map(() => ({ x: -99, y: -99, w: 0, h: 0 }));
    seen.forEach((p, k) => { this.chips[p.i] = boxes[k]; g.beginPath(); g.moveTo(...p.at); g.lineTo(...middle(boxes[k])); g.strokeStyle = p.color; g.lineWidth = 1.5; g.stroke(); g.beginPath(); g.arc(...p.at, 3, 0, 7); g.fillStyle = p.color; g.fill(); });
    const b = this.backChip; if (b) { g.beginPath(); g.roundRect(b.x, b.y, b.w, b.h, 6); g.fillStyle = c.paper; g.fill(); g.strokeStyle = c.soft; g.lineWidth = 1.5; g.stroke(); g.font = `13px ${FONT}`; g.textAlign = 'center'; g.fillStyle = c.ink; g.fillText('← Back', b.x + b.w / 2, b.y + 18); }
    picks.forEach((p, i) => { const v = this.chips[i]; if (!v.w) return; g.beginPath(); g.roundRect(v.x, v.y, v.w, v.h, 6); g.fillStyle = c.paper; g.fill(); if (p.against) { g.fillStyle = alpha(c.amber, 0.16); g.fill(); } g.strokeStyle = color(p); g.lineWidth = 2; g.stroke(); g.font = `700 13px ${FONT}`; g.textAlign = 'center'; g.fillStyle = p.against ? c.amber : c.ink; g.fillText(says(p), v.x + v.w / 2, v.y + 18); });
  }
  private note(tower: Tower, f: TowerFlight) { return tower.ground && f.told.has('hold') ? 'holding' : f.stage === 'stand' ? `gate ${f.plan.gate}` : f.stage === 'push' ? f.asks ? 'ready to taxi' : 'pushing back' : f.stage === 'final' ? `${Math.max(0, tower.out(f)).toFixed(1)} NM` : f.stage === 'holding' ? f.told.size ? 'cleared' : f.point : f.stage === 'taxi out' ? `to ${f.point}` : f.stage === 'taxi in' || f.stage === 'landing' || f.stage === 'crossing' ? `gate ${f.plan.gate}` : f.stage === 'around' ? 'going around' : f.stage === 'lined up' && f.told.has('takeOff') ? 'cleared' : f.stage; }
  /** The stop bar in front of a waiting aircraft: solid while it must hold, dashed once it is cleared. */
  private bar(g: G, c: Colors, tower: Tower, f: TowerFlight) {
    const r = tower.ahead(f); if (!r) return; const p = f.mover!.path, i = clamp(Math.round(r.hold / 4), 1, p.x.length - 2), [x, y] = this.at({ x: p.x[i], y: p.y[i] }), [x1, y1] = this.at({ x: p.x[i + 1], y: p.y[i + 1] }), [x0, y0] = this.at({ x: p.x[i - 1], y: p.y[i - 1] }), L = Math.hypot(x1 - x0, y1 - y0) || 1, k = Math.max(10, 20 * this.scale) / L, go = f.told.size > 0;
    g.beginPath(); g.moveTo(x - (y1 - y0) * k, y + (x1 - x0) * k); g.lineTo(x + (y1 - y0) * k, y - (x1 - x0) * k); g.strokeStyle = go ? c.ink : c.red; g.lineWidth = 3.5; g.setLineDash(go ? [2, 6] : []); g.stroke(); g.setLineDash([]);
  }
  /** How far a flight's drawing reaches from its middle, in pixels. */
  reach(f?: TowerFlight) { return f ? reachOf(f.a.perf, sizeOf(f.a.perf, this.scale, ICON)) : 0; }
  private plane(g: G, p: Point, heading: number, perf: Performance, fill: string, edge: string | null, least: number) { const [x, y] = this.at(p); drawPlane(g, perf.type, x, y, heading, sizeOf(perf, this.scale, least), fill, { edge, seams: this.colors.now.paper }); }
  private text(g: G, s: string, x: number, y: number, color: string, size: number, align: CanvasTextAlign = 'left', bold = false) { g.font = `${bold ? '700 ' : ''}${size}px ${FONT}`; g.textAlign = align; g.lineJoin = 'round'; g.strokeStyle = alpha(this.colors.now.paper, 0.8); g.lineWidth = 3; g.strokeText(s, x, y); g.fillStyle = color; g.fillText(s, x, y); }
  private scaleBar(g: G, c: Colors) { const d = [100, 200, 500, 1000].find(v => v * this.scale > 55) ?? 1000, L = d * this.scale, y = this.h - 16; g.strokeStyle = c.ink; g.lineWidth = 1.5; g.beginPath(); g.moveTo(14, y - 5); g.lineTo(14, y); g.lineTo(14 + L, y); g.lineTo(14 + L, y - 5); g.stroke(); this.text(g, d === 1000 ? '1 km' : `${d} m`, 14, y - 9, c.ink, 13); }
}
