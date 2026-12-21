import { distance, wakeGap, type Airport, type Shift } from '../../sim/src';
import { alpha, fit, FONT, type Colors } from './colors';

export const ROW = 44;
/** The final approach strip: one line per runway, with the gap between each landing pair and the gap it needs. */
export class Finals {
  constructor(private canvas: HTMLCanvasElement, private airport: Airport, private colors: { now: Colors }) {}
  draw(shift: Shift, selected: string | null) {
    const { g, w, h } = fit(this.canvas), c = this.colors.now; if (!w || !h) return;
    const L = 50, SPAN = 25, X = (nm: number) => L + Math.max(0, nm) / SPAN * (w - L - 40); g.clearRect(0, 0, w, h);
    const d = shift.data.departures, change = shift.data.change, outs = d ? [...new Set([d.runway, ...Object.values(d.byAirline ?? {}), ...change ? [change.departures] : []])] : [], { linked, sameNm } = this.airport.arrivals!.departures;
    // A landing inside these lines stops take-offs: from the runway linked to this one, or from this runway itself.
    const marks = (runway: string) => outs.flatMap(o => o === runway ? [sameNm] : linked[o]?.runway === runway ? [linked[o].nm] : []);
    shift.shownRunways.forEach((runway, i) => {
      const y = i * ROW + 25, line = shift.line(runway); g.font = `700 14px ${FONT}`; g.textAlign = 'left'; g.fillStyle = c.ink; g.fillText(runway, 10, y + 5);
      g.strokeStyle = alpha(c.ink, 0.3); g.lineWidth = 1; g.beginPath(); g.moveTo(X(0), y); g.lineTo(X(SPAN), y); for (let d = 0; d <= SPAN; d += 5) { g.moveTo(X(d), y - 4); g.lineTo(X(d), y + 4); } g.stroke(); g.fillStyle = c.runway; g.fillRect(X(0) - 5, y - 7, 4, 14);
      g.font = `12px ${FONT}`; g.textAlign = 'center'; g.fillStyle = c.soft; if (!line.length) g.fillText(`No one on final for ${runway} yet`, X(SPAN / 2), y - 7);
      for (const nm of marks(runway)) { g.strokeStyle = c.amber; g.lineWidth = 2; g.beginPath(); g.moveTo(X(nm), y - 9); g.lineTo(X(nm), y + 9); g.stroke(); }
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
    if (!d) return;
    // Departures in line, first on the left, and why the first one is waiting.
    const y = shift.shownRunways.length * ROW + 25, queue = shift.queue, why = shift.blocked(); g.textAlign = 'left'; g.font = `700 14px ${FONT}`; g.fillStyle = c.ink; g.fillText(outs.length > 1 ? 'Out' : outs[0], 10, y + 5);
    g.font = `12px ${FONT}`; g.fillStyle = queue.length && why ? c.amber : c.soft; g.fillText(queue.length ? why ? `${queue.length} waiting to take off: ${why}` : 'Cleared for take-off' : 'No one is waiting to take off', L, y - 3);
    g.fillStyle = c.ink; g.fillText(queue.map(q => `${q.callsign} ${outs.length > 1 ? `${q.runway} ` : ''}→${this.airport.arrivals!.departures.exits.find(e => e.id === q.exit)!.beacon}${shift.linedUp(q.runway) === q.callsign ? ' (line up and wait)' : ''}`).join('    '), L, y + 14, w - L - 10);
  }
}
