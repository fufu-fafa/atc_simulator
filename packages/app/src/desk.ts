// The Tower and Ground positions on screen: runway board, flight strips with their clearances, and the airport map.
import { clamp, Ground, type FieldInstruction, type GroundNet, isTaxiway, type Moment, type Point, type Route, type Turning, turningNames, type Tower, type TowerFlight } from '../../sim/src';
import { alpha, fit, FONT, type Colors } from './colors';
import { AGAINST, Field } from './field';

export const BOARD_ROW = 50;
interface Action { label: string; /** Null when it only changes the plan on screen. */ say: FieldInstruction | null; /** The usual next step, as opposed to taking something back. */ main: boolean }
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const STAGE: Record<string, string> = { final: 'On final', landing: 'Landed', 'taxi in': 'Taxiing to the gate', crossing: 'Crossing', around: 'Going around', 'taxi out': 'Taxiing to the runway', holding: 'Waiting for you', stand: 'At the gate', push: 'Pushing back', 'lining up': 'Lining up', 'lined up': 'On the runway', rolling: 'Taking off', airborne: 'In the air' };

/** The route being put together for a flight: has it begun, and where does it lead once it gets there? */
interface Sketch { begun: boolean; route: Route | null }
/** What the player can say to a flight now, the usual one first. */
function actions(tower: Tower, f: TowerFlight, sketch: Sketch): Action[] {
  const out: Action[] = [], add = (label: string, say: FieldInstruction, main = true) => { if (!tower.cannot(f, say)) out.push({ label, say, main }); };
  if (tower instanceof Ground) {
    if (f.stage === 'stand') { if (!f.told.has('push')) out.push({ label: 'Push back', say: { push: sketch.route ?? [] }, main: true }); }
    else if (f.asks === 'taxi' || sketch.begun || f.stage === 'push' && sketch.route && !tower.hasRoute(f)) out.push({ label: 'Taxi', say: { taxi: sketch.route ?? [] }, main: true });
    if (f.told.has('hold')) add('Continue', { go: true }); else if (!f.asks) add('Hold', { hold: true }, false);
    if (!sketch.begun && tower.hasRoute(f) && !f.want && f.mover && !f.asks && ['landing', 'taxi in', 'taxi out'].includes(f.stage) && !f.reached) out.push({ label: 'New route', say: null, main: false }); return out;
  }
  add('Clear to land', { land: true }); add(`Cross ${tower.ahead(f)?.runway ?? ''}`, { cross: true }); add('Line up', { lineUp: true }); add('Take off', { takeOff: true }); add('Hold', { holdPosition: true }, false); add('Go around', { goAround: true }, false); return out;
}
/** Is this flight waiting for a clearance? Landings count from 5 NM. */
const waits = (tower: Tower, f: TowerFlight) => tower.ground ? !!f.asks : f.stage === 'holding' && !f.told.size || f.stage === 'lined up' && !f.told.has('takeOff') || f.stage === 'final' && !f.told.has('land') && tower.out(f) < 5;

export class Desk {
  readonly field: Field; private strips = new Map<string, HTMLElement>(); private bays: { key: string; title: string; box: HTMLElement; head: HTMLElement; has: (f: TowerFlight) => boolean }[] = [];
  private tower: Tower | null = null; private selected: string | null = null; private known = new Map<string, { key: string; list: Action[]; why: string[] }>();
  /** The route being put together for the selected aircraft: the ways chosen, what they were before each choice, and what can come next. `on`: the player asked for a new route for an aircraft that has one. */
  private plan = blank();
  private net!: GroundNet;
  constructor(private colors: { now: Colors }, private on: { select(id: string): void; tell(id: string, say: FieldInstruction): boolean; moved(): void }) { this.field = new Field($<HTMLCanvasElement>('field'), colors, { ...on, pick: i => this.pick(i), back: () => this.back() }); $('next').addEventListener('click', e => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; if (b.dataset.pick) this.pick(Number(b.dataset.pick)); else if (b.dataset.do === 'back') this.back(); else this.forget(); }); }
  start(tower: Tower) {
    this.tower = tower; this.net = tower.net; this.field.reset(tower); this.strips.clear(); this.known.clear(); this.forget(); const lands = [...new Set(tower.data.arrivals.map(s => s.runway))], leaves = [...new Set(tower.data.departures.map(s => s.runway))];
    const { linked } = tower.airport.arrivals!.departures, over = leaves.filter(r => lands.includes(linked[r]?.runway) && tower.rules.crossings[linked[r].runway]);
    this.bays = (tower.ground ? [
      { key: 'push', title: 'Asking for pushback', has: (f: TowerFlight) => f.stage === 'stand' },
      { key: 'ask', title: 'Asking for a route', has: (f: TowerFlight) => f.asks === 'taxi' },
      { key: 'move', title: 'Under way', has: (f: TowerFlight) => !f.reached && ['push', 'taxi out', 'taxi in', 'holding', 'crossing'].includes(f.stage) || f.stage === 'landing' && f.told.has('taxi') },
      { key: 'taxi', title: 'With Tower', has: () => true },
    ] : [
      { key: 'final', title: `Landing on ${lands.join(' and ')}`, has: (f: TowerFlight) => f.stage === 'final' || f.stage === 'around' },
      ...(over.length ? [{ key: 'cross', title: `Waiting to cross ${over.join(' and ')}`, has: (f: TowerFlight) => f.plan.arriving && f.stage === 'holding' }] : []),
      { key: 'off', title: `Take-off from ${leaves.join(' and ')}`, has: (f: TowerFlight) => !f.plan.arriving && ['holding', 'lining up', 'lined up', 'rolling', 'airborne'].includes(f.stage) },
      { key: 'taxi', title: 'Taxiing by themselves', has: () => true },
    ]).map(b => { const s = document.createElement('section'), head = document.createElement('h3'), box = document.createElement('div'); s.className = b.key; head.textContent = b.title; s.append(head, box); return { ...b, box, head }; });
    $('bays').replaceChildren(...this.bays.map(b => b.box.parentElement!));
  }
  /** The first thing the player would normally say to this flight, for the Enter key. */
  usual(tower: Tower, id: string | null) { const f = tower.find(id); if (!f) return null; const { list, why } = this.options(tower, f); return list.find((a, i) => a.main && a.say && !why[i])?.say ?? null; }
  /** Is the route being put together complete? */
  get complete() { return !!this.plan.route; }
  /** Forgets the route being put together. Returns whether there was one. */
  forget() { const had = this.plan.on || this.plan.ways.length > 0; this.plan = blank(); return had; }
  /** Adds one of the next taxiways to the route. */
  private pick(i: number) { const t = this.plan.next[i]; if (!t) return; this.plan.before.push({ ways: this.plan.ways, last: this.plan.last }); this.plan.last = this.field.chipAt(i) ?? t.at; this.plan.ways = t.ways; this.plan.key = ''; }
  private back() { if (!this.plan.before.length) return; Object.assign(this.plan, this.plan.before.pop()!); this.plan.key = ''; }
  /** Where the Back button goes on the map: on the waypoint placed last. Once the route is complete, Taxi has that place, and Back moves to the waypoint before. */
  private wayBack() {
    const p = this.plan, at = p.route ? p.before[p.before.length - 1]?.last ?? p.last : p.last; if (!p.before.length || !at) return null; const el = $('bubble'), r = el.getBoundingClientRect(), o = el.parentElement!.getBoundingClientRect(); return { at, clear: p.route && !el.hidden ? { x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height } : null };
  }
  /** What lies over the map: the zoom buttons and, on a large screen, the lesson. */
  private covers() { const o = $('field').getBoundingClientRect(); return [document.querySelector('.zoom')!, $('lesson')].map(el => el.getBoundingClientRect()).filter(r => r.width).map(r => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height })); }
  /** Brings the plan up to date with where the aircraft is now. Returns whether there is something to plan. */
  private planning(tower: Tower, f: TowerFlight | undefined): boolean {
    const p = this.plan, g = tower instanceof Ground ? tower : null, open = !!g && !!f && !f.reached && !f.want && !f.told.has('push') && !f.told.has('taxi') && (f.stage === 'stand' || !!f.mover && (f.asks === 'taxi' || f.stage === 'push' && !g.hasRoute(f) || p.on && ['landing', 'taxi in', 'taxi out'].includes(f.stage))) && !(f.stage === 'push' && g.hasRoute(f));
    if (!g || !f || !open) { if (p.ways.length || p.next.length || p.on) this.plan = blank(); return false; }
    const tick = `${g.ticks >> 2}`; if (p.key === tick) return true; const have = g.chosen(f, p.ways); if (!have) { this.forget(); return false; } const was = p.key !== '' && p.state === `${f.stage} ${have}`; p.key = tick; if (was) return true;
    p.state = `${f.stage} ${have}`; p.route = g.finished(f, have); p.next = p.route ? [] : g.turnings(f, p.ways); p.line = p.ways.length ? this.net.trace(p.route && 'ways' in p.route ? p.route.ways : have) : []; p.labels = turningNames(p.next); return true;
  }
  /** The next taxiways as buttons beside the map, for small screens and the keyboard. */
  private nextRow(g: Ground | null, f: TowerFlight | undefined, open: boolean) {
    const el = $('next'), p = this.plan; el.hidden = !open; if (!open || !g || !f) return; const begun = p.before.length > 0, title = p.route ? 'Route complete' : p.next.length ? begun ? 'Then' : f.stage === 'stand' ? 'First taxiway' : 'Next taxiway' : 'No way on from here: go back', marked = p.next.some(t => t.against), says = p.labels.map((l, i) => l + (p.next[i].against ? AGAINST : '')), sign = [title, begun, p.on, f.a.callsign, ...says].join('|'); if (el.dataset.sign === sign) return; el.dataset.sign = sign;
    const button = (label: string, data: [string, string], back = false) => { const b = document.createElement('button'); b.textContent = label; b.dataset[data[0]] = data[1]; if (back) b.className = 'back'; return b; }, head = document.createElement('span'); head.textContent = title + (marked ? `. ${AGAINST.trim()} goes against the usual direction` : '');
    el.replaceChildren(head, ...says.map((l, i) => { const b = button(l, ['pick', String(i)]); if (p.next[i].against) { b.className = 'against'; b.title = 'Against the usual direction of traffic'; b.setAttribute('aria-label', `${p.labels[i]}, against the usual direction`); } return b; }), ...(begun ? [button('Back', ['do', 'back'], true)] : []), ...(begun || p.on ? [button(begun ? 'Clear' : 'Cancel', ['do', 'clear'], true)] : []));
  }

  draw(tower: Tower, selected: string | null, dt: number, moment: Moment | null = null) {
    if (selected !== this.selected) { this.selected = selected; this.forget(); } const g = tower instanceof Ground ? tower : null, f = tower.find(selected), open = this.planning(tower, f), p = this.plan;
    this.field.draw(tower, selected, f => waits(tower, f), dt, g && { plan: open && p.line.length ? { line: p.line, done: !!p.route } : null, picks: open ? p.next.map((t, i) => ({ label: p.labels[i], at: t.at, heading: t.heading, against: t.against })) : [], back: open ? this.wayBack() : null, covers: open ? this.covers() : [], targets: open && f ? g.targets(f) : [], hasRoute: v => g.hasRoute(v), meetings: g.meetings }, moment); this.nextRow(g, f, open);
    this.board(tower, selected); this.lists(tower, selected); this.bubble(tower, open && !p.route ? null : selected); // no buttons in the way of the next taxiways
    const road = !g || !f || f.reached ? [] : open && p.ways.length ? [...new Set((p.route && 'ways' in p.route ? p.route.ways : p.ways).map(w => this.net.ways[w].name).filter(isTaxiway))] : f.mover && g.hasRoute(f) ? g.names(f.mover.path, f.mover.s) : []; text($('callsign'), f ? `${f.a.callsign}, ${f.a.perf.type}` : 'No aircraft selected');
    text($('status'), f ? `${g ? f.plan.arriving ? `Gate ${f.plan.gate}` : `Runway ${f.plan.runway}` : `${f.stage === 'holding' && f.told.size ? 'Cleared' : STAGE[f.stage]}, ${f.plan.arriving ? `gate ${f.plan.gate}` : `runway ${f.plan.runway}`}`}${road.length ? ` via ${road.join(', ')}` : ''}` : 'Tap one on the map or a strip');
  }
  /** What can be said to a flight, and why not yet. Worked out once a second, since finding routes takes time. */
  private options(tower: Tower, f: TowerFlight) {
    const id = f.a.callsign, mine = id === this.selected, sketch: Sketch = { begun: mine && (this.plan.on || this.plan.before.length > 0), route: mine ? this.plan.route : null }, key = tower.ground ? `${tower.ticks >> 2} ${f.stage} ${f.asks} ${[...f.told]} ${!!f.want} ${sketch.begun} ${sketch.route && 'ways' in sketch.route ? sketch.route.ways : ''}` : '', old = this.known.get(id); if (old && key && old.key === key) return old;
    const list = actions(tower, f, sketch), fresh = { key, list, why: list.map(a => a.say && (tower instanceof Ground && this.unfinished(tower, f, a, sketch) || !tower.realistic && tower.rule(f, a.say)) || '') }; this.known.set(id, fresh); return fresh;
  }
  /** Why a Ground clearance has to wait for a route. */
  private unfinished(g: Ground, f: TowerFlight, a: Action, sketch: Sketch): string {
    if (!a.main || a.label === 'Continue' || sketch.route) return a.main && sketch.route ? g.cannot(f, a.say!) ?? '' : ''; const to = f.plan.arriving ? `gate ${f.plan.gate}` : g.targets(f).map(t => t.name).join(' or '); if (sketch.begun) return `Its route has to go on to ${to}.`;
    return a.label === 'Taxi' && !g.hasRoute(f) ? `Pick its route to ${to}.` : '';
  }
  private buttons(tower: Tower, f: TowerFlight, box: HTMLElement) {
    const { list, why } = this.options(tower, f), sign = list.map(a => a.label).join('|'), id = f.a.callsign;
    if (box.dataset.sign !== sign || box.dataset.id !== id) { box.dataset.sign = sign; box.dataset.id = id; box.replaceChildren(...list.map(a => { const b = document.createElement('button'); b.textContent = a.label; b.className = a.main ? 'main' : 'back'; b.setAttribute('aria-label', `${a.label}, ${id}`); b.addEventListener('click', e => { e.stopPropagation(); this.press(id, a.label); }); return b; })); }
    // In relaxed mode a button that would break a rule waits, and the strip says why.
    list.forEach((_, i) => { (box.children[i] as HTMLButtonElement).disabled = !!why[i]; }); return why.filter(Boolean).at(-1) ?? '';
  }
  private press(id: string, label: string) { const f = this.tower?.find(id), a = f && this.options(this.tower!, f).list.find(a => a.label === label); if (!a) return; if (!a.say) { this.on.select(id); this.forget(); this.plan.on = true; } else if (this.on.tell(id, a.say)) this.forget(); }
  /** What a Ground strip says about its flight. */
  private groundNote(g: Ground, f: TowerFlight) {
    const wait = clock(Math.max(0, g.time - f.since)); if (f.told.has('hold')) return 'Holding'; if (f.stage === 'stand') return `Gate ${f.plan.gate} to ${f.plan.runway}, ${f.told.has('push') ? 'cleared' : `waiting ${wait}`}`;
    if (f.asks === 'taxi') return `${f.plan.arriving ? `Gate ${f.plan.gate}` : `To ${f.plan.runway}`}, waiting ${wait}`; if (f.stage === 'push') return `Pushing back, to ${f.point}`; if (f.stage === 'holding' && f.plan.arriving) return `At ${f.point}, Tower lets it cross`;
    return f.stage === 'final' ? `${f.plan.runway}, ${Math.max(0, g.out(f)).toFixed(1)} NM` : f.reached ? `${f.point}, ${STAGE[f.stage === 'holding' ? 'taxi out' : f.stage].replace('Taxiing to the runway', 'in line')}` : f.plan.arriving ? `To gate ${f.plan.gate}` : `To ${f.point}`;
  }
  /** Why a Ground flight is in trouble, or just standing. */
  private trouble(g: Ground, f: TowerFlight) {
    const id = f.a.callsign, m = g.meetings.filter(v => v.a === id || v.b === id).sort((a, b) => (a.level === 'red' ? -1 : 0) - (b.level === 'red' ? -1 : 0) || a.seconds - b.seconds)[0], other = m && (m.a === id ? m.b : m.a);
    if (m) return m.level === 'red' ? `■ Nose to nose with ${other} on ${m.place}: a tug comes in ${m.seconds} s` : `! Meets ${other} on ${m.place} in ${m.seconds} s`; const who = f.asks ? null : g.waitsFor(f); return who ? `Waits for ${who}` : '';
  }
  private lists(tower: Tower, selected: string | null) {
    const left = new Set(this.strips.keys());
    for (const f of tower.flights) {
      const id = f.a.callsign, bay = this.bays.find(b => b.has(f))!; left.delete(id); let el = this.strips.get(id);
      if (!el) { el = document.createElement('div'); el.className = 'strip'; const main = document.createElement('button'), acts = document.createElement('div'), why = document.createElement('p'); main.className = 'who'; main.append(...['b', 'span', 'span', 'span'].map(t => document.createElement(t))); main.children[2].className = 'by'; main.addEventListener('click', () => this.on.select(id)); acts.className = 'say'; why.className = 'why'; el.append(main, acts, why); this.strips.set(id, el); }
      if (el.parentElement !== bay.box) bay.box.append(el);
      const [main, acts, whyBox] = el.children as unknown as [HTMLElement, HTMLElement, HTMLElement], why = this.buttons(tower, f, acts), wait = Math.max(0, tower.time - f.since), late = tower.latePoints(f), wake = f.a.perf.wake === 'M' ? '' : ` ${f.a.perf.wake}`;
      text(main.children[0] as HTMLElement, id); text(main.children[1] as HTMLElement, f.a.perf.type + wake);
      text(main.children[2] as HTMLElement, late ? `−${late} pts` : f.paused ? 'paused' : Number.isFinite(f.due) ? `due ${clock(f.due)}` : ''); main.children[2].classList.toggle('late', late > 0);
      text(main.children[3] as HTMLElement, tower instanceof Ground ? this.groundNote(tower, f) : f.stage === 'final' ? `${this.bays[0].title.includes('and') ? `${f.plan.runway}, ` : ''}${Math.max(0, tower.out(f)).toFixed(1)} NM${f.told.has('land') ? ', cleared' : ''}` : f.stage === 'holding' ? `${f.point}, ${f.told.has('takeOff') ? 'cleared to go' : f.told.size ? 'cleared' : `waiting ${clock(wait)}`}` : f.stage === 'lined up' ? f.told.has('takeOff') ? 'Cleared to go' : `On ${f.plan.runway} ${clock(wait)}` : f.stage === 'lining up' ? `Lining up${f.told.has('takeOff') ? ', cleared to go' : ''}` : f.stage === 'taxi in' || f.stage === 'landing' ? `Gate ${f.plan.gate}` : f.stage === 'taxi out' ? `To ${f.point}` : STAGE[f.stage]);
      whyBox.classList.toggle('red', tower instanceof Ground && tower.meetings.some(v => v.level === 'red' && (v.a === id || v.b === id)));
      text(whyBox, tower instanceof Ground ? this.trouble(tower, f) || why : why); el.classList.toggle('waits', waits(tower, f)); main.setAttribute('aria-pressed', String(id === selected));
    }
    for (const id of left) { this.strips.get(id)!.remove(); this.strips.delete(id); this.known.delete(id); }
    for (const b of this.bays) b.box.parentElement!.classList.toggle('empty', !b.box.children.length);
  }
  /** The selected aircraft's clearances, next to it on the map. Once its route is complete they come up where the last taxiway was pressed, so the same finger can send it off. */
  private bubble(tower: Tower, selected: string | null) {
    const el = $('bubble'), f = tower.find(selected), at = f && this.field.where(f.a.callsign), spot = this.plan.route ? this.plan.last : null; if (!f || !at && !spot || !this.options(tower, f).list.length) { el.hidden = true; return; }
    el.hidden = false; this.buttons(tower, f, el); const box = el.parentElement!, w = el.offsetWidth; if (spot || !at) {
      const [px, py] = this.field.onScreen(spot!), main = el.firstElementChild as HTMLElement, left = clamp(px - main.offsetLeft - main.offsetWidth / 2, 6, box.clientWidth - w - 6), top = clamp(py - el.offsetHeight / 2, 50, box.clientHeight - el.offsetHeight - 60); el.style.transform = `translate(${Math.round(left)}px,${Math.round(top)}px)`; return;
    }
    const x = clamp(at[0] - w / 2, 6, box.clientWidth - w - 6), off = Math.max(24, this.field.reach(f) + 8), above = at[1] - off - 4 - el.offsetHeight, below = at[1] + off, y = above > 50 && (this.field.labelBelow(f.a.callsign) || below + el.offsetHeight > box.clientHeight - 60) ? above : below; el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
  /** One line for each runway: what is happening on it, and who is on final, out to 12 NM. */
  private board(tower: Tower, selected: string | null) {
    const { g, w, h } = fit($<HTMLCanvasElement>('finals')), c = this.colors.now; if (!w || !h) return; g.clearRect(0, 0, w, h); const L = 52, far = tower.rules.finalNm, X = (nm: number) => L + clamp(nm, 0, far) / far * (w - L - 34);
    tower.runways.forEach((r, i) => {
      const y = i * BOARD_ROW + 28, s = tower.board(r), lands = tower.data.arrivals.some(a => a.runway === r); g.textAlign = 'left'; g.font = `700 15px ${FONT}`; g.fillStyle = c.ink; g.fillText(r, 10, y + (lands ? 5 : -2)); if (i) { g.strokeStyle = c.line; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y - 27.5); g.lineTo(w, y - 27.5); g.stroke(); }
      g.font = `${s.state === 'open' ? '' : '700 '}13px ${FONT}`; g.fillStyle = s.state === 'closed' ? c.amber : c.ink; g.fillText(`${s.state === 'closed' ? '! ' : s.state === 'busy' ? '■ ' : ''}${s.text}`, L, lands ? y - 11 : y - 2, w - L - 8); if (!lands) return;
      g.strokeStyle = alpha(c.ink, 0.3); g.lineWidth = 1; g.beginPath(); g.moveTo(X(0), y); g.lineTo(X(far), y); for (let d = 0; d <= far; d++) { const k = d % 5 ? 2 : 4; g.moveTo(X(d), y - k); g.lineTo(X(d), y + k); } g.stroke(); g.fillStyle = c.runway; g.fillRect(X(0) - 5, y - 6, 4, 12);
      const { linked } = tower.airport.arrivals!.departures, outs = tower.data.departures.map(s => s.runway), beside = outs.find(o => linked[o]?.runway === r), stop = outs.includes(r) || !beside ? tower.rules.takeOffNm : tower.needNm(beside, r);
      g.strokeStyle = c.amber; g.lineWidth = 2; g.beginPath(); g.moveTo(X(stop), y - 7); g.lineTo(X(stop), y + 7); g.stroke(); // a landing inside this line stops take-offs
      for (const f of tower.final(r)) { const x = X(tower.out(f)), mine = f.a.callsign === selected, ok = f.told.has('land'); g.beginPath(); g.moveTo(x - 6, y); g.lineTo(x + 6, y - 6); g.lineTo(x + 6, y + 6); g.closePath(); g.fillStyle = ok ? mine ? c.mag : c.ink : c.paper; g.fill(); g.strokeStyle = mine ? c.mag : c.ink; g.lineWidth = 1.6; g.stroke(); g.font = `${ok ? '' : '700 '}11px ${FONT}`; g.textAlign = x < L + 30 ? 'left' : 'center'; g.fillStyle = mine ? c.mag : c.ink; g.fillText(f.a.callsign, x < L + 30 ? x - 4 : x, y + 16); }
    });
  }
}
const blank = () => ({ ways: [] as number[], before: [] as { ways: number[]; last: Point | null }[], on: false, key: '', state: '', next: [] as Turning[], labels: [] as string[], route: null as Route | null, line: [] as Point[], /** Where the last button was pressed, on the ground. */ last: null as Point | null });
const text = (e: HTMLElement, v: string) => { if (e.textContent !== v) e.textContent = v; };
