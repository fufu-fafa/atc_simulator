// Builds data/airports/<wiii or omdb>/ground.json: taxiways, stands, aprons and terminals, from OpenStreetMap (ODbL, credit required).
// usage: node tools/build-ground.mjs <overpass result.json> [wiii | omdb], made by sending the airport's query to https://overpass-api.de/api/interpreter
//   wiii: [out:json];(way["aeroway"~"^(runway|taxiway|taxilane|apron|terminal|parking_position)$"](-6.150,106.630,-6.095,106.685);
//         node["aeroway"~"^(gate|holding_position)$"](-6.150,106.630,-6.095,106.685););out body geom qt;
//   omdb: the same with (25.215,55.325,25.285,55.420)
import { readFileSync, writeFileSync } from 'node:fs';
import { projection, NM_M } from '../packages/sim/src/geo.ts';
/** Kept free behind a parked aircraft: half the span of an A380 passing by, and a little more. */
const WING_M = 44;
const [source, site = 'wiii'] = process.argv.slice(2), airport = JSON.parse(readFileSync(`data/airports/${site}/airport.json`)), proj = projection(...airport.reference);
const els = JSON.parse(readFileSync(source)).elements, kind = e => e.tags.aeroway;
const xy = p => { const q = proj.toXY(p.lat, p.lon); return [q.x * NM_M, q.y * NM_M]; }, r1 = v => Math.round(v * 10) / 10, gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Drops points that lie within this many metres of the line through their neighbours. */
function thin(q, tol) {
  if (q.length < 3) return q; const [a, b] = [q[0], q[q.length - 1]], L = gap(a, b); let far = 0, k = 0;
  q.forEach((p, i) => { const d = offLine(p, a, b, L); if (d > far) { far = d; k = i; } });
  return far <= tol ? [a, b] : [...thin(q.slice(0, k + 1), tol).slice(0, -1), ...thin(q.slice(k), tol)];
}
function offLine(p, a, b, L = gap(a, b)) { return L < 0.01 ? gap(p, a) : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L; }
const ways = els.filter(e => e.type === 'way'), lines = ways.filter(w => ['taxiway', 'taxilane', 'runway'].includes(kind(w))), parking = ways.filter(w => kind(w) === 'parking_position'), cuts = new Map(), joins = new Set(), stands = [];

const SITES = {
  // Stands: one for each gate, from the painted line whose end is nearest. Only its straight last part is kept, run back until it meets a taxilane.
  wiii: {
    stands() {
      const ends = parking.flatMap(w => { const q = w.geometry.map(xy), join = w.nodes.map((n, i) => lines.some(l => l.nodes.includes(n)) ? i : -1).filter(i => i >= 0); return !join.length ? [] : [join.includes(0) ? q : q.reverse()]; }).map(q => ({ q, end: q[q.length - 1] }));
      const gates = els.filter(e => e.type === 'node' && kind(e) === 'gate' && e.tags.ref).map(e => ({ ref: e.tags.ref, at: xy(e) })), taken = new Set();
      const cross = (p, u, a, b) => { const v = [b[0] - a[0], b[1] - a[1]], k = u[0] * v[1] - u[1] * v[0]; if (Math.abs(k) < 0.3 * Math.hypot(...v)) return null; const w = [a[0] - p[0], a[1] - p[1]], t = (w[0] * v[1] - w[1] * v[0]) / k, s = (w[0] * u[1] - w[1] * u[0]) / k; return t > 0 && s >= 0 && s < 1 ? { t, s } : null; };
      for (const g of gates.sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true }))) {
        const near = ends.filter(e => !taken.has(e)).sort((a, b) => gap(a.end, g.at) - gap(b.end, g.at))[0]; if (gap(near.end, g.at) > 60) { console.log(`gate ${g.ref}: no stand within 60 m`); continue; }
        const q = near.q, e = near.end; let i = q.length - 2; while (i > 0 && gap(q[i], e) < 15) i--; const L = gap(q[i], e), u = [(q[i][0] - e[0]) / L, (q[i][1] - e[1]) / L];
        let best = null; for (const w of lines) { const p = w.geometry.map(xy); for (let k = 1; k < p.length; k++) { const c = cross(e, u, p[k - 1], p[k]); if (c && c.t > 40 && (!best || c.t < best.t)) best = { ...c, w, k }; } }
        if (!best || best.t > 170) { console.log(`gate ${g.ref}: no taxilane behind it`); continue; }
        taken.add(near); const at = [e[0] + u[0] * best.t, e[1] + u[1] * best.t], id = `gate ${g.ref}`, list = cuts.get(best.w) ?? cuts.set(best.w, []).get(best.w); list.push({ k: best.k, s: best.s, at, id });
        stands.push({ id: g.ref, terminal: /^[ABC]/.test(g.ref) ? 'T1' : /^[DEF]/.test(g.ref) ? 'T2' : 'T3', join: id, end: e, length: best.t });
      }
      return gates.length;
    },
    name: w => w.tags.ref ?? '', closed: () => false, hold: () => true, apron: () => true,
  },
  // Stands: every numbered painted line that leads straight off a taxilane, by its own number. Of the three lines of a stand for one large or two small aircraft, the middle one.
  omdb: {
    stands() {
      const refs = new Set(parking.map(w => w.tags.ref)), terminal = { A: 'T3', B: 'T3', D: 'T3', F: 'T3', C: 'T1', E: 'T2', G: 'Remote' }; let all = 0;
      const used = r => /^[ABDFG]\d+[LR]?$/.test(r) || /^C(5[1-9]|6\d)[LR]?$/.test(r) || /^E(\d|1\d|2[0-7])[LR]?$/.test(r); // the rest is for cargo and business jets, or along dead ends where nobody can pass
      const named = parking.filter(w => used(w.tags.ref ?? '')).sort((a, b) => a.tags.ref.localeCompare(b.tags.ref, 'en', { numeric: true }) || gap(xy(b.geometry[0]), xy(b.geometry.at(-1))) - gap(xy(a.geometry[0]), xy(a.geometry.at(-1))));
      for (const w of named) {
        const ref = w.tags.ref; if (/[LR]$/.test(ref) && refs.has(ref.slice(0, -1)) || stands.some(s => s.id === ref)) continue; all++;
        let q = w.geometry.map(xy), ids = [...w.nodes]; const on = i => open.some(l => l.nodes.includes(ids[i])), far = i => Math.min(...ids.map((_, k) => on(k) ? gap(q[k], q[i]) : Infinity)); if (far(0) > far(q.length - 1)) { q.reverse(); ids.reverse(); }
        const e = q[q.length - 1]; let j = -1; ids.forEach((_, i) => { if (on(i) && gap(q[i], e) > 40) j = i; }); const length = j < 0 ? 0 : gap(q[j], e);
        if (j < 0 || length > 185 || q.slice(j + 1, -1).some(p => offLine(p, q[j], e) > 12)) { console.log(`stand ${ref}: ${j < 0 ? 'joins no taxilane' : length > 185 ? 'too far from its taxilane' : 'not straight'}`); continue; }
        joins.add(ids[j]); stands.push({ id: ref, terminal: terminal[ref[0]], join: ids[j], end: e, length, longest: Math.floor(length - WING_M) });
      }
      return all;
    },
    // The AIP's chart names M7B, which has no name on the map, and K12, which is K21 there. One line carries the name M5B on both sides of taxiway M: north of it, it is M5A.
    name: (w, mid) => w.id === 1059547920 ? 'M7B' : w.tags.ref === 'K21' ? 'K12' : w.tags.ref === 'M5B' && nearer(mid, '12L', '12R') ? 'M5A' : w.tags.ref ?? '',
    // Crossovers on the main aprons, which crews take only when told to, the royal wing, the engineering side, and an apron without live traffic.
    closed: w => /^(Z([2-9]|1[0-7])|V\d?|[TSQ]|P[79]|M21|K18|R1)$/.test(w.tags.ref ?? ''), hold: e => e.tags['holding_position:type'] === 'runway', apron: w => area(w.geometry.map(xy)) > 9000,
  },
}[site];
const area = q => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;
/** Is this place nearer to the first of two runways? */
const nearer = (p, ...ends) => { const [a, b] = ends.map(id => { const r = airport.runways.find(r => r.ends.some(e => e.id === id)).ends.map(xy); return offLine(p, r[0], r[1]); }); return a < b; };
const open = lines.filter(w => !SITES.closed(w)), wanted = SITES.stands();

// Nodes are numbered as they are first used. A way is cut wherever another one, or a stand, joins it.
const uses = new Map(); for (const w of lines) { w.pts = w.geometry.map(xy); w.ids = [...w.nodes]; for (const c of (cuts.get(w) ?? []).sort((a, b) => b.k - a.k || b.s - a.s)) { w.pts.splice(c.k, 0, c.at); w.ids.splice(c.k, 0, c.id); } w.ids.forEach((n, i) => uses.set(n, (uses.get(n) ?? 0) + (typeof n === 'string' || joins.has(n) || !i || i === w.ids.length - 1 ? 2 : 1))); }
const ids = new Map(), nodes = [], node = (n, p) => { if (!ids.has(n)) { ids.set(n, nodes.length); nodes.push(p.map(r1)); } return ids.get(n); }, edges = [];
for (const w of lines) { let from = 0; for (let i = 1; i < w.ids.length; i++) if (uses.get(w.ids[i]) > 1) {
  const pts = thin(w.pts.slice(from, i + 1), 0.12).map(p => p.map(r1)), closed = SITES.closed(w), a = w.pts[from], b = w.pts[i]; edges.push({ a: node(w.ids[from], a), b: node(w.ids[i], b), name: closed ? '' : SITES.name(w, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]).trim(), ...(kind(w) === 'runway' ? { runway: true } : {}), ...(closed ? { closed: true } : {}), pts: pts.slice(1, -1).flat() }); from = i; } }
const out = { credit: '© OpenStreetMap contributors, Open Database Licence', note: 'Metres east and north of the airport reference point. Numbers in pts alternate east, north.',
  nodes, edges, stands: stands.map(s => ({ id: s.id, terminal: s.terminal, node: ids.get(s.join), end: s.end.map(r1), longest: s.longest })),
  aprons: ways.filter(w => kind(w) === 'apron' && SITES.apron(w)).map(w => thin(w.geometry.map(xy), 1.5).flat().map(Math.round)), terminals: ways.filter(w => kind(w) === 'terminal').map(w => thin(w.geometry.map(xy), 1.5).flat().map(Math.round)),
  holds: els.filter(e => e.type === 'node' && kind(e) === 'holding_position' && SITES.hold(e)).map(e => xy(e).map(r1)) };
const list = (k, v) => ` "${k}": [\n${v.map(x => `  ${JSON.stringify(x)}`).join(',\n')}\n ]`;
writeFileSync(`data/airports/${site}/ground.json`, `{\n "credit": ${JSON.stringify(out.credit)},\n "note": ${JSON.stringify(out.note)},\n "nodes": ${JSON.stringify(nodes)},\n${['edges', 'stands', 'aprons', 'terminals', 'holds'].map(k => list(k, out[k])).join(',\n')}\n}\n`);
console.log(`${nodes.length} nodes, ${edges.length} edges, ${stands.length} of ${wanted} stands; stand lines ${Math.round(Math.min(...stands.map(s => s.length)))} to ${Math.round(Math.max(...stands.map(s => s.length)))} m long`);
