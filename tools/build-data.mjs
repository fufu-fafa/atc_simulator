// Builds data/airports/wiii/airport.json and coast.json from public-domain sources.
// usage: node tools/build-data.mjs <folder holding OurAirports runways.csv and navaids.csv>
import { readFileSync, writeFileSync } from 'node:fs';
import { feature } from 'topojson-client';
const dir = process.argv[2];
const csv = f => { const [h, ...rows] = readFileSync(`${dir}/${f}`, 'utf8').trim().split('\n')
  .map(l => [...l.matchAll(/("((?:[^"]|"")*)"|([^,]*))(,|$)/g)].map(m => m[2] ?? m[3] ?? ''));
  return rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };

// Runway ends: SkyVector's published degrees and minutes. OurAirports is the cross-check.
const dm = (d, m) => +(d + m / 60).toFixed(6);
const ends = {
  '07R': [-dm(6, 8.55), dm(106, 38.62), 34], '25L': [-dm(6, 7.82), dm(106, 40.46), 27],
  '07L': [-dm(6, 7.26), dm(106, 38.33), 29], '25R': [-dm(6, 6.54), dm(106, 40.14), 21],
  '06': [-dm(6, 6.83), dm(106, 38.68), 29], '24': [-dm(6, 6.23), dm(106, 40.19), 19] };
const meta = [['07R', '25L', 3660, 'Landing and take-off'], ['07L', '25R', 3600, 'Take-off'], ['06', '24', 3000, 'Landing']];
const rw = csv('runways.csv');
for (const r of rw.filter(r => r.airport_ident === 'WIII')) for (const s of ['le', 'he']) {
  const a = ends[r[`${s}_ident`]], lat = +r[`${s}_latitude_deg`], lon = +r[`${s}_longitude_deg`];
  const m = Math.hypot((a[0] - lat) * 110574, (a[1] - lon) * 110690);
  console.log(`cross-check ${r[`${s}_ident`]}: sources differ by ${m.toFixed(0)} m`);
  if (m > 60) throw new Error('runway end sources disagree');
}
const hlp = rw.find(r => r.airport_ident === 'WIHH');
const nav = csv('navaids.csv'), vor = id => { const n = nav.find(n => n.ident === id && n.type === 'VOR-DME' && n.iso_country === 'ID'); return [+(+n.latitude_deg).toFixed(5), +(+n.longitude_deg).toFixed(5)]; };
const beacons = [['IMU', 'Indramayu'], ['BND', 'Bandung'], ['TKG', 'Lampung'], ['DKI', 'Jakarta'], ['CKG', 'Cengkareng'], ['HLM', 'Halim'], ['BTO', 'Budiarto']];
writeFileSync('data/airports/wiii/airport.json', JSON.stringify({
  icao: 'WIII', iata: 'CGK', name: 'Soekarno-Hatta', reference: [-dm(6, 7.42), dm(106, 39.67)], variationDeg: 1,
  transitionAltitudeFt: 11000, transitionLevel: 130, thresholdCrossingFt: 50, glidePathDeg: 3,
  runways: meta.map(([a, b, lengthM, role]) => ({ lengthM, widthM: 60, role, ends: [a, b].map(id => ({ id, lat: ends[id][0], lon: ends[id][1], elevationFt: ends[id][2] })) })),
  neighbours: [{ icao: 'WIHH', name: 'Halim', widthM: 45, ends: ['le', 'he'].map(s => ({ id: hlp[`${s}_ident`], lat: +(+hlp[`${s}_latitude_deg`]).toFixed(6), lon: +(+hlp[`${s}_longitude_deg`]).toFixed(6) })) }],
  beacons: beacons.map(([id, name]) => ({ id, name, lat: vor(id)[0], lon: vor(id)[1] })),
}, null, 2));

// Coastline: Natural Earth 1:10m, clipped to rings near Jakarta.
const land = feature(JSON.parse(readFileSync('node_modules/world-atlas/land-10m.json')), 'land');
const [x0, x1, y0, y1] = [103.8, 110, -9, -3.8];
const clip = ring => { // Sutherland-Hodgman against the box
  const edges = [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]];
  for (const [ax, v, s] of edges) { const out = [];
    ring.forEach((p, i) => { const q = ring[(i + ring.length - 1) % ring.length], pi = (p[ax] - v) * s >= 0, qi = (q[ax] - v) * s >= 0;
      if (pi !== qi) { const t = (v - q[ax]) / (p[ax] - q[ax]); out.push([q[0] + t * (p[0] - q[0]), q[1] + t * (p[1] - q[1])]); }
      if (pi) out.push(p); }); ring = out; if (!ring.length) return []; }
  return ring; };
const polys = (land.features ?? [land]).flatMap(f => f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
const rings = polys.map(p => clip(p[0])).filter(r => r.length > 3).map(r => r.map(([a, b]) => [+b.toFixed(4), +a.toFixed(4)]));
writeFileSync('data/airports/wiii/coast.json', JSON.stringify(rings));
console.log(`coast: ${rings.length} pieces, ${rings.flat().length} points`);
