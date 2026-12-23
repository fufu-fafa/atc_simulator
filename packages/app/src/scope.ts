import { aboveWake, centre, distance, established, onGround, bearing, approachFrame, clamp, fromFrame, move, norm360, NM_M, RAD, reach, strength, trend, type Aircraft, type Cell, type Airport, type Alert, type Flight, type GroundData, type Moment, type Performance, type Point, type RadarGround, type Shift } from '../../sim/src';
import { alpha, fit, FONT, type Colors } from './colors';
import { drawPlane, reachOf, sizeOf } from './planes';
import { drawGround, drawRunway, parkedAt, placeLabels, taxiways, type Label, type Taxiway } from './shapes';

export interface Trail { pos: Point; alt: number; along: number; time: number; heading: number }
export interface View { shift: Shift; /** Who taxies, and where. */ ground: RadarGround; trails: Map<string, Trail[]>; selected: string | null; draftHeading: number | null; /** In a replay: the moment being watched. */ moment?: Moment | null; /** In a lesson: a place to aim for. */ mark?: { at: Point; text: string } | null }
/** What the player did on the map. */
export interface ScopeEvents { select(id: string): void; heading(id: string, trueDeg: number, done: boolean): void; direct(fix: string): void; hold(fix: string): void; approach(runway: string): void; tower(id: string): void; moved(): void }
const LABEL_W = 92, LABEL_H = 46, SPOTS = [[16, -54], [16, 12], [-108, -54], [-108, 12], [24, -22], [-116, -22], [-46, -66], [-46, 18], [40, -84], [40, 40], [-132, -84], [-132, 40]];
/** Zoomed in further than this, aircraft move smoothly and are drawn larger. */
const CLOSE = 55;
/** Taxiways and terminals fade in between these two zooms, in pixels per NM. Further out they would only be clutter. */
const GROUND_FROM = 90, GROUND_FULL = 160, /** Taxiing aircraft have their names from this zoom on. */ GROUND_NAMES = 260, /** All of it lies within this many NM of the middle of the airport. */ GROUND_NM = 2.2, /** Exits are marked this far out, or at their fix if that is nearer. */ EXIT_NM = 36;
type G = CanvasRenderingContext2D;

/** The map: x is east, y is north, in NM. scale is pixels per NM. */
/** An arrival on final that has asked for Tower and not been handed over yet. */
const waitsForTower = (f: Flight) => !f.exit && !f.tower && f.asked && established(f.a);
/** Players who ask for less motion see the red without the blinking. */
const still = matchMedia('(prefers-reduced-motion: reduce)');
export class Scope {
  center: Point = { x: 0, y: 0 }; scale = 7; follow = false; private ready = false; private whole = true;
  /** In a replay: keep the aircraft of the moment in view. */ watch = false;
  private labels = new Map<string, Label>(); private planes = new Map<string, [number, number]>(); private runways: string[] = []; private exits: { id: string; at: Point; way: number }[] = []; private line: { id: string; x: number; y: number } | null = null;
  private airport!: Airport; private ground!: GroundData; private coast: Point[][] = []; private lines: Taxiway[] = []; private w = 0; private h = 0;
  constructor(private canvas: HTMLCanvasElement, private colors: { now: Colors }, private on: ScopeEvents) { this.listen(); }
  /** The airport to show. */
  load(airport: Airport, coast: number[][][], ground: GroundData) { if (this.airport === airport) return; this.airport = airport; this.ground = ground; this.coast = coast.map(r => r.map(([lat, lon]) => airport.proj.toXY(lat, lon))); this.lines = taxiways(ground); }
  private at = (p: Point): [number, number] => [this.w / 2 + (p.x - this.center.x) * this.scale, this.h / 2 - (p.y - this.center.y) * this.scale];
  zoom(k: number, px = this.w / 2, py = this.h / 2) {
    const s = clamp(this.scale * k, 2, 900), x = this.center.x + (px - this.w / 2) / this.scale, y = this.center.y - (py - this.h / 2) / this.scale;
    this.scale = s; this.center = { x: x - (px - this.w / 2) / s, y: y + (py - this.h / 2) / s };
  }
  /** The whole airspace: every entry point and the runways. */
  home() { this.whole = true; this.follow = this.watch = false; }
  manualZoom(k: number) { this.manual(); this.zoom(k); }
  private manual() { this.whole = this.follow = this.watch = false; this.on.moved(); }
  private hit(x: number, y: number): { plane: string; label: boolean } | { fix: string } | { runway: string } | null {
    let best: string | null = null, gap = 20; for (const [id, [px, py]] of this.planes) { const d = Math.hypot(px - x, py - y); if (d < gap) { gap = d; best = id; } } if (best) return { plane: best, label: false };
    for (const l of this.labels.values()) if (x > l.x - 4 && x < l.x + l.w && y > l.y - 4 && y < l.y + l.h + 4) return { plane: l.id, label: true };
    for (const e of this.exits) { const [ex, ey] = this.at(e.at); if (Math.hypot(ex - x, ey - y) < 22) return { fix: e.id }; }
    for (const b of this.airport.data.beacons) { const [bx, by] = this.at(this.airport.proj.toXY(b.lat, b.lon)); if (Math.hypot(bx - x, by - y) < 18 || x > bx && x < bx + 40 && Math.abs(y - by) < 12) return { fix: b.id }; }
    const p = { x: this.center.x + (x - this.w / 2) / this.scale, y: this.center.y - (y - this.h / 2) / this.scale }; let near: string | null = null, side = 12 / this.scale;
    for (const r of this.runways) { const f = approachFrame(this.airport.ends[r], p); if (f.along > -2.2 && f.along < 22 && Math.abs(f.lateral) < side) { side = Math.abs(f.lateral); near = r; } }
    return near ? { runway: near } : null;
  }
  private listen() {
    const c = this.canvas, pts = new Map<number, [number, number]>(); let gap = 0, held = 0, start: { x: number; y: number; hit: ReturnType<Scope['hit']>; moved: boolean; done: boolean } | null = null;
    const angle = (id: string, x: number, y: number) => { const [px, py] = this.planes.get(id)!; return norm360(Math.atan2(x - px, py - y) / RAD); };
    c.addEventListener('pointerdown', e => {
      if (e.button) return; pts.set(e.pointerId, [e.offsetX, e.offsetY]); try { c.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } gap = 0; clearTimeout(held);
      if (pts.size > 1) { start = null; this.line = null; return; }
      const hit = this.hit(e.offsetX, e.offsetY), s: NonNullable<typeof start> = { x: e.offsetX, y: e.offsetY, hit, moved: false, done: false }; start = s;
      if (hit && 'fix' in hit) held = window.setTimeout(() => { if (start === s && !s.moved) { s.done = true; this.on.hold(hit.fix); } }, 550);
    });
    c.addEventListener('pointermove', e => {
      const old = pts.get(e.pointerId); if (!old) return;
      pts.set(e.pointerId, [e.offsetX, e.offsetY]);
      if (pts.size === 1) {
        if (start && !start.moved) { if (Math.hypot(e.offsetX - start.x, e.offsetY - start.y) < 7) return; start.moved = true; clearTimeout(held); }
        const h = start?.hit;
        if (h && 'plane' in h && this.planes.has(h.plane)) { if (!h.label) { this.line = { id: h.plane, x: e.offsetX, y: e.offsetY }; this.on.heading(h.plane, angle(h.plane, e.offsetX, e.offsetY), false); } return; }
        this.manual(); const dx = e.offsetX - old[0], dy = e.offsetY - old[1]; this.center = { x: this.center.x - dx / this.scale, y: this.center.y + dy / this.scale };
      } else { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) { this.manual(); this.zoom(d / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); } gap = d; }
    });
    const up = (e: PointerEvent, cancelled = false) => {
      const s = start, h = s?.hit; pts.delete(e.pointerId); gap = 0; clearTimeout(held); start = null; this.line = null; if (!s || s.done || cancelled) return;
      if (h && 'plane' in h) { if (!s.moved) this.on.select(h.plane); else if (h.label) { if (Math.abs(e.offsetX - s.x) > 40) this.on.tower(h.plane); } else if (this.planes.has(h.plane)) this.on.heading(h.plane, angle(h.plane, e.offsetX, e.offsetY), true); }
      else if (h && !s.moved) 'fix' in h ? this.on.direct(h.fix) : this.on.approach(h.runway);
    };
    c.addEventListener('pointerup', e => up(e)); c.addEventListener('pointercancel', e => up(e, true));
    c.addEventListener('wheel', e => { e.preventDefault(); this.manual(); this.zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
  }
  /** Keep one aircraft and its runway in view, closing in as it gets nearer. */
  private track(f: Flight, pos: Point, along: number, dt: number) {
    const a = f.a, end = this.airport.ends[a.cleared.approach ?? f.runway], near = fromFrame(end, along < 0.15 ? -2.1 : -1.2, 0);
    const x0 = Math.min(pos.x, near.x), x1 = Math.max(pos.x, near.x), y0 = Math.min(pos.y, near.y), y1 = Math.max(pos.y, near.y);
    const pad = Math.min(90, this.w * 0.17), want = clamp(Math.min((this.w - 2 * pad) / Math.max(1.2, x1 - x0), (this.h - 56 - 2 * Math.min(46, this.h * 0.14)) / Math.max(1, y1 - y0)), 3, 300);
    this.ease({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 - 22 / want }, want, dt);
  }
  /** These points in the middle of the map, with at least 8 NM round them. */
  private frame(points: Point[], dt: number) {
    const xs = points.map(p => p.x), ys = points.map(p => p.y), x0 = Math.min(...xs) - 8, x1 = Math.max(...xs) + 8, y0 = Math.min(...ys) - 8, y1 = Math.max(...ys) + 8;
    this.ease({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, clamp(Math.min(this.w / (x1 - x0), (this.h - 60) / (y1 - y0)), 3, 40), dt);
  }
  private ease(center: Point, want: number, dt: number) {
    const k = this.ready ? 1 - Math.exp(-dt * 2.2) : 1; this.ready = true; this.scale *= (want / this.scale) ** k;
    this.center = { x: this.center.x + (center.x - this.center.x) * k, y: this.center.y + (center.y - this.center.y) * k };
  }
  reset() { this.ready = false; this.labels.clear(); this.planes.clear(); this.home(); }

  draw(v: View, dt: number) {
    const { g, w, h } = fit(this.canvas), c = this.colors.now, shift = v.shift; this.w = w; this.h = h;
    if (!w || !h) return;
    const picked = shift.find(v.selected); this.runways = shift.shownRunways;
    this.exits = this.airport.arrivals!.departures.exits.filter(e => shift.data.departures?.exits[e.id]).map(e => { const b = this.airport.beacons[e.beacon], way = bearing({ x: 0, y: 0 }, b); return { id: e.beacon, at: move({ x: 0, y: 0 }, way, Math.min(EXIT_NM, distance({ x: 0, y: 0 }, b))), way }; }); const { view, mapCredit } = this.airport.data;
    const pair = v.moment ? [v.moment.a, v.moment.b].map(id => id && shift.find(id)).filter((f): f is Flight => !!f).map(f => v.ground.place(f).pos) : [];
    if (this.watch && pair.length) this.frame(pair, dt); else if (this.follow && picked) this.track(picked, v.ground.place(picked).pos, shift.frame(picked).along, dt); else if (this.whole) this.ease(view, Math.min(w / view.widthNm, (h - 30) / view.heightNm), dt);
    const close = this.scale > CLOSE;
    g.fillStyle = c.sea; g.fillRect(0, 0, w, h);
    g.beginPath(); for (const r of this.coast) { r.forEach((p, i) => { const [x, y] = this.at(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); }
    g.fillStyle = c.land; g.fill(); g.strokeStyle = c.coast; g.lineWidth = 1.2; g.stroke();
    const [ax, ay] = this.at({ x: 0, y: 0 }), size = GROUND_NM * this.scale, inView = ax > -size && ax < w + size && ay > -size && ay < h + size, detail = inView ? clamp((this.scale - GROUND_FROM) / (GROUND_FULL - GROUND_FROM), 0, 1) : 0;
    if (detail) { g.save(); g.globalAlpha = detail; drawGround(g, c, this.ground, this.lines, p => this.at({ x: p.x / NM_M, y: p.y / NM_M }), this.scale / NM_M); g.restore(); }
    for (const s of shift.storms) this.storm(g, c, s, shift.time);
    this.rings(g, c); this.terrain(g, c); for (const r of this.runways) this.final(g, c, r, this.airport.arrivals?.approaches[r]?.kind === 'ILS' && !this.runways.some(o => aboveWake(this.airport, r, o))); this.beacons(g, c); this.gates(g, c, picked?.exit);
    for (const r of this.airport.data.runways) this.runway(g, c, r.ends.map(e => this.airport.proj.toXY(e.lat, e.lon)), r.ends.map(e => e.id), r.widthM, r.ends.map(e => e.displacedM ?? 0));
    for (const n of this.airport.data.neighbours) { const p = n.ends.map(e => this.airport.proj.toXY(e.lat, e.lon)); this.runway(g, c, p, this.scale > 40 ? n.ends.map(e => e.id) : [], n.widthM); if (n.label && this.scale > 5 && this.scale < 70) { const [x, y] = this.at({ x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 }); this.text(g, n.name, x, y + 18, c.soft, 11, 'center'); } }
    // The radar picture refreshes every sweep; zoomed in close, aircraft move smoothly instead.
    const seen = shift.flights.map(f => { const trail = v.trails.get(f.a.callsign) ?? [], last = trail[trail.length - 1], at = v.ground.place(f), now = close || !last; return { f, trail, pos: now ? at.pos : last.pos, heading: now ? at.heading : last.heading, alt: last?.alt ?? f.a.altitude, gate: at.gate }; });
    if (detail) { g.save(); g.globalAlpha = detail; this.taxiing(g, c, v.ground); g.restore(); }
    this.planes = new Map(seen.map(s => [s.f.a.callsign, this.at(s.pos)]));
    for (const a of shift.alerts) this.pair(g, c, a);
    if (v.moment) this.focus(g, c, shift, v.moment);
    for (const s of seen) this.trail(g, c, s.trail, s.f.a.callsign === v.selected, close);
    for (const f of shift.flights) if (f.storm) this.way(g, c, f, String(shift.magnetic(f.storm.heading)).padStart(3, '0'));
    if (picked) this.intent(g, c, picked, v.draftHeading); if (v.mark) this.aim(g, c, v.mark);
    for (const s of seen) { const level = levelOf(shift.alerts, s.f.a.callsign); this.plane(g, c, s.f.a, s.pos, s.heading, s.f.a.callsign === v.selected, level, close, waitsForTower(s.f)); }
    placeLabels(this.labels, this.planes, SPOTS, [LABEL_W, LABEL_H], this.w, this.h); for (const s of seen) this.label(g, c, s.f, s.alt, s.gate, s.f.a.callsign === v.selected, levelOf(shift.alerts, s.f.a.callsign));
    this.bar(g, c); if (detail || mapCredit) this.text(g, mapCredit ?? this.ground.credit.split(',')[0], w - 10, 18, c.soft, 11, 'right');
  }
  private text(g: G, s: string, x: number, y: number, color: string, size = 13, align: CanvasTextAlign = 'left', bold = false) {
    g.font = `${bold ? '700 ' : ''}${size}px ${FONT}`; g.textAlign = align; g.lineJoin = 'round';
    g.strokeStyle = alpha(this.colors.now.paper, 0.75); g.lineWidth = 3; g.strokeText(s, x, y); g.fillStyle = color; g.fillText(s, x, y);
  }
  private rings(g: G, c: Colors) {
    const step = this.scale > 14 ? 5 : 10; if (this.scale > 70) return;
    g.lineWidth = 1; const [x, y] = this.at({ x: 0, y: 0 });
    for (let r = step; r <= 60; r += step) { g.strokeStyle = alpha(c.ink, 0.16); g.beginPath(); g.arc(x, y, r * this.scale, 0, 7); g.stroke();
      if (r % 10 === 0) { const [lx, ly] = this.at(move({ x: 0, y: 0 }, 200, r)); g.font = `13px ${FONT}`; g.textAlign = 'center'; g.fillStyle = alpha(c.ink, 0.6); g.fillText(`${r} NM`, lx, ly + 4); } }
  }
  /** A storm cell: hatched where crews will not go, with the rain around it, and dashed where it will be in ten minutes. */
  private storm(g: G, c: Colors, s: Cell, t: number) {
    const outline = (at: number, grow = 1) => { const m = centre(s, at); g.beginPath(); for (let a = 0; a < 360; a += 10) g.lineTo(...this.at(move(m, a, reach(s, at, a) * grow))); g.closePath(); }, now = strength(s, t), [x, y] = this.at(centre(s, t)), R = s.radiusNm * now * this.scale * 1.5, later = t + 600;
    if (strength(s, later) > 0.1) { outline(later); g.setLineDash([5, 6]); g.strokeStyle = alpha(c.storm, 0.75); g.lineWidth = 1.3; g.stroke(); g.setLineDash([]); const [x1, y1] = this.at(centre(s, later)); if (now > 0.05) { const a = Math.atan2(y1 - y, x1 - x); g.beginPath(); g.moveTo(x, y); g.lineTo(x1, y1); g.moveTo(x1 - 8 * Math.cos(a - 0.5), y1 - 8 * Math.sin(a - 0.5)); g.lineTo(x1, y1); g.lineTo(x1 - 8 * Math.cos(a + 0.5), y1 - 8 * Math.sin(a + 0.5)); g.stroke(); } else this.text(g, 'building', x1, y1 + 4, c.storm, 12, 'center'); }
    if (now < 0.05 || x < -R || y < -R || x > this.w + R || y > this.h + R) return;
    outline(t, 1.3); g.fillStyle = alpha(c.storm, 0.14); g.fill(); outline(t); g.fillStyle = alpha(c.storm, 0.26); g.fill();
    g.save(); g.clip(); g.beginPath(); for (let d = -2 * R; d < 2 * R; d += 9) { g.moveTo(x + d - R, y + R); g.lineTo(x + d + R, y - R); } g.strokeStyle = alpha(c.storm, 0.45); g.lineWidth = 1; g.stroke(); g.restore(); outline(t); g.strokeStyle = c.storm; g.lineWidth = 1.6; g.stroke();
    if (R > 42) this.text(g, `Storm, ${trend(s, t)}`, x, y + 4, c.ink, 12, 'center');
  }
  /** The heading a crew asks for, to get round a storm. */
  private way(g: G, c: Colors, f: Flight, words: string) {
    const [x, y] = this.planes.get(f.a.callsign)!, s = Math.sin(f.storm!.heading * RAD), k = Math.cos(f.storm!.heading * RAD), L = 62; g.beginPath(); g.moveTo(x + s * 14, y - k * 14); g.lineTo(x + s * L, y - k * L); g.strokeStyle = c.amber; g.lineWidth = 2; g.setLineDash([3, 4]); g.stroke(); g.setLineDash([]); this.text(g, `${words}?`, x + s * (L + 18), y - k * (L + 18) + 5, c.amber, 13, 'center', true);
  }
  private terrain(g: G, c: Colors) {
    if (this.scale > 70) return;
    for (const t of this.airport.terrain) { const [x, y] = this.at(t); g.beginPath(); g.arc(x, y, t.radiusNm * this.scale, 0, 7); g.setLineDash([3, 5]); g.strokeStyle = alpha(c.ink, 0.5); g.lineWidth = 1; g.stroke(); g.setLineDash([]); const feet = `${t.minimumFt.toLocaleString('en-US')} ft`, R = t.radiusNm * this.scale; if (R < 20) { this.text(g, `${t.name}, ${feet}`, x, y + R + 11, c.soft, 11, 'center'); continue; } this.text(g, t.name, x, y - 2, c.soft, 12, 'center'); this.text(g, feet, x, y + 13, c.soft, 12, 'center'); }
  }
  /** The extended centreline, with the half-shaded feather that charts use where there is an ILS. Two finals side by side share one, since they would lie on top of each other. */
  private final(g: G, c: Colors, id: string, feather: boolean) {
    const e = this.airport.ends[id], p = (a: number, l: number) => this.at(fromFrame(e, a, l)), tip = p(0, 0), L = 14, W = 0.75;
    const tri = (...q: [number, number][]) => { g.beginPath(); q.forEach((v, i) => i ? g.lineTo(...v) : g.moveTo(...v)); g.closePath(); };
    if (feather) { tri(tip, p(L, 0), p(L + 0.8, -W)); g.fillStyle = alpha(c.mag, 0.3); g.fill();
    tri(tip, p(L + 0.8, W), p(L, 0), p(L + 0.8, -W)); g.strokeStyle = alpha(c.mag, 0.8); g.lineWidth = 1; g.stroke(); }
    g.strokeStyle = alpha(c.mag, 0.8); g.lineWidth = 1;
    g.beginPath(); g.moveTo(...tip); g.lineTo(...p(22, 0)); g.setLineDash([6, 5]); g.stroke(); g.setLineDash([]); if (this.scale > 4) { const [x, y] = p(17.5, 0); this.text(g, id, x, y + (this.airport.arrivals!.approaches[id]?.above ? -8 : 18), c.mag, 12, 'center'); }
    if (this.scale > 11) for (let d = 2; d <= 14; d += this.scale > 30 ? 1 : 2) { const [x, y] = p(d, 0); g.strokeStyle = c.mag; g.lineWidth = 1.4; g.beginPath(); g.moveTo(...p(d, 5 / this.scale)); g.lineTo(...p(d, -5 / this.scale)); g.stroke(); if (d % 2 === 0) this.text(g, String(d), x + 4, y + 19, c.mag, 13, 'center'); }
  }
  private beacons(g: G, c: Colors) {
    if (this.scale > 70) return;
    for (const b of this.airport.data.beacons) { const [x, y] = this.at(this.airport.proj.toXY(b.lat, b.lon)), r = 5; if (this.exits.some(e => e.id === b.id) && distance({ x: 0, y: 0 }, this.airport.beacons[b.id]) < 60) continue; if (x < -40 || y < -40 || x > this.w + 40 || y > this.h + 40) continue;
      g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(x + r * Math.cos(i * Math.PI / 3), y + r * Math.sin(i * Math.PI / 3)); g.closePath(); g.strokeStyle = c.soft; g.lineWidth = 1.4; g.stroke(); g.fillStyle = c.soft; g.fillRect(x - 1, y - 1, 2, 2);
      this.text(g, b.id, x + 9, y + 4, c.soft); }
  }
  /** Where departures leave: an arrow towards each exit, and the distance from which Control takes them. */
  private gates(g: G, c: Colors, mine?: string) {
    if (!this.exits.length || this.scale > 70) return; const [x0, y0] = this.at({ x: 0, y: 0 });
    g.beginPath(); g.arc(x0, y0, this.airport.arrivals!.departures.handoff.nm * this.scale, 0, 7); g.setLineDash([10, 6]); g.strokeStyle = alpha(c.ink, 0.45); g.lineWidth = 1.2; g.stroke(); g.setLineDash([]);
    for (const e of this.exits) { const [x, y] = this.at(e.at), color = e.id === mine ? c.mag : c.ink; g.save(); g.translate(x, y); g.rotate(e.way * RAD); g.beginPath(); g.moveTo(-8, 5); g.lineTo(0, -7); g.lineTo(8, 5); g.strokeStyle = color; g.lineWidth = 2.5; g.stroke(); g.restore(); this.text(g, `${e.id} exit`, x, y + 22, color, 12, 'center', e.id === mine); }
  }
  private runway(g: G, c: Colors, [p, q]: Point[], ids: string[], widthM: number, moved?: number[]) {
    const [x0, y0] = this.at(p), [x1, y1] = this.at(q), len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0), real = widthM / NM_M * this.scale, W = Math.max(2.4, real);
    drawRunway(g, c, x0, y0, len, ang, real, W, this.scale / NM_M, moved);
    if (this.scale > 26 && ids.length) { const o = W / 2 + 16; this.text(g, ids[0], x0 - Math.cos(ang) * o, y0 - Math.sin(ang) * o + 5, c.ink, 14, 'center', true); this.text(g, ids[1], x1 + Math.cos(ang) * o, y1 + Math.sin(ang) * o + 5, c.ink, 14, 'center', true); }
    else if (ids[0] === this.airport.data.runways[0].ends[0].id) { const { iata, view } = this.airport.data, [x, y] = this.at({ x: view.name[0], y: view.name[1] }); this.text(g, iata, x, y - 8, c.ink, 14, 'center', true); }
  }
  /** Aircraft at the gates, and those that taxi but are not the player's: not called yet, or finished with. */
  private taxiing(g: G, c: Colors, ground: RadarGround) {
    const nm = (p: Point) => ({ x: p.x / NM_M, y: p.y / NM_M }), draw = (p: Point, heading: number, perf: Performance, least: number, fill: string, edge: string | null) => { const [x, y] = this.at(p); drawPlane(g, perf.type, x, y, heading, sizeOf(perf, this.scale / NM_M, least), fill, { edge, seams: c.paper }); };
    for (const k of ground.parked) { const p = parkedAt(ground, k); draw(nm(p.at), p.heading, p.perf, 9, alpha(c.ink, 0.45), null); }
    for (const f of ground.others) { draw(f.a.pos, f.a.heading, f.a.perf, 14, c.soft, c.paper); if (this.scale < GROUND_NAMES) continue; const [x, y] = this.at(f.a.pos); this.text(g, f.a.callsign, x + 16, y - 8, c.soft, 11, 'left', true); this.text(g, f.plan.arriving ? `to gate ${f.plan.gate}` : `to ${f.plan.runway}`, x + 16, y + 5, c.soft, 11); }
  }
  private trail(g: G, c: Colors, trail: Trail[], picked: boolean, close: boolean) {
    const color = picked ? c.mag : c.ink;
    if (picked) { g.beginPath(); trail.forEach((t, i) => { const [x, y] = this.at(t.pos); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.strokeStyle = alpha(color, 0.35); g.lineWidth = 1.5; g.stroke(); }
    if (close) return;
    const dots = trail.slice(-25, -1).filter((_, i, s) => (s.length - i) % 3 === 0);
    dots.forEach((t, i) => { const [x, y] = this.at(t.pos); g.fillStyle = alpha(color, 0.2 + 0.5 * i / dots.length); g.beginPath(); g.arc(x, y, 2, 0, 7); g.fill(); });
  }
  /** Where the selected aircraft is being sent: a drafted heading, or the point it is flying to. */
  private intent(g: G, c: Colors, f: Flight, draft: number | null) {
    const at = this.planes.get(f.a.callsign)!, [x, y] = at, d = f.a.cleared.direct; g.strokeStyle = c.mag; g.lineWidth = 1.5; g.setLineDash([5, 4]);
    if (draft !== null) { const s = Math.sin(draft * RAD), k = Math.cos(draft * RAD), L = this.line ? Math.max(60, Math.hypot(this.line.x - x, this.line.y - y)) : 90; g.beginPath(); g.moveTo(x, y); g.lineTo(x + s * L, y - k * L); g.stroke(); const m = Math.round(norm360(draft - this.airport.data.variationDeg)) || 360; this.text(g, String(m).padStart(3, '0'), x + s * (L + 18), y - k * (L + 18) + 5, c.mag, 14, 'center', true); }
    else if (d) { g.beginPath(); g.moveTo(x, y); g.lineTo(...this.at(d)); g.stroke(); }
    g.setLineDash([]);
  }
  /** The place a lesson asks the player to aim for: a ring that breathes, or stays still for those who ask for less motion. */
  private aim(g: G, c: Colors, m: { at: Point; text: string }) {
    const [x, y] = this.at(m.at), r = 15 + (still.matches ? 0 : 3 * Math.sin(performance.now() / 300)); g.beginPath(); g.arc(x, y, r, 0, 7); g.strokeStyle = c.amber; g.lineWidth = 3; g.setLineDash([6, 4]); g.stroke(); g.setLineDash([]);
    this.text(g, m.text, x, y - 26, c.amber, 14, 'center', true);
  }
  /** The aircraft of a replayed moment, ringed, and for a pair the distance and height between them now. */
  private focus(g: G, c: Colors, shift: Shift, m: Moment) {
    const ids = [m.a, m.b].filter((id): id is string => !!id), at = ids.map(id => this.planes.get(id)); g.strokeStyle = c.mag; g.lineWidth = 2.5;
    for (const p of at) if (p) { g.beginPath(); g.arc(p[0], p[1], 24, 0, 7); g.stroke(); }
    const [p, q] = at, a = shift.find(m.a)?.a, b = m.b ? shift.find(m.b)?.a : undefined; if (!p || !q || !a || !b) return;
    g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.setLineDash([2, 5]); g.stroke(); g.setLineDash([]);
    const gap = Math.hypot(a.pos.x - b.pos.x, a.pos.y - b.pos.y), feet = Math.round(Math.abs(a.altitude - b.altitude) / 100) * 100;
    this.text(g, `${gap.toFixed(1)} NM, ${feet.toLocaleString('en-US')} ft apart`, (p[0] + q[0]) / 2, Math.max(p[1], q[1]) + 44, c.mag, 13, 'center', true);
  }
  /** A pair in conflict: a line between them with the distance now and the distance needed. */
  private pair(g: G, c: Colors, a: Alert) {
    const p = this.planes.get(a.a), q = this.planes.get(a.b); if (!p || !q) return; const color = a.level === 'red' ? c.red : c.amber;
    g.beginPath(); g.moveTo(...p); g.lineTo(...q); g.strokeStyle = color; g.lineWidth = a.level === 'red' ? 3 : 1.5; g.setLineDash(a.level === 'red' ? [] : [4, 4]); g.stroke(); g.setLineDash([]);
    this.text(g, a.level === 'red' ? `${a.gap.toFixed(1)} of ${a.need} NM` : `conflict in ${a.seconds} s`, (p[0] + q[0]) / 2, Math.min(p[1], q[1]) - 24, color, 13, 'center', true);
  }
  /** Pixels from nose to tail. */
  private size(a: Aircraft) { return sizeOf(a.perf, this.scale / NM_M, this.scale > CLOSE ? 28 : 20); }
  /** waiting: it has asked to go to Tower and is still with you. It blinks red, and has a ring as in the tower and on the ground. */
  private plane(g: G, c: Colors, a: Aircraft, pos: Point, heading: number, picked: boolean, level: Alert['level'] | null, close: boolean, waiting: boolean) {
    const [x, y] = this.at(pos), airborne = !onGround(a), color = picked ? c.mag : c.ink, blink = waiting && (still.matches || Math.floor(performance.now() / 500) % 2 === 0);
    if (airborne && !close) { const [vx, vy] = this.at(move(pos, a.track, a.groundSpeed / 60)); g.beginPath(); g.moveTo(x, y); g.lineTo(vx, vy); g.strokeStyle = color; g.lineWidth = 1.4; g.stroke(); }
    const size = this.size(a), reach = reachOf(a.perf, size), shape = (dx: number, dy: number, fill: string, edge?: string) => drawPlane(g, a.perf.type, x + dx, y + dy, heading, size, fill, edge ? { edge, width: 3, seams: c.paper } : {});
    if (close && airborne) { const d = clamp((a.altitude - 27) / 40, 1, 26); shape(d, d, alpha(c.ink, 0.22)); }
    shape(0, 0, blink ? c.red : color, c.paper);
    if (waiting) { g.beginPath(); g.arc(x, y, Math.max(15, reach + (level ? 13 : 6)), 0, 7); g.strokeStyle = c.amber; g.lineWidth = 2.5; g.stroke(); } // outside any conflict mark
    // Warnings differ in shape as well as colour: a dashed circle soon, a solid square now.
    if (level) { const R = reach + 7; g.strokeStyle = level === 'red' ? c.red : c.amber; g.lineWidth = level === 'red' ? 3 : 2; g.beginPath(); if (level === 'red') g.rect(x - R, y - R, 2 * R, 2 * R); else { g.setLineDash([4, 3]); g.arc(x, y, R, 0, 7); } g.stroke(); g.setLineDash([]); }
  }
  private label(g: G, c: Colors, f: Flight, alt: number, gate: string | null, picked: boolean, level: Alert['level'] | null) {
    const a = f.a, l = this.labels.get(a.callsign)!, [x, y] = this.planes.get(a.callsign)!, ground = onGround(a), color = level === 'red' ? c.red : level === 'amber' ? c.amber : picked ? c.mag : c.ink;
    const ex = clamp(x, l.x - 3, l.x + l.w), ey = clamp(y, l.y, l.y + l.h), d = Math.hypot(ex - x, ey - y); const from = reachOf(a.perf, this.size(a)); if (d > from + 1) { g.beginPath(); g.moveTo(x + (ex - x) * from / d, y + (ey - y) * from / d); g.lineTo(ex, ey); g.strokeStyle = alpha(c.ink, 0.5); g.lineWidth = 1; g.stroke(); }
    const hundreds = (v: number) => String(Math.round(v / 100)).padStart(3, '0'), arrow = a.vs < -150 ? '↓' : a.vs > 150 ? '↑' : '=';
    this.text(g, `${level === 'red' ? '■ ' : level === 'amber' ? '! ' : ''}${a.callsign} ${a.perf.wake === 'M' ? '' : a.perf.wake}`, l.x, l.y + 12, color, 13, 'left', true);
    if (ground) { this.text(g, a.phase === 'takeoff' ? 'Taking off' : gate ? `To gate ${gate}` : 'Landed', l.x, l.y + 27, color, 12); return; }
    this.text(g, `${hundreds(alt)}${arrow}${Math.round(a.cleared.altitude / 100)}  ${a.perf.type}`, l.x, l.y + 27, color, 12);
    this.text(g, `${Math.round(a.groundSpeed)}  ${f.exit ? `→${f.exit}` : `${f.tower ? 'TWR ' : ''}${a.cleared.approach ?? f.runway}${a.cleared.approach ? '' : '?'}`}`, l.x, l.y + 41, color, 12);
  }
  private bar(g: G, c: Colors) {
    const opts = [[0.25 / 1.852, '250 m'], [0.5 / 1.852, '500 m'], [1 / 1.852, '1 km'], [1, '1 NM'], [2, '2 NM'], [5, '5 NM'], [10, '10 NM']] as const, o = opts.find(v => v[0] * this.scale > 55) ?? opts[6], L = o[0] * this.scale, x = 14, y = this.h - 16;
    g.strokeStyle = c.ink; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x, y); g.lineTo(x + L, y); g.lineTo(x + L, y - 5); g.stroke(); this.text(g, o[1], x, y - 9, c.ink, 13);
  }
}
const levelOf = (alerts: Alert[], id: string) => { const mine = alerts.filter(a => a.a === id || a.b === id); return mine.some(a => a.level === 'red') ? 'red' : mine.length ? 'amber' : null; };
