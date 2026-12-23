// What every position shares: the clock, the radio log, the score and the player's commands.
export const TICK = 0.25;
export interface ShiftLine { time: number; from: 'Arrival' | 'Tower' | 'Ground' | 'pilot' | 'note' | 'alert'; text: string; callsign?: string }
export type ScoreKind = 'landed' | 'departed' | 'tight' | 'delay' | 'commands' | 'goAround' | 'loss' | 'left' | 'storm';
export interface PlayerEntry<I> { tick: number; callsign: string; instructions: I[] }
export const POINTS = { landed: 100, departed: 100, tight: 50, delayPer10s: -1, extraCommand: -5, goAround: -150, loss: -500, left: -150, storm: -50 };
export const FREE_MESSAGES = 6, MAX_LOSSES = 3;
export const spokenRunway = (r: string) => r.replace('L', ' left').replace('R', ' right');
/** A moment the replay goes back to: when, who, what happened and what it cost. Radar pairs: NM apart at the closest (gap), NM needed, and feet apart then. detail: the whole story, where it is not told by those numbers. cause: the last message to any of them before it. margin: for a close call, how near it came to costing points; the smallest is the closest. */
export interface Moment { time: number; kind: 'loss' | 'goAround' | 'left' | 'storm' | 'late' | 'close'; a: string; b: string | null; gap: number | null; need: number | null; vertical: number | null; what: string; detail: string | null; cause: string | null; points: number; margin: number | null }
/** MOMENTS: how many the replay shows, at most. FEWEST: the least it shows if there are that many close calls. */
const MOMENTS = 5, FEWEST = 3;
/** Everything that cost points, worst first, then the closest calls, nearest first, so that there are at least a few. */
export function pickMoments(bad: Moment[], close: Moment[]): Moment[] {
  const worst = [...bad].sort((p, q) => p.points - q.points || p.time - q.time), near = [...close].sort((p, q) => p.margin! - q.margin! || p.time - q.time);
  return [...worst, ...near.slice(0, Math.max(0, FEWEST - worst.length))].slice(0, MOMENTS);
}
export const minutes = (s: number) => { const t = Math.round(s); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

export abstract class Session<I> {
  ticks = 0; log: ShiftLine[] = [];
  over: 'complete' | 'losses' | 'collision' | null = null;
  score: Record<ScoreKind, { count: number; points: number }> = { landed: z(), departed: z(), tight: z(), delay: z(), commands: z(), goAround: z(), loss: z(), left: z(), storm: z() };
  /** Every player command with its tick: the same list on the same seed gives the same shift. */
  playerLog: PlayerEntry<I>[] = [];
  abstract readonly losses: { time: number }[];
  /** The moments for the replay at the end. */ abstract readonly moments: Moment[];
  abstract command(callsign: string, instructions: I[]): string | null;
  abstract step(): void;
  get time() { return this.ticks * TICK; }
  get total() { return Math.round(Object.values(this.score).reduce((s, v) => s + v.points, 0)); }
  protected add(k: ScoreKind, points: number) { this.score[k].count++; this.score[k].points += points; }
  protected write(from: ShiftLine['from'], text: string, callsign?: string) { this.log.push({ time: this.time, from, text, callsign }); }
}
const z = () => ({ count: 0, points: 0 });
