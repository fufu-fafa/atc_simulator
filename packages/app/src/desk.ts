// The Tower position on screen: runway board, flight strips with their clearances, and the airport map.
import { clamp, type Airport, type GroundNet, type Tower, type TowerFlight, type TowerInstruction } from '../../sim/src';
import { alpha, fit, FONT, type Colors } from './colors';
import { Field } from './field';

export const BOARD_ROW = 50;
interface Action { label: string; say: TowerInstruction; /** The usual next step, as opposed to taking something back. */ main: boolean }
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const STAGE: Record<string, string> = { final: 'On final', landing: 'Landed', 'taxi in': 'Taxiing to the gate', crossing: 'Crossing', around: 'Going around', 'taxi out': 'Taxiing to the runway', holding: 'Waiting for you', 'lining up': 'Lining up', 'lined up': 'On the runway', rolling: 'Taking off', airborne: 'In the air' };

/** What the player can say to a flight now, the usual one first. */
export function actions(tower: Tower, f: TowerFlight): Action[] {
  const out: Action[] = [], add = (label: string, say: TowerInstruction, main = true) => { if (!tower.cannot(f, say)) out.push({ label, say, main }); };
  add('Clear to land', { land: true }); add(`Cross ${tower.ahead(f)?.runway ?? ''}`, { cross: true }); add('Line up', { lineUp: true }); add('Take off', { takeOff: true }); add('Hold', { holdPosition: true }, false); add('Go around', { goAround: true }, false); return out;
}
/** Is this flight waiting for a clearance? Landings count from 5 NM. */
const waits = (tower: Tower, f: TowerFlight) => f.stage === 'holding' && !f.told.size || f.stage === 'lined up' && !f.told.has('takeOff') || f.stage === 'final' && !f.told.has('land') && tower.out(f) < 5;

export class Desk {
  readonly field: Field; private strips = new Map<string, HTMLElement>(); private bays: { key: string; title: string; box: HTMLElement; head: HTMLElement; has: (f: TowerFlight) => boolean }[] = [];
  constructor(airport: Airport, net: GroundNet, private colors: { now: Colors }, private on: { select(id: string): void; tell(id: string, say: TowerInstruction): void; moved(): void }) { this.field = new Field($<HTMLCanvasElement>('field'), airport, net.data, colors, on); }
  start(tower: Tower) {
    this.field.reset(tower.runways); this.strips.clear(); const lands = [...new Set(tower.data.arrivals.map(s => s.runway))], leaves = [...new Set(tower.data.departures.map(s => s.runway))];
    const crosses = lands.filter(r => tower.rules.crossings[r]).length > 0, over = leaves.find(r => r === '25R') ?? '';
    this.bays = [
      { key: 'final', title: `Landing on ${lands.join(' and ')}`, has: (f: TowerFlight) => f.stage === 'final' || f.stage === 'around' },
      ...(crosses ? [{ key: 'cross', title: `Waiting to cross ${over}`, has: (f: TowerFlight) => f.plan.arriving && f.stage === 'holding' }] : []),
      { key: 'off', title: `Take-off from ${leaves.join(' and ')}`, has: (f: TowerFlight) => !f.plan.arriving && ['holding', 'lining up', 'lined up', 'rolling', 'airborne'].includes(f.stage) },
      { key: 'taxi', title: 'Taxiing by themselves', has: () => true },
    ].map(b => { const s = document.createElement('section'), head = document.createElement('h3'), box = document.createElement('div'); s.className = b.key; head.textContent = b.title; s.append(head, box); return { ...b, box, head }; });
    $('bays').replaceChildren(...this.bays.map(b => b.box.parentElement!));
  }
  /** The first thing the player would normally say to this flight, for the Enter key. */
  usual(tower: Tower, id: string | null) { const f = tower.find(id); return f ? actions(tower, f).find(a => a.main && (tower.realistic || !tower.rule(f, a.say))) ?? null : null; }

  draw(tower: Tower, selected: string | null, dt: number) {
    this.field.draw(tower, selected, f => waits(tower, f), dt); this.board(tower, selected); this.lists(tower, selected); this.bubble(tower, selected);
    const f = tower.find(selected); text($('callsign'), f ? `${f.a.callsign}, ${f.a.perf.type}` : 'No aircraft selected'); text($('status'), f ? `${f.stage === 'holding' && f.told.size ? 'Cleared' : STAGE[f.stage]}, ${f.plan.arriving ? `gate ${f.plan.gate}` : `runway ${f.plan.runway}`}` : 'Tap one on the map or a strip');
  }
  private buttons(tower: Tower, f: TowerFlight, box: HTMLElement) {
    const list = actions(tower, f), sign = list.map(a => a.label).join('|'); let why = '';
    if (box.dataset.sign !== sign) { box.dataset.sign = sign; box.replaceChildren(...list.map(a => { const b = document.createElement('button'); b.textContent = a.label; b.className = a.main ? 'main' : 'back'; b.setAttribute('aria-label', `${a.label}, ${f.a.callsign}`); b.addEventListener('click', e => { e.stopPropagation(); this.on.tell(f.a.callsign, a.say); }); return b; })); }
    // In relaxed mode a button that would break a runway rule waits, and the strip says why.
    list.forEach((a, i) => { const no = tower.realistic ? null : tower.rule(f, a.say), b = box.children[i] as HTMLButtonElement; b.disabled = !!no; if (no) why = no; }); return why;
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
      text(main.children[3] as HTMLElement, f.stage === 'final' ? `${this.bays[0].title.includes('and') ? `${f.plan.runway}, ` : ''}${Math.max(0, tower.out(f)).toFixed(1)} NM${f.told.has('land') ? ', cleared' : ''}` : f.stage === 'holding' ? `${f.point}, ${f.told.has('takeOff') ? 'cleared to go' : f.told.size ? 'cleared' : `waiting ${clock(wait)}`}` : f.stage === 'lined up' ? f.told.has('takeOff') ? 'Cleared to go' : `On ${f.plan.runway} ${clock(wait)}` : f.stage === 'lining up' ? `Lining up${f.told.has('takeOff') ? ', cleared to go' : ''}` : f.stage === 'taxi in' || f.stage === 'landing' ? `Gate ${f.plan.gate}` : f.stage === 'taxi out' ? `To ${f.point}` : STAGE[f.stage]);
      text(whyBox, why); el.classList.toggle('waits', waits(tower, f)); main.setAttribute('aria-pressed', String(id === selected));
    }
    for (const id of left) { this.strips.get(id)!.remove(); this.strips.delete(id); }
    for (const b of this.bays) b.box.parentElement!.classList.toggle('empty', !b.box.children.length);
  }
  /** The selected aircraft's clearances, next to it on the map. */
  private bubble(tower: Tower, selected: string | null) {
    const el = $('bubble'), f = tower.find(selected), at = f && this.field.where(f.a.callsign); if (!f || !at || !actions(tower, f).length) { el.hidden = true; return; }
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
