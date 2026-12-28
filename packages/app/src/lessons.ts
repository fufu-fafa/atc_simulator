// The tutorial: three lessons at Jakarta, one for each position. A lesson is a real shift with fixed traffic and a list of steps.
// Time stands still while a step is read or asks for something, so nobody can be too late. Nothing here touches the screen.
import { approachFrame, bearing, distance, established, fromFrame, Ground, onGround, turn, turningNames, type Arrival, type FieldInstruction, type Flight, type Instruction, type Point, type Shift, type ShiftData, type Tower, type TowerFlight, type TowerPlan, type TowerShiftData } from '../../sim/src';
import lesson1 from '../../../data/scenarios/lesson1.json';
import lesson2 from '../../../data/scenarios/lesson2.json';
import lesson3 from '../../../data/scenarios/lesson3.json';

type Say = Instruction | FieldInstruction;
/** What the player has on screen but not sent: which gauges and buttons are set, and whether the route on the map is complete. */
export interface Hands { drafted: string[]; route: boolean }
export interface Now extends Hands { radar: Shift; tower: Tower }
type Told<T> = T | ((c: Now) => T);
/** A place to show on the radar. */
export interface Mark { at: Point; text: string }
/** One step. With `wants`, time stands still until those messages have been sent to `who`. With `until`, time runs until it is true. With neither, the player reads it and presses Next. */
export interface Step {
  title: string; text: Told<string>;
  /** The messages to send, by kind: true for any, or the lowest and highest value. */ wants?: Record<string, true | [number, number] | string>; who?: string; /** What to answer when something else is sent. */ wrong?: string;
  until?: (c: Now) => boolean; /** Time speed while it runs. */ speed?: number; /** The player works alone, and the text is a tip that changes. */ solo?: boolean;
  /** What to point at, as a CSS selector. */ look?: Told<string>; mark?: (c: Now) => Mark | null;
}
export interface Lesson { id: string; name: string; about: string; minutes: number; radar?: ShiftData & { traffic: Arrival[] }; field?: TowerShiftData & { traffic: TowerPlan[] }; steps: Step[]; /** The shift to go on with. */ shift: string }

const RUNWAY = '25L', kindOf = (i: Say) => Object.keys(i)[0];

// Radar.
const flight = (c: Now, id: string) => c.radar.find(id);
const landed = (c: Now, id: string) => { const f = flight(c, id); return !f || f.touchdown !== null; };
const place = (c: Now, along: number, lateral: number) => fromFrame(c.radar.airport.ends[RUNWAY], along, lateral);
/** It has to be on final this far out: at 3,000 ft it meets the glide path about 9 NM from the runway, and further in it is too high to land. */
const JOIN_NM = 10;
/** The first message a flight still needs, for a player who works alone. */
function radarTip(c: Now, id: string): string {
  const f = flight(c, id); if (!f) return `${id} is about to call.`; if (f.touchdown !== null || onGround(f.a)) return `${id} is down.`;
  const a = f.a, { along, lateral } = c.radar.frame(f), told = f.queue.at(-1)?.instructions; if (told) return `${id} is answering.`;
  if (f.tower) return 'It is with Tower now. Wait for the landing.';
  if (established(a)) return along > 10 ? 'It is on final, and follows it down by itself. Hand it to Tower at about 8 NM.' : 'Press To Tower now.';
  if (a.missed) return `It is going around and climbs to 3,000 ft. In a moment, bring it back the same way.`;
  if (a.cleared.altitude > 3000) return `Bring ${id} down to 3,000 ft: set the altitude gauge, then press Send.`;
  const joins = a.cleared.approach ? joinsAt(f, c) : null;
  if (joins !== null) return joins > JOIN_NM ? 'It is cleared, and turns onto final by itself. Wait for it.' : `It would meet final too close to the runway, and too high. Turn it to about ${String(heading(c, c.radar.airport.ends[RUNWAY].course + 180 - Math.sign(lateral) * 30)).padStart(3, '0')}, and bring it back further out.`;
  if (Math.abs(lateral) < 4.5 && along - Math.abs(lateral) / Math.tan(28 * Math.PI / 180) > JOIN_NM) return `It is close to final. Set heading ${heading(c, c.radar.airport.ends[RUNWAY].course - Math.sign(lateral) * 28)}, press Clear 25L, then Send.`;
  const aim = place(c, 18, Math.sign(lateral) * 3), to = heading(c, bearing(a.pos, aim)), now = c.radar.magnetic(a.cleared.heading);
  return Math.abs(turn(now, to)) <= (distance(a.pos, aim) < 7 ? 40 : 15) && !a.cleared.direct ? 'It is on its way to final. Wait until it is about 3 NM from the line.' : `Turn it to about ${String(to).padStart(3, '0')}. That takes it to the final, 18 NM out.`;
}
const heading = (c: Now, deg: number) => Math.round(c.radar.magnetic(deg) / 5) * 5 || 360;
/** How far out its heading takes it across the final, in NM; null if it does not, or at more than 45°, where the crew cannot turn on. */
function joinsAt(f: Flight, c: Now): number | null {
  const end = c.radar.airport.ends[RUNWAY], { along, lateral } = approachFrame(end, f.a.pos), off = turn(f.a.cleared.heading, end.course); if (off * lateral <= 0 || Math.abs(off) > 45) return null;
  return along - Math.abs(lateral) / Math.tan(Math.abs(off) * Math.PI / 180);
}

const A = 'GIA412', B = 'CTV207';
const radarSteps: Step[] = [
  { title: 'Welcome to Jakarta', text: `You are Arrival: you guide aircraft down to the runway. ${A} has just called you. It is the pink one on the map. Time stands still while you read.` },
  { title: 'What the map shows', text: `The long pink line is the final for runway 25L. Every landing flies down it. The label beside ${A} shows its height, 070 for 7,000 ft, and below that its speed in knots. The line ahead of it ends where it will be in a minute.` },
  { title: 'Turn it towards the final', text: c => c.drafted.includes('heading') ? 'Good. Press Send to say it on the radio.' : `Drag a line from ${A} to the ring on the map, or turn the heading dial to 330. Then press Send.`, who: A, wants: { heading: [320, 340] }, wrong: 'Send a heading between 320 and 340 first: the ring is at 330.', look: c => c.drafted.includes('heading') ? '#send' : '#gauge-heading', mark: c => c.drafted.includes('heading') ? null : { at: place(c, 22.4, -3.5), text: 'Drag to here' } },
  { title: 'Bring it down', text: c => c.drafted.includes('altitude') ? 'Press Send when the pink number says 3,000.' : 'Aircraft join the final at about 3,000 ft. Drag the altitude gauge down to 3, or hold its − button, then press Send.', who: A, wants: { altitude: [3000, 3000] }, wrong: 'Set the altitude to 3,000 ft first.', look: c => c.drafted.includes('altitude') ? '#send' : '#gauge-altitude, #less-altitude' },
  { title: 'Slow it down', text: c => c.drafted.includes('speed') ? 'Press Send when the pink number says 210.' : 'Slow aircraft turn tighter and are easier to space. Set the speed to 210. You can also type: S210, then Enter.', who: A, wants: { speed: [200, 220] }, wrong: 'Set the speed to 210 first.', look: c => c.drafted.includes('speed') ? '#send' : '#gauge-speed, #less-speed, #line' },
  { title: 'Watch it turn', text: 'The crew reads your messages back and acts a few seconds later. Time runs at 4× now. You can change that at the top of the screen.', until: c => { const f = flight(c, A); return !f || c.radar.frame(f).lateral > -3.5; }, speed: 4, look: '#speeds' },
  { title: 'Turn it onto final', text: c => { const h = c.drafted.includes('heading'), a = c.drafted.includes('approach'); return h && a ? 'Both are set. Press Send: they go out in one message.' : `The final points to 247. Meet it at 30° or less, and the crew can turn on.${h ? '' : ' Set the heading to 275.'} ${h ? 'Now press' : 'Then press'} Clear 25L.`; }, who: A, wants: { heading: [265, 280], approach: RUNWAY }, wrong: 'Send heading 275 and Clear 25L now.', look: c => !c.drafted.includes('heading') ? '#gauge-heading' : !c.drafted.includes('approach') ? '#approaches button' : '#send', mark: c => c.drafted.includes('heading') ? null : { at: place(c, 16, 0), text: 'Meet it here' } },
  { title: 'Down the final', text: c => { const f = flight(c, A); return f && established(f.a) ? 'It is on final and flies down it by itself. Under the map you see how far out it is and, on a large screen, its height against the glide path.' : 'Cleared for the approach, it turns onto the line by itself. Watch it join.'; }, until: c => { const f = flight(c, A); return !f || established(f.a) && c.radar.frame(f).along < 8; }, speed: 4, look: '#finals, #profile' },
  { title: 'Hand it to Tower', text: 'It is 8 NM out, and your part is done. Press To Tower, so that Tower can clear it to land. Without that, the crew goes around at 1.5 NM.', who: A, wants: { tower: true }, wrong: 'Press To Tower first.', look: '#tower' },
  { title: 'Wait for the landing', text: c => landed(c, A) ? 'It is down: 100 points. The next one is about to call.' : 'A landing gives 100 points. Late flights, go-arounds and too many messages cost points, and aircraft too close together cost most of all.', until: c => landed(c, A) && !!flight(c, B), speed: 4, look: '.tally' },
  { title: 'Your turn', text: `${B} comes in from the south. Do the same again: down to 3,000 ft, towards the final, Clear 25L, then To Tower. You will get tips, but time does not wait for you now.`, who: B },
  { title: `Bring in ${B}`, text: c => radarTip(c, B), until: c => landed(c, B), speed: 4, solo: true, who: B },
  { title: 'Radar lesson finished', text: c => `${c.radar.score.landed.count > 1 ? 'Both are down.' : `${B} did not land this time. You can start the lesson again, or go on.`} In a shift, several aircraft come at once: keep them 3 NM or 1,000 ft apart. A dashed amber circle warns you a minute before two get too close. Space pauses.` },
];

// Tower.
const D1 = 'GIA208', L1 = 'BTK551', D2 = 'AWQ349', L2 = 'GIA630';
const button = (label: string, id: string) => `#bays button[aria-label="${label}, ${id}"], #bubble button[aria-label="${label}, ${id}"]`;
const on = (c: Now, id: string): TowerFlight | undefined => c.tower.find(id);
/** Has everyone landed, crossed and left? */
const cleared = (c: Now) => { const f = on(c, L2); return c.tower.score.departed.count > 1 && c.tower.score.landed.count > 1 && (!f || f.stage === 'taxi in' && !c.tower.ahead(f)); };
function towerTip({ tower }: Now): string {
  const tips: string[] = [];
  for (const f of tower.flights) {
    const id = f.a.callsign, why = (say: FieldInstruction) => tower.rule(f, say)?.replace(/\.$/, '');
    if (f.stage === 'final' && !f.told.has('land')) return `Clear ${id} to land. It has to know before 1.5 NM.`;
    if (f.stage === 'around') tips.push(`${id} is going around. Arrival brings it back in a few minutes.`);
    if (f.stage === 'holding' && f.plan.arriving && !f.told.has('cross')) { const no = why({ cross: true }); if (!no) return `${id} can cross 25R now.`; tips.push(`${id} wants to cross. Wait: ${no}.`); }
    if (!f.plan.arriving && ['holding', 'lining up', 'lined up'].includes(f.stage) && !f.told.has('takeOff')) { const no = why({ takeOff: true }); if (!no) return `${id} can take off now.`; if (f.stage === 'holding' && !f.told.has('lineUp') && !why({ lineUp: true })) return `${id} cannot take off yet, but it can line up.`; tips.push(`${id} has to wait: ${no}.`); }
  }
  return tips[0] ?? 'Nobody needs you right now. Watch the strips: an amber edge means someone is waiting.';
}
const towerSteps: Step[] = [
  { title: 'Welcome to the tower', text: 'You run two runways: aircraft land on 24, the upper one, and take off from 25R, the lower one. They taxi by themselves, but nobody lands, takes off or crosses a runway without your word.' },
  { title: 'Strips and runways', text: 'Every flight has a strip on this list, with buttons for what you can say to it now. The lines under the map show who is on final for each runway, and whether a take-off may start.', look: '#bays, #finals' },
  { title: 'Clear a landing', text: `${L1} is on final for 24 and needs your clearance before 1.5 NM, or it goes around. Press Clear to land.`, who: L1, wants: { land: true }, wrong: `First clear ${L1} to land.`, look: button('Clear to land', L1) },
  { title: 'Why Take off is grey', text: `${D1} is ready on the other runway, but its strip shows why it cannot go. The two runways are only 500 m apart, so a take-off needs the next landing at least 3 NM out. The amber mark under the map shows that distance.`, who: D1, look: '#finals' },
  { title: 'Use the wait', text: `${D1} can already move onto the runway and wait there. That saves time later. Press Line up.`, who: D1, wants: { lineUp: true }, wrong: `Tell ${D1} to line up first.`, look: button('Line up', D1) },
  { title: 'Wait for the landing', text: `${L1} has to land and slow down before ${D1} may go.`, until: c => { const f = on(c, D1); return !f || on(c, L1)?.stage !== 'final' && f.stage === 'lined up' && !c.tower.rule(f, { takeOff: true }); }, speed: 2 },
  { title: 'Clear the take-off', text: `Now it is free: ${L1} has slowed down and nobody else is close. Press Take off.`, who: D1, wants: { takeOff: true }, wrong: `Clear ${D1} for take-off first.`, look: button('Take off', D1) },
  { title: 'Look where the landing goes', text: `${L1} has to cross 25R to reach its gate. It stops at the red bar and asks you. It cannot cross before ${D1} has passed.`, until: c => { const f = on(c, L1); return !f || f.stage === 'holding' && !c.tower.rule(f, { cross: true }); }, speed: 2, who: L1 },
  { title: 'Let it cross', text: `${D1} is gone and the runway is free. Press Cross 25R.`, who: L1, wants: { cross: true }, wrong: `Let ${L1} cross first.`, look: button('Cross 25R', L1) },
  { title: 'Your turn', text: `${L2} is coming in, and ${D2} is taxiing out. Land one, send off the other, and get ${L2} across 25R. You will get tips, but time does not wait for you now.`, who: L2 },
  { title: 'Run the runways', text: towerTip, until: cleared, speed: 2, solo: true },
  { title: 'Tower lesson finished', text: 'That is the whole job: fit take-offs and crossings between the landings. In relaxed mode a clearance that breaks a rule stays grey. In realistic mode it goes out, and costs 500 points. Enter gives the selected aircraft its next clearance.' },
];

// Ground.
const P1 = 'CTV149', G1 = 'LNI823', P2 = 'LNI614', G2 = 'CTV382';
/** The road that was asked for last. A card asks for its road again and again, and working one out takes time. */
let known: { g: Ground | null; key: string; road: string } = { g: null, key: '', road: '' };
/** The shortest route as the buttons to press, one after another, each with what it says. */
export function road(c: Now, id: string): string {
  const g = c.tower, f = on(c, id); if (!(g instanceof Ground) || !f) return ''; const drawn = g.shortest(f, []), all = drawn && g.chosen(f, drawn.ways); if (!all) return '';
  const key = `${id} ${all}`; if (known.g === g && known.key === key) return known.road; const names: string[] = [];
  for (let ways: number[] = []; !g.finished(f, ways);) { const next = g.turnings(f, ways), i = next.findIndex(t => t.ways.every((w, k) => w === all[k])); if (i < 0) break; names.push(turningNames(next)[i]); ways = next[i].ways; }
  known = { g, key, road: names.join(' → ') }; return known.road;
}
const knows = (c: Now, id: string) => { const f = on(c, id); return !!f && c.tower instanceof Ground && c.tower.hasRoute(f); };
/** Has it been given a route, and set off? */
const away = (c: Now, id: string) => { const f = on(c, id); return !!f && !f.asks && knows(c, id) && ['taxi out', 'taxi in', 'holding', 'lining up', 'lined up', 'rolling', 'airborne'].includes(f.stage); };
const gone = (c: Now, id: string) => away(c, id) || !on(c, id) && c.tower.time > 700;
function groundTip(c: Now): string {
  const g = c.tower as Ground, tips: string[] = [];
  for (const id of [G1, G2, P1, P2]) {
    const f = on(c, id); if (!f || !f.asks) continue;
    if (f.asks === 'taxi' && g.hasRoute(f)) return `${id} is ready. Press Taxi.`;
    if (f.asks === 'taxi') return `${id} has landed and needs a route to gate ${f.plan.gate}, for example ${road(c, id)}. Then press Taxi.`;
    const drawn = g.shortest(f, []), no = drawn && g.rule(f, { push: drawn }); if (no) { tips.push(`${id} wants to push back. Wait: ${no}`); continue; }
    return `${id} wants to push back. Select it, build its route, for example ${road(c, id)}, then press Push back.`;
  }
  return tips[0] ?? 'Nobody needs you right now. An amber ring on the map means someone is waiting for you.';
}
const groundSteps: Step[] = [
  { title: 'Welcome to the taxiways', text: `You are Ground: you bring departures from their gate to the runway, and landings to their gate. Tower looks after the runway. ${P1} is ringed because it is waiting for you.`, who: P1 },
  { title: 'Build a route, then push back', text: c => c.route ? 'The route is complete, so the crew knows which way to face. Press Push back.' : `Press the next taxiway on the map or in the list, one after another, up to a ringed holding point: ${road(c, P1)}. Back undoes one step.`, who: P1, wants: { push: true }, wrong: `Give ${P1} a route and push it back first.`, look: c => c.route ? button('Push back', P1) : '#next' },
  { title: 'The pushback', text: 'A tug pushes it out of the gate. That takes a minute or two, so time runs at 8×.', until: c => on(c, P1)?.asks === 'taxi', speed: 8 },
  { title: 'Send it off', text: c => knows(c, P1) || c.route ? 'It is ready and knows its route. Press Taxi.' : `It was pushed back without a route, so build one now: ${road(c, P1)}. Then press Taxi.`, who: P1, wants: { taxi: true }, wrong: `Tell ${P1} to taxi first.`, look: c => knows(c, P1) || c.route ? button('Taxi', P1) : '#next' },
  { title: 'On its way', text: c => on(c, P1)?.reached || !on(c, P1) ? `${P1} is at the runway and with Tower: 100 points. ${G1} is landing now.` : `${P1} follows its route by itself. At the holding point it goes to Tower, and you get 100 points. If you ever need to stop someone, press Hold.`, until: c => on(c, G1)?.asks === 'taxi', speed: 8 },
  { title: 'Bring a landing in', text: c => c.route ? 'The route is complete. Press Taxi.' : `${G1} has left the runway and does not know the way. Until it has a route it blocks the exit for the next landing. Build one to its ringed gate: ${road(c, G1)}.`, who: G1, wants: { taxi: true }, wrong: `Give ${G1} its route first.`, look: c => c.route ? button('Taxi', G1) : '#next' },
  { title: 'Wait for the next call', text: 'Taxi lanes between the gates have room for one aircraft. Two that go opposite ways cannot pass each other there, so look who is coming before you choose a route.', until: c => !!on(c, P2), speed: 4 },
  { title: 'Your turn', text: `${P2} wants to push back, and ${G2} lands soon. Send both on their way. You will get tips, but time does not wait for you now.`, who: P2 },
  { title: 'Two on your own', text: groundTip, until: c => gone(c, P2) && gone(c, G2), speed: 4, solo: true },
  { title: 'Ground lesson finished', text: 'Both are on their way, and the rest happens by itself. In relaxed mode crews let each other pass. In realistic mode they do not: an amber ring warns you before two of them meet nose to nose.' },
];

export const LESSONS: Lesson[] = [
  { id: 'L1', name: 'Radar', about: lesson1.teaches, minutes: 7, radar: lesson1 as unknown as Lesson['radar'], steps: radarSteps, shift: '1' },
  { id: 'L2', name: 'Tower', about: lesson2.teaches, minutes: 6, field: lesson2 as unknown as Lesson['field'], steps: towerSteps, shift: 'T1' },
  { id: 'L3', name: 'Ground', about: lesson3.teaches, minutes: 4, field: lesson3 as unknown as Lesson['field'], steps: groundSteps, shift: 'G1' },
];

/** Goes through the steps of one lesson, and holds back messages that a step has no use for. */
export class Coach {
  i = 0; /** Kinds of message sent in this step. */ private sent = new Set<string>();
  constructor(readonly lesson: Lesson, private session: () => Shift | Tower, private hands: () => Hands) {}
  get step() { return this.lesson.steps[this.i]; }
  get finished() { return this.i === this.lesson.steps.length - 1; }
  /** The shift is over before the lesson is. */
  get broken() { return !this.finished && !!this.session().over; }
  /** Does time stand still? */
  get holds() { return !this.step.until; }
  /** Is there nothing to do but read it? */
  get reads() { return this.holds && !this.step.wants && !this.finished; }
  private get now(): Now { const s = this.session(); return { ...this.hands(), radar: s as Shift, tower: s as Tower }; }
  private say<T>(v: Told<T>): T { return typeof v === 'function' ? (v as (c: Now) => T)(this.now) : v; }
  get text() { return this.say(this.step.text); }
  get look() { return this.step.look ? this.say(this.step.look) : null; }
  get mark() { return this.step.mark?.(this.now) ?? null; }
  /** Goes to a step. Going back is only for a page that was reloaded, at the point the shift had reached. */
  to(i: number) { this.i = Math.min(Math.max(0, i), this.lesson.steps.length - 1); this.sent.clear(); }
  next() { if (this.reads) this.to(this.i + 1); }
  /** Why a message has to wait, or null when it fits this step. */
  refuses(callsign: string, says: Say[]): string | null {
    const { step } = this; if (step.solo) return null; if (this.finished) return 'The lesson is finished.'; if (!step.wants) return this.reads ? 'Read this step first, then press Next.' : 'Wait a moment: nothing to say yet.';
    const fits = callsign === step.who && says.every(i => { const k = kindOf(i), want = step.wants![k], v = (i as Record<string, unknown>)[k]; return want === true || typeof want === 'string' && v === want || Array.isArray(want) && this.within(k, v as number, want); });
    return fits ? null : step.wrong!;
  }
  private within(kind: string, v: number, [low, high]: [number, number]) { const n = kind === 'heading' ? (this.session() as Shift).magnetic(v) : v; return n >= low && n <= high; }
  /** Notes a message that went out. */
  heard(says: Say[]) { for (const i of says) this.sent.add(kindOf(i)); if (this.step.wants && Object.keys(this.step.wants).every(k => this.sent.has(k))) this.to(this.i + 1); }
  /** To be called after every step of the shift. Returns whether the lesson has moved on. */
  watch(): boolean { if (!this.step.until?.(this.now)) return false; this.to(this.i + 1); return true; }
}
