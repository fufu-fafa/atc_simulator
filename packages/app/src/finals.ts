import { distance, wakeGap, type Shift } from '../../sim/src';
import { alpha, fit, FONT, type Colors } from './colors';

export const ROW = 44;
/** The final approach strip: one line per runway, with the gap between each landing pair and the gap it needs. */
export class Finals {
  constructor(private canvas: HTMLCanvasElement, private colors: { now: Colors }) {}
  draw(shift: Shift, selected: string | null) {
    const { g, w, h } = fit(this.canvas), c = this.colors.now; if (!w || !h) return;
    const L = 50, SPAN = 25, X = (nm: number) => L + Math.max(0, nm) / SPAN * (w - L - 40); g.clearRect(0, 0, w, h);
    shift.data.runways.forEach((runway, i) => {
      const y = i * ROW + 25, line = shift.line(runway); g.font = `700 14px ${FONT}`; g.textAlign = 'left'; g.fillStyle = c.ink; g.fillText(runway, 10, y + 5);
      g.strokeStyle = alpha(c.ink, 0.3); g.lineWidth = 1; g.beginPath(); g.moveTo(X(0), y); g.lineTo(X(SPAN), y); for (let d = 0; d <= SPAN; d += 5) { g.moveTo(X(d), y - 4); g.lineTo(X(d), y + 4); } g.stroke(); g.fillStyle = c.runway; g.fillRect(X(0) - 5, y - 7, 4, 14);
      g.font = `12px ${FONT}`; g.textAlign = 'center'; g.fillStyle = c.soft; if (!line.length) g.fillText(`No one on final for ${runway} yet`, X(SPAN / 2), y - 7);
      line.forEach((f, k) => {
        const x = X(shift.frame(f).along), next = line[k + 1], picked = f.a.callsign === selected;
        if (next) {
          const gap = distance(f.a.pos, next.a.pos), need = wakeGap(f.a.perf.wake, next.a.perf.wake), spare = gap - need, nx = X(shift.frame(next).along), color = spare < 0 ? c.red : spare < 0.5 ? c.amber : c.soft;
          if (spare < 0.5) { g.strokeStyle = color; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, y); g.stroke(); }
          g.font = `${spare < 0.5 ? '700 ' : ''}12px ${FONT}`; g.textAlign = 'center'; g.fillStyle = color; g.fillText(`${spare < 0 ? '■ ' : spare < 0.5 ? '! ' : ''}${gap.toFixed(1)} of ${need}`, (x + nx) / 2, y - 8);
        }
        g.fillStyle = picked ? c.mag : c.ink; g.beginPath(); g.moveTo(x - 6, y); g.lineTo(x + 5, y - 6); g.lineTo(x + 5, y + 6); g.closePath(); g.fill(); g.font = `11px ${FONT}`; g.textAlign = k ? 'center' : 'left'; g.fillText(f.a.callsign, k ? x : x - 6, y + 17);
      });
    });
  }
}
