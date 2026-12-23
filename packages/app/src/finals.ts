import { approachFrame, distance, gapBehind, oneFinal, type Flight, type Shift } from '../../sim/src';
import { alpha, fit, FONT, type Colors } from './colors';

/** Heights: a line for one final, a line with two finals that count as one, and the line for departures. */
const ROW = 44, PAIR = 62, SPAN = 25;
/** The runways someone may be landing on, those whose finals count as one together, the northern one first. */
const lines = (shift: Shift) => shift.shownRunways.reduce<string[][]>((all, r) => { const same = all.find(g => oneFinal(shift.airport, g[0], r)); if (same) same.push(r); else all.push([r]); return all; }, []).map(g => g.sort((p, q) => g.length < 2 ? 0 : shift.airport.ends[q].threshold.y - shift.airport.ends[p].threshold.y));
/** How high the strip has to be for this shift now. */
export const finalsHeight = (shift: Shift) => lines(shift).reduce((h, g) => h + (g.length > 1 ? PAIR : ROW), shift.data.departures ? ROW : 0) + 4;
/** The final approach strip: one line for each final, with the gap between each landing pair and the gap it needs. */
export class Finals {
  constructor(private canvas: HTMLCanvasElement, private colors: { now: Colors }) {}
  draw(shift: Shift, selected: string | null) {
    const { g, w, h } = fit(this.canvas), c = this.colors.now; if (!w || !h) return; g.clearRect(0, 0, w, h); const L = 50;
    const d = shift.data.departures, change = shift.data.change, outs = d ? [...new Set([d.runway, ...Object.values(d.byAirline ?? {}), ...change ? [change.departures] : []])] : []; let top = 0;
    for (const group of lines(shift)) {
      // Of two finals side by side one threshold comes first. Distances count from there, and the other one lies beyond it.
      const pair = group.length > 1, end = shift.airport.ends[group.reduce((p, q) => approachFrame(shift.airport.ends[p], shift.airport.ends[q].threshold).along > 0 ? q : p)], along = (f: Flight) => approachFrame(end, f.a.pos).along, starts = new Map(group.map(r => [r, approachFrame(end, shift.airport.ends[r].threshold).along])), least = Math.min(...starts.values());
      const X = (nm: number) => L + Math.max(0, nm - least) / (SPAN - least) * (w - L - 40), Y = (r: string) => top + (!pair ? 25 : group.indexOf(r) ? 44 : 20), line = shift.inLine(group[0]).sort((p, q) => along(p) - along(q));
      for (const r of group) {
        const y = Y(r), from = starts.get(r)!; g.font = `700 14px ${FONT}`; g.textAlign = 'left'; g.fillStyle = c.ink; g.fillText(r, 10, y + 5);
        g.strokeStyle = alpha(c.ink, 0.3); g.lineWidth = 1; g.beginPath(); g.moveTo(X(from), y); g.lineTo(X(SPAN), y); for (let nm = 0; nm + from <= SPAN; nm += 5) { g.moveTo(X(nm + from), y - 4); g.lineTo(X(nm + from), y + 4); } g.stroke(); g.fillStyle = c.runway; g.fillRect(X(from) - 5, y - 7, 4, 14);
        // A landing inside these lines stops take-offs: from the runway linked to this one, or from this runway itself.
        for (const nm of outs.flatMap(o => shift.landingsFor(o).filter(l => l.runway === r).map(l => l.nm))) { g.strokeStyle = c.amber; g.lineWidth = 2; g.beginPath(); g.moveTo(X(nm + from), y - 9); g.lineTo(X(nm + from), y + 9); g.stroke(); }
      }
      if (!line.length) { g.font = `12px ${FONT}`; g.textAlign = 'center'; g.fillStyle = c.soft; g.fillText(`No one on final for ${group.join(' or ')} yet`, X(SPAN / 2), pair ? top + 36 : top + 18); }
      line.forEach((f, k) => {
        const rw = f.a.cleared.approach!, x = X(along(f)), y = Y(rw), next = line[k + 1], picked = f.a.callsign === selected, over = pair && !group.indexOf(rw);
        if (next) {
          // Red only when separation is broken. In fog more than that is wanted, and too little of it is amber.
          const gap = distance(f.a.pos, next.a.pos), need = shift.gapFor(f, next), spare = gap - need, broken = gap < gapBehind(f.a, next.a, shift.airport), close = broken || spare < 0.5, nx = X(along(next)), ny = Y(next.a.cleared.approach!), color = broken ? c.red : close ? c.amber : c.soft;
          if (close) { g.strokeStyle = color; g.lineWidth = 3; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); }
          g.font = `${close ? '700 ' : ''}12px ${FONT}`; g.textAlign = 'center'; const words = `${broken ? '■ ' : close ? '! ' : ''}${gap.toFixed(1)} of ${need}`, ty = pair ? top + 36 : y - 8; if (pair) { g.strokeStyle = c.paper; g.lineWidth = 4; g.lineJoin = 'round'; g.strokeText(words, (x + nx) / 2, ty); } g.fillStyle = color; g.fillText(words, (x + nx) / 2, ty);
        }
        g.fillStyle = picked ? c.mag : c.ink; g.beginPath(); g.moveTo(x - 6, y); g.lineTo(x + 5, y - 6); g.lineTo(x + 5, y + 6); g.closePath(); g.fill(); g.font = `11px ${FONT}`; g.textAlign = k ? 'center' : 'left'; g.fillText(f.a.callsign, k ? x : x - 6, over ? y - 9 : y + (pair ? 15 : 17));
      });
      top += pair ? PAIR : ROW;
    }
    if (!d) return;
    // Departures in line, first on the left, and why the first one is waiting.
    const y = top + 25, queue = shift.queue, why = shift.blocked(); g.textAlign = 'left'; g.font = `700 14px ${FONT}`; g.fillStyle = c.ink; g.fillText(outs.length > 1 ? 'Out' : outs[0], 10, y + 5);
    g.font = `12px ${FONT}`; g.fillStyle = queue.length && why ? c.amber : c.soft; g.fillText(queue.length ? why ? `${queue.length} waiting to take off: ${why}` : 'Cleared for take-off' : 'No one is waiting to take off', L, y - 3);
    g.fillStyle = c.ink; g.fillText(queue.map(q => `${q.callsign} ${outs.length > 1 ? `${q.runway} ` : ''}→${shift.airport.arrivals!.departures.exits.find(e => e.id === q.exit)!.beacon}${shift.linedUp(q.runway) === q.callsign ? ' (line up and wait)' : ''}`).join('    '), L, y + 14, w - L - 10);
  }
}
