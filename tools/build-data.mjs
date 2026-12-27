// Builds airport.json and coast.json for one airport, from public sources.
// usage: node tools/build-data.mjs <folder holding OurAirports runways.csv and navaids.csv> [wiii | omdb | klax] [<overpass result.json> ..., for omdb and klax]
//   omdb's coast: send [out:json];way["natural"="coastline"](24.55,54.45,26.05,56.45);out geom qt; to https://overpass-api.de/api/interpreter
//   klax: the same with (33.15,-119.70,34.45,-117.20). That is a lot for one answer, so ask for it in pieces and give all the files.
import { readFileSync, writeFileSync } from 'node:fs';
import { feature } from 'topojson-client';
const [dir, site = 'wiii', ...shore] = process.argv.slice(2);
const csv = f => { const [h, ...rows] = readFileSync(`${dir}/${f}`, 'utf8').trim().split('\n')
  .map(l => [...l.matchAll(/("((?:[^"]|"")*)"|([^,]*))(,|$)/g)].map(m => m[2] ?? m[3] ?? ''));
  return rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
const dms = (d, m, s = 0) => +(d + m / 60 + s / 3600).toFixed(6), nav = csv('navaids.csv'), rw = csv('runways.csv');
/** Radio beacons from OurAirports: ident, name and country. */
const vor = (country, list) => list.map(([id, name]) => { const n = nav.find(n => n.ident === id && n.type === 'VOR-DME' && n.iso_country === country); return { id, name, lat: +(+n.latitude_deg).toFixed(5), lon: +(+n.longitude_deg).toFixed(5) }; });

const SITES = {
  // Runway ends: SkyVector's published degrees and minutes. OurAirports is the cross-check.
  wiii: {
    head: { icao: 'WIII', iata: 'CGK', city: 'Jakarta', name: 'Soekarno-Hatta', reference: [-dms(6, 7.42), dms(106, 39.67)], variationDeg: 1, transitionAltitudeFt: 11000, transitionLevel: 130, thresholdCrossingFt: 50, glidePathDeg: 3, view: { x: 3, y: -4, widthNm: 100, heightNm: 62, name: [-0.6, 2] },
      radio: { arrival: 'Jakarta Arrival', departure: 'Jakarta Departure', control: 'Jakarta Control', tower: 'Soekarno Tower', ground: 'Soekarno Ground' },
      taxi: { fast: '^(N|S|W|E|M)(P|C)?\\d|^NP|^SP', main: { names: '^[NSM]P?\\d+M?$|^[EW]C\\d$', from: 0.19 }, across: { 24: '^N\\dM$', '06': '^N\\dM$' }, arriving: { NP2: 1.3, SP2: 1.3, NPW: 2 }, leaving: { NP1: 1.3, SP1: 1.3, NPW: 2 }, rerouted: { N3M: 3, N4M: 3 } } },
    ends: {
      '07R': [-dms(6, 8.55), dms(106, 38.62), 34], '25L': [-dms(6, 7.82), dms(106, 40.46), 27],
      '07L': [-dms(6, 7.26), dms(106, 38.33), 29], '25R': [-dms(6, 6.54), dms(106, 40.14), 21],
      '06': [-dms(6, 6.83), dms(106, 38.68), 29], '24': [-dms(6, 6.23), dms(106, 40.19), 19] },
    runways: [['07R', '25L', 3660, 'Landing and take-off'], ['07L', '25R', 3600, 'Take-off'], ['06', '24', 3000, 'Landing']],
    neighbours: [['WIHH', 'Halim', 45]],
    beacons: () => vor('ID', [['IMU', 'Indramayu'], ['BND', 'Bandung'], ['TKG', 'Lampung'], ['DKI', 'Jakarta'], ['CKG', 'Cengkareng'], ['HLM', 'Halim'], ['BTO', 'Budiarto']]),
    box: [103.8, 110, -9, -3.8],
  },
  // Runway ends, displaced thresholds, elevations, fixes and callsigns: UAE AIP, AD 2 OMDB, ENR 4.4 and ENR 2.1, AIRAC 12/2026. OurAirports is the cross-check; it lists the landing thresholds.
  omdb: {
    head: { icao: 'OMDB', iata: 'DXB', city: 'Dubai', name: 'Dubai International', reference: [dms(25, 15, 10), dms(55, 21, 52)], variationDeg: 2, transitionAltitudeFt: 13000, transitionLevel: 150, thresholdCrossingFt: 50, glidePathDeg: 3, view: { x: 1, y: 1, widthNm: 98, heightNm: 70, name: [0.6, 1.3] }, mapCredit: '© OpenStreetMap contributors',
      radio: { arrival: 'Dubai Arrivals', departure: 'Dubai Departures', control: 'UAE Centre', tower: 'Dubai Tower', ground: 'Dubai Ground' },
      taxi: { fast: '^[KLMNPR]\\d*[A-Z]?$', main: { names: '^([JKLMNPRUWYZ]|L\\d|P[1-6]|M(2|5A|10A|13A?|14A)|N(8A|9|10)|K[89])$', from: 0.14, everyM: 1000 },
        // The other runway: north of taxiway M is 12L/30R, south of it 12R/30L.
        across: { '30L': '^M(1[ABC]?|2|3A?|5A|6|7A|9|10A|12A|13A?|14A|15A?)$', '12R': '^M(1[ABC]?|2|3A?|5A|6|7A|9|10A|12A|13A?|14A|15A?)$', '30R': '^M(4|5B|7B|8|10B|11|12B|13B|14B|15B|16|17|18A?|19|20)$', '12L': '^M(4|5B|7B|8|10B|11|12B|13B|14B|15B|16|17|18A?|19|20)$' },
        entries: { '30R': ['M14A', 'M13A', 'M13', 'N10', 'N9', 'N8A'], '12R': ['K3', 'K4', 'K5', 'M7B'], '30L': ['K17', 'K16', 'K15A', 'M20', 'M19', 'M18A'], '12L': ['M1A', 'M1B', 'M1C', 'N1A', 'N1B', 'N1C'] },
        arriving: { Z: 1.3, U: 1.3, P: 1.3, ...Object.fromEntries([1, 2, 3, 4, 5, 6].map(n => [`U${n}`, 1.5])) }, leaving: { K: 1.3, J: 1.3, N: 1.3, ...Object.fromEntries([1, 2, 3, 4, 5, 6].map(n => [`U${n}`, 1.5])) },
        tight: true, // As on the AIP's taxi route charts, AD 2-27 to 2-30, but arrivals for Terminal 2 may go either way along N and P:
        flow: { '30L': { K: 1, Z: 1, J: 1, U: 1, M: -1 }, '30R': { K: 1, Z: 1, J: 1, U: 1, M: -1, N: -1, P: -1 }, '12L': { K: -1, Z: -1, J: -1, U: -1, M: -1 }, '12R': { K: -1, Z: -1, J: -1, U: -1, M: -1, P: 1 } } } },
    ends: {
      '12L': [dms(25, 16, 0.28), dms(55, 20, 47.76), 12, 450], '30R': [dms(25, 14, 46.67), dms(55, 23, 0.51), 33, 300],
      '12R': [dms(25, 15, 22.30), dms(55, 21, 29.92), 11, 715], '30L': [dms(25, 14, 7.06), dms(55, 23, 45.61), 60, 132] },
    runways: [['12L', '30R', 4351, 'Landing on 12L, take-off from 30R'], ['12R', '30L', 4447, 'Take-off from 12R, landing on 30L']],
    neighbours: [['OMSJ', 'Sharjah', 60, true], ['OMDW', 'Al Maktoum', 60, true], ['OMDM', 'Minhad', 45, true]],
    beacons: () => [
      ['VUTEB', 25, 36, 44.6, 54, 51, 49.4], ['LORID', 24, 55, 52.5, 54, 39, 4.1], ['PUVAL', 25, 35, 58, 55, 42, 58], ['IMPED', 24, 58, 24.5, 56, 4, 6.2], // where arrivals come in
      ['NABIX', 25, 12, 41.1, 54, 31, 47.3], ['DAVMO', 25, 51, 27, 55, 39, 0], ['IVURO', 25, 19, 40, 56, 9, 15], ['ANVIX', 24, 46, 55, 55, 56, 16], ['EMERU', 24, 48, 29, 55, 3, 3], // where departures leave
      ['ULDOT', 25, 6, 7.5, 55, 38, 8], ['GIRGO', 25, 11, 49.1, 55, 36, 47.7], ['TUKAK', 25, 4, 37, 55, 31, 57], // on the way to 30L and 30R
      ['REREK', 25, 23, 58.6, 55, 6, 23.1], ['SOGAP', 25, 27, 24.3, 55, 8, 41.2], ['SOLIL', 25, 22, 35.6, 55, 0, 17.4], // on the way to 12L and 12R
    ].map(([id, a, b, c, d, e, f]) => ({ id, name: id, lat: +dms(a, b, c).toFixed(5), lon: +dms(d, e, f).toFixed(5) })),
    box: [53, 57.8, 23.2, 27.6], shore: [24.55, 54.45, 26.05, 56.45],
  },
  // Runway ends, displaced thresholds, elevations, fixes: FAA NASR, 24 December 2026. OurAirports is the cross-check; here it lists where the runways begin.
  klax: {
    head: { icao: 'KLAX', iata: 'LAX', city: 'Los Angeles', name: 'Los Angeles International', reference: [dms(33, 56, 32.987), -dms(118, 24, 28.975)], variationDeg: 12, transitionAltitudeFt: 18000, transitionLevel: 180, thresholdCrossingFt: 50, glidePathDeg: 3, view: { x: 5, y: 1, widthNm: 100, heightNm: 70, name: [0, 1.6] }, mapCredit: '© OpenStreetMap contributors',
      radio: { arrival: 'SoCal Approach', departure: 'SoCal Departure', control: 'Los Angeles Center', tower: 'Los Angeles Tower', ground: 'Los Angeles Ground' },
      taxi: { fast: '^[A-Z]$', main: { names: '^[A-Z]$|^(E6|E7|E8|E16|E18|B1|B2|B17|H[679])$', from: 0.14, everyM: 900 },
        across: { '24R': '^[STUVWZ]$', '06L': '^[STUVWZ]$', '25L': '^([FGJQ]|B2|B17)$', '07R': '^([FGJQ]|B2|B17)$' },
        entries: { '24L': ['E6', 'E7', 'E8'], '25R': ['B1', 'F'], '06R': ['E18', 'E16'], '07L': ['B17'] },
        arriving: { B: 1.3, E: 1.3 }, leaving: { C: 1.3, D: 1.3 }, heavyM: 3000, tight: true,
        // As on the airport's standard taxi flows: B and E lead towards the take-off runway, K and L north, P and Y south. C and D may be used both ways, but those who use the northern runways have only one way to go on D, towards the east.
        flow: Object.fromEntries(['24R', '24L', '25R', '25L', '06L', '06R', '07L', '07R'].map(r => [r, { B: -1, E: -1, ...r[1] === '4' ? { D: -1 } : r[1] === '6' ? { D: 1 } : {}, K: 353, L: 353, P: 173, Y: 173 }])) } },
    ends: {
      '06L': [dms(33, 56.946748), -dms(118, 25.869592), 113], '24R': [dms(33, 57.126235), -dms(118, 24.116935), 119],
      '06R': [dms(33, 56.808947), -dms(118, 26.080070), 110, 164], '24L': [dms(33, 57.027797), -dms(118, 23.942760), 113, 244],
      '07L': [dms(33, 56.133107), -dms(118, 25.323892), 115, 254], '25R': [dms(33, 56.392673), -dms(118, 22.786675), 94, 292],
      '07R': [dms(33, 56.018963), -dms(118, 25.141100), 122], '25L': [dms(33, 56.241782), -dms(118, 22.962835), 98] },
    runways: [['06L', '24R', 2721, 'Landing', 46], ['06R', '24L', 3318, 'Take-off', 46], ['07L', '25R', 3939, 'Take-off', 46], ['07R', '25L', 3382, 'Landing', 61]],
    neighbours: [['KBUR', 'Burbank', 46, true], ['KLGB', 'Long Beach', 61, true], ['KSNA', 'John Wayne', 46, true], ['KONT', 'Ontario', 46, true], ['KSMO', 'Santa Monica', 46]],
    beacons: () => [
      ['CRCUS', 34.07320, -117.49844], ['SEAVU', 33.97241, -117.48849], ['IRNMN', 34.25571, -118.89405], ['RYDRR', 34.18612, -119.06316], ['OLAAA', 33.26228, -117.53259], // where arrivals come in
      ['GMN', 34.80403, -118.86136], ['SUMMR', 33.92238, -119.01665], ['ORCKA', 34.34973, -117.69314], ['DOTSS', 33.64411, -117.79528], ['ZILLI', 33.68667, -118.66722], // where departures leave
      ['SMO', 34.01024, -118.45672], ['BAYST', 34.02965, -118.66367], ['BASET', 33.97871, -117.97854], ['SLI', 33.78330, -118.05476], ['MADOW', 33.62360, -117.99640], ['SXC', 33.37506, -118.41991], ['TRTON', 33.88944, -118.73889], // on the way
    ].map(([id, lat, lon]) => ({ id, name: { GMN: 'Gorman', SMO: 'Santa Monica', SLI: 'Seal Beach', SXC: 'Catalina' }[id] ?? id, lat, lon })),
    box: [-121.2, -115.4, 31.8, 36.2], shore: [33.15, -119.70, 34.45, -117.20], begins: true,
  },
};
const S = SITES[site], perLat = 110700, perLon = 111320 * Math.cos(S.head.reference[0] * Math.PI / 180), metres = ([a, b], [c, d]) => Math.hypot((a - c) * perLat, (b - d) * perLon);
/** Where the landing threshold is: some way along from where the runway begins. */
const threshold = id => { const [lat, lon, , moved = 0] = S.ends[id], other = S.ends[S.runways.find(r => r.includes(id)).find(v => v !== id && S.ends[v])], k = moved / metres([lat, lon], other); return [lat + (other[0] - lat) * k, lon + (other[1] - lon) * k]; };
for (const r of rw.filter(r => r.airport_ident === S.head.icao)) for (const s of ['le', 'he']) {
  const id = r[`${s}_ident`].padStart(/\d$/.test(r[`${s}_ident`]) ? 2 : 3, '0'), m = metres(S.begins ? S.ends[id] : threshold(id), [+r[`${s}_latitude_deg`], +r[`${s}_longitude_deg`]]); console.log(`cross-check ${id}: sources differ by ${m.toFixed(0)} m`);
  if (m > 60) throw new Error('runway end sources disagree');
}
const { reference, ...rest } = S.head, near = ([icao, name, widthM, label]) => { const r = rw.find(r => r.airport_ident === icao); return { icao, name, widthM, ...(label ? { label } : {}), ends: ['le', 'he'].map(s => ({ id: r[`${s}_ident`], lat: +(+r[`${s}_latitude_deg`]).toFixed(6), lon: +(+r[`${s}_longitude_deg`]).toFixed(6) })) }; };
const { icao, iata, city, name, ...more } = rest;
writeFileSync(`data/airports/${site}/airport.json`, JSON.stringify({ icao, iata, city, name, reference, ...more,
  runways: S.runways.map(([a, b, lengthM, role, widthM = 60]) => ({ lengthM, widthM, role, ends: [a, b].map(id => ({ id, lat: S.ends[id][0], lon: S.ends[id][1], elevationFt: S.ends[id][2], ...(S.ends[id][3] ? { displacedM: S.ends[id][3] } : {}) })) })),
  neighbours: S.neighbours.map(near), beacons: S.beacons(),
}, null, 2));

// Coastline: Natural Earth 1:10m, clipped to rings near the airport.
const land = feature(JSON.parse(readFileSync('node_modules/world-atlas/land-10m.json')), 'land');
const [x0, x1, y0, y1] = S.box;
const clip = ring => { // Sutherland-Hodgman against the box
  const edges = [[0, x0, 1], [0, x1, -1], [1, y0, 1], [1, y1, -1]];
  for (const [ax, v, s] of edges) { const out = [];
    ring.forEach((p, i) => { const q = ring[(i + ring.length - 1) % ring.length], pi = (p[ax] - v) * s >= 0, qi = (q[ax] - v) * s >= 0;
      if (pi !== qi) { const t = (v - q[ax]) / (p[ax] - q[ax]); out.push([q[0] + t * (p[0] - q[0]), q[1] + t * (p[1] - q[1])]); }
      if (pi) out.push(p); }); ring = out; if (!ring.length) return []; }
  return ring; };
const polys = (land.features ?? [land]).flatMap(f => f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates);
let rings = polys.map(p => clip(p[0])).filter(r => r.length > 3).map(r => r.map(([a, b]) => [+b.toFixed(4), +a.toFixed(4)]));

// A closer look at one stretch of it, from OpenStreetMap: it takes the place of that part of the coast, and of the islands there.
if (shore.length) {
  const TOLERANCE_M = 90, ISLAND_M2 = 60000, ways = [...new Map(shore.flatMap(f => JSON.parse(readFileSync(f)).elements).map(w => [w.id, w])).values()].map(w => ({ from: w.nodes[0], to: w.nodes.at(-1), pts: w.geometry.map(p => [p.lat, p.lon]) })), [south, west, north, east] = S.shore, starts = new Map(ways.map(w => [w.from, w])), used = new Set(), chains = [];
  const follow = w => { const out = []; for (let v = w; v && !used.has(v); v = starts.get(v.to)) { used.add(v); out.push(...v.pts.slice(out.length ? 1 : 0)); } return out; };
  for (const w of ways) if (w.from !== w.to && !ways.some(v => v.to === w.from)) chains.push(follow(w)); // from where the coast enters the box
  const closed = ways.filter(w => !used.has(w)).map(w => used.has(w) ? [] : follow(w)).filter(r => r.length > 3), size = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + (p[1] * q[0] - q[1] * p[0]) * perLat * perLon; }, 0)) / 2;
  const thin = q => { if (q.length < 3) return q; const a = q[0], b = q.at(-1), L = metres(a, b); let far = 0, k = 0; q.forEach((p, i) => { const d = L < 1 ? metres(p, a) : Math.abs((b[1] - a[1]) * (a[0] - p[0]) - (a[1] - p[1]) * (b[0] - a[0])) * perLat * perLon / L; if (d > far) { far = d; k = i; } }); return far <= TOLERANCE_M ? [a, b] : [...thin(q.slice(0, k + 1)).slice(0, -1), ...thin(q.slice(k))]; };
  const gulf = thin(chains.sort((a, b) => Math.min(...a.map(p => metres(p, S.head.reference))) - Math.min(...b.map(p => metres(p, S.head.reference))))[0]), main = rings.reduce((a, b) => a.length > b.length && size(a) > size(b) || size(a) > size(b) ? a : b);
  const nearest = p => main.reduce((best, q, i) => metres(q, p) < metres(main[best], p) ? i : best, 0), i = nearest(gulf[0]), j = nearest(gulf.at(-1)), n = main.length, inside = r => r.every(([a, b]) => a > south && a < north && b > west && b < east);
  // Between the two ends the ring has a long way round over land and a short one along the coast: the short one goes.
  const ahead = (j - i + n) % n, keep = ahead < n - ahead ? [...Array(n - ahead + 1).keys()].map(k => main[(j + k) % n]) : [...Array(ahead + 1).keys()].map(k => main[(i + k) % n]).reverse();
  const round = r => r.map(([a, b]) => [+a.toFixed(4), +b.toFixed(4)]), whole = [...keep, ...gulf];
  rings = [round(whole), ...rings.filter(r => r !== main && !inside(r)), ...closed.filter(r => size(r) > ISLAND_M2).map(r => round([...thin(r.slice(0, Math.ceil(r.length / 2))).slice(0, -1), ...thin(r.slice(Math.ceil(r.length / 2) - 1))].slice(0, -1))).filter(r => r.length > 2)];
}
writeFileSync(`data/airports/${site}/coast.json`, JSON.stringify(rings));
console.log(`coast: ${rings.length} pieces, ${rings.flat().length} points`);
