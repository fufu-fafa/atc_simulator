// Canvas needs resolved colours, so read the page's colour variables through a hidden element.
const names = ['sea', 'land', 'coast', 'ink', 'soft', 'mag', 'paper', 'line', 'runway', 'mark', 'amber', 'red', 'storm'] as const;
export type Colors = Record<typeof names[number], string>;
export function watchColors(): { now: Colors } {
  const probe = document.createElement('i'); probe.hidden = true; document.body.append(probe);
  const read = () => Object.fromEntries(names.map(n => { probe.style.color = `var(--${n})`; return [n, getComputedStyle(probe).color]; })) as Colors;
  const box = { now: read() }, update = () => { box.now = read(); };
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', update);
  new MutationObserver(update).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return box;
}
export const alpha = (rgb: string, a: number) => rgb.replace(/rgba?\(([^)]+)\)/, (_, v: string) => `rgba(${v.split(/[ ,/]+/).slice(0, 3).join(',')},${a})`);
export function fit(canvas: HTMLCanvasElement) {
  const r = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); }
  const g = canvas.getContext('2d')!; g.setTransform(r, 0, 0, r, 0, 0); return { g, w, h };
}
export const FONT = 'B612,Verdana,sans-serif';
