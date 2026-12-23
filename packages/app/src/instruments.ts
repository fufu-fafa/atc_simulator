import { clamp, norm360, RAD } from '../../sim/src';
import { drawingOf } from './planes';

/** A cockpit-style gauge: white shows the aircraft now, pink shows the instruction. Press or drag it to choose a value. */
export interface Gauge { svg: string; at(svg: SVGSVGElement, e: PointerEvent): number | null; draw(svg: SVGSVGElement, now: number, set: number | null, fresh: boolean): void; /** Shows this type of aircraft. */ craft?(svg: SVGSVGElement, type: string): void }
const q = (svg: SVGSVGElement, c: string) => svg.querySelector<SVGElement>(`.${c}`)!;
const bug = (svg: SVGSVGElement, set: number | null, fresh: boolean, place: (v: number) => string) => {
  const b = q(svg, 'bug'); b.style.display = set === null ? 'none' : ''; b.classList.toggle('new', fresh); if (set !== null) b.setAttribute('transform', place(set));
};

/** North stays at the top, like the map, and the aircraft turns to point at the heading being flown. */
export function headingDial(): Gauge {
  let card = '';
  for (let d = 0; d < 360; d += 5) card += `<path class="tick" d="M0-79V${d % 10 ? -74 : -69}" transform="rotate(${d})"/>`;
  for (let d = 0; d < 360; d += 30) card += `<text y="-54" transform="rotate(${d})">${d / 10}</text>`;
  return {
    svg: `<svg viewBox="-90 -90 180 180"><circle class="rim" r="88"/><circle class="face" r="82"/>${card}<path class="bug" d="M-8-87H8V-80L0-70L-8-80Z"/>
      <g class="craft"><g class="plane" transform="scale(76)"><path class="body"/><path class="seams"/><path class="light"/></g><path class="index" d="M0-88V-66"/></g></svg>`,
    at(svg, e) {
      const r = svg.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
      return Math.hypot(x, y) < r.width * 0.1 ? null : norm360(Math.atan2(x, -y) / RAD); // too close to the middle to mean a direction
    },
    draw(svg, now, set, fresh) { q(svg, 'craft').setAttribute('transform', `rotate(${now})`); bug(svg, set, fresh, v => `rotate(${v})`); },
    craft(svg, type) { const plane = q(svg, 'plane'); if (plane.dataset.type === type) return; plane.dataset.type = type; const d = drawingOf(type); for (const k of ['body', 'seams', 'light'] as const) q(svg, k).setAttribute('d', d[k]); },
  };
}

/** A fixed vertical scale with one pointer on each side. */
export function tape(lo: number, hi: number, minor: number, major: number, first: number, unit: string, label: (v: number) => string): Gauge {
  const H = 172, top = 12, bottom = 148, y = (v: number) => bottom - (clamp(v, lo, hi) - lo) / (hi - lo) * (bottom - top); let scale = '';
  for (let v = lo; v <= hi; v += minor) { const big = (v - first) % major === 0, n = big ? 9 : 5; scale += `<path class="tick" d="M16 ${y(v)}h${n}M54 ${y(v)}h${-n}"/>`; if (big) scale += `<text x="35" y="${y(v)}">${label(v)}</text>`; }
  return {
    svg: `<svg viewBox="0 0 70 ${H}"><rect class="rim" width="70" height="${H}" rx="6"/><rect class="face" x="3" y="3" width="64" height="${H - 6}" rx="4"/>${scale}<text class="unit" x="35" y="162">${unit}</text><path class="now" d="M15 0L5-5V5Z"/><path class="bug" d="M55 0L65-5V5Z"/></svg>`,
    at(svg, e) { const r = svg.getBoundingClientRect(); return lo + (bottom - clamp((e.clientY - r.top) / r.height * H, top, bottom)) / (bottom - top) * (hi - lo); },
    draw(svg, now, set, fresh) { q(svg, 'now').setAttribute('transform', `translate(0 ${y(now)})`); bug(svg, set, fresh, v => `translate(0 ${y(v)})`); },
  };
}
