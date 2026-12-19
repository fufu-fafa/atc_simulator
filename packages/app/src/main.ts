import { loadAirport, makeDepartures, makeTraffic, norm360, onGround, parseCommand, Shift, TICK, type ArrivalData, type Flight, type Fleet, type Instruction, type PlayerEntry, type ScoreKind, type ShiftData } from '../../sim/src';
import airportData from '../../../data/airports/wiii/airport.json';
import arrivalData from '../../../data/airports/wiii/arrivals.json';
import coast from '../../../data/airports/wiii/coast.json';
import airlines from '../../../data/aircraft/airlines.json';
import a320 from '../../../data/aircraft/a320.json';
import b738 from '../../../data/aircraft/b738.json';
import at76 from '../../../data/aircraft/at76.json';
import a333 from '../../../data/aircraft/a333.json';
import b77w from '../../../data/aircraft/b77w.json';
import a388 from '../../../data/aircraft/a388.json';
import shift1 from '../../../data/scenarios/shift1.json';
import shift2 from '../../../data/scenarios/shift2.json';
import shift3 from '../../../data/scenarios/shift3.json';
import shift4 from '../../../data/scenarios/shift4.json';
import { watchColors } from './colors';
import { Finals, ROW } from './finals';
import { headingDial, tape } from './instruments';
import { Profile } from './profile';
import { Scope, type Trail } from './scope';
import { play, sound } from './sound';

interface Saved { shift?: string; realistic?: boolean; seed?: number; ticks?: number; player?: PlayerEntry[]; speed?: number }
interface Draft { heading: number | null; altitude: number | null; speed: number | null; approach: string | null; direct: string | null; hold: string | null | undefined }
const $ = <T extends HTMLElement = HTMLButtonElement>(id: string) => document.getElementById(id) as T;
const airport = loadAirport(airportData, arrivalData as ArrivalData), fleet: Fleet = { A320: a320, B738: b738, AT76: at76, A333: a333, B77W: b77w, A388: a388 }, SHIFTS = [shift1, shift2, shift3, shift4] as unknown as ShiftData[];
const colors = watchColors(), SWEEP = 4, SPEEDS = [0, 1, 2, 4, 8, 16], fixes = airportData.beacons.map(b => b.id);
const store = { get: (k: string) => { try { return localStorage.getItem(`cgk-${k}`); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(`cgk-${k}`, v); } catch { /* private window: nothing is kept */ } } };
const noDraft = (): Draft => ({ heading: null, altitude: null, speed: null, approach: null, direct: null, hold: undefined });

let shift!: Shift, selected: string | null = null, draft = noDraft(), trails = new Map<string, Trail[]>(), speed = 0, owed = 0, written = 0, realistic = store.get('mode') === 'realistic', said: string[] = [], recall = 0, warned = new Set<string>();
const picked = () => shift.find(selected);
const scope = new Scope($<HTMLCanvasElement>('scope'), airport, coast, colors, {
  select, moved: () => showFollow(),
  heading: (id, deg) => { if (selected !== id) select(id); if (!locked()) choose('heading', Math.round(shift.magnetic(deg) / 5) * 5 || 360); },
  direct: fix => { if (locked()) return; draft = { ...draft, heading: null, hold: undefined, direct: fix }; panel(); },
  hold: fix => { if (locked()) return; draft = { ...draft, heading: null, direct: null, hold: fix }; panel(); },
  approach: r => { if (!locked()) { draft.approach = r; panel(); } },
  tower: id => { select(id); handOff(); },
});
const profile = new Profile($<HTMLCanvasElement>('profile'), airport, colors), finals = new Finals($<HTMLCanvasElement>('finals'), airport, colors);

function sweep() {
  for (const f of shift.flights) { const a = f.a, list = trails.get(a.callsign) ?? []; list.push({ pos: { ...a.pos }, alt: a.altitude, along: shift.frame(f).along, time: shift.time, heading: a.heading }); trails.set(a.callsign, list); }
  for (const id of trails.keys()) if (!shift.find(id)) trails.delete(id);
}
function step() { const n = shift.flights.length; shift.step(); if (shift.ticks % (SWEEP / TICK) === 0 || shift.flights.length > n) sweep(); }
function start(id: string, seed: number) {
  const data = SHIFTS.find(s => s.id === id)!, arrivals = makeTraffic(data, airport, fleet, airlines, seed), out = !!data.departures; shift = new Shift(airport, data, fleet, arrivals, seed, realistic, makeDepartures(data, arrivals, airlines, seed));
  $('col-to').textContent = out ? 'To' : 'Rwy'; $('col-due').textContent = out ? 'Due' : 'Land by';
  selected = null; draft = noDraft(); trails = new Map(); warned.clear(); owed = written = 0; $('log').replaceChildren(); $('strips').replaceChildren(); $('say').textContent = ''; scope.reset(); showFollow();
  $('shift-name').textContent = `${data.name}, ${realistic ? 'realistic' : 'relaxed'}`; document.body.style.setProperty('--finals', `${(data.runways.length + (out ? 1 : 0)) * ROW + 4}px`);
  $('approaches').innerHTML = data.runways.map(r => `<button data-r="${r}">Clear ${r}</button>`).join('');
  for (const b of $('approaches').children as Iterable<HTMLElement>) b.addEventListener('click', () => { draft.approach = draft.approach === b.dataset.r ? null : b.dataset.r!; panel(); });
  step(); select(shift.flights[0]?.a.callsign ?? null);
}
function setSpeed(v: number) { speed = v; for (const b of $('speeds').children) b.setAttribute('aria-pressed', String(Number((b as HTMLElement).dataset.v) === v)); }
function select(id: string | null) { if (id !== selected) { selected = id; draft = noDraft(); } panel(); }
/** Sends a message and shows why if it cannot go out. */
function tell(id: string, list: Instruction[]) { const no = shift.command(id, list); $('say').textContent = no ?? ''; panel(); return !no; }

// The three gauges, in screen order: speed, heading, altitude, as on an airliner's main display. Heading is magnetic.
const locked = (f = picked()) => !f || f.tower || f.a.phase === 'flare' || onGround(f.a) || !!f.gone || !!shift.over;
const rows = [
  { key: 'speed', label: 'Speed', gauge: tape(110, 310, 10, 20, 120, 'KNOTS', String), step: 10, real: (f: Flight) => f.a.ias, now: (f: Flight) => `${Math.round(f.a.ias)}`, cleared: (f: Flight) => f.a.cleared.speed, show: (v: number) => String(v), min: (f?: Flight) => f?.a.perf.minKt ?? 140, max: (f?: Flight) => Math.min(300, f?.a.perf.maxKt ?? 300), auto: () => '' },
  { key: 'heading', label: 'Heading', gauge: headingDial(), step: 5, real: (f: Flight) => norm360(f.a.heading - airport.data.variationDeg), now: (f: Flight) => String(shift.magnetic(f.a.heading)).padStart(3, '0'), cleared: (f: Flight) => Math.round(shift.magnetic(f.a.phase === 'vectors' && !f.a.cleared.direct ? f.a.cleared.heading : f.a.heading) / 5) * 5 || 360, show: (v: number) => String(v).padStart(3, '0'), min: () => 5, max: () => 360, auto: (f: Flight) => f.a.phase !== 'vectors' ? 'FINAL' : f.a.cleared.visual ? 'VISUAL' : f.a.cleared.direct ? f.a.cleared.direct.hold ? 'HOLD' : f.a.cleared.direct.name : '' },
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
  if (d.heading !== null) c.push({ heading: norm360(d.heading + airport.data.variationDeg) }); if (d.direct) c.push({ direct: d.direct }); if (d.hold !== undefined) c.push({ hold: d.hold });
  if (d.altitude !== null) c.push({ altitude: d.altitude }); if (d.speed !== null) c.push({ speed: d.speed }); if (d.approach) c.push({ approach: d.approach }); return c;
}
function send() { const c = drafted(); if (selected && c.length && tell(selected, c)) { draft = noDraft(); panel(); } }
$('send').addEventListener('click', send);
$('hold').addEventListener('click', () => { draft = draft.hold === undefined ? { ...draft, heading: null, direct: null, approach: null, hold: null } : { ...draft, hold: undefined }; panel(); });
/** Arrivals go to Tower, departures to Control. */
function handOff() { const f = picked(); if (f) tell(f.a.callsign, [f.exit ? { control: true } : { tower: true }]); }
$('tower').addEventListener('click', handOff);
$('exit').addEventListener('click', () => { const x = picked()?.exit; if (x) { draft = { ...draft, heading: null, hold: undefined, direct: draft.direct === x ? null : x }; panel(); } });
$('around').addEventListener('click', () => { if (selected) tell(selected, [{ goAround: true }]); });

const PHASE = { vectors: 'On headings', localizer: 'On final, level', takeoff: 'Taking off', glide: 'On the glide path', flare: 'Landing', rollout: 'Landed, braking', stopped: 'Leaving the runway' };
const state = (f: Flight) => f.a.missed && f.a.phase === 'vectors' ? 'Going around' : f.exit && f.asked && !shift.notReady(f) ? 'Ready for Control' : f.asked && !f.exit && !f.tower && f.a.phase !== 'vectors' ? 'Ready for Tower' : f.tower && !onGround(f.a) ? 'With Tower' : f.a.phase === 'vectors' && f.a.cleared.direct ? f.a.cleared.direct.hold ? 'Holding' : `Direct ${f.a.cleared.direct.name}` : f.a.phase === 'vectors' && f.a.cleared.approach ? `${f.a.cleared.visual ? 'Visual' : 'Cleared'} ${f.a.cleared.approach}` : f.sighted && f.a.phase === 'vectors' ? 'Runway in sight' : PHASE[f.a.phase];
const setText = (id: string, v: string) => { const e = $(id); if (e.textContent !== v) e.textContent = v; };
function panel() {
  const f = picked(), off = locked(f);
  setText('callsign', f ? `${f.a.callsign}, ${f.a.perf.type}` : 'No aircraft selected'); setText('status', f ? state(f) : 'Tap one on the map');
  for (const r of rows) {
    const svg = $(`gauge-${r.key}`), o = $(`set-${r.key}`), d = draft[r.key], steer = r.key === 'heading' ? draft.direct ? airport.beacons[draft.direct].name : draft.hold !== undefined ? 'HOLD' : '' : '', auto = f && d === null ? steer || r.auto(f) : '', v = f ? d ?? r.cleared(f) : 0, text = !f ? '–' : auto || r.show(v), fresh = d !== null || !!steer;
    setText(`now-${r.key}`, f ? r.now(f) : '–'); setText(`set-${r.key}`, `→ ${text}`); o.classList.toggle('new', fresh);
    r.gauge.draw(svg as unknown as SVGSVGElement, f ? r.real(f) : 0, !f || auto || off ? null : v, d !== null);
    for (const [k, w] of [['valuemin', r.min(f)], ['valuemax', r.max(f)], ['valuenow', v], ['valuetext', `${text}, now ${f ? r.now(f) : 'nothing'}`], ['disabled', off]] as const) svg.setAttribute(`aria-${k}`, String(w));
    $(`less-${r.key}`).disabled = $(`more-${r.key}`).disabled = off;
  }
  const exit = f?.exit; $('approaches').hidden = !!exit; $('exit').hidden = !exit; if (exit) { setText('exit', `Direct ${exit}, ${airport.beacons[exit].name}`); $('exit').disabled = off; $('exit').setAttribute('aria-pressed', String(draft.direct === exit)); }
  for (const b of $('approaches').children as Iterable<HTMLButtonElement>) { const r = b.dataset.r!, on = f?.a.cleared.approach === r, drafted = draft.approach === r, text = on && !drafted ? `${r} cleared` : `Clear ${r}`;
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
    cells.forEach((t, i) => { if (b.children[i].textContent !== t) b.children[i].textContent = t; }); b.children[3].className = late ? 'late' : ''; b.setAttribute('aria-label', `${cells[0]}, ${cells[1]}, ${f.exit ? `departing to ${airport.beacons[f.exit].name}` : `runway ${cells[2]}`}, ${late ? `late, ${late} points lost` : `${f.exit ? 'to Control' : 'land'} by ${cells[3]}`}, ${cells[4]}`); b.setAttribute('aria-pressed', String(id === selected)); b.className = level || (['Ready for Tower', 'Ready for Control', 'Runway in sight'].includes(cells[4]) ? 'due' : '');
  }
  for (const b of have.values()) b.remove(); $('none').hidden = shift.flights.length > 0; $('columns').hidden = !shift.flights.length;
}
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function writeLog() {
  const el = $('log'); if (written === shift.log.length) return; const stick = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  for (; written < shift.log.length; written++) { const l = shift.log[written], li = document.createElement('li'), t = document.createElement('time'), s = document.createElement('span'); li.className = l.from; t.textContent = clock(l.time); s.textContent = l.from === 'Tower' ? `Tower: ${l.text}` : l.text; li.append(t, s); el.append(li); if (/^Jakarta (Arrival|Departure)/.test(l.text)) play.checkIn(); }
  if (stick) el.scrollTop = el.scrollHeight;
}
function warnings() {
  const now = new Set(shift.alerts.map(a => `${a.level} ${a.a} ${a.b}`)), fresh = [...now].filter(k => !warned.has(k)); warned = now;
  if (fresh.some(k => k.startsWith('red'))) play.red(); else if (fresh.length) play.amber();
}

// Command line: Enter sends, the up arrow brings back earlier lines, Escape clears.
$('command').addEventListener('submit', e => {
  e.preventDefault(); const box = $<HTMLInputElement>('line'), text = box.value.trim(); if (!text) { send(); return; }
  const p = parseCommand(text, { callsigns: shift.flights.map(f => f.a.callsign), selected, fixes, runways: shift.data.runways, variationDeg: airport.data.variationDeg });
  if ('error' in p) { $('say').textContent = p.error; return; } select(p.callsign); if (tell(p.callsign, p.instructions)) { said.push(text); recall = said.length; box.value = ''; }
});
$('line').addEventListener('keydown', e => {
  const box = $<HTMLInputElement>('line'); if (e.key === 'Escape') { box.value = ''; $('say').textContent = ''; draft = noDraft(); box.blur(); panel(); }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); recall = Math.min(said.length, Math.max(0, recall + (e.key === 'ArrowUp' ? -1 : 1))); box.value = said[recall] ?? ''; }
});
addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return; const t = e.target as HTMLElement; if (t.closest?.('input')) return;
  if (e.key === ' ' && !t.closest?.('button')) { e.preventDefault(); setSpeed(speed ? 0 : 2); } else if (e.key === 'Escape') { draft = noDraft(); panel(); } else if (e.key === 'Enter' && !t.closest?.('button')) send(); else if (/^[a-z0-9]$/i.test(e.key)) $('line').focus();
});

// Shift menu and summary.
const bestKey = (id: string) => `best-${id}-${realistic ? 'realistic' : 'relaxed'}`;
let resume = 0;
function openMenu() {
  resume = speed; setSpeed(0); for (const [id, v] of [['relaxed', false], ['realistic', true]] as const) $(id).setAttribute('aria-pressed', String(realistic === v));
  $('mode-text').textContent = realistic ? 'Aircraft pick up the ILS only within 25 NM and the glide path within 10 NM. Turn them onto final at 30° or less, and fly 2 NM level first. Runway 24 is visual in both modes.' : 'The ILS works at any distance, and crews can turn onto final at up to 45°. Runway 24 is visual in both modes.';
  $('shifts').innerHTML = SHIFTS.map(s => { const best = store.get(bestKey(s.id)); return `<li><h3>${s.id}. ${s.name}</h3><p class="teach">${s.teaches}</p><ul>${s.brief.map(b => `<li>${b}</li>`).join('')}</ul><div><button data-id="${s.id}">Start shift ${s.id}</button><span>${best === null ? 'Not finished yet' : `Best score ${Number(best).toLocaleString('en-US')}`}</span></div></li>`; }).join('');
  for (const b of $('shifts').querySelectorAll('button')) b.addEventListener('click', () => { const s = SHIFTS.find(s => s.id === b.dataset.id)!; $<HTMLDialogElement>('menu').close(); start(s.id, s.seed); setSpeed(2); });
  $('back').hidden = !shift || shift.ticks < 2 || !!shift.over; const m = $<HTMLDialogElement>('menu'); if (!m.open) m.showModal();
}
for (const [id, v] of [['relaxed', false], ['realistic', true]] as const) $(id).addEventListener('click', () => { realistic = v; store.set('mode', id); const r = resume; openMenu(); resume = r; });
$('open-menu').addEventListener('click', openMenu); $('back').addEventListener('click', () => $<HTMLDialogElement>('menu').close());
$('menu').addEventListener('close', () => { if (shift.ticks > 1 && !shift.over && !speed) setSpeed(resume); });
$('menu').addEventListener('cancel', e => { if ($('back').hidden) e.preventDefault(); });
const LINES: [ScoreKind, string][] = [['landed', 'Landings'], ['departed', 'Departures handed to Control'], ['tight', 'Gaps close to the minimum'], ['delay', 'Late flights'], ['commands', 'Messages beyond six per flight'], ['goAround', 'Go-arounds'], ['left', 'Flights that left your airspace'], ['loss', 'Separation lost']];
function finish() {
  const complete = shift.over === 'complete', key = `best-${shift.data.id}-${shift.realistic ? 'realistic' : 'relaxed'}`, old = store.get(key), record = complete && (old === null || shift.total > Number(old)); if (record) store.set(key, String(shift.total));
  setSpeed(0); $('end-title').textContent = complete ? `${shift.data.name} finished` : 'Shift ended after three conflicts';
  $('end-score').textContent = `${shift.total.toLocaleString('en-US').replace('-', '−')} points${record ? old === null ? ', your first finish' : ', a new best' : ''}`;
  $('end-lines').innerHTML = LINES.filter(([k]) => shift.score[k].count || k === 'landed').map(([k, label]) => `<tr><th scope="row">${label}</th><td>${shift.score[k].count}</td><td>${shift.score[k].points > 0 ? '+' : ''}${shift.score[k].points.toLocaleString('en-US').replace('-', '−')}</td></tr>`).join('');
  $('end-losses').replaceChildren(...shift.losses.map(l => { const li = document.createElement('li'); li.textContent = `${clock(l.time)}: ${l.a} and ${l.b} came within ${l.gap.toFixed(1)} NM and ${(Math.round(l.vertical / 100) * 100).toLocaleString('en-US')} ft. They needed ${l.need} NM or 1,000 ft.${l.cause ? ` Last message before it: ${l.cause}.` : ''}`; return li; })); $('end-why').hidden = !shift.losses.length;
  $<HTMLDialogElement>('end').showModal();
}
const again = (seed: number) => { realistic = shift.realistic; $<HTMLDialogElement>('end').close(); start(shift.data.id, seed); setSpeed(2); };
$('same').addEventListener('click', () => again(shift.seed)); $('fresh').addEventListener('click', () => again(shift.seed + 1)); $('other').addEventListener('click', () => { $<HTMLDialogElement>('end').close(); openMenu(); }); $('end').addEventListener('cancel', e => e.preventDefault());

$('speeds').innerHTML = SPEEDS.map(v => `<button data-v="${v}">${v ? `${v}×` : 'Pause'}</button>`).join('');
for (const b of $('speeds').children) b.addEventListener('click', () => setSpeed(Number((b as HTMLElement).dataset.v)));
const showFollow = () => $('follow').setAttribute('aria-pressed', String(scope.follow));
$('follow').addEventListener('click', () => { if (scope.follow || !picked()) scope.home(); else scope.follow = true; showFollow(); });
$('whole').addEventListener('click', () => { scope.home(); showFollow(); });
$('in').addEventListener('click', () => { scope.manualZoom(1.5); }); $('out').addEventListener('click', () => { scope.manualZoom(1 / 1.5); });
const showSound = () => { $('sound').textContent = sound.on ? 'Sound on' : 'Sound off'; }; sound.on = store.get('sound') !== 'off'; showSound();
$('sound').addEventListener('click', () => { sound.on = !sound.on; store.set('sound', sound.on ? 'on' : 'off'); showSound(); });

let last = 0;
function frame(t: number) {
  const dt = Math.min(0.1, (t - last) / 1000 || 0); last = t; owed += dt * speed;
  while (owed >= TICK && !shift.over) { owed -= TICK; step(); }
  if (selected && !picked()) select(null);
  const trail = trails.get(selected ?? '') ?? [], wind = shift.data.wind.surface;
  scope.draw({ shift, trails, selected, draftHeading: draft.heading === null ? null : norm360(draft.heading + airport.data.variationDeg) }, dt); finals.draw(shift, selected); profile.draw(shift, picked(), trail, dt);
  panel(); strips(); writeLog(); warnings();
  setText('clock', `${clock(shift.time)}, wind ${wind[0]}° at ${wind[1]} kt`); setText('score', `${shift.total.toLocaleString('en-US').replace('-', '−')} points`); setText('progress', `${shift.score.landed.count} of ${shift.data.flights} landed${shift.data.departures ? `, ${shift.score.departed.count} of ${shift.data.departures.flights} departed` : ''}${shift.losses.length ? `, ${shift.losses.length} of 3 conflicts` : ''}`);
  if (shift.over && !document.querySelector('dialog[open]')) finish();
  requestAnimationFrame(frame);
}
/** A new version of the page reloads it. Replaying the player's log puts the same shift back. */
function boot(d: Saved) {
  const known = SHIFTS.find(s => s.id === d.shift); if (d.realistic !== undefined) realistic = d.realistic;
  start(known?.id ?? '1', d.seed ?? known?.seed ?? SHIFTS[0].seed); setSpeed(0);
  for (let p = 0; known && shift.ticks < Math.min(d.ticks ?? 0, 60000) && !shift.over;) { while (d.player?.[p]?.tick === shift.ticks) { const c = d.player[p++]; shift.command(c.callsign, c.instructions); } step(); }
  if (known && (d.ticks ?? 0) > 2) setSpeed(d.speed ?? 0); else openMenu();
}
// For trying things out on the dev server; the built game leaves this out.
if (import.meta.env.DEV) Object.assign(window, { game: { boot, shift: () => shift, run: (seconds: number) => { for (let i = 0; i < seconds / TICK && !shift.over; i++) step(); } } });
const hot = (window as any).claude?.hot;
hot?.snapshot?.((): Saved => ({ shift: shift.data.id, realistic: shift.realistic, seed: shift.seed, ticks: shift.ticks, player: shift.playerLog, speed }));
const begin = (d: Saved) => { boot(d); requestAnimationFrame(frame); };
if (hot?.ready) hot.ready(begin); else begin(hot?.data ?? {});
