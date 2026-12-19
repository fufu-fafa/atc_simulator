import { clamp, glideAltitude, type Airport, type Flight, type Shift } from '../../sim/src';
import { alpha, fit, FONT, type Colors } from './colors';
import type { Trail } from './scope';

/** Side view of final: distance to the runway across, altitude up, with the 3 degree path. */
export class Profile {
  private span = 30; private top = 12000; private back = 0;
  constructor(private canvas: HTMLCanvasElement, private airport: Airport, private colors: { now: Colors }) {}
  draw(shift: Shift, flight: Flight | undefined, trail: Trail[], dt: number) {
    const { g, w, h } = fit(this.canvas), c = this.colors.now; if (!w || !h) return;
    if (!flight) { g.clearRect(0, 0, w, h); g.font = `13px ${FONT}`; g.fillStyle = c.soft; g.textAlign = 'center'; g.fillText('Select an aircraft to see it from the side', w / 2, h / 2 + 4); return; }
    if (flight.exit) { g.clearRect(0, 0, w, h); g.font = `13px ${FONT}`; g.fillStyle = c.soft; g.textAlign = 'center'; const why = shift.notReady(flight); g.fillText(why ? `Not ready for Control: ${why.replace(/^we are/, 'it is').replace('close to us', 'close to it')}` : 'Ready for Control', w / 2, h / 2 + 4); return; }
    const a = flight.a, f = shift.frame(flight), runway = a.cleared.approach ?? flight.runway, end = this.airport.ends[runway];
    const k = 1 - Math.exp(-dt * 1.5), early = a.phase === 'vectors' && f.along < 1, want = early ? 34 : clamp(f.along * 1.3, 4, 34); this.span += (want - this.span) * k; this.top += (Math.max(1500, a.altitude * 1.35, this.span * 330) - this.top) * k;
    this.back += ((!early && f.along < 2.5 ? 2.2 : 0) - this.back) * k;
    const L = 58, B = 20, X = (d: number) => L + (d + this.back) / (this.span + this.back) * (w - L - 16), Y = (ft: number) => h - B - ft / this.top * (h - B - 16);
    g.clearRect(0, 0, w, h); g.font = `13px ${FONT}`;
    if (early) { g.fillStyle = c.soft; g.textAlign = 'center'; g.fillText('The side view starts after the aircraft passes the runway', w / 2, h / 2 + 4); return; }
    g.strokeStyle = alpha(c.ink, 0.14); g.fillStyle = c.soft; g.lineWidth = 1; g.textAlign = 'right';
    const step = this.top > 8000 ? 5000 : this.top > 3500 ? 2000 : 1000;
    for (let ft = step; ft < this.top * 0.97; ft += step) { g.beginPath(); g.moveTo(L, Y(ft)); g.lineTo(w, Y(ft)); g.stroke(); g.fillText(ft.toLocaleString('en-US'), L - 4, Y(ft) + 4); }
    g.textAlign = 'center'; const ds = this.span > 20 ? 10 : this.span > 9 ? 4 : 2;
    for (let d = ds; d < this.span * 0.97; d += ds) g.fillText(`${d} NM`, X(d), h - 5);
    g.strokeStyle = c.ink; g.beginPath(); g.moveTo(0, Y(0)); g.lineTo(w, Y(0)); g.stroke(); const x0 = this.back < 0.1 ? 0 : Math.max(0, X(-1.98)); g.fillStyle = c.runway; g.fillRect(x0, Y(0) - 3, X(0) - x0, 4); g.textAlign = 'right'; g.fillStyle = c.ink; g.fillText(runway, X(0), h - 5);
    g.strokeStyle = c.mag; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(X(0), Y(0)); const far = Math.min(this.span, this.top / 320); g.lineTo(X(far), Y(glideAltitude(this.airport, end, far))); g.stroke(); g.setLineDash([]);
    g.save(); g.beginPath(); g.rect(this.back < 0.1 ? L : 0, 0, w, h); g.clip(); g.strokeStyle = alpha(c.mag, 0.45); g.lineWidth = 1.5; g.beginPath(); trail.forEach((t, i) => i ? g.lineTo(X(t.along), Y(t.alt)) : g.moveTo(X(t.along), Y(t.alt))); g.lineTo(X(f.along), Y(a.altitude)); g.stroke();
    g.fillStyle = c.mag; g.strokeStyle = c.paper; g.beginPath(); g.arc(clamp(X(f.along), 8, w - 8), clamp(Y(a.altitude), 8, h - B), 6, 0, 7); g.fill(); g.stroke(); g.restore();
  }
}
