// Builds data/airports/<wiii, omdb or klax>/ground.json: taxiways, stands, aprons and terminals, from OpenStreetMap (ODbL, credit required).
// usage: node tools/build-ground.mjs <overpass result.json> [wiii | omdb | klax], made by sending the airport's query to https://overpass-api.de/api/interpreter
//   wiii: [out:json];(way["aeroway"~"^(runway|taxiway|taxilane|apron|terminal|parking_position)$"](-6.150,106.630,-6.095,106.685);
//         node["aeroway"~"^(gate|holding_position)$"](-6.150,106.630,-6.095,106.685););out body geom qt;
//   omdb: the same with (25.215,55.325,25.285,55.420)
//   klax: the same with (33.925,-118.440,33.960,-118.375)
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
/** Where a line from p in the direction u meets the piece from a to b: how far along each of them. Null if they are nearly parallel, or do not meet. */
const cross = (p, u, a, b) => { const v = [b[0] - a[0], b[1] - a[1]], k = u[0] * v[1] - u[1] * v[0]; if (Math.abs(k) < 0.3 * Math.hypot(...v)) return null; const w = [a[0] - p[0], a[1] - p[1]], t = (w[0] * v[1] - w[1] * v[0]) / k, s = (w[0] * u[1] - w[1] * u[0]) / k; return t > 0 && s >= 0 && s < 1 ? { t, s } : null; };
/** A new joint on a line, after its k-th point: s says how far on towards the next one. */
const cutAt = (w, k, s, at, id) => { (cuts.get(w) ?? cuts.set(w, []).get(w)).push({ k, s, at, id }); };
/** The same, but a joint that is there already will do if it is this close: a piece without any length would lead nowhere. Returns the joint. */
const JOINT_M = 2, jointAt = (w, k, s, at, id) => { const n = [k - 1, k].find(i => gap(xy(w.geometry[i]), at) < JOINT_M), old = cuts.get(w)?.find(c => gap(c.at, at) < JOINT_M); if (n !== undefined) { joins.add(w.nodes[n]); return w.nodes[n]; } if (old) return old.id; cutAt(w, k, s, at, id); return id; };

const SITES = {
  // Stands: one for each gate, from the painted line whose end is nearest. Only its straight last part is kept, run back until it meets a taxilane.
  wiii: {
    stands() {
      const ends = parking.flatMap(w => { const q = w.geometry.map(xy), join = w.nodes.map((n, i) => lines.some(l => l.nodes.includes(n)) ? i : -1).filter(i => i >= 0); return !join.length ? [] : [join.includes(0) ? q : q.reverse()]; }).map(q => ({ q, end: q[q.length - 1] }));
      const gates = els.filter(e => e.type === 'node' && kind(e) === 'gate' && e.tags.ref).map(e => ({ ref: e.tags.ref, at: xy(e) })), taken = new Set();
      for (const g of gates.sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true }))) {
        const near = ends.filter(e => !taken.has(e)).sort((a, b) => gap(a.end, g.at) - gap(b.end, g.at))[0]; if (gap(near.end, g.at) > 60) { console.log(`gate ${g.ref}: no stand within 60 m`); continue; }
        const q = near.q, e = near.end; let i = q.length - 2; while (i > 0 && gap(q[i], e) < 15) i--; const L = gap(q[i], e), u = [(q[i][0] - e[0]) / L, (q[i][1] - e[1]) / L];
        let best = null; for (const w of lines) { const p = w.geometry.map(xy); for (let k = 1; k < p.length; k++) { const c = cross(e, u, p[k - 1], p[k]); if (c && c.t > 40 && (!best || c.t < best.t)) best = { ...c, w, k }; } }
        if (!best || best.t > 170) { console.log(`gate ${g.ref}: no taxilane behind it`); continue; }
        taken.add(near); const at = [e[0] + u[0] * best.t, e[1] + u[1] * best.t], id = `gate ${g.ref}`; cutAt(best.w, best.k, best.s, at, id);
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
  // Stands: one for each gate, along its painted line: from where the nose stops, straight back to the first taxilane. Terminal 5 is being rebuilt, and the ramps for cargo, maintenance and private jets, some of which use the same numbers, are left out.
  klax: {
    stands() {
      const HALF = { R: 19, A: 22, B: 36, C: 44 }, zones = [ // numbers, terminal, the part of the airport they are in (west, east, south, north), and half the wingspan that has to get past
        [/^(9|1[1-8])[AB]?$/, 'T1', [440, 780, 330, 700], 'A'], [/^2[1-8][AB]?$/, 'T3', [220, 520, 300, 700], 'A'], [/^3[0-8][AB]?$/, 'T3', [-20, 300, 250, 700], 'B'], [/^4\d[ABC]?$/, 'T4', [-60, 300, -420, 0], 'A'], [/^6\d[ABC]?$/, 'T6', [420, 700, -380, 30], 'A'],
        [/^(7[0-7]|8[0-6])[AB]?$/, 'T7', [640, 1000, -340, 60], 'A'], [/^52[A-I]$/, 'TR', [1250, 1400, -210, 80], 'R'], [/^13\d$/, 'TB', [-420, -80, 160, 600], 'C'], [/^1[45]\d$/, 'TB', [-420, 0, -420, 600], 'C'], [/^2[0-3]\d[AB]?$/, 'TB', [-860, -440, -460, 460], 'C']];
      const walls = ways.filter(w => kind(w) === 'terminal').map(w => w.geometry.map(xy)), wall = p => Math.min(...walls.map(q => Math.min(...q.slice(1).map((b, i) => { const a = q[i], dx = b[0] - a[0], dy = b[1] - a[1], k = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return gap(p, [a[0] + k * dx, a[1] + k * dy]); }))));
      // Turning curves are no place to push back onto: a gate beside one belongs to the lane behind it.
      const heading = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI, lanes = open.filter(l => kind(l) !== 'runway').map(l => ({ l, p: l.geometry.map(xy) }));
      const straight = (p, k) => [-1, 1].every(step => { let s = 0, i = k; for (;;) { i += step; if (i < 1 || i >= p.length || s > 15) return true; if (Math.abs((heading(p[i - 1], p[i]) - heading(p[k - 1], p[k]) + 540) % 360 - 180) > 25) return false; s += gap(p[i - 1], p[i]); } });
      const best = new Map(); for (const w of parking) {
        const ref = w.tags.ref ?? ''; let q = w.geometry.map(xy); const zone = zones.find(([names, , [x0, x1, y0, y1]]) => names.test(ref) && q.every(p => p[0] > x0 && p[0] < x1 && p[1] > y0 && p[1] < y1)); if (!zone) continue;
        if (wall(q[0]) < wall(q[q.length - 1])) q = [...q].reverse(); const e = q[q.length - 1]; let i = q.length - 2; while (i > 0 && gap(q[i], e) < 15) i--; const L = gap(q[i], e), u = [(q[i][0] - e[0]) / L, (q[i][1] - e[1]) / L];
        let hit = null; for (const { l, p } of lanes) { for (let k = 1; k < p.length; k++) { const c = cross(e, u, p[k - 1], p[k]); if (c && c.t > 40 && (!hit || c.t < hit.t) && straight(p, k)) hit = { ...c, l, k }; } }
        if (!hit || hit.t > 170) { console.log(`gate ${ref}: no taxilane behind it`); continue; } const old = best.get(ref); if (!old || hit.t > old.hit.t) best.set(ref, { ref, terminal: zone[1], half: HALF[zone[3]], e, u, hit });
      }
      for (const { ref, terminal, half, e, u, hit } of [...best.values()].sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true }))) { const id = jointAt(hit.l, hit.k, hit.s, [e[0] + u[0] * hit.t, e[1] + u[1] * hit.t], `gate ${ref}`); stands.push({ id: ref, terminal, join: id, end: e, length: hit.t, longest: Math.floor(hit.t - half) }); }
      return best.size;
    },
    name: w => w.tags.ref ?? '',
    // South of the southern runway there is only cargo, and at the western end are hangars and remote stands. The two outer lanes beside Terminal 3 lead nowhere.
    closed: w => /^(A\d*|C1[3578]|D14|E1[579]|D10[EW]|N1)$/.test(w.tags.ref ?? '') || w.geometry.map(xy).every(([x, y]) => x < -1950 && y < 330),
    hold: e => e.tags['holding_position:type'] === 'runway' || !e.tags['holding_position:type'] && beside(xy(e)) < 125, apron: w => area(w.geometry.map(xy)) > 9000,
    // Many junctions are drawn as plain crosses, without the curves that crews follow round them.
    curve: 40,
  },
}[site];
/** Metres from the middle of the nearest runway. */
const beside = p => Math.min(...airport.runways.map(r => { const [a, b] = r.ends.map(xy); return offLine(p, a, b); }));
const area = q => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;
/** Is this place nearer to the first of two runways? */
const nearer = (p, ...ends) => { const [a, b] = ends.map(id => { const r = airport.runways.find(r => r.ends.some(e => e.id === id)).ends.map(xy); return offLine(p, r[0], r[1]); }); return a < b; };
const open = lines.filter(w => !SITES.closed(w)), wanted = SITES.stands();

/** Adds a curve wherever one taxiway meets another at a sharp angle and nothing leads round that corner yet. */
function addCurves(R) {
  const roads = open.filter(w => kind(w) !== 'runway').map(w => { const q = w.geometry.map(xy); return { w, q, name: w.tags.ref ?? (gap(q[0], q.at(-1)) > 40 && q.every(p => offLine(p, q[0], q.at(-1)) < 1) ? `lane ${w.id}` : '') }; }), at = new Map(), curves = []; for (const r of roads) r.w.nodes.forEach((n, i) => { (at.get(n) ?? at.set(n, []).get(n)).push({ r, i }); });
  /** Along a taxiway from one of its joints, one way: the joints it passes within 130 m, going on where it is drawn in several pieces, and the place R metres along it. */
  const arm = (r, i, step) => { const near = new Set(); let s = 0, spot = null, from = r.q[i], first = null; for (let k = 0; k < 40; k++) {
    const j = i + step; if (j < 0 || j >= r.q.length) { const n = r.w.nodes[i], next = at.get(n).find(o => o.r !== r && o.r.name === r.name && r.name && (o.i === 0 || o.i === o.r.q.length - 1)); if (!next) break; r = next.r; i = next.i; step = i === 0 ? 1 : -1; continue; }
    const d = gap(r.q[i], r.q[j]); first ??= [(r.q[j][0] - from[0]) / d, (r.q[j][1] - from[1]) / d]; if (!spot && s + d >= R) { const f = (R - s) / d; spot = { w: r.w, k: Math.max(i, j), s: step > 0 ? f : 1 - f, at: [r.q[i][0] + (r.q[j][0] - r.q[i][0]) * f, r.q[i][1] + (r.q[j][1] - r.q[i][1]) * f] }; }
    s += d; i = j; if (s > 130) break; near.add(r.w.nodes[i]); } return { near, spot, dir: first }; };
  for (const [n, list] of at) for (const [k, a] of list.entries()) for (const b of list.slice(k + 1)) { if (a.r === b.r || !a.r.name || !b.r.name || a.r.name === b.r.name) continue;
    for (const s of [1, -1]) for (const t of [1, -1]) {
      const p = arm(a.r, a.i, s), q = arm(b.r, b.i, t); if (!p.spot || !q.spot) continue; const bend = Math.acos(Math.max(-1, Math.min(1, -(p.dir[0] * q.dir[0] + p.dir[1] * q.dir[1])))) * 180 / Math.PI; if (bend <= 50 || bend > 125) continue;
      if (roads.some(r => r !== a.r && r !== b.r && r.w.nodes.some(v => p.near.has(v)) && r.w.nodes.some(v => q.near.has(v))) || curves.some(c => gap(c.on, p.spot.at) < 5 && gap(c.to, q.spot.at) < 5 || gap(c.on, q.spot.at) < 5 && gap(c.to, p.spot.at) < 5)) continue;
      const c = xy({ lat: a.r.w.geometry[a.i].lat, lon: a.r.w.geometry[a.i].lon }), id = `curve ${n} ${curves.length}`, bow = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(v => { const f = v / 8, m = i => (1 - f) ** 2 * p.spot.at[i] + 2 * f * (1 - f) * c[i] + f * f * q.spot.at[i]; return [m(0), m(1)]; }); const from = jointAt(p.spot.w, p.spot.k, p.spot.s, p.spot.at, `${id} a`), end = jointAt(q.spot.w, q.spot.k, q.spot.s, q.spot.at, `${id} b`);
      curves.push({ on: p.spot.at, to: q.spot.at, from, end, bow, between: `${a.r.name}-${b.r.name}` }); } }
  return curves;
}
const curves = SITES.curve ? addCurves(SITES.curve) : [];
if (curves.length) console.log(`${curves.length} curves added: ${[...new Set(curves.map(c => c.between))].join(' ')}`);

// Nodes are numbered as they are first used. A way is cut wherever another one, or a stand, joins it.
const uses = new Map(); for (const w of lines) { w.pts = w.geometry.map(xy); w.ids = [...w.nodes]; for (const c of (cuts.get(w) ?? []).sort((a, b) => b.k - a.k || b.s - a.s)) { w.pts.splice(c.k, 0, c.at); w.ids.splice(c.k, 0, c.id); } w.ids.forEach((n, i) => uses.set(n, (uses.get(n) ?? 0) + (typeof n === 'string' || joins.has(n) || !i || i === w.ids.length - 1 ? 2 : 1))); }
const ids = new Map(), nodes = [], node = (n, p) => { if (!ids.has(n)) { ids.set(n, nodes.length); nodes.push(p.map(r1)); } return ids.get(n); }, edges = [];
for (const w of lines) { let from = 0; for (let i = 1; i < w.ids.length; i++) if (uses.get(w.ids[i]) > 1) {
  const pts = thin(w.pts.slice(from, i + 1), 0.12).map(p => p.map(r1)), closed = SITES.closed(w), a = w.pts[from], b = w.pts[i]; edges.push({ a: node(w.ids[from], a), b: node(w.ids[i], b), name: closed ? '' : SITES.name(w, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]).trim(), ...(kind(w) === 'runway' ? { runway: true } : {}), ...(closed ? { closed: true } : {}), pts: pts.slice(1, -1).flat() }); from = i; } }
for (const c of curves) edges.push({ a: node(c.from, c.bow[0]), b: node(c.end, c.bow[8]), name: '', pts: thin(c.bow, 0.12).map(p => p.map(r1)).slice(1, -1).flat() });
const out = { credit: '© OpenStreetMap contributors, Open Database Licence', note: 'Metres east and north of the airport reference point. Numbers in pts alternate east, north.',
  nodes, edges, stands: stands.map(s => ({ id: s.id, terminal: s.terminal, node: ids.get(s.join), end: s.end.map(r1), longest: s.longest })),
  aprons: ways.filter(w => kind(w) === 'apron' && SITES.apron(w)).map(w => thin(w.geometry.map(xy), 1.5).flat().map(Math.round)), terminals: ways.filter(w => kind(w) === 'terminal').map(w => thin(w.geometry.map(xy), 1.5).flat().map(Math.round)),
  holds: els.filter(e => e.type === 'node' && kind(e) === 'holding_position' && SITES.hold(e)).map(e => xy(e).map(r1)) };
const list = (k, v) => ` "${k}": [\n${v.map(x => `  ${JSON.stringify(x)}`).join(',\n')}\n ]`;
writeFileSync(`data/airports/${site}/ground.json`, `{\n "credit": ${JSON.stringify(out.credit)},\n "note": ${JSON.stringify(out.note)},\n "nodes": ${JSON.stringify(nodes)},\n${['edges', 'stands', 'aprons', 'terminals', 'holds'].map(k => list(k, out[k])).join(',\n')}\n}\n`);
console.log(`${nodes.length} nodes, ${edges.length} edges, ${stands.length} of ${wanted} stands; stand lines ${Math.round(Math.min(...stands.map(s => s.length)))} to ${Math.round(Math.max(...stands.map(s => s.length)))} m long`);
