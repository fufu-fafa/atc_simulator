import { fromFrame, move, NM_M, RAD, clamp, type Aircraft, type Airport, type Point, type Simulation } from '../../sim/src';
import { alpha, fit, FONT, type Colors } from './colors';

export interface Trail { pos: Point; alt: number; along: number; time: number }
type G = CanvasRenderingContext2D;

/** The map: x is east, y is north, in NM. scale is pixels per NM. */
export class Scope {
  center: Point = { x: 12, y: 0 }; scale = 8; follow = true; private ready = false;
  private coast: Point[][]; private w = 0; private h = 0;
  constructor(private canvas: HTMLCanvasElement, private airport: Airport, coast: number[][][], private colors: { now: Colors }) {
    this.coast = coast.map(r => r.map(([lat, lon]) => airport.proj.toXY(lat, lon)));
    this.listen();
  }
  private at = (p: Point): [number, number] => [this.w / 2 + (p.x - this.center.x) * this.scale, this.h / 2 - (p.y - this.center.y) * this.scale];
  zoom(k: number, px = this.w / 2, py = this.h / 2) {
    const s = clamp(this.scale * k, 2, 900), x = this.center.x + (px - this.w / 2) / this.scale, y = this.center.y - (py - this.h / 2) / this.scale;
    this.scale = s; this.center = { x: x - (px - this.w / 2) / s, y: y + (py - this.h / 2) / s };
  }
  onManual: () => void = () => {};
  private listen() {
    const c = this.canvas, pts = new Map<number, [number, number]>(); let gap = 0;
    c.addEventListener('pointerdown', e => { pts.set(e.pointerId, [e.offsetX, e.offsetY]); try { c.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ } gap = 0; });
    c.addEventListener('pointermove', e => {
      const old = pts.get(e.pointerId); if (!old) return;
      pts.set(e.pointerId, [e.offsetX, e.offsetY]);
      if (pts.size === 1) { const dx = e.offsetX - old[0], dy = e.offsetY - old[1]; if (dx || dy) { this.onManual(); this.center = { x: this.center.x - dx / this.scale, y: this.center.y + dy / this.scale }; } }
      else { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) { this.onManual(); this.zoom(d / gap, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); } gap = d; }
    });
    const up = (e: PointerEvent) => { pts.delete(e.pointerId); gap = 0; };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', e => { e.preventDefault(); this.onManual(); this.zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
  }
  /** Keep the aircraft and the runway in view, closing in as it gets nearer. */
  private track(a: Aircraft, sim: Simulation, dt: number) {
    const end = this.airport.ends[sim.scenario.runway], along = sim.frame.along, landed = along < 0.15;
    const near = landed ? fromFrame(end, -2.1, 0) : fromFrame(end, -1.2, 0);
    const x = [a.pos.x, near.x, ...(landed ? [end.threshold.x] : [])], y = [a.pos.y, near.y, ...(landed ? [end.threshold.y, this.airport.ends['24'].threshold.y, this.airport.ends['06'].threshold.y] : [])];
    const x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y);
    const pad = Math.min(90, this.w * 0.17), want = clamp(Math.min((this.w - 2 * pad) / Math.max(0.5, x1 - x0), (this.h - 56 - 2 * Math.min(46, this.h * 0.14)) / Math.max(0.4, y1 - y0)), 3, 500);
    const k = this.ready ? 1 - Math.exp(-dt * 1.6) : 1; this.ready = true;
    this.scale *= (want / this.scale) ** k;
    this.center = { x: this.center.x + ((x0 + x1) / 2 - this.center.x) * k, y: this.center.y + ((y0 + y1) / 2 - 22 / this.scale - this.center.y) * k };
  }
  reset() { this.ready = false; this.follow = true; }

  draw(sim: Simulation, trail: Trail[], shown: Trail & { heading: number }, dt: number) {
    const { g, w, h } = fit(this.canvas), c = this.colors.now, a = sim.aircraft; this.w = w; this.h = h;
    if (!w || !h) return;
    if (this.follow) this.track(a, sim, dt);
    const close = this.scale > 55;
    g.fillStyle = c.sea; g.fillRect(0, 0, w, h);
    g.beginPath(); for (const r of this.coast) { r.forEach((p, i) => { const [x, y] = this.at(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); }
    g.fillStyle = c.land; g.fill(); g.strokeStyle = c.coast; g.lineWidth = 1.2; g.stroke();
    this.rings(g, c); this.ils(g, c, sim.scenario.runway); this.beacons(g, c);
    for (const r of this.airport.data.runways) this.runway(g, c, r.ends.map(e => this.airport.proj.toXY(e.lat, e.lon)), r.ends.map(e => e.id), r.widthM);
    for (const n of this.airport.data.neighbours) { const p = n.ends.map(e => this.airport.proj.toXY(e.lat, e.lon)); this.runway(g, c, p, this.scale > 40 ? n.ends.map(e => e.id) : [], n.widthM);
      if (this.scale > 6) { const [x, y] = this.at(p[0]); this.text(g, n.name, x, y + 18, c.soft, 13, 'center'); } }
    this.trail(g, c, trail, shown, close); this.plane(g, c, a, close ? { ...shown, pos: a.pos, heading: a.heading } : shown, close); this.bar(g, c);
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
  /** The half-shaded feather that charts use for an instrument approach. */
  private ils(g: G, c: Colors, id: string) {
    const e = this.airport.ends[id], p = (a: number, l: number) => this.at(fromFrame(e, a, l)), tip = p(0, 0), L = 14, W = 0.75;
    const tri = (...q: [number, number][]) => { g.beginPath(); q.forEach((v, i) => i ? g.lineTo(...v) : g.moveTo(...v)); g.closePath(); };
    tri(tip, p(L, 0), p(L + 0.8, -W)); g.fillStyle = alpha(c.mag, 0.3); g.fill();
    tri(tip, p(L + 0.8, W), p(L, 0), p(L + 0.8, -W)); g.strokeStyle = alpha(c.mag, 0.8); g.lineWidth = 1; g.stroke();
    g.beginPath(); g.moveTo(...tip); g.lineTo(...p(22, 0)); g.setLineDash([6, 5]); g.stroke(); g.setLineDash([]);
    if (this.scale > 11) for (let d = 2; d <= 14; d += this.scale > 30 ? 1 : 2) { const [x, y] = p(d, 0); g.strokeStyle = c.mag; g.lineWidth = 1.4; g.beginPath(); g.moveTo(...p(d, 5 / this.scale)); g.lineTo(...p(d, -5 / this.scale)); g.stroke(); if (d % 2 === 0) this.text(g, String(d), x + 4, y + 19, c.mag, 13, 'center'); }
  }
  private beacons(g: G, c: Colors) {
    if (this.scale > 70) return;
    for (const b of this.airport.data.beacons) { const [x, y] = this.at(this.airport.proj.toXY(b.lat, b.lon)), r = 5; if (x < -40 || y < -40 || x > this.w + 40 || y > this.h + 40) continue;
      g.beginPath(); for (let i = 0; i < 6; i++) g.lineTo(x + r * Math.cos(i * Math.PI / 3), y + r * Math.sin(i * Math.PI / 3)); g.closePath(); g.strokeStyle = c.soft; g.lineWidth = 1.4; g.stroke(); g.fillStyle = c.soft; g.fillRect(x - 1, y - 1, 2, 2);
      this.text(g, b.id, x + 9, y + 4, c.soft); }
  }
  private runway(g: G, c: Colors, [p, q]: Point[], ids: string[], widthM: number) {
    const [x0, y0] = this.at(p), [x1, y1] = this.at(q), len = Math.hypot(x1 - x0, y1 - y0), ang = Math.atan2(y1 - y0, x1 - x0), real = widthM / NM_M * this.scale, W = Math.max(2.4, real);
    g.save(); g.translate(x0, y0); g.rotate(ang); g.fillStyle = c.runway; g.fillRect(0, -W / 2, len, W);
    if (real > 7) { g.fillStyle = c.mark; const m = this.scale / NM_M;
      for (let d = 300 * m; d < len - 300 * m; d += 60 * m) g.fillRect(d, -0.6, 32 * m, 1.2);
      for (const s of [6 * m, len - 36 * m]) for (let i = -4; i < 4; i++) g.fillRect(s, (i + 0.25) * W / 9, 30 * m, W / 18);
      for (const s of [400 * m, len - 460 * m]) for (const k of [-0.28, 0.16]) g.fillRect(s, k * W, 60 * m, W * 0.12); }
    g.restore();
    if (this.scale > 26 && ids.length) { const o = W / 2 + 16; this.text(g, ids[0], x0 - Math.cos(ang) * o, y0 - Math.sin(ang) * o + 5, c.ink, 14, 'center', true); this.text(g, ids[1], x1 + Math.cos(ang) * o, y1 + Math.sin(ang) * o + 5, c.ink, 14, 'center', true); }
    else if (ids[0] === '07L') { const [x, y] = this.at({ x: -0.6, y: 2 }); this.text(g, 'CGK', x, y - 8, c.ink, 14, 'center', true); }
  }
  private trail(g: G, c: Colors, trail: Trail[], shown: Trail, close: boolean) {
    g.beginPath(); trail.forEach((t, i) => { const [x, y] = this.at(t.pos); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.strokeStyle = alpha(c.mag, 0.35); g.lineWidth = 1.5; g.stroke();
    if (close) return;
    const dots = trail.filter(t => t.time < shown.time).slice(-24).filter((_, i, s) => (s.length - i) % 3 === 0);
    dots.forEach((t, i) => { const [x, y] = this.at(t.pos); g.fillStyle = alpha(c.mag, 0.3 + 0.6 * i / dots.length); g.beginPath(); g.arc(x, y, 2.4, 0, 7); g.fill(); });
  }
  private plane(g: G, c: Colors, a: Aircraft, s: Trail & { heading: number }, close: boolean) {
    const [x, y] = this.at(s.pos), airborne = a.phase !== 'rollout' && a.phase !== 'stopped';
    if (airborne && !close) { const [vx, vy] = this.at(move(s.pos, a.track, a.groundSpeed / 60)); g.beginPath(); g.moveTo(x, y); g.lineTo(vx, vy); g.strokeStyle = c.mag; g.lineWidth = 1.6; g.stroke(); }
    const real = a.perf.lengthM / NM_M * this.scale, L = Math.max(close ? 30 : 22, real);
    const shape = (dx: number, dy: number, fill: string, stroke?: string) => { g.save(); g.translate(x + dx, y + dy); g.rotate(s.heading * RAD); g.scale(L, L); airliner(g); if (stroke) { g.strokeStyle = stroke; g.lineWidth = 3 / L; g.lineJoin = 'round'; g.stroke(); } g.fillStyle = fill; g.fill(); g.restore(); };
    if (close && airborne) { const d = clamp((a.altitude - 27) / 40, 1, 26); shape(d, d, alpha(c.ink, 0.22)); }
    shape(0, 0, c.mag, c.paper);
    const left = x > this.w - 150, lx = x + (left ? -26 : 26), top = y < 80 || s.along < 1.5 && s.along > -3 && Math.abs(s.pos.y) < 3, ly = top ? y + 34 : y - 46, right = left ? 'right' : 'left';
    g.beginPath(); g.moveTo(x + (left ? -12 : 12), y + (top ? 12 : -12)); g.lineTo(lx + (left ? 3 : -3), ly + (top ? -8 : 28)); g.strokeStyle = alpha(c.ink, 0.6); g.lineWidth = 1; g.stroke();
    const hundreds = (v: number) => String(Math.round(v / 100)).padStart(3, '0'), arrow = a.vs < -150 ? '↓' : a.vs > 150 ? '↑' : '=';
    this.text(g, a.callsign, lx, ly, c.ink, 14, right, true); this.text(g, airborne ? `${hundreds(s.alt)}${arrow}${hundreds(a.cleared.altitude)}  ${a.perf.type}` : `On ground  ${a.perf.type}`, lx, ly + 16, c.ink, 13, right); this.text(g, `${Math.round(a.groundSpeed)}  ${a.cleared.approach ?? ''}`.trim(), lx, ly + 32, c.ink, 13, right);
  }
  private bar(g: G, c: Colors) {
    const opts = [[0.25 / 1.852, '250 m'], [0.5 / 1.852, '500 m'], [1 / 1.852, '1 km'], [1, '1 NM'], [2, '2 NM'], [5, '5 NM'], [10, '10 NM']] as const, o = opts.find(v => v[0] * this.scale > 55) ?? opts[6], L = o[0] * this.scale, x = 14, y = this.h - 16;
    g.strokeStyle = c.ink; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x, y); g.lineTo(x + L, y); g.lineTo(x + L, y - 5); g.stroke(); this.text(g, o[1], x, y - 9, c.ink, 13);
  }
}
/** A generic twin-jet outline, nose up, one unit long. */
function airliner(g: G) {
  g.beginPath(); g.moveTo(0, -0.5); g.bezierCurveTo(0.06, -0.47, 0.065, -0.38, 0.065, -0.3); g.lineTo(0.065, -0.16); g.lineTo(0.47, 0.12); g.lineTo(0.47, 0.2); g.lineTo(0.065, 0.11);
  g.lineTo(0.05, 0.31); g.lineTo(0.19, 0.42); g.lineTo(0.19, 0.49); g.lineTo(0, 0.45);
  g.lineTo(-0.19, 0.49); g.lineTo(-0.19, 0.42); g.lineTo(-0.05, 0.31); g.lineTo(-0.065, 0.11); g.lineTo(-0.47, 0.2); g.lineTo(-0.47, 0.12); g.lineTo(-0.065, -0.16); g.lineTo(-0.065, -0.3); g.bezierCurveTo(-0.065, -0.38, -0.06, -0.47, 0, -0.5); g.closePath();
}
