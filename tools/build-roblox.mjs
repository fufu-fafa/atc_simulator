// Puts the Roblox version together in dist/roblox: the simulation turned into Luau, the airports' data, and the scripts in packages/roblox.
//   node tools/build-roblox.mjs            writes dist/roblox/atc-tower.rbxlx, a place to open in Roblox Studio, and the scripts one by one
//   node tools/build-roblox.mjs --serve    does the same, and hands the scripts to an open Studio at http://localhost:8765 (see packages/roblox/README.md)
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { convert, openProject } from './roblox/to-luau.mjs';
import { airportData, fleetData } from './roblox/data.mjs';
import { placeFile } from './roblox/place-file.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), out = join(root, 'dist/roblox'), source = join(root, 'packages/roblox/src');
const MADE = file => `-- Made by tools/build-roblox.mjs from ${file}. Change that file, not this one.`;
/** What the converted files are called in Roblox, in the order they need each other. */
const SIM = ['geo', 'airport', 'aircraft', 'controller', 'sim', 'rules', 'commands', 'traffic', 'storm', 'session', 'shift', 'ground', 'tower', 'ground-control', 'radar-ground', 'crew', 'auto-radar'];
/** These are written by hand in rt.luau, since they work on the bits of a number. */
const NATIVE = { traffic: { random: 'rt.random' }, sim: { mulberry32: 'rt.random' } };

/** What flies aircraft ahead, over and over: worth turning into machine code. */
const HOT = new Set(['geo', 'airport', 'aircraft', 'rules', 'storm', 'controller', 'auto-radar']);

/** Every script as { path, class, source }. The path begins with the service it belongs to. */
export function build() {
  const scripts = [], add = (path, source, kind = 'ModuleScript') => scripts.push({ path, class: kind, source }), project = openProject(root), sim = 'ReplicatedStorage/ATC/Sim', from = module => module === '../../sim/src' || module === '../src' ? 'script.Parent.index' : /lesson\d\.json$/.test(module) ? `script.Parent.Parent.Data.${/lesson\d/.exec(module)[0]}` : `script.Parent["${module.replace(/^\.\//, '')}"]`;
  for (const f of SIM) add(`${sim}/${f}`, convert(project, `${root}/packages/sim/src/${f}.ts`, from, MADE(`packages/sim/src/${f}.ts`), NATIVE[f], HOT.has(f)));
  add(`${sim}/index`, [MADE('packages/sim/src/index.ts'), 'local all = {}', `for _, name in { ${SIM.map(f => `"${f}"`).join(', ')} } do`, '\tfor key, value in require(script.Parent[name]) do', '\t\tall[key] = value', '\tend', 'end', 'require(script.Parent.fast)', 'return all', ''].join('\n'));
  // The steps of the tutorial, and where the buttons for the next taxiways go, come from the web version.
  add(`${sim}/lessons`, convert(project, `${root}/packages/app/src/lessons.ts`, from, MADE('packages/app/src/lessons.ts')));
  add(`${sim}/chips`, convert(project, `${root}/packages/app/src/chips.ts`, from, MADE('packages/app/src/chips.ts')));
  project.close();
  for (const [name, text] of [...airportData(root, 'cgk', 'wiii', ''), ...airportData(root, 'dxb', 'omdb', 'dxb/'), ...fleetData(root)]) add(`ReplicatedStorage/ATC/Data/${name}`, text);
  // What is written for Roblox itself. Folders in packages/roblox/src say where it goes.
  const place = { sim, shared: 'ReplicatedStorage/ATC', world: 'ReplicatedStorage/ATC/World', client: 'StarterPlayer/StarterPlayerScripts/ATC', server: 'ServerScriptService/ATC' };
  const walk = dir => readdirSync(dir).sort().flatMap(f => statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : f.endsWith('.luau') ? [join(dir, f)] : []);
  for (const file of walk(source)) {
    const rel = relative(source, file).split('/'), name = rel.pop(), kind = name.endsWith('.server.luau') ? 'Script' : name.endsWith('.client.luau') ? 'LocalScript' : 'ModuleScript';
    add([place[rel[0]], ...rel.slice(1), name.replace(/(\.server|\.client)?\.luau$/, '')].join('/'), readFileSync(file, 'utf8'), kind);
  }
  return scripts;
}

function write() {
  const scripts = build(); rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  for (const s of scripts) { const file = join(out, 'scripts', `${s.path}${{ Script: '.server', LocalScript: '.client', ModuleScript: '' }[s.class]}.luau`); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, s.source); }
  writeFileSync(join(out, 'atc-tower.rbxlx'), placeFile(scripts)); return scripts;
}

/** The same scripts, read back from there. */
function built() {
  const top = join(out, 'scripts'), walk = dir => readdirSync(dir).sort().flatMap(f => statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]);
  return walk(top).map(file => { const kind = file.endsWith('.server.luau') ? 'Script' : file.endsWith('.client.luau') ? 'LocalScript' : 'ModuleScript'; return { path: relative(top, file).split('\\').join('/').replace(/(\.server|\.client)?\.luau$/, ''), class: kind, source: readFileSync(file, 'utf8') }; });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const scripts = write(), size = scripts.reduce((s, v) => s + v.source.length, 0); console.log(`${scripts.length} scripts, ${Math.round(size / 1024)} KB, in dist/roblox`);
  // Studio asks for /sync, which then fetches the list and each script. Only this computer can reach it.
  if (process.argv.includes('--serve')) {
    const share = process.argv.includes('--share') && process.argv[process.argv.indexOf('--share') + 1]; let got = [];
    createServer((q, a) => {
      const url = new URL(q.url, 'http://localhost'), send = (text, code = 200) => { a.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }); a.end(text); };
      if (url.pathname === '/sync') send(readFileSync(join(root, 'tools/roblox/sync.luau'), 'utf8'));
      else if (url.pathname === '/list') { // built afresh, so that it knows of every change since this began
        try { execFileSync(process.execPath, [fileURLToPath(import.meta.url)], { stdio: ['ignore', 'ignore', 'pipe'] }); got = built(); send(got.map(s => `${s.class}\t${s.path}`).join('\n')); } catch (e) { console.error(String(e.stderr ?? e)); send(String(e.stderr ?? e), 500); }
      }
      else if (url.pathname === '/script') { const s = got.find(s => s.path === url.searchParams.get('path')); send(s?.source ?? '', s ? 200 : 404); }
      else if (share && /^\/share\/[\w.-]+$/.test(url.pathname)) { try { send(readFileSync(join(share, url.pathname.slice(7)), 'utf8')); } catch { send('', 404); } } // test files
      else send('', 404);
    }).listen(8765, '127.0.0.1', () => console.log('Ready for Studio at http://localhost:8765'));
  }
}
