// The Tower and Ground positions on screen: runway board, flight strips with their clearances, and the airport map.
import { clamp, Ground, type Airport, type FieldInstruction, type GroundNet, type Point, type Tower, type TowerFlight, type Via } from '../../sim/src';
import { alpha, fit, FONT, type Colors } from './colors';
import { Field } from './field';

export const BOARD_ROW = 50;
interface Action { label: string; /** Null when it only changes the plan on screen. */ say: FieldInstruction | null; /** The usual next step, as opposed to taking something back. */ main: boolean }
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const STAGE: Record<string, string> = { final: 'On final', landing: 'Landed', 'taxi in': 'Taxiing to the gate', crossing: 'Crossing', around: 'Going around', 'taxi out': 'Taxiing to the runway', holding: 'Waiting for you', stand: 'At the gate', push: 'Pushing back', 'lining up': 'Lining up', 'lined up': 'On the runway', rolling: 'Taking off', airborne: 'In the air' };

/** What the player can say to a flight now, the usual one first. `via` is the route Ground has planned for it. */
function actions(tower: Tower, f: TowerFlight, via: Via[]): Action[] {
  const out: Action[] = [], add = (label: string, say: FieldInstruction, main = true) => { if (!tower.cannot(f, say)) out.push({ label, say, main }); };
  if (tower.ground) {
    if (f.stage === 'stand') add('Push back', { push: via }); else if (f.asks === 'taxi') add('Taxi', { taxi: via }); else if (via.length) add('New route', { taxi: via });
    if (f.told.has('hold')) add('Continue', { go: true }); else if (!f.asks) add('Hold', { hold: true }, false); if (via.length) out.push({ label: 'Reset route', say: null, main: false }); return out;
  }
  add('Clear to land', { land: true }); add(`Cross ${tower.ahead(f)?.runway ?? ''}`, { cross: true }); add('Line up', { lineUp: true }); add('Take off', { takeOff: true }); add('Hold', { holdPosition: true }, false); add('Go around', { goAround: true }, false); return out;
}
/** Is this flight waiting for a clearance? Landings count from 5 NM. */
const waits = (tower: Tower, f: TowerFlight) => tower.ground ? !!f.asks : f.stage === 'holding' && !f.told.size || f.stage === 'lined up' && !f.told.has('takeOff') || f.stage === 'final' && !f.told.has('land') && tower.out(f) < 5;

export class Desk {
  readonly field: Field; private strips = new Map<string, HTMLElement>(); private bays: { key: string; title: string; box: HTMLElement; head: HTMLElement; has: (f: TowerFlight) => boolean }[] = [];
  private tower: Tower | null = null; private selected: string | null = null; private known = new Map<string, { key: string; list: Action[]; why: string[] }>();
  /** The route being planned for the selected aircraft: the taxiways it has been pulled through, and the one under the pointer. */
  private plan: { via: Via[]; through: Point[]; pull: { via: Via[]; through: Point[] } | null; key: string; way: ReturnType<Ground['route']> } = { via: [], through: [], pull: null, key: '', way: null };
  constructor(airport: Airport, private net: GroundNet, private colors: { now: Colors }, private on: { select(id: string): void; tell(id: string, say: FieldInstruction): boolean; moved(): void }) { this.field = new Field($<HTMLCanvasElement>('field'), airport, net.data, colors, { ...on, route: (p, done) => this.pull(p, done) }); }
  start(tower: Tower) {
    this.tower = tower; this.field.reset(tower.runways); this.strips.clear(); this.known.clear(); this.forget(); const lands = [...new Set(tower.data.arrivals.map(s => s.runway))], leaves = [...new Set(tower.data.departures.map(s => s.runway))];
    const crosses = lands.filter(r => tower.rules.crossings[r]).length > 0, over = leaves.find(r => r === '25R') ?? '';
    this.bays = (tower.ground ? [
      { key: 'push', title: 'Asking for pushback', has: (f: TowerFlight) => f.stage === 'stand' },
      { key: 'ask', title: 'Asking for a route', has: (f: TowerFlight) => f.asks === 'taxi' },
      { key: 'move', title: 'Under way', has: (f: TowerFlight) => !f.reached && ['push', 'taxi out', 'taxi in', 'holding', 'crossing'].includes(f.stage) || f.stage === 'landing' && f.told.has('taxi') },
      { key: 'taxi', title: 'With Tower', has: () => true },
    ] : [
      { key: 'final', title: `Landing on ${lands.join(' and ')}`, has: (f: TowerFlight) => f.stage === 'final' || f.stage === 'around' },
      ...(crosses ? [{ key: 'cross', title: `Waiting to cross ${over}`, has: (f: TowerFlight) => f.plan.arriving && f.stage === 'holding' }] : []),
      { key: 'off', title: `Take-off from ${leaves.join(' and ')}`, has: (f: TowerFlight) => !f.plan.arriving && ['holding', 'lining up', 'lined up', 'rolling', 'airborne'].includes(f.stage) },
      { key: 'taxi', title: 'Taxiing by themselves', has: () => true },
    ]).map(b => { const s = document.createElement('section'), head = document.createElement('h3'), box = document.createElement('div'); s.className = b.key; head.textContent = b.title; s.append(head, box); return { ...b, box, head }; });
    $('bays').replaceChildren(...this.bays.map(b => b.box.parentElement!));
  }
  /** The first thing the player would normally say to this flight, for the Enter key. */
  usual(tower: Tower, id: string | null) { const f = tower.find(id); if (!f) return null; const { list, why } = this.options(tower, f); return list.find((a, i) => a.main && a.say && !why[i])?.say ?? null; }
  /** Forgets the planned route. Returns whether there was one. */
  forget() { const had = this.plan.via.length > 0; this.plan = { via: [], through: [], pull: null, key: '', way: null }; return had; }

  /** Pulls the selected aircraft's route through the taxiway nearest to this point. */
  private pull(p: Point, done: boolean) {
    const t = this.tower, f = t?.find(this.selected ?? null); if (!(t instanceof Ground) || !f || f.want || t.cannot(f, f.stage === 'stand' ? { push: [] } : { taxi: [] }) && !f.told.has('push')) return;
    const edge = this.net.nearest(p, 130); if (edge === null || this.plan.via.includes(edge)) { if (done) this.plan.pull = null; return; }
    // It may belong before or after the taxiways already chosen: take the order that makes the shortest way.
    if (this.plan.pull?.via.includes(edge) !== true) { let best: { via: Via[]; through: Point[] } | null = null, least = Infinity; for (let k = 0; k <= this.plan.via.length; k++) { const via = [...this.plan.via.slice(0, k), edge, ...this.plan.via.slice(k)], way = t.route(f, via), time = way ? way.path.t[way.path.t.length - 1] : Infinity; if (time < least) { least = time; best = { via, through: [...this.plan.through.slice(0, k), p, ...this.plan.through.slice(k)] }; } } this.plan.pull = best; }
    if (done && this.plan.pull) { this.plan.via = this.plan.pull.via; this.plan.through = this.plan.pull.through; this.plan.pull = null; }
  }
  /** The planned route from where the aircraft is now. Taxiways it has passed, or can no longer reach, drop out. */
  private planned(tower: Tower) {
    const f = tower.find(this.selected); if (!(tower instanceof Ground) || !f) return null; const p = this.plan, now = p.pull ?? p, key = `${tower.ticks >> 2} ${f.stage} ${f.asks} ${now.via}`;
    if (key !== p.key) { p.key = key; p.way = now.via.length || f.stage === 'stand' && !f.told.has('push') ? tower.route(f, now.via) : null; if (!p.way && p.via.length && !p.pull) { p.via = []; p.through = []; } } return p.way && { ...p.way, through: now.through };
  }

  draw(tower: Tower, selected: string | null, dt: number) {
    if (selected !== this.selected) { this.selected = selected; this.forget(); } const way = this.planned(tower), g = tower instanceof Ground ? tower : null;
    this.field.draw(tower, selected, f => waits(tower, f), dt, g && { routes: true, plan: way, meetings: g.meetings }); this.board(tower, selected); this.lists(tower, selected); this.bubble(tower, selected);
    const f = tower.find(selected), path = way?.path ?? f?.mover?.path, road = g && f && path && !f.reached ? g.names(path, way ? Math.max(way.s, path.cusp ?? 0) : f.mover!.s) : []; text($('callsign'), f ? `${f.a.callsign}, ${f.a.perf.type}` : 'No aircraft selected');
    text($('status'), f ? `${g ? f.plan.arriving ? `Gate ${f.plan.gate}` : `Runway ${f.plan.runway}` : `${f.stage === 'holding' && f.told.size ? 'Cleared' : STAGE[f.stage]}, ${f.plan.arriving ? `gate ${f.plan.gate}` : `runway ${f.plan.runway}`}`}${road.length ? ` via ${road.join(', ')}` : ''}` : 'Tap one on the map or a strip');
  }
  /** What can be said to a flight, and why not yet. Worked out once a second, since finding routes takes time. */
  private options(tower: Tower, f: TowerFlight) {
    const id = f.a.callsign, via = id === this.selected ? this.plan.via : [], key = tower.ground ? `${tower.ticks >> 2} ${f.stage} ${f.asks} ${[...f.told]} ${!!f.want} ${via}` : '', old = this.known.get(id); if (old && key && old.key === key) return old;
    const list = actions(tower, f, via), fresh = { key, list, why: list.map(a => a.say && !tower.realistic && tower.rule(f, a.say) || '') }; this.known.set(id, fresh); return fresh;
  }
  private buttons(tower: Tower, f: TowerFlight, box: HTMLElement) {
    const { list, why } = this.options(tower, f), sign = list.map(a => a.label).join('|'), id = f.a.callsign;
    if (box.dataset.sign !== sign || box.dataset.id !== id) { box.dataset.sign = sign; box.dataset.id = id; box.replaceChildren(...list.map(a => { const b = document.createElement('button'); b.textContent = a.label; b.className = a.main ? 'main' : 'back'; b.setAttribute('aria-label', `${a.label}, ${id}`); b.addEventListener('click', e => { e.stopPropagation(); this.press(id, a.label); }); return b; })); }
    // In relaxed mode a button that would break a rule waits, and the strip says why.
    list.forEach((_, i) => { (box.children[i] as HTMLButtonElement).disabled = !!why[i]; }); return why.filter(Boolean).at(-1) ?? '';
  }
  private press(id: string, label: string) { const f = this.tower?.find(id), a = f && this.options(this.tower!, f).list.find(a => a.label === label); if (!a) return; if (!a.say) this.forget(); else if (this.on.tell(id, a.say)) this.forget(); }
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
      text(main.children[2] as HTMLElement, late ? `−${late} pts` : Number.isFinite(f.due) ? `due ${clock(f.due)}` : ''); main.children[2].classList.toggle('late', late > 0);
      text(main.children[3] as HTMLElement, tower instanceof Ground ? this.groundNote(tower, f) : f.stage === 'final' ? `${this.bays[0].title.includes('and') ? `${f.plan.runway}, ` : ''}${Math.max(0, tower.out(f)).toFixed(1)} NM${f.told.has('land') ? ', cleared' : ''}` : f.stage === 'holding' ? `${f.point}, ${f.told.has('takeOff') ? 'cleared to go' : f.told.size ? 'cleared' : `waiting ${clock(wait)}`}` : f.stage === 'lined up' ? f.told.has('takeOff') ? 'Cleared to go' : `On ${f.plan.runway} ${clock(wait)}` : f.stage === 'lining up' ? `Lining up${f.told.has('takeOff') ? ', cleared to go' : ''}` : f.stage === 'taxi in' || f.stage === 'landing' ? `Gate ${f.plan.gate}` : f.stage === 'taxi out' ? `To ${f.point}` : STAGE[f.stage]);
      whyBox.classList.toggle('red', tower instanceof Ground && tower.meetings.some(v => v.level === 'red' && (v.a === id || v.b === id)));
      text(whyBox, tower instanceof Ground ? this.trouble(tower, f) || why : why); el.classList.toggle('waits', waits(tower, f)); main.setAttribute('aria-pressed', String(id === selected));
    }
    for (const id of left) { this.strips.get(id)!.remove(); this.strips.delete(id); this.known.delete(id); }
    for (const b of this.bays) b.box.parentElement!.classList.toggle('empty', !b.box.children.length);
  }
  /** The selected aircraft's clearances, next to it on the map. */
  private bubble(tower: Tower, selected: string | null) {
    const el = $('bubble'), f = tower.find(selected), at = f && this.field.where(f.a.callsign); if (!f || !at || !this.options(tower, f).list.length) { el.hidden = true; return; }
    el.hidden = false; this.buttons(tower, f, el); const box = el.parentElement!, w = el.offsetWidth, x = clamp(at[0] - w / 2, 6, box.clientWidth - w - 6), above = at[1] - 28 - el.offsetHeight, below = at[1] + 24, y = above > 50 && (this.field.labelBelow(f.a.callsign) || below + el.offsetHeight > box.clientHeight - 60) ? above : below; el.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
  /** One line for each runway: what is happening on it, and who is on final, out to 12 NM. */
  private board(tower: Tower, selected: string | null) {
    const { g, w, h } = fit($<HTMLCanvasElement>('finals')), c = this.colors.now; if (!w || !h) return; g.clearRect(0, 0, w, h); const L = 52, far = tower.rules.finalNm, X = (nm: number) => L + clamp(nm, 0, far) / far * (w - L - 34);
    tower.runways.forEach((r, i) => {
      const y = i * BOARD_ROW + 28, s = tower.board(r), lands = tower.data.arrivals.some(a => a.runway === r); g.textAlign = 'left'; g.font = `700 15px ${FONT}`; g.fillStyle = c.ink; g.fillText(r, 10, y + (lands ? 5 : -2)); if (i) { g.strokeStyle = c.line; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y - 27.5); g.lineTo(w, y - 27.5); g.stroke(); }
      g.font = `${s.state === 'open' ? '' : '700 '}13px ${FONT}`; g.fillStyle = s.state === 'closed' ? c.amber : c.ink; g.fillText(`${s.state === 'closed' ? '! ' : s.state === 'busy' ? '■ ' : ''}${s.text}`, L, lands ? y - 11 : y - 2, w - L - 8); if (!lands) return;
      g.strokeStyle = alpha(c.ink, 0.3); g.lineWidth = 1; g.beginPath(); g.moveTo(X(0), y); g.lineTo(X(far), y); for (let d = 0; d <= far; d++) { const k = d % 5 ? 2 : 4; g.moveTo(X(d), y - k); g.lineTo(X(d), y + k); } g.stroke(); g.fillStyle = c.runway; g.fillRect(X(0) - 5, y - 6, 4, 12);
      g.strokeStyle = c.amber; g.lineWidth = 2; g.beginPath(); g.moveTo(X(tower.rules.takeOffNm), y - 7); g.lineTo(X(tower.rules.takeOffNm), y + 7); g.stroke(); // a landing inside this line stops take-offs
      for (const f of tower.final(r)) { const x = X(tower.out(f)), mine = f.a.callsign === selected, ok = f.told.has('land'); g.beginPath(); g.moveTo(x - 6, y); g.lineTo(x + 6, y - 6); g.lineTo(x + 6, y + 6); g.closePath(); g.fillStyle = ok ? mine ? c.mag : c.ink : c.paper; g.fill(); g.strokeStyle = mine ? c.mag : c.ink; g.lineWidth = 1.6; g.stroke(); g.font = `${ok ? '' : '700 '}11px ${FONT}`; g.textAlign = x < L + 30 ? 'left' : 'center'; g.fillStyle = mine ? c.mag : c.ink; g.fillText(f.a.callsign, x < L + 30 ? x - 4 : x, y + 16); }
    });
  }
}
const text = (e: HTMLElement, v: string) => { if (e.textContent !== v) e.textContent = v; };
