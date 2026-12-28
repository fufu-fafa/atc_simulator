// The airports, aircraft and shifts as Luau modules. The numbers stay as they are in data/; only the coastline is thinned out,
// since a screen in Roblox draws every piece of it as an object of its own.
import { readFileSync } from 'node:fs';

const read = (root, path) => JSON.parse(readFileSync(`${root}/data/${path}`, 'utf8'));
const MADE = files => `-- Made by tools/build-roblox.mjs from ${files}. Change those files, not this one.`;
/** Objects whose keys are gone through in order, which a table cannot remember by itself. */
const LISTED = new Set(['exits', 'terminals', 'across', 'byAirline', 'approaches']);

/** Lines that give those objects their order back. */
function orders(value, at, out = []) {
  if (Array.isArray(value)) value.forEach((v, i) => orders(v, `${at}[${i + 1}]`, out)); else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) { const path = `${at}["${k}"]`; if (LISTED.has(k) && v && typeof v === 'object' && !Array.isArray(v)) out.push(`rt.ordered(${path}, { ${Object.keys(v).map(n => `"${n}"`).join(', ')} })`); orders(v, path, out); }
  return out;
}
/** A module that gives back this data. The text inside is JSON, which Roblox reads much faster than a table of this size. */
export function module(files, data) {
  const text = JSON.stringify(data); if (text.includes(']==]')) throw new Error('cannot be written in brackets');
  return [MADE(files), 'local rt = require(script.Parent.Parent.Sim.rt)', `local data = game:GetService("HttpService"):JSONDecode([==[${text}]==])`, ...orders(data, 'data'), 'return data', ''].join('\n');
}

/** Leaves out points that lie within this distance of the line between their neighbours (Douglas and Peucker). */
function thin(points, off) {
  if (points.length < 3) return points; const [a, b] = [points[0], points[points.length - 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]); let far = 0, at = 0;
  points.forEach((p, i) => { const d = len ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / len : Math.hypot(p[0] - a[0], p[1] - a[1]); if (i && i < points.length - 1 && d > far) { far = d; at = i; } });
  return far <= off ? [a, b] : [...thin(points.slice(0, at + 1), off).slice(0, -1), ...thin(points.slice(at), off)];
}
/** The coastline near enough to be seen on the radar, as lines of [east, north] in NM. Finer close to the airport. */
function coast(rings, [lat0, lon0]) {
  const c = Math.cos(lat0 * Math.PI / 180), out = []; for (const ring of rings) {
    const p = ring.map(([lat, lon]) => [(lon - lon0) * 60 * c, (lat - lat0) * 60]); let line = [];
    const flush = () => { if (line.length > 1) { const near = line.some(q => Math.hypot(...q) < 12), t = thin(line, near ? 0.06 : 0.22); if (t.length > 2 || Math.hypot(t[1][0] - t[0][0], t[1][1] - t[0][1]) > 0.5) out.push(t.map(q => q.map(v => Math.round(v * 100) / 100))); } line = []; };
    for (const q of [...p, p[0]]) if (Math.hypot(...q) < 80) line.push(q); else { if (line.length) line.push(q); flush(); } flush();
  }
  return out;
}

export function airportData(root, id, folder, sub) {
  const dir = `airports/${folder}`, airport = read(root, `${dir}/airport.json`), all = kind => [1, 2, 3, 4, 5, 6, 7, 8].flatMap(n => { try { return [read(root, `scenarios/${sub}${kind}${n}.json`)]; } catch { return []; } });
  return [
    [`${id}_map`, module(`data/${dir}`, { airport, arrivals: read(root, `${dir}/arrivals.json`), rules: read(root, `${dir}/tower.json`), coast: coast(read(root, `${dir}/coast.json`), airport.reference) })],
    [`${id}_ground`, module(`data/${dir}/ground.json`, read(root, `${dir}/ground.json`))],
    // What stands around it, as it is on the map. Only the view from the window needs it.
    [`${id}_scenery`, module(`data/${dir}/scenery.json`, read(root, `${dir}/scenery.json`))],
    [`${id}_shifts`, module(`data/scenarios/${sub}`, { shifts: all('shift'), towers: all('tower'), grounds: all('ground'), crew: read(root, `scenarios/${sub}crew.json`) })],
    // A shift played by the careful player from the tests, for the view from the window while nobody works.
    [`${id}_demo`, module(`packages/roblox/data/demo-${id}.json`, JSON.parse(readFileSync(`${root}/packages/roblox/data/demo-${id}.json`, 'utf8')))],
    ...sub ? [] : [1, 2, 3].map(n => [`lesson${n}`, module(`data/scenarios/lesson${n}.json`, read(root, `scenarios/lesson${n}.json`))]),
  ];
}
export function fleetData(root) {
  const types = ['a21n', 'a320', 'a333', 'a359', 'a388', 'at76', 'b738', 'b748', 'b752', 'b77w', 'b789', 'e75l'], fleet = Object.fromEntries(types.map(t => { const { source: _, ...perf } = read(root, `aircraft/${t}.json`); return [t.toUpperCase(), perf]; }));
  return [['fleet', module('data/aircraft', { fleet, airlines: read(root, 'aircraft/airlines.json') })]];
}
