import { approachFrame, type Airport } from './airport';
import { bearing, move, norm360, turn } from './geo';
import { stepAircraft, trueAirspeed, type Aircraft, type Performance, type Wind } from './aircraft';
import { ScriptedController, type Step } from './controller';
import { TICK } from './session';

/** Headings inside the simulation are degrees true. Screens and radio use magnetic. */
export type Command = { heading: number } | { altitude: number } | { speed: number } | { approach: string };
export interface Scenario {
  callsign: string; spoken: string; aircraft: string; runway: string; wind: Wind;
  entries: { id: string; beacon: string; rangeNm: number; altitudeFt: number; ias: number; steps: Step[] }[];
}
export interface LogLine { time: number; from: 'Arrival' | 'Tower' | 'pilot' | 'note'; text: string }

const mulberry32 = (a: number) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const say = (n: number) => n.toLocaleString('en-US');

export class Simulation {
  ticks = 0; log: LogLine[] = []; aircraft: Aircraft; manual = false;
  /** Every player command with its tick: replaying this list reproduces the run exactly. */
  playerLog: { tick: number; commands: Command[] }[] = [];
  private queue: { at: number; commands: Command[] }[] = [];
  private controller: ScriptedController; private random: () => number; private handedOff = false;

  constructor(readonly airport: Airport, readonly scenario: Scenario, readonly entryId: string, perf: Performance, readonly seed = 1) {
    const e = scenario.entries.find(e => e.id === entryId)!, b = airport.beacons[e.beacon], home = { x: 0, y: 0 };
    this.random = mulberry32(seed);
    const heading = bearing(b, home), tas = trueAirspeed(e.ias, e.altitudeFt);
    this.aircraft = { callsign: scenario.callsign, perf, pos: move(home, bearing(home, b), e.rangeNm), altitude: e.altitudeFt, ias: e.ias, heading, bank: 0, vs: 0,
      groundSpeed: tas, track: heading, phase: 'vectors', cleared: { heading, altitude: e.altitudeFt, speed: e.ias, approach: null } };
    this.controller = new ScriptedController(e.steps, airport, scenario.runway, scenario.wind);
    this.write('pilot', `Jakarta Arrival, ${scenario.spoken}, ${this.level(e.altitudeFt)}, inbound from ${b.name}.`);
  }
  get time() { return this.ticks * TICK; }
  get done() { return this.aircraft.phase === 'stopped'; }
  get frame() { return approachFrame(this.airport.ends[this.scenario.runway], this.aircraft.pos); }

  /** A player command. The first one takes over from the scripted controller. */
  command(commands: Command[]) {
    if (['flare', 'rollout', 'stopped'].includes(this.aircraft.phase)) return;
    if (!this.manual) this.queue = []; // drop anything the scripted controller sent but the crew has not acted on
    this.manual = true; this.playerLog.push({ tick: this.ticks, commands }); this.transmit(commands);
  }
  step() {
    if (this.done) return;
    const a = this.aircraft;
    if (!this.manual && a.phase === 'vectors' && !this.queue.length) { const c = this.controller.tick(a, this.time); if (c.length) this.transmit(c); }
    for (const q of this.queue.filter(q => q.at <= this.time)) this.apply(q.commands);
    this.queue = this.queue.filter(q => q.at > this.time);
    for (const e of stepAircraft(a, this.airport, this.scenario.wind, TICK)) this.onEvent(e);
    if (a.phase === 'glide' && !this.handedOff && this.frame.along < 8) { this.handedOff = true; this.write('Arrival', `${this.scenario.spoken}, contact Soekarno-Hatta Tower.`); this.write('Tower', `${this.scenario.spoken}, runway ${this.spokenRunway}, cleared to land.`); }
    this.ticks++;
  }
  private transmit(commands: Command[]) {
    const words = commands.map(c => this.phrase(c));
    this.write('Arrival', `${this.scenario.spoken}, ${words.join(', ')}.`);
    // Crews answer and start to act after 2 to 5 seconds.
    const at = this.time + 2 + this.random() * 3, last = this.queue.at(-1)?.at ?? 0;
    this.queue.push({ at: Math.max(at, last), commands }); // never out of order
  }
  private apply(commands: Command[]) {
    const a = this.aircraft, done: string[] = [];
    for (const c of commands) {
      if ('speed' in c && (c.speed < a.perf.minKt || c.speed > a.perf.maxKt)) { done.push(`unable ${c.speed} knots`); continue; }
      if ('altitude' in c && c.altitude < 1500) { done.push(`unable ${say(c.altitude)} feet, terrain`); continue; }
      done.push(this.phrase(c));
      if ('heading' in c) { a.cleared.heading = norm360(c.heading); if (a.phase !== 'vectors') { a.phase = 'vectors'; a.cleared.approach = null; done.push('approach cancelled'); } }
      else if ('altitude' in c) { a.cleared.altitude = c.altitude; if (a.phase === 'glide') { a.phase = 'vectors'; a.cleared.approach = null; done.push('approach cancelled'); } }
      else if ('speed' in c) a.cleared.speed = c.speed;
      else a.cleared.approach = c.approach;
    }
    const text = done.join(', ');
    this.write('pilot', `${text[0].toUpperCase()}${text.slice(1)}, ${this.scenario.spoken}.`);
  }
  private onEvent(e: string) {
    const a = this.aircraft, rw = this.spokenRunway, d = this.frame.along;
    if (e === 'localizer') this.write('pilot', `Established on final approach runway ${rw}, ${this.scenario.spoken}.`);
    if (e === 'glide') this.write('note', `On the 3° glide path, ${d.toFixed(1)} NM to run.`);
    if (e === 'missed-localizer') this.write('note', 'Crossed final at too steep an angle to turn on. Turn back and try 30° or less.');
    if (e === 'go-around') this.write('pilot', `Going around, ${this.scenario.spoken}.`);
    if (e === 'touchdown') this.write('note', `Touchdown, ${Math.round(a.landing!.pastThresholdM)} m past the threshold.`);
    if (e === 'stopped') this.write('note', 'Stopped on the runway. Taxiing arrives in phase 3.');
  }
  magnetic(t: number) { const m = Math.round(norm360(t - this.airport.data.variationDeg)); return m === 0 ? 360 : m; }
  private get spokenRunway() { return this.scenario.runway.replace('L', ' left').replace('R', ' right'); }
  level(ft: number) { return ft > this.airport.data.transitionAltitudeFt ? `flight level ${Math.round(ft / 100)}` : `${say(ft)} feet`; }
  private phrase(c: Command): string {
    const a = this.aircraft;
    if ('heading' in c) { const t = turn(a.heading, c.heading); return `${Math.abs(t) < 2 ? 'fly' : t > 0 ? 'turn right' : 'turn left'} heading ${String(this.magnetic(c.heading)).padStart(3, '0')}`; }
    if ('altitude' in c) return `${c.altitude < a.altitude ? 'descend' : 'climb'} to ${this.level(c.altitude)}`;
    if ('speed' in c) return `speed ${c.speed} knots`;
    return `cleared ILS approach runway ${this.spokenRunway}`;
  }
  private write(from: LogLine['from'], text: string) { this.log.push({ time: this.time, from, text }); }
}
