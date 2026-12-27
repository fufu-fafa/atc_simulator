import { Ground, makeDepartures, makeTowerTraffic, makeTraffic, norm360, onGround, parseCommand, parseGround, parseTower, RadarGround, Shift, TICK, Tower, type Flight, type Instruction, type PlayerEntry, type ScoreKind, type Moment, type FieldInstruction, type TowerPlan, type TowerShiftData } from '../../sim/src';
import airlines from '../../../data/aircraft/airlines.json';
import { watchColors } from './colors';
import { BOARD_ROW, Desk } from './desk';
import { Finals, finalsHeight } from './finals';
import { headingDial, tape } from './instruments';
import { Coach } from './lessons';
import { fleet, PLACES, type Place } from './places';
import { Profile } from './profile';
import { Scope, type Trail } from './scope';
import { play, sound } from './sound';

interface Saved { airport?: string; shift?: string; realistic?: boolean; seed?: number; ticks?: number; player?: PlayerEntry<Instruction | FieldInstruction>[]; speed?: number; /** The step of the lesson. */ lesson?: number }
interface Draft { heading: number | null; altitude: number | null; speed: number | null; approach: string | null; direct: string | null; hold: string | null | undefined }
const $ = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const colors = watchColors(), SWEEP = 4, SPEEDS = [0, 1, 2, 4, 8, 16];
const store = { get: (k: string) => { try { return localStorage.getItem(`cgk-${k}`); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(`cgk-${k}`, v); } catch { /* private window: nothing is kept */ } } };
const noDraft = (): Draft => ({ heading: null, altitude: null, speed: null, approach: null, direct: null, hold: undefined });

/** The airport being worked at, and the one whose shifts the menu shows. */
let here = PLACES.find(p => p.id === store.get('airport')) ?? PLACES[0], browsing = here;
/** The radar shift, and the Tower shift when that is being played instead. */
let shift!: Shift, taxiing!: RadarGround, tower: Tower | null = null, selected: string | null = null, draft = noDraft(), trails = new Map<string, Trail[]>(), speed = 0, owed = 0, written = 0, realistic = store.get('mode') === 'realistic', said: string[] = [], recall = 0, warned = new Set<string>();
/** Watching a finished radar shift again: the shift as it ended, its moments, which one is on, how far through the player's messages the replay is, and whether it has reached the moment yet. */
let replay: { of: Shift | Tower; taxi: RadarGround; trails: Map<string, Trail[]>; moments: Moment[]; i: number; p: number; reached: boolean } | null = null;
/** The lesson under way, if the player is in the tutorial. */
let lesson: Coach | null = null;
/** Seconds of the run-up to a moment. */
const LEAD = 45;
const picked = () => shift.find(selected), now = (): Shift | Tower => tower ?? shift;
const scope = new Scope($<HTMLCanvasElement>('scope'), colors, {
  select, moved: () => showFollow(),
  heading: (id, deg) => { if (selected !== id) select(id); if (!locked()) choose('heading', Math.round(shift.magnetic(deg) / 5) * 5 || 360); },
  direct: fix => { if (locked()) return; draft = { ...draft, heading: null, hold: undefined, direct: fix }; panel(); },
  hold: fix => { if (locked()) return; draft = { ...draft, heading: null, direct: null, hold: fix }; panel(); },
  approach: r => { if (!locked()) { draft.approach = r; panel(); } },
  tower: id => { select(id); handOff(); },
});
const profile = new Profile($<HTMLCanvasElement>('profile'), colors), finals = new Finals($<HTMLCanvasElement>('finals'), colors);
const desk = new Desk(colors, { select, moved: () => showFollow(), tell: (id, say) => { select(id); return tell(id, [say]); } });

function sweep() {
  for (const f of shift.flights) { const a = f.a, list = trails.get(a.callsign) ?? [], at = taxiing.place(f); list.push({ pos: { ...at.pos }, alt: a.altitude, along: shift.frame(f).along, time: shift.time, heading: at.heading }); trails.set(a.callsign, list); }
  for (const id of trails.keys()) if (!shift.find(id)) trails.delete(id);
}
function step() {
  if (replay) { const log = replay.of.playerLog, s = now(); while (log[replay.p]?.tick === s.ticks) { const c = log[replay.p++]; tower ? tower.command(c.callsign, c.instructions as FieldInstruction[]) : shift.command(c.callsign, c.instructions as Instruction[]); } } // the player's own messages, at the same moments
  if (tower) { tower.step(); return; }
  const n = shift.flights.length; shift.step(); taxiing.step(); if (shift.ticks % (SWEEP / TICK) === 0 || shift.flights.length > n) sweep(); }
const makeTower = ({ airport, net, rules }: Place, data: TowerShiftData, seed: number, plans?: TowerPlan[]) => new (data.ground ? Ground : Tower)(airport, net, rules, data, fleet, plans ?? makeTowerTraffic(data, airport, fleet, rules, airlines, net.gates(data.departures.map(d => d.runway)), seed), seed, realistic && !plans);
/** Everything on screen that belongs to the shift before. */
function clear(name: string) { selected = null; draft = noDraft(); trails = new Map(); warned.clear(); owed = written = 0; $('log').replaceChildren(); $('strips').replaceChildren(); $('say').textContent = ''; $('shift-name').textContent = lesson ? name : `${name}, ${realistic ? 'realistic' : 'relaxed'}`; }
function start(id: string, seed: number, watching = false) {
  if (!watching) replay = null; showReplay(); const taught = here.lessons.find(l => l.id === id); // lessons are always relaxed
  lesson = taught ? new Coach(taught, now, () => ({ drafted: drafted().map(i => Object.keys(i)[0]), route: !!tower && desk.complete })) : null; shown = '';
  const { airport } = here, { iata, city, name } = airport.data, runways = taught ? taught.field : [...here.towers, ...here.grounds].find(s => s.id === id), { linked } = airport.arrivals!.departures, crossing = runways?.departures.map(d => d.runway).find(r => here.rules.crossings[linked[r]?.runway]); document.body.classList.toggle('tower', !!runways); $('position').textContent = `${iata} ${runways ? runways.ground ? 'ground' : 'tower' : 'approach radar'}`; for (const [canvas, words] of [['scope', `Radar map of ${city}. The flight list`], ['field', `Airport map of ${name}. The flight strips`]] as const) $(canvas).setAttribute('aria-label', `${words} and command line give the same information and controls as text.`); $('whole').textContent = runways ? 'Whole airport' : 'Whole area'; $<HTMLInputElement>('line').placeholder = runways ? runways.ground ? 'Type a command: PUSH, TAXI, HOLD, GO' : `Type a command: LAND, ${crossing ? `X${crossing}` : here.examples.cross}, LU, TO` : 'Type a command: H230 A30 S180';
  if (runways) { tower = makeTower(here, runways, seed, taught?.field?.traffic); clear(runways.name); desk.start(tower); showFollow(); document.body.style.setProperty('--finals', `${tower.runways.length * BOARD_ROW}px`); step(); select(tower.flights[0]?.a.callsign ?? null); return; }
  tower = null; const data = taught?.radar ?? here.shifts.find(s => s.id === id)!, arrivals = taught?.radar?.traffic ?? makeTraffic(data, airport, fleet, airlines, seed), out = !!data.departures, leaving = makeDepartures(data, arrivals, airlines, seed); shift = new Shift(airport, data, fleet, arrivals, seed, realistic && !taught, leaving); taxiing = new RadarGround(shift, here.net, here.rules, leaving); scope.load(airport, here.coast, here.ground);
  $('col-to').textContent = out ? 'To' : 'Rwy'; $('col-due').textContent = out ? 'Due' : 'Land by';
  clear(data.name); scope.reset(); showFollow(); finalsNow = 0; fitFinals();
  $('approaches').innerHTML = shift.allRunways.map(r => `<button data-r="${r}">Clear ${r}</button>`).join('');
  for (const b of $('approaches').children as Iterable<HTMLElement>) b.addEventListener('click', () => { draft.approach = draft.approach === b.dataset.r ? null : b.dataset.r!; panel(); });
  step(); select(shift.flights[0]?.a.callsign ?? null);
}
/** The finals strip has a line for each runway someone may be landing on, which changes during a runway change, and one for departures. */
let finalsNow = 0;
function fitFinals() { const px = finalsHeight(shift); if (px !== finalsNow) { finalsNow = px; document.body.style.setProperty('--finals', `${px}px`); } }
function setSpeed(v: number) { if (lesson?.holds || lesson?.broken) v = 0; speed = v; // a lesson stops time until the player has done the step
  for (const b of $('speeds').children) b.setAttribute('aria-pressed', String(Number((b as HTMLElement).dataset.v) === v)); }
function select(id: string | null) { if (id !== selected) { selected = id; draft = noDraft(); } if (!tower) panel(); }
/** Sends a message and shows why if it cannot go out. */
function tell(id: string, list: (Instruction | FieldInstruction)[]) { if (replay) { $('say').textContent = 'This is a replay. Choose Back to summary to fly the shift again.'; return false; }
  const early = lesson?.refuses(id, list); if (early) { $('say').textContent = $('lesson-no').textContent = early; return false; }
  const no = tower ? tower.command(id, list as FieldInstruction[]) : shift.command(id, list as Instruction[]); $('say').textContent = no ?? ''; if (!no && lesson) { lesson.heard(list); follow(); } if (!tower) panel(); return !no; }

// The three gauges, in screen order: speed, heading, altitude, as on an airliner's main display. Heading is magnetic.
const variation = () => here.airport.data.variationDeg, fixName = (id: string) => here.airport.beacons[id].name;
const locked = (f = picked()) => !!replay || !f || f.tower || f.a.phase === 'flare' || onGround(f.a) || !!f.gone || !!shift.over;
const rows = [
  { key: 'speed', label: 'Speed', gauge: tape(110, 310, 10, 20, 120, 'KNOTS', String), step: 10, real: (f: Flight) => f.a.ias, now: (f: Flight) => `${Math.round(f.a.ias)}`, cleared: (f: Flight) => f.a.cleared.speed, show: (v: number) => String(v), min: (f?: Flight) => f?.a.perf.minKt ?? 140, max: (f?: Flight) => Math.min(300, f?.a.perf.maxKt ?? 300), auto: () => '' },
  { key: 'heading', label: 'Heading', gauge: headingDial(), step: 5, real: (f: Flight) => norm360(f.a.heading - variation()), now: (f: Flight) => String(shift.magnetic(f.a.heading)).padStart(3, '0'), cleared: (f: Flight) => Math.round(shift.magnetic(f.a.phase === 'vectors' && !f.a.cleared.direct ? f.a.cleared.heading : f.a.heading) / 5) * 5 || 360, show: (v: number) => String(v).padStart(3, '0'), min: () => 5, max: () => 360, auto: (f: Flight) => f.a.phase !== 'vectors' ? 'FINAL' : f.a.cleared.visual ? 'VISUAL' : f.a.cleared.direct ? f.a.cleared.direct.hold ? 'HOLD' : f.a.cleared.direct.name : '' },
  { key: 'altitude', label: 'Altitude', gauge: tape(0, 16000, 1000, 2000, 0, '×1000 FT', v => String(v / 1000)), step: 1000, real: (f: Flight) => f.a.altitude, now: (f: Flight) => onGround(f.a) ? 'Ground' : (Math.round(f.a.altitude / 50) * 50).toLocaleString('en-US'), cleared: (f: Flight) => f.a.cleared.altitude, show: (v: number) => v.toLocaleString('en-US'), min: () => 2000, max: () => 15000, auto: (f: Flight) => ['glide', 'flare', 'rollout', 'stopped'].includes(f.a.phase) ? 'GLIDE' : f.a.phase === 'vectors' && f.a.cleared.visual ? 'VISUAL' : '' },
] as const;
type Key = typeof rows[number]['key'];
function choose(key: Key, raw: number) {
  const f = picked(), r = rows.find(r => r.key === key)!; if (!f || locked(f)) return;
  const v = key === 'heading' ? norm360(raw) || 360 : Math.min(r.max(f), Math.max(r.min(f), Math.round(raw / r.step) * r.step));
  if (key === 'heading') { draft.direct = null; draft.hold = undefined; }
  draft[key] = !r.auto(f) && v === r.cleared(f) ? null : v; panel();
}
$('rows').innerHTML = rows.map(r => {
  const name = r.label.toLowerCase(), button = (id: string, word: string, sign: string) => `<button id="${id}-${r.key}" aria-label="${word} ${name}">${sign}</button>`, less = button('less', 'Lower', '−'), more = button('more', 'Raise', '+');
  const gauge = r.gauge.svg.replace('<svg', `<svg id="gauge-${r.key}" role="slider" tabindex="0" aria-label="${r.label} instruction"`);
  return `<div class="inst ${r.key}"><div class="read"><span>${r.label}</span><b id="now-${r.key}"></b><output id="set-${r.key}"></output></div>${r.key === 'heading' ? gauge + less + more : more + gauge + less}</div>`;
}).join('');
for (const r of rows) {
  const bump = (dir: number) => { const f = picked(); if (f) choose(r.key, (draft[r.key] ?? r.cleared(f)) + dir * r.step); };
  for (const [id, dir] of [['less', -1], ['more', 1]] as const) {
    const b = $(`${id}-${r.key}`); let wait = 0, rep = 0;
    const stop = () => { clearTimeout(wait); clearInterval(rep); };
    b.addEventListener('click', () => bump(dir));
    b.addEventListener('pointerdown', () => { stop(); wait = window.setTimeout(() => { rep = window.setInterval(() => b.disabled ? stop() : bump(dir), 110); }, 420); });
    for (const e of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(e, stop);
  }
  const svg = $<HTMLElement>(`gauge-${r.key}`) as unknown as SVGSVGElement;
  const drag = (e: PointerEvent) => { const v = r.gauge.at(svg, e); if (v !== null) choose(r.key, Math.round(v / r.step) * r.step); };
  svg.addEventListener('pointerdown', e => { if (e.button) return; svg.setPointerCapture(e.pointerId); drag(e); });
  svg.addEventListener('pointermove', e => { if (svg.hasPointerCapture(e.pointerId)) drag(e); });
  svg.addEventListener('keydown', e => { const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (dir) { e.preventDefault(); bump(dir); } });
}
function drafted(): Instruction[] {
  const c: Instruction[] = [], d = draft;
  if (d.heading !== null) c.push({ heading: norm360(d.heading + variation()) }); if (d.direct) c.push({ direct: d.direct }); if (d.hold !== undefined) c.push({ hold: d.hold });
  if (d.altitude !== null) c.push({ altitude: d.altitude }); if (d.speed !== null) c.push({ speed: d.speed }); if (d.approach) c.push({ approach: d.approach }); return c;
}
function send() { if (lesson?.reads) { lesson.next(); follow(); return; } if (tower) { const a = desk.usual(tower, selected); if (a && selected && tell(selected, [a])) desk.forget(); return; } const c = drafted(); if (selected && c.length && tell(selected, c)) { draft = noDraft(); panel(); } }
$('send').addEventListener('click', send);
/** The way round a storm that the crew asks for. */
$('round').addEventListener('click', () => { const f = picked(); if (f?.storm && tell(f.a.callsign, [{ heading: f.storm.heading }])) { draft = { ...draft, heading: null, direct: null, hold: undefined }; panel(); } });
$('hold').addEventListener('click', () => { draft = draft.hold === undefined ? { ...draft, heading: null, direct: null, approach: null, hold: null } : { ...draft, hold: undefined }; panel(); });
/** Arrivals go to Tower, departures to Control. */
function handOff() { const f = picked(); if (f) tell(f.a.callsign, [f.exit ? { control: true } : { tower: true }]); }
$('tower').addEventListener('click', handOff);
$('exit').addEventListener('click', () => { const x = picked()?.exit; if (x) { draft = { ...draft, heading: null, hold: undefined, direct: draft.direct === x ? null : x }; panel(); } });
$('around').addEventListener('click', () => { if (selected) tell(selected, [{ goAround: true }]); });

const PHASE = { vectors: 'On headings', localizer: 'On final, level', takeoff: 'Taking off', glide: 'On the glide path', flare: 'Landing', rollout: 'Landed, braking', stopped: 'Leaving the runway', taxi: 'Taxiing' };
/** The heading a crew asks for, as it is spoken. */
const asks = (f: Flight) => f.storm ? String(shift.magnetic(f.storm.heading)).padStart(3, '0') : null;
const state = (f: Flight) => f.storm ? `Storm, asks ${asks(f)}` : f.strayed ? 'Avoiding storm' : f.a.missed && f.a.phase === 'vectors' ? 'Going around' : f.exit && f.asked && !shift.notReady(f) ? 'Ready for Control' : f.asked && !f.exit && !f.tower && f.a.phase !== 'vectors' ? 'Ready for Tower' : f.tower && !onGround(f.a) ? 'With Tower' : f.a.phase === 'vectors' && f.a.cleared.direct ? f.a.cleared.direct.hold ? 'Holding' : `Direct ${f.a.cleared.direct.name}` : f.a.phase === 'vectors' && f.a.cleared.approach ? `${f.a.cleared.visual ? 'Visual' : 'Cleared'} ${f.a.cleared.approach}` : f.sighted && f.a.phase === 'vectors' ? 'Runway in sight' : PHASE[f.a.phase];
const setText = (id: string, v: string) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
function panel() {
  const f = picked(), off = locked(f);
  setText('callsign', f ? `${f.a.callsign}, ${f.a.perf.type}` : 'No aircraft selected'); setText('status', f ? f.storm ? `Storm in ${f.storm.seconds} s` : state(f) : 'Tap one on the map');
  $('round').hidden = !f?.storm || off; if (f?.storm) setText('round', `Turn to ${asks(f)}`);
  for (const r of rows) {
    const svg = $(`gauge-${r.key}`), o = $(`set-${r.key}`), d = draft[r.key], steer = r.key === 'heading' ? draft.direct ? fixName(draft.direct) : draft.hold !== undefined ? 'HOLD' : '' : '', auto = f && d === null ? steer || r.auto(f) : '', v = f ? d ?? r.cleared(f) : 0, text = !f ? '–' : auto || r.show(v), fresh = d !== null || !!steer;
    setText(`now-${r.key}`, f ? r.now(f) : '–'); setText(`set-${r.key}`, `→ ${text}`); o.classList.toggle('new', fresh);
    r.gauge.draw(svg as unknown as SVGSVGElement, f ? r.real(f) : 0, !f || auto || off ? null : v, d !== null); r.gauge.craft?.(svg as unknown as SVGSVGElement, f?.a.perf.type ?? 'A320');
    for (const [k, w] of [['valuemin', r.min(f)], ['valuemax', r.max(f)], ['valuenow', v], ['valuetext', `${text}, now ${f ? r.now(f) : 'nothing'}`], ['disabled', off]] as const) svg.setAttribute(`aria-${k}`, String(w));
    $(`less-${r.key}`).disabled = $(`more-${r.key}`).disabled = off;
  }
  const exit = f?.exit; $('approaches').hidden = !!exit; $('exit').hidden = !exit; if (exit) { setText('exit', fixName(exit) === exit ? `Direct ${exit}` : `Direct ${exit}, ${fixName(exit)}`); $('exit').disabled = off; $('exit').setAttribute('aria-pressed', String(draft.direct === exit)); }
  for (const b of $('approaches').children as Iterable<HTMLButtonElement>) { const r = b.dataset.r!, on = f?.a.cleared.approach === r, drafted = draft.approach === r, text = on && !drafted ? `${r} cleared` : `Clear ${r}`;
    b.hidden = !shift.runways.includes(r) && !on; // before and after a runway change, only the runways in use
    // A clearance can be given again until the aircraft is on that final: it may have been turned away since.
    b.disabled = off || on && f!.a.phase !== 'vectors'; if (b.textContent !== text) b.textContent = text; b.setAttribute('aria-pressed', String(drafted && !b.disabled)); }
  $('hold').disabled = off; $('hold').setAttribute('aria-pressed', String(draft.hold !== undefined));
  const final = !!f && ['localizer', 'glide'].includes(f.a.phase) && !shift.over; const leave = !!exit && !off && !shift.notReady(f!); setText('tower', exit ? 'To Control' : 'To Tower'); $('tower').disabled = exit ? !leave : !final || f!.tower; $('tower').classList.toggle('due', leave || final && f!.asked && !f!.tower); $('around').disabled = !final;
  $('send').disabled = off || !drafted().length; if (!f && scope.follow) { scope.home(); showFollow(); }
}
// Flight list: rows stay in check-in order, so nothing moves under the pointer.
function strips() {
  const box = $('strips'), have = new Map([...box.children].map(e => [(e as HTMLElement).dataset.id!, e as HTMLButtonElement]));
  for (const f of shift.flights) {
    const id = f.a.callsign; let b = have.get(id); have.delete(id);
    if (!b) { b = document.createElement('button'); b.dataset.id = id; b.append(...['b', 'span', 'span', 'span', 'span'].map(t => document.createElement(t))); b.addEventListener('click', () => select(id)); box.append(b); }
    const mine = shift.alerts.filter(a => a.a === id || a.b === id), late = shift.latePoints(f), level = mine.some(a => a.level === 'red') ? 'red' : mine.length ? 'amber' : '', cells = [`${level === 'red' ? '■ ' : level ? '! ' : ''}${id}`, f.a.perf.type + (f.a.perf.wake === 'M' ? '' : ` ${f.a.perf.wake}`), f.exit ?? f.a.cleared.approach ?? `${f.runway}?`, late ? `−${late} pts` : clock(f.due), state(f)];
    cells.forEach((t, i) => { if (b.children[i].textContent !== t) b.children[i].textContent = t; }); b.children[3].className = late ? 'late' : ''; b.setAttribute('aria-label', `${cells[0]}, ${cells[1]}, ${f.exit ? `departing to ${fixName(f.exit)}` : `runway ${cells[2]}`}, ${late ? `late, ${late} points lost` : `${f.exit ? 'to Control' : 'land'} by ${cells[3]}`}, ${cells[4]}`); b.setAttribute('aria-pressed', String(id === selected)); b.className = level || (f.storm || f.strayed || ['Ready for Tower', 'Ready for Control', 'Runway in sight'].includes(cells[4]) ? 'due' : '');
  }
  for (const b of have.values()) b.remove(); $('none').hidden = shift.flights.length > 0; $('columns').hidden = !shift.flights.length;
}
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function writeLog() {
  const el = $('log'), log = now().log; if (written === log.length) return; const stick = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  for (; written < log.length; written++) { const l = log[written], li = document.createElement('li'), t = document.createElement('time'), s = document.createElement('span'); li.className = l.from; t.textContent = clock(l.time); s.textContent = l.from === 'Tower' && !tower ? `Tower: ${l.text}` : l.text; li.append(t, s); el.append(li); if (Object.values(here.airport.data.radio).some(name => l.text.startsWith(name)) || /request to cross|ready to taxi|miles ahead, request/.test(l.text)) play.checkIn(); if (l.from === 'pilot' && l.text.startsWith('Storm just ahead')) play.amber(); if (tower && l.from === 'alert') play.red(); }
  if (stick) el.scrollTop = el.scrollHeight;
}
function warnings() {
  const now = new Set(shift.alerts.map(a => `${a.level} ${a.a} ${a.b}`)), fresh = [...now].filter(k => !warned.has(k)); warned = now;
  if (fresh.some(k => k.startsWith('red'))) play.red(); else if (fresh.length) play.amber();
}

// Command line: Enter sends, the up arrow brings back earlier lines, Escape clears.
$('command').addEventListener('submit', e => {
  e.preventDefault(); const box = $<HTMLInputElement>('line'), text = box.value.trim(); if (!text) { send(); return; }
  if (tower) { const to = { callsigns: tower.flights.map(f => f.a.callsign), selected }, t = tower.ground ? parseGround(text, { ...to, taxiways: here.net.names }) : parseTower(text, to); if ('error' in t) { $('say').textContent = t.error; return; } select(t.callsign); if (tell(t.callsign, t.instructions)) { said.push(text); recall = said.length; box.value = ''; } return; }
  const p = parseCommand(text, { callsigns: shift.flights.map(f => f.a.callsign), selected, fixes: Object.keys(here.airport.beacons), runways: shift.allRunways, variationDeg: variation() });
  if ('error' in p) { $('say').textContent = p.error; return; } select(p.callsign); if (tell(p.callsign, p.instructions)) { said.push(text); recall = said.length; box.value = ''; }
});
$('line').addEventListener('keydown', e => {
  const box = $<HTMLInputElement>('line'); if (e.key === 'Escape') { box.value = ''; $('say').textContent = ''; draft = noDraft(); desk.forget(); box.blur(); if (!tower) panel(); }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); recall = Math.min(said.length, Math.max(0, recall + (e.key === 'ArrowUp' ? -1 : 1))); box.value = said[recall] ?? ''; }
});
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return; const t = e.target as HTMLElement; if (t.closest?.('input')) return;
  if (e.key === ' ' && !t.closest?.('button')) { e.preventDefault(); setSpeed(speed ? 0 : 2); } else if (e.key === 'Escape') { draft = noDraft(); desk.forget(); if (!tower) panel(); } else if (e.key === 'Enter' && !t.closest?.('button')) send(); else if (/^[a-z0-9]$/i.test(e.key)) $('line').focus();
});

// Airport and shift menu, and summary.
/** Under which name a best score is kept. Jakarta's have no airport in it: they are older than the choice. */
const bestKey = (place: Place, id: string, strict = realistic) => `best-${place === PLACES[0] ? '' : `${place.id}-`}${id}-${strict ? 'realistic' : 'relaxed'}`;
const and = (list: string[]) => list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0];
/** An airport's runways as they lie, north up. All airports have the same scale. */
function sketch({ data, proj }: Place['airport']) {
  const M = 1852 / 75, lines = data.runways.map(r => r.ends.map(e => proj.toXY(e.lat, e.lon)).map(p => [p.x * M, -p.y * M])), mid = [0, 1].map(k => { const v = lines.flat().map(p => p[k]); return (Math.min(...v) + Math.max(...v)) / 2; });
  return `<svg viewBox="-42 -32 84 64" aria-hidden="true">${lines.map(l => `<path d="M${l.map(p => p.map((v, k) => (v - mid[k]).toFixed(1)).join(' ')).join('L')}"/>`).join('')}</svg>`;
}
$('airports').innerHTML = PLACES.map(({ id, about, airport }) => `<button data-id="${id}">${sketch(airport)}<b>${airport.data.city}, ${airport.data.iata}</b><span>${airport.data.name}</span><small>${about}</small></button>`).join('');
for (const b of $('airports').children as Iterable<HTMLElement>) b.addEventListener('click', () => browse(PLACES.find(p => p.id === b.dataset.id)!));
/** Shows another airport's shifts. While no shift is under way, its map comes up behind the menu as well. */
function browse(p: Place) { browsing = p; store.set('airport', p.id); if (p !== here && (!lesson && now().ticks < 2 || now().over)) { here = p; replay = null; start(p.shifts[0].id, p.shifts[0].seed); } const r = resume; openMenu(); resume = r; }
let resume = 0;
function openMenu() {
  resume = speed; setSpeed(0); for (const [id, v] of [['relaxed', false], ['realistic', true]] as const) $(id).setAttribute('aria-pressed', String(realistic === v));
  const { airport, examples: e, shifts, towers, grounds } = browsing, visual = Object.entries(airport.arrivals!.approaches).filter(([, a]) => a.kind === 'visual').map(([r]) => r), eyes = visual.length ? ` Runways ${and(visual)} are visual in both modes.` : '';
  for (const b of $('airports').children as Iterable<HTMLElement>) b.setAttribute('aria-pressed', String(b.dataset.id === browsing.id));
  $('mode-text').textContent = realistic ? `Aircraft pick up the ILS only within 25 NM and the glide path within 10 NM. Turn them onto final at 30° or less, and fly 2 NM level first.${eyes} In the tower, every clearance goes out, and one that breaks a rule costs 500 points. On the ground, crews follow their route blindly: if two meet nose to nose, a tug has to take one away, which also costs 500.` : `The ILS works at any distance, and crews can turn onto final at up to 45°.${eyes} In the tower, a clearance that would break a rule is held back, and the strip says why. On the ground, crews let each other pass, so nobody gets stuck.`;
  for (const [box, list] of [['radar-shifts', shifts], ['tower-shifts', towers], ['ground-shifts', grounds]] as const) {
    $(box).innerHTML = list.map(s => { const best = store.get(bestKey(browsing, s.id)); return `<li><h4>${s.id}. ${s.name}</h4><p class="teach">${s.teaches}</p><ul>${s.brief.map(b => `<li>${b}</li>`).join('')}</ul><div><button data-id="${s.id}">Start shift ${s.id}</button><span>${best === null ? 'Not finished yet' : `Best score ${Number(best).toLocaleString('en-US')}`}</span></div></li>`; }).join('');
    for (const b of $(box).querySelectorAll('button')) b.addEventListener('click', () => { const s = list.find(s => s.id === b.dataset.id)!; $<HTMLDialogElement>('menu').close(); here = browsing; start(s.id, s.seed); setSpeed(2); });
  }
  const slow = and(shifts.filter(s => s.lateSeconds).map(s => s.id)), long = and(shifts.filter(s => s.freeMessages).map(s => s.id));
  $('how-type').textContent = `Radar: ${e.flight} H${e.heading} A${e.feet / 100} S180 means heading ${e.heading}, ${e.feet.toLocaleString('en-US')} ft, 180 kt. Also D ${e.fix}, HOLD, APP ${e.runway}, TWR, CTL and GA. Tower: LAND, ${e.cross}, LU, TO, HOLD and GA. Ground: PUSH, TAXI ${e.route} naming every taxiway, HOLD and GO.`;
  $('how-time').textContent = `Each flight shows the time it is due. After that it costs 1 point for every 10 seconds, or every 20 seconds in shifts ${slow}.`; $('how-messages').textContent = `Each flight gets six messages, or twelve in shifts ${long}. Every one after that costs 5 points.`; for (const el of document.querySelectorAll<HTMLElement>('.how .storms')) el.hidden = !shifts.some(s => s.storms); // not every airport has any
  // The tutorial, at the airport that has one.
  $('tutorial').hidden = !browsing.lessons.length; $('lessons').replaceChildren(...browsing.lessons.map((l, i) => { const li = document.createElement('li'), h = document.createElement('h4'), p = document.createElement('p'), row = document.createElement('div'), b = document.createElement('button'), note = document.createElement('span'); h.textContent = `${i + 1}. ${l.name}`; p.textContent = l.about; b.textContent = `Start lesson ${i + 1}`; b.className = 'begin'; b.addEventListener('click', () => { $<HTMLDialogElement>('menu').close(); teach(l.id); }); note.textContent = store.get(`lesson-${l.id}`) ? 'Done' : `About ${l.minutes} minutes`; row.append(b, note); li.append(h, p, row); return li; }));
  $('back').textContent = lesson ? 'Back to the lesson' : 'Back to the shift'; $('back').hidden = !now() || !lesson && now().ticks < 2 || !!now().over; const m = $<HTMLDialogElement>('menu'); if (!m.open) m.showModal();
}
for (const [id, v] of [['relaxed', false], ['realistic', true]] as const) $(id).addEventListener('click', () => { realistic = v; store.set('mode', id); const r = resume; openMenu(); resume = r; });
$('open-menu').addEventListener('click', () => { browsing = here; openMenu(); }); $('back').addEventListener('click', () => $<HTMLDialogElement>('menu').close());
$('menu').addEventListener('close', () => { if (now().ticks > 1 && !now().over && !speed) setSpeed(resume); });
$('menu').addEventListener('cancel', e => { if ($('back').hidden) e.preventDefault(); });
// The tutorial: a card on the map that says what to do now, and rings that show where.
function teach(id: string) { here = browsing.lessons.length ? browsing : PLACES[0]; start(id, 1); shownStep = -1; follow(); }
/** After every message or change of step in a lesson. A new step selects the flight it is about, and stops or starts time. */
function follow() {
  if (!lesson) return; const { step, i } = lesson; $('lesson-no').textContent = $('say').textContent = ''; if (i === shownStep) return; shownStep = i; if (step.who && now().find(step.who)) select(step.who);
  if (lesson.finished) store.set(`lesson-${lesson.lesson.id}`, 'done'); setSpeed(step.speed ?? 2); // stays at 0 while the step holds time
}
/** What the card shows now, what it points at, and the step for which time was last set. */
let shown = '', shownLook: string | null = null, shownStep = -1;
function showLesson() {
  const box = $<HTMLElement>('lesson'), l = lesson; box.hidden = !l; document.body.classList.toggle('learning', !!l); const look = l && !l.broken ? l.look : null, at = look ? [...document.querySelectorAll(look)] : [];
  for (const e of document.querySelectorAll('.look')) if (!at.includes(e)) e.classList.remove('look'); for (const e of at) e.classList.add('look');
  for (const b of $('speeds').children as Iterable<HTMLButtonElement>) b.disabled = !!l && (l.holds || l.broken); if (!l) return;
  const { step, i, lesson: { name, steps } } = l; setText('lesson-step', `${name} lesson, step ${i + 1} of ${steps.length}`); setText('lesson-title', l.broken ? 'The lesson has stopped' : step.title); setText('lesson-text', l.broken ? 'The shift ended before the lesson did. Start it again to have another try.' : l.text);
  // On a small screen what to press next may be further down the page.
  if (innerWidth <= 860 && look !== shownLook) { shownLook = look; document.body.style.setProperty('--lesson', `${box.offsetHeight}px`); const first = at.find(e => !e.closest('main')); if (first) first.scrollIntoView({ block: 'nearest' }); }
  const key = `${l.lesson.id} ${i} ${l.broken}`; if (key === shown) return; shown = key; // from here on, only when the step has changed
  const button = (label: string, main: boolean, go: () => void) => { const b = document.createElement('button'); b.textContent = label; if (main) b.className = 'main'; b.addEventListener('click', go); return b; }, all = here.lessons, next = all[all.indexOf(l.lesson) + 1], again = () => teach(l.lesson.id);
  const shiftOf = () => { const s = [...here.shifts, ...here.towers, ...here.grounds].find(s => s.id === l.lesson.shift)!; start(s.id, s.seed); setSpeed(2); };
  $('lesson-buttons').replaceChildren(...l.finished ? [...next ? [button(`Next lesson: ${next.name}`, true, () => teach(next.id))] : [], button(`Start shift ${l.lesson.shift}`, !next, shiftOf), button('Start again', false, again), button('Choose a shift', false, leave)]
    : [...l.reads && !l.broken ? [button('Next', true, () => { l.next(); follow(); })] : [], button('Start again', l.broken, again), button('End the lesson', false, leave)]);
  document.body.style.setProperty('--lesson', `${box.offsetHeight}px`);
}
/** Out of the tutorial, to the menu with the first shift behind it. */
function leave() { const [s] = here.shifts; start(s.id, s.seed); setSpeed(0); browsing = here; openMenu(); }
const LINES: [ScoreKind, string][] = [['landed', 'Landings'], ['departed', 'Departures handed to Control'], ['tight', 'Gaps close to the minimum'], ['delay', 'Late flights'], ['commands', 'Messages beyond the free ones'], ['goAround', 'Go-arounds'], ['left', 'Flights that left your airspace'], ['storm', 'Storms dealt with too late'], ['loss', 'Separation lost']];
function finish() {
  const s = now(), complete = s.over === 'complete', key = bestKey(here, s.data.id, s.realistic), old = store.get(key), record = complete && (old === null || s.total > Number(old)); if (record) store.set(key, String(s.total));
  setSpeed(0); $('end-title').textContent = complete ? `${s.data.name} finished` : s.over === 'collision' ? 'Shift ended: two aircraft collided' : 'Shift ended after three conflicts'; $('end-why').querySelector('h3')!.textContent = tower ? tower.ground ? 'Where aircraft met nose to nose' : 'Where a runway rule was broken' : 'Where separation was lost';
  $('end-score').textContent = `${s.total.toLocaleString('en-US').replace('-', '−')} points${record ? old === null ? ', your first finish' : ', a new best' : ''}`;
  $('end-lines').innerHTML = LINES.filter(([k]) => s.score[k].count || k === 'landed').map(([k, label]) => `<tr><th scope="row">${tower?.ground && k === 'landed' ? 'Arrivals at their gate' : tower?.ground && k === 'departed' ? 'Departures at their runway' : tower?.ground && k === 'loss' ? 'Nose to nose' : tower && k === 'departed' ? 'Departures' : tower && k === 'loss' ? 'Runway rules broken' : k === 'commands' ? `Messages beyond ${tower ? 6 : shift.freeMessages} per flight` : label}</th><td>${s.score[k].count}</td><td>${s.score[k].points > 0 ? '+' : ''}${s.score[k].points.toLocaleString('en-US').replace('-', '−')}</td></tr>`).join('');
  // The worst moments, each with a button that replays the run-up to it.
  const list = s.moments; $('end-why').querySelector('h3')!.textContent = list.some(m => m.points) ? 'Moments to watch again' : 'Your closest calls';
  $('end-losses').replaceChildren(...list.map((m, i) => { const li = document.createElement('li'), t = document.createElement('span'), b = document.createElement('button'); t.textContent = `${clock(m.time)}: ${told(m)}`; b.textContent = 'Watch'; b.setAttribute('aria-label', `Watch the moment at ${clock(m.time)}`); b.addEventListener('click', () => watch(s, list, i)); li.append(t, b); return li; }));
  $('end-why').hidden = !list.length;
  $<HTMLDialogElement>('end').showModal();
}
/** One moment, in words: what happened, how close it was, and the message before it. */
function told(m: Moment) {
  const ft = (v: number) => `${(Math.round(v / 100) * 100).toLocaleString('en-US')} ft`, pts = m.points ? ` ${m.points.toLocaleString('en-US').replace('-', '−')} points.` : '', said = m.cause ? ` Last message before it: ${m.cause}.` : '';
  if (m.detail) return `${m.detail}${pts}${said}`;
  if (m.kind === 'loss') return `${m.a} and ${m.b} came within ${m.gap!.toFixed(1)} NM and ${ft(m.vertical!)}. They needed ${m.need} NM or 1,000 ft.${pts}${said}`;
  if (m.kind === 'close') return `${m.a} and ${m.b} came within ${m.gap!.toFixed(1)} NM and ${ft(m.vertical!)}, ${(m.gap! - m.need!).toFixed(1)} NM more than the ${m.need} NM they needed.${said}`;
  return `${m.what}.${pts}${said}`;
}
/** Plays the shift again from its start, with the player's own messages, fast up to the run-up to a moment, then at 2× until the moment itself. */
function watch(of: Shift | Tower, moments: Moment[], i: number) {
  const m = moments[i]; $<HTMLDialogElement>('end').close(); if (!replay) replay = { of, taxi: taxiing, trails, moments, i, p: 0, reached: false }; Object.assign(replay, { i, p: 0, reached: false });
  realistic = of.realistic; start(of.data.id, of.seed, true); setSpeed(0); const from = Math.max(0, Math.round((m.time - LEAD) / TICK)); while (now().ticks < from && !now().over) step();
  select(m.a); map().home(); map().watch = true; showFollow(); showReplay(); setSpeed(2);
}
/** Back to the summary of the shift as it really ended. */
function endReplay() { const r = replay!; replay = null; if (r.of instanceof Tower) { tower = r.of; desk.start(tower); } else { tower = null; shift = r.of; taxiing = r.taxi; trails = r.trails; } showReplay(); finish(); }
function showReplay() {
  const box = $<HTMLDivElement>('replay'); box.hidden = !replay; document.body.classList.toggle('replaying', !!replay); if (!replay) return; const r = replay, m = r.moments[r.i];
  setText('replay-what', `Replay, moment ${r.i + 1} of ${r.moments.length}, at ${clock(m.time)}: ${m.what}`); setText('replay-detail', told(m));
  setText('replay-state', r.reached ? now().over ? 'The shift ended here.' : 'Paused at the moment. Press a speed to see what happened next.' : 'Playing the run-up to it…');
  $('replay-prev').disabled = r.i === 0; $('replay-next').disabled = r.i === r.moments.length - 1;
}
$('replay-prev').addEventListener('click', () => { const r = replay!; watch(r.of, r.moments, r.i - 1); });
$('replay-next').addEventListener('click', () => { const r = replay!; watch(r.of, r.moments, r.i + 1); });
$('replay-again').addEventListener('click', () => { const r = replay!; watch(r.of, r.moments, r.i); });
$('replay-done').addEventListener('click', endReplay);
const again = (seed: number) => { realistic = now().realistic; $<HTMLDialogElement>('end').close(); start(now().data.id, seed); setSpeed(2); };
$('same').addEventListener('click', () => again(now().seed)); $('fresh').addEventListener('click', () => again(now().seed + 1)); $('other').addEventListener('click', () => { $<HTMLDialogElement>('end').close(); browsing = here; openMenu(); }); $('end').addEventListener('cancel', e => e.preventDefault());

$('speeds').innerHTML = SPEEDS.map(v => `<button data-v="${v}">${v ? `${v}×` : 'Pause'}</button>`).join('');
for (const b of $('speeds').children) b.addEventListener('click', () => setSpeed(Number((b as HTMLElement).dataset.v)));
const map = () => tower ? desk.field : scope, showFollow = () => $('follow').setAttribute('aria-pressed', String(map().follow));
$('follow').addEventListener('click', () => { const m = map(); if (m.follow || !now().find(selected)) m.home(); else m.follow = true; showFollow(); });
$('whole').addEventListener('click', () => { map().home(); showFollow(); });
$('in').addEventListener('click', () => { map().manualZoom(1.5); }); $('out').addEventListener('click', () => { map().manualZoom(1 / 1.5); });
const showSound = () => { $('sound').textContent = sound.on ? 'Sound on' : 'Sound off'; }; sound.on = store.get('sound') !== 'off'; showSound();
$('sound').addEventListener('click', () => { sound.on = !sound.on; store.set('sound', sound.on ? 'on' : 'off'); showSound(); });

let last = 0;
function frame(t: number) {
  const dt = Math.min(0.1, (t - last) / 1000 || 0); last = t; owed += dt * speed;
  while (owed >= TICK && !now().over) { owed -= TICK; step(); if (lesson?.watch()) { follow(); if (!speed) owed = 0; } }
  if (selected && !now().find(selected)) { select(null); if (map().follow) { map().home(); showFollow(); } }
  const s = now(), wind = s instanceof Shift ? s.wind.surface : s.data.wind.surface, hits = `${s.losses.length ? `, ${s.losses.length} of 3 ${tower ? tower.ground ? 'jams' : 'rules broken' : 'conflicts'}` : ''}`;
  if (tower) desk.draw(tower, selected, dt, replay?.moments[replay.i] ?? null);
  else {
    fitFinals(); const trail = trails.get(selected ?? '') ?? []; scope.draw({ shift, ground: taxiing, trails, selected, draftHeading: draft.heading === null ? null : norm360(draft.heading + variation()), moment: replay?.moments[replay.i] ?? null, mark: lesson?.mark ?? null }, dt); finals.draw(shift, selected); profile.draw(shift, picked(), trail, dt);
    panel(); strips(); warnings();
  }
  writeLog(); setText('clock', `${clock(s.time)}, wind ${Math.round(wind[1]) < 1 ? 'calm' : `${String(Math.round(wind[0]) || 360).padStart(3, '0')}° at ${Math.round(wind[1])} kt`}`); setText('score', `${s.total.toLocaleString('en-US').replace('-', '−')} points`);
  setText('progress', `${s.score.landed.count} of ${tower ? tower.planned.arrivals : shift.data.flights} ${tower?.ground ? 'at the gate' : 'landed'}${tower || shift.data.departures ? `, ${s.score.departed.count} of ${tower ? tower.planned.departures : shift.data.departures!.flights} ${tower?.ground ? 'at the runway' : 'departed'}` : ''}${hits}`);
  showLesson();
  if (replay) { const m = replay.moments[replay.i]; if (!replay.reached && (s.time >= m.time || s.over) || s.over && speed) { replay.reached = true; setSpeed(0); showReplay(); } }
  else if (s.over && !lesson && !document.querySelector('dialog[open]')) finish();
  requestAnimationFrame(frame);
}
/** A new version of the page reloads it. Replaying the player's log puts the same shift back. */
function boot(d: Saved) {
  if (d.lesson !== undefined && !PLACES[0].lessons.some(l => l.id === d.shift)) d = {};
  if (d.shift) here = PLACES.find(p => p.id === d.airport) ?? PLACES[0]; browsing = here; // a shift without an airport is from before there was a choice
  const known = [...here.shifts, ...here.towers, ...here.grounds, ...here.lessons.map(l => (l.radar ?? l.field)!)].find(s => s.id === d.shift); if (d.realistic !== undefined && d.lesson === undefined) realistic = d.realistic; // a lesson is relaxed whatever the player chose
 
  start(known?.id ?? '1', d.seed ?? known?.seed ?? here.shifts[0].seed); setSpeed(0);
  for (let p = 0; known && now().ticks < Math.min(d.ticks ?? 0, 60000) && !now().over;) { while (d.player?.[p]?.tick === now().ticks) { const c = d.player[p++]; tower ? tower.command(c.callsign, c.instructions as FieldInstruction[]) : shift.command(c.callsign, c.instructions as Instruction[]); } step(); }
  if (lesson) { lesson.to(d.lesson ?? 0); follow(); setSpeed(d.speed ?? 0); } else if (known && (d.ticks ?? 0) > 2) setSpeed(d.speed ?? 0); else openMenu();
}
// For trying things out on the dev server; the built game leaves this out.
if (import.meta.env.DEV) Object.assign(window, { game: { boot, scope, lesson: () => lesson, shift: () => now(), run: (seconds: number) => { for (let i = 0; i < seconds / TICK && !now().over; i++) { step(); if (lesson?.watch()) { follow(); if (!speed) break; } } } } });
const hot = (window as any).claude?.hot;
hot?.snapshot?.((): Saved => { const s = now(); return { airport: here.id, shift: s.data.id, realistic: s.realistic, seed: s.seed, ticks: s.ticks, player: s.playerLog, speed, ...lesson ? { lesson: lesson.i } : {} }; });
const begin = (d: Saved) => { boot(d); requestAnimationFrame(frame); };
if (hot?.ready) hot.ready(begin); else begin(hot?.data ?? {});
