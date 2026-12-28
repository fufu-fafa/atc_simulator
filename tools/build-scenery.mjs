// Builds data/airports/<wiii, omdb or klax>/scenery.json: what stands around the runways in the Roblox version, from OpenStreetMap (ODbL, credit required):
// buildings, roads, rails, water, fields, trees, parked cars, the fence. The terminals themselves are modelled by hand in packages/roblox/src/world.
// usage: node tools/build-scenery.mjs <wiii | omdb | klax> <overpass result.json> [more results.json], made by sending these two to https://overpass-api.de/api/interpreter.
//   A is the airport and the town around it, B reaches as far as one can see. wiii: A = -6.150,106.628,-6.095,106.690 and B = -6.170,106.605,-6.080,106.715;
//   omdb: A = 25.213,55.322,25.287,55.422 and B = 25.190,55.290,25.310,55.440; klax: A = 33.917,-118.448,33.968,-118.365 and B = 33.893,-118.475,33.993,-118.335
//   [out:json][timeout:120][maxsize:200000000];(way["building"](A);relation["building"](A);way["highway"~"^(motorway|trunk|primary|secondary|tertiary|service|unclassified|.*_link)$"](A);
//     way["amenity"="parking"](A);way["leisure"](A);way["railway"](B);way["landuse"](B);way["natural"="water"](B);relation["natural"="water"](B);way["man_made"](B);node["railway"="station"](B);node["aeroway"="gate"](B););out body geom qt;
//   [out:json][timeout:120];(way["natural"~"^(wood|scrub|beach|coastline)$"](B);way["landuse"="forest"](B);way["aeroway"="aerodrome"](B);relation["aeroway"="aerodrome"](B);way["golf"="fairway"](B););out body geom qt;
import { readFileSync, writeFileSync } from 'node:fs';
import { projection, NM_M } from '../packages/sim/src/geo.ts';

const SITES = {
  // tower: where the control tower really stands. skip: buildings that are modelled by hand; ring: the same for all there is so far from a place.
  // landside: circles without concrete, middle and radius. pond: the fountain on the roundabout, which is not on the map either.
  // tiled: how many of the larger buildings nearby have a tiled roof. floor, house: how high a storey and a house are, in metres. tall: the height of a
  // building that has none on the map, where that is known better. near, far: how many buildings with details, and how many without. cells: how large
  // the squares are in which small houses share a block, nearby, further away and far away. field: the size of a rice field.
  // asked: the area B of the queries, where it has the coastline. rails: the ways of one track, and how high it is, in metres.
  // skyline: groups of towers beyond the map: latitude, longitude, how many, how far they spread, how low and how high they are. suburb: how many
  // groups of six blocks there are out there. woods: outlines of woods that are not on the map. trees, palms: how many at most.
  // kind: what a building is where its tags do not say it the way they do elsewhere. beach: how wide the sand along the sea is, and between which places,
  // in metres north. dunes: ground of that kind. chimneys: are they shown, and how high are those without a height? bare: no trees grow inside the fence, and palms keep further away from the taxiways.
  // raised: how high roads on bridges are, in metres; without it they are drawn on the ground. roofs: how many cars stand on top of the garages.
  // streets: how far apart the great streets are that run on beyond the map, in a grid by the compass.
  wiii: {
    tower: [-228, -204], pond: [90, 19, 34], landside: [[-858, -62, 262], [-677, -517, 345]], skip: [395874320, 1122282540, 1122485409, 1122485411, 5559239, 6424732, 4525541, 1121974246, 543009652, 1124220586, 1124147733, 547696362, 1124147735, 782102206], ring: [[-858, -62, 185, 330], [-677, -517, 300, 392]],
    tiled: 0.62, floor: 3.6, tall: () => 0, near: 430, far: 1500, cells: [50, 75, 110], house: 5.5, field: [250, 140], suburb: 60,
    rails: {
      skytrain: { up: 11, ways: [1123978536, 1124146169, 1124146168, 1123978541, 1124146163, 1124146166, 1124146172, 1124146173, 576120458, 1123978539, 1124220312] },
      train: { up: 0, ways: [1312049342, 475871024, 1366733705, 475871020, 475871017, 475871023, 1366733707, 1172335208, 1172335210, 1581143954] },
    },
    skyline: [[-6.205, 106.822, 46, 2600, 120, 300], [-6.232, 106.832, 18, 1500, 110, 230], [-6.178, 106.792, 14, 900, 120, 200], [-6.12, 106.79, 22, 1800, 80, 150], [-6.105, 106.742, 18, 900, 60, 130], [-6.155, 106.73, 14, 1000, 50, 110], [-6.178, 106.632, 26, 1500, 25, 90], [-6.222, 106.653, 16, 1000, 80, 160], [-6.226, 106.607, 14, 900, 80, 150]],
    // Between the two halves of the road to the city there is a wood, and more of it along the golf course.
    woods: [[[30, 195], [330, 355], [650, 430], [835, 380], [650, 265], [350, 160], [120, 105]], [[165, -85], [330, 105], [650, 220], [975, 345], [835, 150], [470, 0]], [[1290, 640], [1560, 730], [1600, 640], [1330, 560]], [[1580, 180], [1700, 60], [1790, -180], [1690, -200], [1560, 20]]], palms: 90, trees: 680,
  },
  omdb: {
    tower: [-686, -231], skip: [87185819, 231888210, 98425196, 98425234, 302538629, 10315513, 385965965, 264966382, 146030485, 146030840, 192397317, 1361455313], ring: [],
    tiled: 0, floor: 3.7, near: 470, far: 2350, cells: [60, 100, 165], house: 8, field: [250, 140], suburb: 80, asked: [25.19, 55.29, 25.31, 55.44],
    // Deira, across the road to the west, is a district of blocks of six to ten floors, and few of them have their height on the map.
    tall: (x, y, a) => x < -2350 && y > -300 && a > 260 ? 24 + a % 11 : 0,
    rails: { metro: { up: 12, ways: [206379003] }, green: { up: 12, ways: [700729034] }, shuttle: { up: 16, ways: [466894152] } },
    skyline: [[25.195, 55.275, 26, 700, 150, 330], [25.186, 55.265, 26, 900, 120, 300], [25.215, 55.281, 30, 900, 120, 340], [25.205, 55.345, 20, 550, 100, 250], [25.304, 55.375, 34, 800, 60, 160], [25.326, 55.379, 40, 950, 80, 220], [25.257, 55.297, 40, 1300, 25, 60], [25.272, 55.321, 30, 800, 25, 80]],
    woods: [], palms: 170, trees: 330,
  },
  klax: {
    // The terminals, the tower, the Theme Building, the stations of the people mover and the footbridges are modelled by hand.
    tower: [399, 170], ring: [], skip: [413226032, 831597425, 1466603423, 1466603424, 1466603414, 413225844, 413226251, 857253623, 413226245, 413226256, 983655042, 413226242, 857253634, 413226249, 544705393, 1279233925, 413226266, 37891817, 1392971899, 1372086515, 1372242211, 1392971898, 1392971897, 1391698827, 1391698828, 1391698829, 1466603411, 1466603408, 1372509505, 1466603412],
    tiled: 0, floor: 3.7, near: 470, far: 2300, cells: [55, 95, 150], house: 4.6, field: [250, 140], suburb: 200, streets: 805, asked: [33.893, -118.475, 33.993, -118.335], tall: () => 0,
    kind: (t, [x, y]) => t.amenity === 'place_of_worship' || t.building === 'church' ? 'hall' : t.amenity === 'parking' && t.parking === 'multi-storey' ? 'deck' : t.aeroway === 'hangar' ? x > 1150 && y < -900 ? 'hall' : 'hangar' : null,
    beach: { wide: 130, from: -4300, to: 2700 }, dunes: t => t.natural === 'scrub' || t.leisure === 'nature_reserve', chimneys: 62, bare: true, raised: 6, roofs: 230,
    rails: {
      skylink: { up: 15, ways: [1392971893, 889117575, 1372242209, 1372242207, 1372242202, 449301103, 889117556, 1392971895] },
      north: { up: 0, ways: [664051443, 664051438, 336051917, 1414163730, 1414163737, 336051916, 1414163731, 1414163732, 1330541593, 1384408053, 1414163733, 1414163734, 190862081, 295742937, 295742936, 159605412, 621868229, 1224886886, 664051417, 159764205] },
      south: { up: 9, ways: [651535962, 651535952, 651535953, 295734900, 295734886, 1330377759, 1302921562, 1302921569, 209116648, 1414163739, 1302921561] },
    },
    // Downtown, Century City, Westwood, the Miracle Mile, Koreatown, Hollywood, Santa Monica, Marina del Rey, Howard Hughes Center, El Segundo, Long Beach.
    skyline: [[34.0505, -118.255, 46, 900, 90, 335], [34.0585, -118.416, 14, 450, 80, 205], [34.06, -118.442, 16, 800, 50, 110], [34.0625, -118.35, 14, 1200, 50, 110], [34.0617, -118.3, 22, 1300, 50, 120], [34.1, -118.33, 12, 900, 40, 90], [34.015, -118.495, 14, 700, 35, 90], [33.983, -118.448, 14, 700, 40, 75], [33.979, -118.393, 10, 350, 40, 80], [33.912, -118.393, 8, 500, 30, 75], [33.769, -118.192, 16, 800, 60, 160]],
    woods: [], palms: 230, trees: 330,
  },
};

const [site, ...sources] = process.argv.slice(2), S = SITES[site], airport = JSON.parse(readFileSync(`data/airports/${site}/airport.json`)), ground = JSON.parse(readFileSync(`data/airports/${site}/ground.json`)), proj = projection(...airport.reference);
const xy = p => { const q = proj.toXY(p.lat, p.lon); return [q.x * NM_M, q.y * NM_M]; }, gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), far = p => gap(p, S.tower), R = Math.round, flat = q => q.flat().map(R);
const found = new Map(); for (const f of sources) for (const e of JSON.parse(readFileSync(f)).elements) found.set(`${e.type}${e.id}`, { ...found.get(`${e.type}${e.id}`), ...e });
/** Everything on the map as { t: its tags, q: its outline or line in metres east and north, id }. Of a relation, each outer ring by itself. */
const things = [...found.values()].flatMap(e => { const t = e.tags ?? {}, of = g => g.filter(Boolean).map(xy); return e.type === 'way' ? [{ t, q: of(e.geometry), id: e.id, nodes: e.nodes }] : e.type === 'relation' ? rings(e.members ?? []).map(q => ({ t, q, id: e.id })) : [{ t, q: [xy(e)], id: e.id, node: true }]; });
/** The outer rings of a relation, whose pieces may come in any order. */
function rings(members) {
  const parts = members.filter(m => m.type === 'way' && m.role !== 'inner' && m.geometry).map(m => m.geometry.filter(Boolean).map(xy)), out = [];
  while (parts.length) { let q = parts.shift(); for (let more = true; more && gap(q[0], q.at(-1)) > 1;) { const k = parts.findIndex(p => gap(p[0], q.at(-1)) < 1 || gap(p.at(-1), q.at(-1)) < 1); more = k >= 0; if (more) { const [p] = parts.splice(k, 1); q = [...q, ...(gap(p[0], q.at(-1)) < 1 ? p : p.reverse()).slice(1)]; } } out.push(q); }
  return out;
}
/** A number from 0 to 1 that is always the same for the same thing. */
const dice = (n, k = 0) => { let h = (Math.imul(n | 0, 2654435761) ^ Math.imul(k + 1, 40503)) >>> 0; h = Math.imul(h ^ h >>> 15, 2246822519) >>> 0; h = Math.imul(h ^ h >>> 13, 3266489917) >>> 0; return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const area = q => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2, middle = q => { const b = box(q); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
function box(q) { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of q) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d]; }
function inside([x, y], q) { let is = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if (q[i][1] > y !== q[j][1] > y && x < (q[j][0] - q[i][0]) * (y - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) is = !is; return is; }
const offLine = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
/** Drops points that lie within this many metres of the line through their neighbours. */
function thin(q, tol) { if (q.length < 3) return q; const a = q[0], b = q.at(-1); let most = 0, k = 0; q.forEach((p, i) => { const d = offLine(p, a, b); if (d > most) { most = d; k = i; } }); return most <= tol ? [a, b] : [...thin(q.slice(0, k + 1), tol).slice(0, -1), ...thin(q.slice(k), tol)]; }
/** The same for an outline, whose first point is repeated at the end or not. */
function thinRing(q, tol) { const p = gap(q[0], q.at(-1)) < 0.5 ? q.slice(0, -1) : q; let k = 0; p.forEach((v, i) => { if (gap(v, p[0]) > gap(p[k], p[0])) k = i; }); return [...thin(p.slice(0, k + 1), tol).slice(0, -1), ...thin([...p.slice(k), p[0]], tol).slice(0, -1)]; }

// Outlines are turned into boxes: [east, north, length, width, heading of the length].
const turned = (q, a) => { const c = Math.cos(a), s = Math.sin(a); return q.map(([x, y]) => [x * c + y * s, y * c - x * s]); }, back = (u, v, a) => [u * Math.cos(a) - v * Math.sin(a), u * Math.sin(a) + v * Math.cos(a)];
/** The direction in which the box around this outline is smallest. */
function lie(q) { let best = null; for (let i = 0; i < q.length; i++) { const n = q[(i + 1) % q.length], L = gap(q[i], n); if (L < 1) continue; const a = Math.atan2(n[1] - q[i][1], n[0] - q[i][0]), b = box(turned(q, a)), m = (b[2] - b[0]) * (b[3] - b[1]); if (!best || m < best.m - 0.01) best = { m, a }; } return best?.a ?? 0; }
/** The box around the part of a turned outline that lies within a window. */
function part(q, [a, b, c, d]) {
  const got = []; for (let i = 0; i < q.length; i++) { const p = q[i], n = q[(i + 1) % q.length], dx = n[0] - p[0], dy = n[1] - p[1]; let t0 = 0, t1 = 1, ok = true; for (const [e, f] of [[-dx, p[0] - a], [dx, c - p[0]], [-dy, p[1] - b], [dy, d - p[1]]]) { if (Math.abs(e) < 1e-9) { if (f < 0) ok = false; } else { const r = f / e; if (e < 0) t0 = Math.max(t0, r); else t1 = Math.min(t1, r); } } if (ok && t0 <= t1) got.push([p[0] + t0 * dx, p[1] + t0 * dy], [p[0] + t1 * dx, p[1] + t1 * dy]); }
  for (const c0 of [[a, b], [c, b], [c, d], [a, d]]) if (inside(c0, q)) got.push(c0); return got.length ? box(got) : null;
}
/** Up to `most` boxes that together cover an outline: it is cut in two wherever that saves the most empty floor. */
function boxes(q, most) {
  const a = lie(q), t = turned(q, a), size = b => (b[2] - b[0]) * (b[3] - b[1]), list = [box(t)];
  while (list.length < most) {
    let best = null; list.forEach((b, i) => { for (const k of [0, 1]) for (const p of t) { const c = p[k]; if (c < b[k] + 4 || c > b[k + 2] - 4) continue; const lo = [...b], hi = [...b]; lo[k + 2] = c; hi[k] = c; const m = part(t, lo), n = part(t, hi); if (!m || !n) continue; const won = size(b) - size(m) - size(n); if (!best || won > best.won) best = { won, i, two: [m, n] }; } });
    if (!best || best.won < 0.09 * size(box(t))) break; list.splice(best.i, 1, ...best.two);
  }
  const fill = Math.min(1, area(q) / list.reduce((s, b) => s + size(b), 0)), k = list.length === 1 && fill < 0.8 ? Math.sqrt(fill) : 1; // one box for a crooked outline is made as large as the building is
  return list.filter(b => size(b) > 4).map(b => { const [x, y] = back((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, a); let l = (b[2] - b[0]) * k, w = (b[3] - b[1]) * k, h = 90 - a * 180 / Math.PI; if (w > l) { [l, w] = [w, l]; h += 90; } return [x, y, l, w, (h % 180 + 180) % 180]; });
}

// Where aircraft move, so that nothing else is put there. A grid of squares of 40 m keeps the lines that pass near each.
const lines = [], near = new Map(), CELL = 40; {
  const N = ground.nodes; for (const e of ground.edges) { const p = [N[e.a], ...pairs(e.pts), N[e.b]]; for (let i = 1; i < p.length; i++) lines.push([p[i - 1], p[i], e.runway ? 60 : 30]); }
  for (const s of ground.stands) lines.push([s.end, N[s.node], 38]);
  for (const r of airport.runways) { const [a, b] = r.ends.map(xy), L = gap(a, b), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; lines.push([[a[0] - u[0] * 450, a[1] - u[1] * 450], [b[0] + u[0] * 450, b[1] + u[1] * 450], 90]); }
  for (const l of lines) { const n = Math.ceil(gap(l[0], l[1]) / 20) || 1, r = Math.ceil((l[2] + 60) / CELL); for (let i = 0; i <= n; i++) { const cx = Math.floor((l[0][0] + (l[1][0] - l[0][0]) * i / n) / CELL), cy = Math.floor((l[0][1] + (l[1][1] - l[0][1]) * i / n) / CELL); for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) { const k = (cx + x) * 1e5 + cy + y; (near.get(k) ?? near.set(k, new Set()).get(k)).add(l); } } }
}
function pairs(v) { const out = []; for (let i = 0; i < v.length; i += 2) out.push([v[i], v[i + 1]]); return out; }
/** How far this place is from where aircraft move, up to 60 m. */
const clear = p => { let d = 60; for (const l of near.get(Math.floor(p[0] / CELL) * 1e5 + Math.floor(p[1] / CELL)) ?? []) d = Math.min(d, offLine(p, l[0], l[1]) - l[2]); return d; };
const aprons = ground.aprons.map(pairs), paved = p => aprons.some(q => inside(p, q)), halls = ground.terminals.map(pairs);

// The fence, and the ground within it.
const field = things.filter(o => o.t.aeroway === 'aerodrome' && o.q.length > 9).sort((a, b) => area(b.q) - area(a.q))[0].q, fence = thinRing(field, 9);
const heading = (() => { const [a, b] = airport.runways[0].ends.map(xy); return Math.atan2(b[1] - a[1], b[0] - a[0]); })();
/** Rows of boxes along the runways that cover everything for which this is true, `step` metres wide. Rows that begin and end at the same place become one. */
function rows(q, step, is, slack) {
  const t = turned(q, heading), [x0, y0, x1, y1] = box(t), out = []; let last = []; for (let v = y0 + step / 2; v < y1; v += step) {
    const runs = []; let from = null; for (let u = x0; u <= x1 + step; u += step / 2) { const ok = u <= x1 && is(back(u, v, heading)); if (ok && from === null) from = u; if (!ok && from !== null) { if (u - from > step) runs.push([from, u - step / 2]); from = null; } }
    last = runs.map(([a, b]) => { const o = last.find(r => Math.abs(r[0] - a) < slack && Math.abs(r[1] - b) < slack); if (o) { o[3] = v + step / 2; return o; } const r = [a, b, v - step / 2, v + step / 2]; out.push(r); return r; });
  }
  return out.map(([a, b, c, d]) => { const p = back((a + b) / 2, (c + d) / 2, heading), h = 90 - heading * 180 / Math.PI; return [...p, b - a, d - c, (h % 180 + 180) % 180]; });
}
/** Is there a taxiway or a runway on this side and on that side? If not, it is no island. */
const around = p => [heading, heading + Math.PI / 2].every(a => [-1, 1].every(k => { for (let s = 20; s < 330; s += 30) if (clear([p[0] + k * s * Math.cos(a), p[1] + k * s * Math.sin(a)]) < 5) return true; return false; }));
const within = p => inside(p, field), airfield = rows(field, 60, within, 45);
// Concrete. Around Jakarta's terminals the map has each group of stands as an island, but in truth all the ground between them is paved: whatever lies
// between two of them, or between one and a gate or a taxiway nearby. A grid of squares of 12 m, first made larger all round and then smaller again, finds it.
const PAVE = 12, DISC = Array.from({ length: 121 }, (_, n) => [Math.floor(n / 11) - 5, n % 11 - 5]).filter(([a, b]) => a * a + b * b <= 26), frame = box(turned(field, heading)), nu = Math.ceil((frame[2] - frame[0]) / PAVE), nv = Math.ceil((frame[3] - frame[1]) / PAVE), lead = ground.stands.map(s => [s.end, ground.nodes[s.node]]), gates = things.filter(o => o.node && o.t.aeroway === 'gate').map(o => o.q[0]), grown = (m, on) => { const o = new Uint8Array(m.length); for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { let hit = false; for (const [a, b] of DISC) { const x = i + a, y = j + b; hit = (x >= 0 && y >= 0 && x < nu && y < nv ? m[x * nv + y] : 0) === on; if (hit) break; } o[i * nv + j] = hit ? on : 1 - on; } return o; };
const concrete = S.landside && grown(grown(Uint8Array.from({ length: nu * nv }, (_, n) => { const p = back(frame[0] + (Math.floor(n / nv) + 0.5) * PAVE, frame[1] + (n % nv + 0.5) * PAVE, heading); if (S.landside.some(([x, y, r]) => gap(p, [x, y]) < r)) return 0; const d = Math.min(...lead.map(l => offLine(p, l[0], l[1]))); return +(paved(p) || d < 32 || d < 135 && clear(p) < -14 || gates.some(g => gap(p, g) < 30)); }), 1), 0);
const poured = p => { if (!concrete) return false; const [[u, v]] = turned([p], heading), i = Math.floor((u - frame[0]) / PAVE), j = Math.floor((v - frame[1]) / PAVE); return i >= 0 && j >= 0 && i < nu && j < nv && concrete[i * nv + j] === 1 && !S.landside.some(([x, y, r]) => gap(p, [x, y]) < r); };
const paving = concrete ? rows(field, PAVE, poured, 7) : [], islands = rows(field, 30, p => within(p) && clear(p) > 26 && !paved(p) && !poured(p) && around(p), 60).filter(b => b[2] > 70);

// Buildings. What fills much of the view gets details; what is small or far away becomes one plain box, and small houses far away share one.
const skip = new Set(S.skip), ringed = p => S.ring.some(([x, y, a, b]) => { const d = gap(p, [x, y]); return d > a && d < b; }), KINDS = ['house', 'block', 'hall', 'tower', 'hangar', 'tiled', 'canopy', 'tank', 'deck', 'mosque'];
const all = []; for (const { t, q, id } of things) {
  if (q.length < 4 || skip.has(id) || t.aeroway === 'terminal' && id < 1e8 || !(t.building || /^(storage_tank|gasometer|water_tower)$/.test(t.man_made ?? '') || S.chimneys && t.man_made === 'chimney') || t.location === 'underground' || t.building === 'construction') continue;
  const a = area(q), p = middle(q), d = far(p), chimney = !!S.chimneys && (t.man_made === 'chimney' || t.building === 'chimney'); if (a < 12 && !(chimney && a > 20) || ringed(p) || halls.some(h => inside(p, h)) || clear(p) < 0 || d < 62 || q.some(v => clear(v) < -14)) continue;
  const levels = parseFloat(t['building:levels']), given = parseFloat(t.height), round = /^(storage_tank|gasometer|water_tower)$/.test(t.man_made ?? '') || t.building === 'storage_tank', big = /^(warehouse|industrial|retail|commercial)$/.test(t.building) && !(levels > 3) || a > 3200 && !(levels > 3);
  const h = given || chimney && S.chimneys || (levels ? levels * S.floor + 1.5 : 0) || (round ? 13 : t.building === 'roof' || t.building === 'carport' ? 5 : t.building === 'hangar' ? 24 : big ? 11 + dice(id) * 5 : S.tall(p[0], p[1], a) || (a > 900 ? 11 + dice(id) * 8 : a > 320 ? 8.5 + dice(id) * 5 : S.house + dice(id) * 2.5));
  const kind = round || chimney ? 'tank' : S.kind?.(t, p) ?? (t.building === 'roof' || t.building === 'carport' ? 'canopy' : t.building === 'hangar' ? 'hangar' : t.building === 'mosque' || t.amenity === 'place_of_worship' && t.building ? 'mosque' : t.building === 'parking' ? 'deck' : h >= 45 ? 'tower' : big ? 'hall' : a > 320 || levels > 3 ? (d < 1700 && dice(id, 1) < S.tiled ? 'tiled' : 'block') : 'house');
  all.push({ q, id, p, a, h, d, kind, seen: Math.max(Math.sqrt(a), 0) * h / (d * d) });
}
all.sort((a, b) => b.seen - a.seen);
/** Takes something off the end of a box that a wing on a taxiway would touch: half the span of the largest aircraft here, and a little more. Where that
 *  does not help, the box is left out: null. */
const REACH = (ground.stands.some(s => s.longest >= 73) ? 40 : 32.5) + 2, named = ground.edges.filter(e => e.name && !e.runway && !e.closed).map(e => [ground.nodes[e.a], ...pairs(e.pts), ground.nodes[e.b]]);
function trim([x, y, l, w, h]) {
  const a = h * Math.PI / 180, f = [Math.sin(a), Math.cos(a)], r = [f[1], -f[0]], tight = s => [-1, -0.5, 0, 0.5, 1].some(k => { const p = [x + f[0] * s * l / 2 + r[0] * k * w / 2, y + f[1] * s * l / 2 + r[1] * k * w / 2]; return clear(p) < 14 && named.some(q => q.some((b, i) => i && offLine(p, q[i - 1], b) < REACH)); });
  for (const s of [-1, 1]) for (let n = 0; n < 20 && l > 12 && tight(s); n++) { l -= 1.5; x -= f[0] * s * 0.75; y -= f[1] * s * 0.75; }
  return tight(-1) || tight(0) || tight(1) || tight(-0.5) || tight(0.5) ? null : [x, y, l, w, h];
}
const trimmed = list => list.map(trim).filter(Boolean);
const close = [], plain = [], rest = [];
for (const b of all) { if (b.kind === 'canopy' && b.d > 1300) continue; if (close.length < S.near && (b.a > 160 || b.kind !== 'house')) close.push(b); else if (b.a > 420 && plain.length < S.far * 0.4 || b.h > 45) plain.push(b); else rest.push(b); }
const out = { credit: '© OpenStreetMap contributors, Open Database Licence', note: 'Metres east and north of the airport reference point. near: east, north, length, width, heading of the length, height, kind, building. far: the same without the last two. Other boxes: the first five.' };
out.near = close.flatMap((b, i) => trimmed(boxes(b.q, b.a > 6000 ? 6 : b.a > 1500 ? 4 : b.a > 600 ? 2 : 1)).flatMap(r => [...r.map(R), R(b.h), KINDS.indexOf(b.kind), i % 1000]));
const cells = new Map(); for (const b of rest) { const c = S.cells[b.d < 1500 ? 0 : b.d < 2600 ? 1 : 2], k = `${c} ${Math.floor(b.p[0] / c)} ${Math.floor(b.p[1] / c)}`; (cells.get(k) ?? cells.set(k, []).get(k)).push(b); }
let shared = [...cells.values()].map(v => {
  const a = v.reduce((s, b) => s + b.a, 0), m = k => v.reduce((s, b) => s + b.p[k] * b.a, 0) / a, big = v.reduce((s, b) => b.a > s.a ? b : s), turn = lie(big.q), t = turned(v.flatMap(b => b.q), turn), [u0, v0, u1, v1] = box(t), k = Math.min(1, Math.sqrt(a * 1.25 / ((u1 - u0) * (v1 - v0))));
  const l = Math.max(7, (u1 - u0) * k), w = Math.max(7, (v1 - v0) * k), h = v.reduce((s, b) => s + b.h * b.a, 0) / a, p = [m(0), m(1)], g = 90 - turn * 180 / Math.PI; return { p, a, h, seen: Math.sqrt(a) * h / far(p) ** 2, r: l >= w ? [...p, l, w, (g % 180 + 180) % 180] : [...p, w, l, ((g + 90) % 180 + 180) % 180] };
}).filter(c => clear(c.p) > 8);
// Where the map only says that people live there, some houses are put in.
if (site === 'wiii') for (const { t, q } of things) if (t.landuse === 'residential' && q.length > 3) { const [x0, y0, x1, y1] = box(q); for (let x = x0 + 40; x < x1; x += 105) for (let y = y0 + 40; y < y1; y += 95) { const n = R(x * 7 + y * 13), p = [x + dice(n) * 50 - 25, y + dice(n, 1) * 50 - 25], d = far(p); if (d > 1500 && d < 5600 && inside(p, q) && !within(p) && clear(p) > 40 && !shared.some(c => gap(c.p, p) < 85)) { const a = 260 + dice(n, 2) * 500; shared.push({ p, a, h: 5 + dice(n, 3) * 2, seen: Math.sqrt(a) * 6 / (d * d), r: [...p, 20 + dice(n, 4) * 28, 11 + dice(n, 5) * 10, R(dice(n, 6) * 4) * 45 + 20] }); } } }
shared.sort((a, b) => b.seen - a.seen); shared = shared.slice(0, S.far - plain.length);
out.far = [...plain.flatMap(b => trimmed(boxes(b.q, b.a > 5000 ? 2 : 1)).flatMap(r => [...r.map(R), R(b.h)])), ...shared.flatMap(c => trimmed([c.r]).flatMap(r => [...r.map(R), R(c.h)]))];

// Roads: ways of one kind that follow each other are joined first, so that fewer pieces are needed.
const WIDE = { motorway: 15, trunk: 14, primary: 12, secondary: 10, tertiary: 8, link: 7.5, service: 6 }, chains = {};
for (const { t, q, nodes } of things) {
  if (!t.highway || !nodes || t.tunnel === 'yes' || t.area === 'yes') continue; const kind = t.highway.endsWith('_link') ? 'link' : t.highway === 'unclassified' ? 'service' : t.highway, d = Math.min(...q.map(far)), L = q.reduce((s, p, i) => i ? s + gap(p, q[i - 1]) : 0, 0);
  if (!WIDE[kind] || S.bare && kind === 'service' && paved(middle(q)) || kind === 'service' && (d > (site === 'wiii' ? 1150 : 800) || L < 100 || /parking_aisle|driveway|drive-through/.test(t.service ?? '')) || kind === 'tertiary' && d > (site === 'wiii' ? 4200 : 1900) || kind === 'secondary' && d > 4000 || q.some(p => clear(p) < -8) && !within(q[0])) continue;
  (chains[kind] ??= []).push({ q, a: nodes[0], b: nodes.at(-1), under: t.covered === 'yes' || t.tunnel === 'building_passage', up: S.raised && kind !== 'service' && t.bridge === 'yes' && parseFloat(t.layer) > 0 ? S.raised : 0 });
}
const roads = Object.entries(chains).flatMap(([kind, list]) => {
  const ends = new Map(), add = (n, c) => (ends.get(n) ?? ends.set(n, new Set()).get(n)).add(c); for (const c of list) { add(c.a, c); add(c.b, c); }
  for (const c of list) while (!c.gone) { const o = [...ends.get(c.b)].find(o => o !== c && !o.gone && o.a === c.b && o.under === c.under && o.up === c.up); if (!o || ends.get(c.b).size !== 2) break; o.gone = true; ends.get(o.b).delete(o); c.q = [...c.q, ...o.q.slice(1)]; c.b = o.b; add(c.b, c); }
  return list.filter(c => !c.gone).map(c => { const d = Math.min(...c.q.map(far)); return { w: WIDE[kind], p: thin(c.q, d < 700 ? 1.8 : d < 1400 ? 4.5 : d < 2600 ? 9 : 15), d, under: c.under, up: d < 1500 ? c.up : 0 }; }).filter(r => r.p.length > 1 && r.d < 4900 && r.p.reduce((s, p, i) => i ? s + gap(p, r.p[i - 1]) : 0, 0) > 25);
});
// Where a road on a bridge comes down: its first end (1), its last end (2) or both (3), unless another one goes on from there.
const upper = roads.filter(r => r.up), goesOn = (p, r) => upper.some(o => o !== r && o.p.some((b, i) => i && offLine(p, o.p[i - 1], b) < 4));
out.roads = roads.map(r => ({ w: r.w, p: flat(r.p), ...r.up && { up: r.up, down: +!goesOn(r.p[0], r) + 2 * +!goesOn(r.p.at(-1), r) } }));
// A box is simpler than the building it stands for, and may lie on a road that passes close by. There it ends beside the road, unless too much of it
// would be lost, or the road goes under the building in truth too.
const lanes = roads.flatMap(r => r.p.slice(1).map((b, i) => ({ a: r.p[i], b, half: r.w / 2, under: r.under })));
function aside([x, y, l, w, h]) {
  const t = h * Math.PI / 180, f = [Math.sin(t), Math.cos(t)], own = p => [(p[0] - x) * f[0] + (p[1] - y) * f[1], (p[0] - x) * f[1] - (p[1] - y) * f[0]], size = b => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  let b = [-l / 2, -w / 2, l / 2, w / 2]; for (const { a, b: e, half, under } of lanes) {
    if (under || offLine([x, y], a, e) > Math.hypot(l, w) / 2 + half) continue; const r = half + 1, c = part([own(a), own(e)], [b[0] - r, b[1] - r, b[2] + r, b[3] + r]); if (!c) continue;
    const [best] = [[b[0], b[1], Math.min(b[2], c[0] - r), b[3]], [Math.max(b[0], c[2] + r), b[1], b[2], b[3]], [b[0], b[1], b[2], Math.min(b[3], c[1] - r)], [b[0], Math.max(b[1], c[3] + r), b[2], b[3]]].sort((p, q) => size(q) - size(p)); if (best[2] - best[0] > l * 0.55 && best[3] - best[1] > w * 0.55) b = best;
  }
  const u = (b[0] + b[2]) / 2, v = (b[1] + b[3]) / 2, m = b[2] - b[0], n = b[3] - b[1], p = [x + f[0] * u + f[1] * v, y + f[1] * u - f[0] * v]; return m >= n ? [...p, m, n, h] : [...p, n, m, (h + 90) % 180];
}
for (const [list, n] of [[out.near, 8], [out.far, 6]]) for (let i = 0; i < list.length; i += n) if (n === 6 || KINDS[list[i + 6]] !== 'canopy') list.splice(i, 5, ...aside(list.slice(i, i + 5)).map(R));

// Rails. Their ways are joined end to end; of a line with two tracks one is enough.
out.rails = {}; for (const [name, r] of Object.entries(S.rails)) {
  const ways = things.filter(o => r.ways.includes(o.id)).map(o => o.q); if (!ways.length) continue;
  let q = [...ways.shift()]; for (;;) { const k = ways.findIndex(p => [p[0], p.at(-1)].some(e => gap(e, q[0]) < 22 || gap(e, q.at(-1)) < 22)); if (k < 0) break; const [p] = ways.splice(k, 1), tail = gap(p[0], q.at(-1)) < 22 ? p : gap(p.at(-1), q.at(-1)) < 22 ? [...p].reverse() : null; if (tail) q = [...q, ...tail.slice(1)]; else q = [...(gap(p[0], q[0]) < 22 ? [...p].reverse() : p), ...q.slice(1)]; }
  out.rails[name] = { up: r.up, p: flat(thin(q, 1.5)) };
}
out.stations = things.filter(o => o.node && o.t.railway === 'station' && !/construction/.test(JSON.stringify(o.t))).map(o => ({ name: o.t['name:en'] ?? o.t.name ?? '', at: o.q[0].map(R) }));

// The sea and the creek. The coast is drawn with the land on its left. Where there are no such lines, or beyond the area asked for, the outlines in
// coast.json are the land.
const shore = things.filter(o => o.t.natural === 'coastline').flatMap(o => o.q.slice(1).map((p, i) => [o.q[i], p])), land = JSON.parse(readFileSync(`data/airports/${site}/coast.json`)).map(r => r.map(([lat, lon]) => xy({ lat, lon }))).filter(r => r.some(p => far(p) < 30000)), asked = S.asked && [xy({ lat: S.asked[0], lon: S.asked[1] }), xy({ lat: S.asked[2], lon: S.asked[3] })], TILE = 1700, STEP = 85;
const hash = new Map(), HC = 600; for (const s of shore) for (const k of new Set([s[0], s[1]].map(p => `${Math.floor(p[0] / HC)} ${Math.floor(p[1] / HC)}`))) (hash.get(k) ?? hash.set(k, []).get(k)).push(s);
/** How far out in the water this place is, or how far inland if below zero. */
function wet(p) {
  if (!shore.length || p[0] < asked[0][0] || p[0] > asked[1][0] || p[1] < asked[0][1] || p[1] > asked[1][1]) { let d = Infinity; for (const r of land) for (let i = 1; i < r.length; i++) d = Math.min(d, offLine(p, r[i - 1], r[i])); return land.some(r => inside(p, r)) ? -d : d; }
  let best = null, d = Infinity; const cx = Math.floor(p[0] / HC), cy = Math.floor(p[1] / HC); for (let r = 0; r < 24 && (r - 1) * HC < d; r++) for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) if (Math.max(Math.abs(x), Math.abs(y)) === r) for (const s of hash.get(`${cx + x} ${cy + y}`) ?? []) { const e = offLine(p, s[0], s[1]); if (e < d - 0.01 || e < d + 0.01 && side(p, s) > side(p, best)) { d = Math.min(d, e); best = s; } }
  if (!best) return -1e4; const [a, b] = best; return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0 ? -d : d;
}
/** Of two pieces of coast that meet in the nearest point, the one that is seen less from the side tells better which side one is on. */
function side(p, [a, b]) { return Math.abs((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / (gap(a, b) || 1); }
out.sea = []; out.water = []; out.isles = [];
for (let tx = -6; tx < 6; tx++) for (let ty = -6; ty < 6; ty++) {
  const x0 = S.tower[0] + tx * TILE, y0 = S.tower[1] + ty * TILE, n = TILE / STEP, v = []; for (let i = -1; i <= n + 1; i++) for (let j = -1; j <= n + 1; j++) v[(i + 1) * 64 + j + 1] = i < 0 || j < 0 || i > n || j > n ? -1e-6 : wet([x0 + i * STEP, y0 + j * STEP]);
  const at = (i, j) => v[(i + 1) * 64 + j + 1], place = (i, j) => [x0 + Math.max(0, Math.min(n, i)) * STEP, y0 + Math.max(0, Math.min(n, j)) * STEP]; let full = true, none = true; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) if (at(i, j) > 0) none = false; else full = false;
  if (none) continue; if (full) { out.sea.push(x0 + TILE / 2, y0 + TILE / 2, TILE, TILE, 0); continue; }
  // Marching squares: the line between wet and dry, square by square, then joined to outlines.
  const next = new Map(), key = p => `${p[0].toFixed(2)} ${p[1].toFixed(2)}`, cut = (i, j, k, l) => { const a = at(i, j), b = at(k, l), t = a / (a - b), p = place(i, j), q = place(k, l); return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; };
  for (let i = -1; i <= n; i++) for (let j = -1; j <= n; j++) {
    const c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], w = c.map(p => at(...p) > 0), on = []; for (let k = 0; k < 4; k++) if (w[k] !== w[(k + 1) % 4]) on.push({ k, out: w[k], p: cut(...c[k], ...c[(k + 1) % 4]) });
    // Walk with the water on the left: from where one leaves it going round to where one enters it again.
    for (const o of on.filter(o => o.out)) { const e = on.filter(e => !e.out).sort((a, b) => (a.k - o.k + 4) % 4 - (b.k - o.k + 4) % 4)[0]; if (key(o.p) !== key(e.p)) next.set(key(o.p), { p: o.p, to: key(e.p), q: e.p }); }
  }
  while (next.size) { const [k0, s0] = next.entries().next().value, ring = [s0.p]; next.delete(k0); for (let k = s0.to; next.has(k) && k !== k0;) { const s = next.get(k); ring.push(s.p); next.delete(k); k = s.to; } const q = thinRing(ring, 12 + far(middle(ring)) / 110); if (q.length < 3 || area(q) < 12000) continue; const signed = q.reduce((s, p, i) => { const m = q[(i + 1) % q.length]; return s + p[0] * m[1] - m[0] * p[1]; }, 0); (signed > 0 ? out.water : out.isles).push(flat(q)); }
}
for (const { t, q } of things) if (t.natural === 'water' && q.length > 3 && area(q) > 2600 && far(middle(q)) < 4800 && !paved(middle(q))) { let tol = 5 + far(middle(q)) / 200, p = thinRing(q, tol); while (p.length > 60) p = thinRing(q, tol *= 1.4); if (p.length > 2) out.water.push(flat(p)); } // a shore of hundreds of points would take long to cut into triangles

// Beyond the edge of the map: suburbs of low blocks, and the towers on the horizon. What is further away than one can see is put at the horizon, as
// small as it looks from the tower.
const HORIZON = 9700, scale = p => Math.min(1, HORIZON / far(p)), town = [[...S.skyline.map(([lat, lon, n, wide, low, high], i) => { const c = xy({ lat, lon }); return Array.from({ length: n }, (_, k) => { const s = 7000 + i * 100 + k, r = wide * Math.sqrt(dice(s)), a = dice(s, 1) * 2 * Math.PI, h = low + (high - low) * dice(s, 2) ** 2.2; return { p: [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)], l: 26 + dice(s, 3) * 26, w: 22 + dice(s, 4) * 16, g: dice(s, 5) * 180, h }; }); })].flat()].flat();
for (let k = 0, n = 0; n < S.suburb && k < 9000; k++) { const a = dice(k, 11) * 2 * Math.PI, r = 4300 + 5200 * dice(k, 12) ** 0.8, p = [S.tower[0] + r * Math.cos(a), S.tower[1] + r * Math.sin(a)]; if (wet(p) > -90 || all.some(b => Math.abs(b.p[0] - p[0]) < 260 && Math.abs(b.p[1] - p[1]) < 260)) continue; n++; const g = 25 + dice(k, 15) * 25, t = g * Math.PI / 180; for (let i = 0; i < 6; i++) { const u = (i % 3 - 1) * 150, v = (i < 3 ? -55 : 55); town.push({ p: [p[0] + u * Math.cos(t) - v * Math.sin(t), p[1] + u * Math.sin(t) + v * Math.cos(t)], l: 80 + dice(k + i, 13) * 55, w: 45 + dice(k + i, 14) * 45, g: 90 - g, h: S.house + 1 + dice(k + i, 17) ** 3 * 22 }); } }
out.skyline = town.flatMap(({ p, l, w, g, h }) => { const k = scale(p); return [S.tower[0] + (p[0] - S.tower[0]) * k, S.tower[1] + (p[1] - S.tower[1]) * k, l * k, w * k, g, h * k].map(R); });

// Sand along the sea, in rows from the water to the road behind it.
const sand = []; if (S.beach) for (let y = S.beach.from; y < S.beach.to; y += 60) { let x = S.tower[0] - 6000; while (x < S.tower[0] && wet([x, y + 30]) > 0) x += 15; if (x < S.tower[0] - 1500 && wet([x + 40, y + 30]) < 0) sand.push([x + S.beach.wide / 2 - 12, y + 30, S.beach.wide + 24, 62, 90]); }

// Streets that go on where the map ends, as far as there is land.
const grid = []; if (S.streets) for (const north of [true, false]) for (let c = -12 * S.streets; c <= 12 * S.streets; c += S.streets) {
  const at = s => north ? [S.tower[0] + c, S.tower[1] + s] : [S.tower[0] + s, S.tower[1] + c]; let from = null;
  for (let s = -HORIZON; s <= HORIZON + 100; s += 100) { const p = at(s), ok = s <= HORIZON && Math.hypot(s, c) < HORIZON + 900 && wet(p) < -80 && !(p[0] > -3700 && p[0] < 3950 && Math.abs(p[1]) < 2820); if (ok && from === null) from = s; if (!ok && from !== null) { if (s - from > 500) grid.push([...at((from + s) / 2), s - from, 24, north ? 0 : 90]); from = null; } }
}

// Ground of other colours, each kind as boxes: rice fields, parks, fairways, car parks, and what lies between the taxiways.
const spread = (is, most, least, reach) => things.filter(o => is(o.t) && !o.node && o.q.length > 3 && area(o.q) > least && far(middle(o.q)) < reach).sort((a, b) => area(b.q) - area(a.q)).slice(0, most).map(o => o.q), pad = (list, n) => list.flatMap(q => boxes(q, n)).flatMap(b => b.map(R));
const lawns = spread(t => t.golf === 'fairway', 60, 1500, 4500), fields = []; for (const q of spread(t => t.landuse === 'farmland', 200, 9000, 5200)) { const a = lie(q), t = turned(q, a), [x0, y0, x1, y1] = box(t), [L, W] = S.field; for (let u = x0 + L / 2; u < x1 + L / 2; u += L) for (let v = y0 + W / 2; v < y1 + W / 2; v += W) { const b = part(t, [u - L / 2, v - W / 2, u + L / 2, v + W / 2]), p = back(u, v, a); if (b && inside(p, q) && !within(p)) { const c = back((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, a), h = 90 - a * 180 / Math.PI; fields.push(...[...c, b[2] - b[0] - 5, b[3] - b[1] - 5, (h % 180 + 180) % 180].map(R)); } } }
// Rows lie side by side: rounded to whole metres and degrees, long ones would leave gaps between them.
const fine = b => b.map((v, i) => Math.round(v * (i > 3 ? 100 : 10)) / (i > 3 ? 100 : 10));
out.pads = { airfield: airfield.flatMap(fine), paving: paving.flatMap(fine), islands: islands.flatMap(fine), fields, green: pad(spread(t => /^(park|garden|golf_course)$/.test(t.leisure ?? '') || /^(forest|village_green)$/.test(t.landuse ?? ''), 90, 5000, 4600), 3), fairways: pad(lawns, 8), ...S.streets && { streets: grid.flatMap(b => b.map(R)) }, ...S.beach && { beach: sand.flatMap(b => b.map(R)) }, ...S.dunes && { dunes: pad(spread(S.dunes, 12, 9000, 4600), 5) }, parking: pad(spread(t => t.amenity === 'parking', 70, 1100, 2100), 3) };

// Trees and parked cars: places picked with dice, away from everything else.
const solid = close.concat(plain).filter(b => b.d < 2400).map(b => ({ b: box(b.q), q: b.q })), built = p => solid.some(o => p[0] > o.b[0] - 6 && p[0] < o.b[2] + 6 && p[1] > o.b[1] - 6 && p[1] < o.b[3] + 6 && inside(p, o.q)) || halls.some(q => inside(p, q)), road = out.roads.map(r => ({ w: r.w, p: pairs(r.p), up: r.up })).filter(r => r.p.some(p => far(p) < 2600)), onRoad = (p, more) => road.some(r => r.p.some((b, i) => i && offLine(p, r.p[i - 1], b) < r.w / 2 + more)), wetHere = p => out.water.some(q => inside(p, pairs(q)));
const free = (p, more = 3) => clear(p) > 12 && !(S.bare && within(p)) && !paved(p) && !poured(p) && !ringed(p) && gap(p, S.tower) > 85 && !(S.pond && gap(p, S.pond) < S.pond[2]) && !built(p) && !onRoad(p, more) && !wetHere(p), scatter = (q, each, seed, put) => { const [x0, y0, x1, y1] = box(q); let n = seed; for (let x = x0; x < x1; x += each) for (let y = y0; y < y1; y += each) { n++; const p = [x + dice(n) * each, y + dice(n, 1) * each]; if (inside(p, q) && free(p)) put(p, n); } };
const trees = []; S.woods.forEach((q, i) => scatter(q, 23, 1000 * (i + 1), (p, n) => trees.push([...p, 14 + dice(n, 2) * 9, 0])));
// Between the fairways of a golf course they stand further apart.
const golf = q => lawns.some(l => inside(middle(l), q)); spread(t => t.leisure === 'golf_course', 3, 50000, 3200).filter(golf).forEach((q, i) => scatter(q, 66, 30000 * (i + 1), (p, n) => { if (!lawns.some(l => inside(p, l))) trees.push([...p, 9 + dice(n, 2) * 7, 0]); })); const wood = trees.length;
const parks = spread(t => /^(garden|park|golf_course)$/.test(t.leisure ?? '') || /^(grass|forest|village_green)$/.test(t.landuse ?? '') || t.natural === 'wood', 400, 700, 2700).filter(q => !within(middle(q)) || far(middle(q)) < 900 || q.length < 60).filter(q => !golf(q)); let more = []; parks.forEach((q, i) => { if (area(q) < 700000) scatter(q, area(q) > 90000 ? 46 : 26, 50000 + 977 * i, (p, n) => more.push([...p, 6 + dice(n, 2) * 6, far(p) * (0.6 + dice(n, 3))])); });
more.sort((a, b) => a[3] - b[3]); trees.push(...more.slice(0, Math.max(0, S.trees - wood))); out.trees = trees.flatMap(t => [R(t[0]), R(t[1]), R(t[2])]);
// Palms stand in rows along the main roads near the terminals.
const palms = []; for (const r of road) if (r.w >= 7) r.p.forEach((b, i) => { if (!i) return; const a = r.p[i - 1], L = gap(a, b), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; for (let s = 12; s < L; s += 34) for (const k of [-1, 1]) { const p = [a[0] + u[0] * s - u[1] * k * (r.w / 2 + 5), a[1] + u[1] * s + u[0] * k * (r.w / 2 + 5)]; if (free(p, 2.5) && !(S.bare && clear(p) < 18)) palms.push([...p, far(p)]); } });
out.palms = palms.sort((a, b) => a[2] - b[2]).filter((p, i, l) => !l.slice(0, i).some(o => gap(o, p) < 20)).slice(0, S.palms).flatMap(p => [R(p[0]), R(p[1])]);
const cars = []; spread(t => t.amenity === 'parking' && t.parking !== 'underground', 60, 900, 1500).forEach((q, i) => { const a = lie(q), t = turned(q, a), [x0, y0, x1, y1] = box(t); let n = 90000 + i * 5003; for (let v = y0 + 6; v < y1 - 4; v += 16.5) for (let u = x0 + 5; u < x1 - 4; u += 5.8) for (const k of [0, 5.4]) { n++; const p = back(u, v + k, a); if (dice(n) < 0.34 && inside(p, q) && !built(p)) cars.push([...p, (90 - a * 180 / Math.PI + 90) % 360, far(p)]); } });
out.cars = cars.sort((a, b) => a[3] - b[3]).slice(0, 420).flatMap(c => c.slice(0, 3).map(R));
// The fence is open wherever a road goes through.
out.fence = []; { const ring = [...fence, fence[0]]; let line = []; const end = () => { if (line.length > 1) out.fence.push(flat(line)); line = []; };
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i], L = gap(a, b), at = s => [a[0] + (b[0] - a[0]) * s / L, a[1] + (b[1] - a[1]) * s / L]; let whole = [[0, L]];
    for (const r of lanes) {
      const d = [b[0] - a[0], b[1] - a[1]], e = [r.b[0] - r.a[0], r.b[1] - r.a[1]], c = [r.a[0] - a[0], r.a[1] - a[1]], k = d[0] * e[1] - d[1] * e[0]; if (Math.abs(k) < 1) continue; const s = (c[0] * e[1] - c[1] * e[0]) / k, u = (c[0] * d[1] - c[1] * d[0]) / k; if (s < 0 || s > 1 || u < 0 || u > 1) continue;
      const wide = Math.min(40, (r.half + 2) * L * gap(r.a, r.b) / Math.abs(k)); whole = whole.flatMap(([p, q]) => [[p, Math.min(q, s * L - wide)], [Math.max(p, s * L + wide), q]]).filter(([p, q]) => q - p > 4);
    }
    if (!whole.length) end(); for (const [s, e] of whole) { if (s > 0 || !line.length) { end(); line = [at(s)]; } line.push(at(e)); if (e < L) end(); }
  }
  end(); }
// And some that are on their way.
const driving = [], above = []; for (const r of road) if (r.w >= 7) r.p.forEach((b, i) => { if (!i) return; const a = r.p[i - 1], L = gap(a, b), u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; for (let s = 8 + dice(R(a[0] + b[1])) * 40; s < L; s += 38 + dice(R(a[0] * 3 + s), 1) * 90) { const o = r.w > 9 ? (dice(R(a[1] + s), 2) < 0.5 ? -1 : 1) * r.w / 4 : 0; (r.up ? above : driving).push([a[0] + u[0] * s - u[1] * o, a[1] + u[1] * s + u[0] * o, (Math.atan2(u[0], u[1]) * 180 / Math.PI + 360) % 360, far(a)]); } });
out.driving = driving.sort((a, b) => a[3] - b[3]).slice(0, 260).flatMap(c => c.slice(0, 3).map(R));
if (S.raised) out.above = above.sort((a, b) => a[3] - b[3]).slice(0, 90).flatMap(c => c.slice(0, 3).map(R));
// On the garages: east, north, heading and how high the roof is.
if (S.roofs) { const top = []; for (let i = 0; i < out.near.length; i += 8) { const [x, y, l, w, h, up, kind] = out.near.slice(i, i + 7); if (KINDS[kind] !== 'deck' || far([x, y]) > 700) continue; const a = (90 - h) * Math.PI / 180; for (let v = -w / 2 + 6; v < w / 2 - 8; v += 16.5) for (let u = -l / 2 + 6; u < l / 2 - 5; u += 3.1) for (const k of [0, 5.4]) { const p = back(u, v + k, a), n = 700000 + R(p[0] * 31 + p[1] * 17); if (dice(n) < 0.3) top.push([x + p[0], y + p[1], (h + 90) % 360, up, dice(n, 1)]); } } out.roofs = top.sort((a, b) => a[4] - b[4]).slice(0, S.roofs).flatMap(c => c.slice(0, 4).map(R)); }

const text = ` "credit": ${JSON.stringify(out.credit)},\n "note": ${JSON.stringify(out.note)},\n${Object.keys(out).slice(2).map(k => Array.isArray(out[k]) && typeof out[k][0] === 'object' ? ` "${k}": [\n${out[k].map(v => `  ${JSON.stringify(v)}`).join(',\n')}\n ]` : Array.isArray(out[k]) ? ` "${k}": ${JSON.stringify(out[k])}` : ` "${k}": {\n${Object.entries(out[k]).map(([n, v]) => `  "${n}": ${JSON.stringify(v)}`).join(',\n')}\n }`).join(',\n')}`;
writeFileSync(`data/airports/${site}/scenery.json`, `{\n${text}\n}\n`);
const strips = out.roads.reduce((s, r) => s + r.p.length / 2 - 1, 0); console.log(`${out.skyline.length / 6} towers and suburbs far away; ${out.near.length / 8} boxes for ${close.length} buildings nearby, ${out.far.length / 6} further away of ${all.length}; ${out.roads.length} roads in ${strips} pieces; ${out.water.length} waters, ${out.isles.length} islands, ${out.sea.length / 5} squares of sea; pads ${Object.entries(out.pads).map(([k, v]) => `${k} ${v.length / 5}`).join(', ')}; ${out.trees.length / 3} trees, ${out.palms.length / 2} palms, ${(out.cars.length + out.driving.length + (out.above?.length ?? 0)) / 3 + (out.roofs?.length ?? 0) / 4} cars; ${R(text.length / 1024)} KB`);
