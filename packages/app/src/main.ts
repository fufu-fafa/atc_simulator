import { loadAirport, norm360, Simulation, TICK, type Command, type Scenario } from '../../sim/src';
import airportData from '../../../data/airports/wiii/airport.json';
import coast from '../../../data/airports/wiii/coast.json';
import a320 from '../../../data/aircraft/a320.json';
import scenarioData from '../../../data/scenarios/phase0.json';
import { watchColors } from './colors';
import { Scope, type Trail } from './scope';
import { Profile } from './profile';
import { headingDial, tape } from './instruments';

interface Saved { entry?: string; seed?: number; ticks?: number; player?: Simulation['playerLog']; speed?: number }
const $ = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const airport = loadAirport(airportData), scenario = scenarioData as unknown as Scenario, colors = watchColors();
const scope = new Scope($<HTMLCanvasElement>('scope'), airport, coast, colors), profile = new Profile($<HTMLCanvasElement>('profile'), airport, colors);
const SWEEP = 4, SPEEDS = [0, 1, 4, 8];
let sim!: Simulation, trail: Trail[] = [], shown!: Trail & { heading: number }, speed = 4, owed = 0, written = 0, ils = false, seed = 1;
let draft: { heading: number | null; altitude: number | null; speed: number | null } = { heading: null, altitude: null, speed: null };

function record() { const a = sim.aircraft, t = { pos: { ...a.pos }, alt: a.altitude, along: sim.frame.along, time: sim.time, heading: a.heading }; trail.push(t); shown = t; }
function step() { sim.step(); if (sim.ticks % (SWEEP / TICK) === 0) record(); }
function start(entry: string, s = seed) {
  seed = s; sim = new Simulation(airport, scenario, entry, a320, seed); trail = []; record(); owed = 0; written = 0; ils = false; draft = { heading: null, altitude: null, speed: null };
  const n = document.createElement('li'); n.className = 'notice'; n.append(document.createElement('time'), 'For entertainment only, not for navigation.'); $('log').replaceChildren(n); $('result').hidden = true; scope.reset(); for (const b of $('entries').children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.id === entry)); panel();
}
function setSpeed(v: number) { speed = v; for (const b of $('speeds').children) b.setAttribute('aria-pressed', String(Number((b as HTMLElement).dataset.v) === v)); }

// Instructions: heading in magnetic, altitude in feet, speed in knots.
// Listed in screen order: speed, heading, altitude, as on an airliner's main display.
const rows = [
  { key: 'speed', label: 'Speed', gauge: tape(130, 310, 10, 20, 140, 'KNOTS', String), min: a320.minKt, max: 300, real: () => sim.aircraft.ias, step: 10, now: () => `${Math.round(sim.aircraft.ias)}`, cleared: () => sim.aircraft.cleared.speed, show: (v: number) => String(v), fix: (v: number) => Math.min(300, Math.max(a320.minKt, v)), auto: () => false },
  { key: 'heading', label: 'Heading', gauge: headingDial(), min: 5, max: 360, real: () => norm360(sim.aircraft.heading - airport.data.variationDeg), step: 5, now: () => String(sim.magnetic(sim.aircraft.heading)).padStart(3, '0'), cleared: () => Math.round(sim.magnetic(sim.aircraft.phase === 'vectors' ? sim.aircraft.cleared.heading : sim.aircraft.heading) / 5) * 5, show: (v: number) => String(v).padStart(3, '0'), fix: (v: number) => norm360(v) || 360, auto: () => sim.aircraft.phase !== 'vectors' },
  { key: 'altitude', label: 'Altitude', gauge: tape(0, 16000, 1000, 2000, 0, '×1000 FT', v => String(v / 1000)), min: 2000, max: 15000, real: () => sim.aircraft.altitude, step: 1000, now: () => ['rollout', 'stopped'].includes(sim.aircraft.phase) ? 'Ground' : (Math.round(sim.aircraft.altitude / 50) * 50).toLocaleString('en-US'), cleared: () => sim.aircraft.cleared.altitude, show: (v: number) => v.toLocaleString('en-US'), fix: (v: number) => Math.min(15000, Math.max(2000, Math.round(v / 1000) * 1000)), auto: () => !['vectors', 'localizer'].includes(sim.aircraft.phase) },
] as const;
$('rows').innerHTML = rows.map(r => {
  const name = r.label.toLowerCase(), button = (id: string, word: string, sign: string) => `<button id="${id}-${r.key}" aria-label="${word} ${name}">${sign}</button>`, less = button('less', 'Lower', '−'), more = button('more', 'Raise', '+');
  const gauge = r.gauge.svg.replace('<svg', `<svg id="gauge-${r.key}" role="slider" tabindex="0" aria-label="${r.label} instruction" aria-valuemin="${r.min}" aria-valuemax="${r.max}"`);
  return `<div class="inst ${r.key}"><div class="read"><span>${r.label}</span><b id="now-${r.key}"></b><output id="set-${r.key}"></output></div>${r.key === 'heading' ? gauge + less + more : more + gauge + less}</div>`;
}).join('');
const isLocked = () => ['flare', 'rollout', 'stopped'].includes(sim.aircraft.phase);
for (const r of rows) {
  const choose = (raw: number) => { if (isLocked()) return; const v = r.fix(raw); draft[r.key] = !r.auto() && v === r.fix(r.cleared()) ? null : v; panel(); };
  const bump = (dir: number) => choose((draft[r.key] ?? r.cleared()) + dir * r.step);
  for (const [id, dir] of [['less', -1], ['more', 1]] as const) {
    const b = $(`${id}-${r.key}`); let wait = 0, rep = 0;
    const stop = () => { clearTimeout(wait); clearInterval(rep); };
    b.addEventListener('click', () => bump(dir));
    b.addEventListener('pointerdown', () => { stop(); wait = window.setTimeout(() => { rep = window.setInterval(() => b.disabled ? stop() : bump(dir), 110); }, 420); });
    for (const e of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(e, stop);
  }
  const svg = $<HTMLElement>(`gauge-${r.key}`) as unknown as SVGSVGElement;
  const drag = (e: PointerEvent) => { const v = r.gauge.at(svg, e); if (v !== null) choose(Math.round(v / r.step) * r.step); };
  svg.addEventListener('pointerdown', e => { if (e.button) return; svg.setPointerCapture(e.pointerId); drag(e); });
  svg.addEventListener('pointermove', e => { if (svg.hasPointerCapture(e.pointerId)) drag(e); });
  svg.addEventListener('keydown', e => { const dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (dir) { e.preventDefault(); bump(dir); } });
}
$('ils').addEventListener('click', () => { ils = !ils; panel(); });
$('send').addEventListener('click', () => {
  const c: Command[] = []; if (draft.heading !== null) c.push({ heading: norm360(draft.heading + airport.data.variationDeg) }); if (draft.altitude !== null) c.push({ altitude: draft.altitude }); if (draft.speed !== null) c.push({ speed: draft.speed }); if (ils) c.push({ approach: scenario.runway });
  if (c.length) sim.command(c); draft = { heading: null, altitude: null, speed: null }; ils = false; panel();
});
const PHASE = { vectors: 'On radar headings', localizer: 'On final, level', glide: 'On the glide path', flare: 'Over the runway', rollout: 'Landed, braking', stopped: 'Stopped on 25L' };
function panel() {
  const a = sim.aircraft, locked = isLocked();
  $('callsign').textContent = `${a.callsign}, ${a.perf.type}`;
  $('status').textContent = PHASE[a.phase];
  $('who').textContent = locked ? 'The crew has it from here.' : sim.manual ? 'You are in control.' : 'Computer in control. Send an instruction to take over.';
  for (const r of rows) {
    const d = draft[r.key], ilsFlies = d === null && r.auto(), v = d ?? r.cleared(), text = ilsFlies ? 'ILS' : r.show(v), svg = $(`gauge-${r.key}`), o = $(`set-${r.key}`);
    $(`now-${r.key}`).textContent = r.now(); o.textContent = `→ ${text}`; o.classList.toggle('new', d !== null);
    r.gauge.draw(svg as unknown as SVGSVGElement, r.real(), ilsFlies || locked ? null : v, d !== null);
    svg.setAttribute('aria-valuenow', String(v)); svg.setAttribute('aria-valuetext', `${text}, now ${r.now()}`); svg.setAttribute('aria-disabled', String(locked));
    $(`less-${r.key}`).disabled = $(`more-${r.key}`).disabled = locked;
  }
  $('ils').setAttribute('aria-pressed', String(ils || !!a.cleared.approach)); $('ils').disabled = locked || !!a.cleared.approach; $('ils').textContent = a.cleared.approach ? 'ILS 25L cleared' : 'Clear ILS 25L';
  $('send').disabled = locked || !(ils || Object.values(draft).some(v => v !== null)); $('final').disabled = sim.manual || a.phase !== 'vectors';
}
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function writeLog() {
  const el = $('log'); if (written === sim.log.length) return; const stick = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  for (; written < sim.log.length; written++) { const l = sim.log[written], li = document.createElement('li'), t = document.createElement('time'), s = document.createElement('span'); li.className = l.from; t.textContent = clock(l.time); s.textContent = l.from === 'Tower' ? `Tower: ${l.text}` : l.text; li.append(t, s); el.append(li); }
  if (stick) el.scrollTop = el.scrollHeight;
}
function finish() {
  const l = sim.aircraft.landing!; $('result').hidden = false; $('result-title').textContent = `${sim.aircraft.callsign} is down on 25L`;
  $('result-text').textContent = `Touched down ${Math.round(l.pastThresholdM)} m past the threshold at ${Math.round(l.speedKt)} kt, ${l.offCentreM < 1 ? 'on the centreline' : `${Math.round(l.offCentreM)} m off the centreline`}. Stopped ${(Math.round(l.stopM! / 10) * 10).toLocaleString('en-US')} m down the 3,660 m runway. Flight time ${clock(sim.time)}${sim.manual ? ', with you controlling' : ''}.`;
}
$('entries').innerHTML = scenario.entries.map(e => `<button data-id="${e.id}">${airport.beacons[e.beacon].name}</button>`).join('');
for (const b of $('entries').children) b.addEventListener('click', () => start((b as HTMLElement).dataset.id!, seed + 1));
$('speeds').innerHTML = SPEEDS.map(v => `<button data-v="${v}">${v ? `${v}×` : 'Pause'}</button>`).join('');
for (const b of $('speeds').children) b.addEventListener('click', () => setSpeed(Number((b as HTMLElement).dataset.v)));
$('again').addEventListener('click', () => { const i = scenario.entries.findIndex(e => e.id === sim.entryId); start(scenario.entries[(i + 1) % scenario.entries.length].id, seed + 1); if (!speed) setSpeed(4); });
$('final').addEventListener('click', () => { while (sim.aircraft.phase === 'vectors' && !sim.done && sim.time < 3600) step(); record(); });
const setFollow = (v: boolean) => { scope.follow = v; $('follow').setAttribute('aria-pressed', String(v)); };
$('follow').addEventListener('click', () => setFollow(!scope.follow)); scope.onManual = () => setFollow(false);
$('in').addEventListener('click', () => { setFollow(false); scope.zoom(1.5); }); $('out').addEventListener('click', () => { setFollow(false); scope.zoom(1 / 1.5); });
addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.('button,input')) return; if (e.key === ' ') { e.preventDefault(); setSpeed(speed ? 0 : 4); } });

const wind = scenario.wind.surface;
let last = 0;
function frame(t: number) {
  const dt = Math.min(0.1, (t - last) / 1000 || 0); last = t;
  owed += dt * speed; const was = sim.done; while (owed >= TICK) { owed -= TICK; step(); } if (sim.done && !was) finish();
  scope.draw(sim, trail, shown, dt); profile.draw(sim, trail, dt); panel(); writeLog();
  $('clock').textContent = `${clock(sim.time)}, wind ${wind[0]}° at ${wind[1]} kt`;
  requestAnimationFrame(frame);
}
/** A new version of the page reloads it. Replaying the player's log puts the same flight back. */
function boot(d: Saved) {
  setSpeed(SPEEDS.includes(d.speed ?? -1) ? d.speed! : 4); start(scenario.entries.some(e => e.id === d.entry) ? d.entry! : 'east', d.seed ?? 1);
  for (let i = 0, p = 0; i < Math.min(d.ticks ?? 0, 20000); i++) { while (d.player?.[p]?.tick === i) sim.command(d.player[p++].commands); step(); }
  if (sim.done) finish(); requestAnimationFrame(frame);
}
const hot = (window as any).claude?.hot;
hot?.snapshot?.((): Saved => ({ entry: sim.entryId, seed, ticks: sim.ticks, player: sim.playerLog, speed }));
if (hot?.ready) hot.ready(boot); else boot(hot?.data ?? {});
