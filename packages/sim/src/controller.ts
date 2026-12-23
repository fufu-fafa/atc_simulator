import { approachFrame, fromFrame, type Airport } from './airport';
import { bearing, distance, norm360, turn, RAD } from './geo';
import { trueAirspeed, windAt, type Aircraft, type Wind } from './aircraft';
import type { Command } from './sim';

type Frame = [number, number];
export type Action = { vectorTo: Frame } | { altitude: number } | { speed: number } | { base: true } | { intercept: number } | { visual: true };
export interface Step { when?: { near?: number[]; within?: number; lateralAbove?: number; lateralBelow?: number; alongAbove?: number }; do: Action[] }

/** Plays the controller: issues the same commands a player would, from the scenario's step list. */
export class ScriptedController {
  private next = 0; private target: Frame | null = null; private lastVector = 0;
  constructor(private steps: Step[], private airport: Airport, private runway: string, private wind: Wind) {}

  tick(a: Aircraft, time: number): Command[] {
    const end = this.airport.ends[this.runway], f = approachFrame(end, a.pos), out: Command[] = [];
    const s = this.steps[this.next];
    if (s && this.ready(s, a, f)) {
      this.next++;
      for (const d of s.do) {
        if ('vectorTo' in d) { this.target = d.vectorTo; out.push({ heading: this.headingTo(a, d.vectorTo) }); this.lastVector = time; }
        else if ('altitude' in d || 'speed' in d) out.push(d);
        else { this.target = null;
          if ('visual' in d) out.push({ approach: this.runway });
          else if ('base' in d) out.push({ heading: this.round(end.course - Math.sign(f.lateral) * 90) });
          else out.push({ heading: this.round(end.course - Math.sign(f.lateral) * d.intercept) }, { approach: this.runway }); }
      }
    } else if (this.target && time - this.lastVector > 60) {
      // Correct only a real drift, so the radio is not full of 5 degree changes.
      const exact = this.exactHeading(a, this.target);
      if (Math.abs(turn(a.cleared.heading, exact)) >= 6) { out.push({ heading: this.round(exact) }); this.lastVector = time; }
    }
    return out;
  }
  /** Another one that is as far with its steps as this one. */
  copy() { const c = new ScriptedController(this.steps, this.airport, this.runway, this.wind); c.next = this.next; c.target = this.target; c.lastVector = this.lastVector; return c; }
  private ready(s: Step, a: Aircraft, f: { along: number; lateral: number }) {
    const w = s.when; if (!w) return true;
    if (w.near) return distance(a.pos, fromFrame(this.airport.ends[this.runway], w.near[0], w.near[1])) < (w.within ?? 2);
    if (w.lateralAbove !== undefined) return f.lateral > w.lateralAbove;
    if (w.lateralBelow !== undefined) return f.lateral < w.lateralBelow;
    return f.along > (w.alongAbove ?? Infinity);
  }
  private headingTo(a: Aircraft, p: Frame) { return this.round(this.exactHeading(a, p)); }
  /** Heading that makes good the track to a point in the current wind. */
  private exactHeading(a: Aircraft, p: Frame) {
    const track = bearing(a.pos, fromFrame(this.airport.ends[this.runway], p[0], p[1])), w = windAt(this.wind, a.altitude);
    return track + Math.asin(w.kt * Math.sin((w.from - track) * RAD) / trueAirspeed(a.ias, a.altitude)) / RAD;
  }
  /** Nearest 5 degrees magnetic, as spoken on the radio. */
  private round(t: number) { const v = this.airport.data.variationDeg; return norm360(Math.round((t - v) / 5) * 5 + v); }
}
