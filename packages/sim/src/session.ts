// What every position shares: the clock, the radio log, the score and the player's commands.
export const TICK = 0.25;
export interface ShiftLine { time: number; from: 'Arrival' | 'Tower' | 'Ground' | 'pilot' | 'note' | 'alert'; text: string; callsign?: string }
export type ScoreKind = 'landed' | 'departed' | 'tight' | 'delay' | 'commands' | 'goAround' | 'loss' | 'left' | 'storm';
export interface PlayerEntry<I> { tick: number; callsign: string; instructions: I[] }
export const POINTS = { landed: 100, departed: 100, tight: 50, delayPer10s: -1, extraCommand: -5, goAround: -150, loss: -500, left: -150, storm: -50 };
export const FREE_MESSAGES = 6, MAX_LOSSES = 3;
export const spokenRunway = (r: string) => r.replace('L', ' left').replace('R', ' right');

export abstract class Session<I> {
  ticks = 0; log: ShiftLine[] = [];
  over: 'complete' | 'losses' | 'collision' | null = null;
  score: Record<ScoreKind, { count: number; points: number }> = { landed: z(), departed: z(), tight: z(), delay: z(), commands: z(), goAround: z(), loss: z(), left: z(), storm: z() };
  /** Every player command with its tick: the same list on the same seed gives the same shift. */
  playerLog: PlayerEntry<I>[] = [];
  abstract readonly losses: { time: number }[];
  abstract command(callsign: string, instructions: I[]): string | null;
  abstract step(): void;
  get time() { return this.ticks * TICK; }
  get total() { return Math.round(Object.values(this.score).reduce((s, v) => s + v.points, 0)); }
  protected add(k: ScoreKind, points: number) { this.score[k].count++; this.score[k].points += points; }
  protected write(from: ShiftLine['from'], text: string, callsign?: string) { this.log.push({ time: this.time, from, text, callsign }); }
}
const z = () => ({ count: 0, points: 0 });
