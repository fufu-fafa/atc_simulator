// Builds data/airports/wiii/ground.json: taxiways, stands, aprons and terminals, from OpenStreetMap (ODbL, credit required).
// usage: node tools/build-ground.mjs <overpass result.json>, made by sending this query to https://overpass-api.de/api/interpreter
//   [out:json];(way["aeroway"~"^(runway|taxiway|taxilane|apron|terminal|parking_position)$"](-6.150,106.630,-6.095,106.685);
//   node["aeroway"~"^(gate|holding_position)$"](-6.150,106.630,-6.095,106.685););out body geom qt;
import { readFileSync, writeFileSync } from 'node:fs';
import { projection, NM_M } from '../packages/sim/src/geo.ts';
const airport = JSON.parse(readFileSync('data/airports/wiii/airport.json')), proj = projection(...airport.reference);
const els = JSON.parse(readFileSync(process.argv[2])).elements, kind = e => e.tags.aeroway;
const xy = p => { const q = proj.toXY(p.lat, p.lon); return [q.x * NM_M, q.y * NM_M]; }, r1 = v => Math.round(v * 10) / 10, gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Drops points that lie within this many metres of the line through their neighbours. */
function thin(q, tol) {
  if (q.length < 3) return q; const [a, b] = [q[0], q[q.length - 1]], L = gap(a, b); let far = 0, k = 0;
  q.forEach((p, i) => { const d = L < 0.01 ? gap(p, a) : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L; if (d > far) { far = d; k = i; } });
  return far <= tol ? [a, b] : [...thin(q.slice(0, k + 1), tol).slice(0, -1), ...thin(q.slice(k), tol)];
}
const ways = els.filter(e => e.type === 'way'), lines = ways.filter(w => ['taxiway', 'taxilane', 'runway'].includes(kind(w))), parking = ways.filter(w => kind(w) === 'parking_position');
// Stands: one for each gate, from the painted line whose end is nearest. Only its straight last part is kept, run back until it meets a taxilane.
const ends = parking.flatMap(w => { const q = w.geometry.map(xy), join = w.nodes.map((n, i) => lines.some(l => l.nodes.includes(n)) ? i : -1).filter(i => i >= 0); return !join.length ? [] : [join.includes(0) ? q : q.reverse()]; }).map(q => ({ q, end: q[q.length - 1] }));
const gates = els.filter(e => e.type === 'node' && kind(e) === 'gate' && e.tags.ref).map(e => ({ ref: e.tags.ref, at: xy(e) })), cuts = new Map(), stands = [], taken = new Set();
const cross = (p, u, a, b) => { const v = [b[0] - a[0], b[1] - a[1]], k = u[0] * v[1] - u[1] * v[0]; if (Math.abs(k) < 0.3 * Math.hypot(...v)) return null; const w = [a[0] - p[0], a[1] - p[1]], t = (w[0] * v[1] - w[1] * v[0]) / k, s = (w[0] * u[1] - w[1] * u[0]) / k; return t > 0 && s >= 0 && s < 1 ? { t, s } : null; };
for (const g of gates.sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true }))) {
  const near = ends.filter(e => !taken.has(e)).sort((a, b) => gap(a.end, g.at) - gap(b.end, g.at))[0]; if (gap(near.end, g.at) > 60) { console.log(`gate ${g.ref}: no stand within 60 m`); continue; }
  const q = near.q, e = near.end; let i = q.length - 2; while (i > 0 && gap(q[i], e) < 15) i--; const L = gap(q[i], e), u = [(q[i][0] - e[0]) / L, (q[i][1] - e[1]) / L];
  let best = null; for (const w of lines) { const p = w.geometry.map(xy); for (let k = 1; k < p.length; k++) { const c = cross(e, u, p[k - 1], p[k]); if (c && c.t > 40 && (!best || c.t < best.t)) best = { ...c, w, k }; } }
  if (!best || best.t > 170) { console.log(`gate ${g.ref}: no taxilane behind it`); continue; }
  taken.add(near); const at = [e[0] + u[0] * best.t, e[1] + u[1] * best.t], id = `gate ${g.ref}`, list = cuts.get(best.w) ?? cuts.set(best.w, []).get(best.w); list.push({ k: best.k, s: best.s, at, id });
  stands.push({ id: g.ref, terminal: /^[ABC]/.test(g.ref) ? 'T1' : /^[DEF]/.test(g.ref) ? 'T2' : 'T3', join: id, end: e, length: best.t });
}
// Nodes are numbered as they are first used. A way is cut wherever another one, or a stand, joins it.
const uses = new Map(); for (const w of lines) { w.pts = w.geometry.map(xy); w.ids = [...w.nodes]; for (const c of (cuts.get(w) ?? []).sort((a, b) => b.k - a.k || b.s - a.s)) { w.pts.splice(c.k, 0, c.at); w.ids.splice(c.k, 0, c.id); } w.ids.forEach((n, i) => uses.set(n, (uses.get(n) ?? 0) + (typeof n === 'string' || !i || i === w.ids.length - 1 ? 2 : 1))); }
const ids = new Map(), nodes = [], node = (n, p) => { if (!ids.has(n)) { ids.set(n, nodes.length); nodes.push(p.map(r1)); } return ids.get(n); }, edges = [];
for (const w of lines) { let from = 0; for (let i = 1; i < w.ids.length; i++) if (uses.get(w.ids[i]) > 1) {
  const pts = thin(w.pts.slice(from, i + 1), 0.12).map(p => p.map(r1)); edges.push({ a: node(w.ids[from], w.pts[from]), b: node(w.ids[i], w.pts[i]), name: w.tags.ref ?? '', ...(kind(w) === 'runway' ? { runway: true } : {}), pts: pts.slice(1, -1).flat() }); from = i; } }
const out = { credit: '© OpenStreetMap contributors, Open Database Licence', note: 'Metres east and north of the airport reference point. Numbers in pts alternate east, north.',
  nodes, edges, stands: stands.map(s => ({ id: s.id, terminal: s.terminal, node: ids.get(s.join), end: s.end.map(r1) })),
  aprons: ways.filter(w => kind(w) === 'apron').map(w => thin(w.geometry.map(xy), 1.5).flat().map(Math.round)), terminals: ways.filter(w => kind(w) === 'terminal').map(w => thin(w.geometry.map(xy), 1.5).flat().map(Math.round)),
  holds: els.filter(e => e.type === 'node' && kind(e) === 'holding_position').map(e => xy(e).map(r1)) };
const list = (k, v) => ` "${k}": [\n${v.map(x => `  ${JSON.stringify(x)}`).join(',\n')}\n ]`;
writeFileSync('data/airports/wiii/ground.json', `{\n "credit": ${JSON.stringify(out.credit)},\n "note": ${JSON.stringify(out.note)},\n "nodes": ${JSON.stringify(nodes)},\n${['edges', 'stands', 'aprons', 'terminals', 'holds'].map(k => list(k, out[k])).join(',\n')}\n}\n`);
console.log(`${nodes.length} nodes, ${edges.length} edges, ${stands.length} of ${gates.length} gates; stand lines ${Math.round(Math.min(...stands.map(s => s.length)))} to ${Math.round(Math.max(...stands.map(s => s.length)))} m long`);
