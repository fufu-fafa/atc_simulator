// Plays a whole shift the way a careful controller would, to show that each shift can be finished without a conflict.
// For every arrival it flies a few possible routes ahead and takes the first landing that stays clear of everyone already planned.
import { bearing, check, clearVisual, copyAircraft, distance, established, norm360, onGround, ScriptedController, Shift, stepAircraft, TICK, turn, type Aircraft, type Airport, type Arrival, type Departure, type Fleet, type Instruction, type ShiftData, type Step } from '../src';

interface Route { runway: string; steps: Step[]; slow: boolean }
const MARGIN = 0.7, LOOK = 8;

function routes(p: Arrival, realistic: boolean): Route[] {
  const out: Route[] = [], far = realistic ? 23 : 34;
  for (const slow of [false, true]) {
    const fast = slow ? 210 : 250;
    if (p.runway === '24' && p.entry !== 'north') {
      for (const side of [4, 8, 12]) for (let d = 10; d <= 34; d += 1.5) { const fix: [number, number] = [d, -side];
        out.push({ runway: '24', slow, steps: [{ do: [{ vectorTo: fix }, { altitude: p.entry === 'south' ? 13000 : 6000 }, { speed: fast }] }, ...(p.entry === 'south' ? [{ when: { lateralAbove: -34 }, do: [{ altitude: 7000 }] }] : []),
          { when: { near: fix, within: 9 }, do: [{ altitude: 3000 }, { speed: 210 }] }, { when: { near: fix, within: 1.5 }, do: [{ vectorTo: [8, -0.5] }] }, { when: { near: [0, 0], within: 9.3 }, do: [{ visual: true }] }] }); }
      continue;
    }
    if (p.runway === '24') {
      // Beside the runway, clear it as soon as or a little after it is in sight; or go further out and come back in.
      for (const side of [6, 7.5]) for (let x = -2; x <= 6; x++) out.push({ runway: '24', slow, steps: [{ do: [{ vectorTo: [-6, side] }, { altitude: 6000 }, { speed: fast }] }, { when: { near: [-6, side], within: 2.5 }, do: [{ vectorTo: [24, side] }, { altitude: 3000 }, { speed: 210 }] }, { when: { alongAbove: x }, do: [{ visual: true }] }] });
      for (let d = 10; d <= 24; d += 2) out.push({ runway: '24', slow, steps: [{ do: [{ vectorTo: [-3, 9] }, { altitude: 6000 }, { speed: fast }] }, { when: { near: [-3, 9], within: 2.5 }, do: [{ vectorTo: [d, 10] }, { altitude: 4000 }, { speed: 210 }] }, { when: { near: [d, 10], within: 2 }, do: [{ vectorTo: [8, 4] }, { altitude: 3000 }] }, { when: { near: [8, 4], within: 1 }, do: [{ visual: true }] }] });
      continue;
    }
    for (const wide of [0, 4, 8, 12]) for (let d = 18; d <= far; d += wide ? 2 : 1) {
      const fix: [number, number] = [d, -4.5 - wide];
      const steps: Step[] = p.entry === 'north'
        ? [{ do: [{ vectorTo: [-3, 9] }, { altitude: 8000 }, { speed: fast }] }, { when: { near: [-3, 9], within: 2.5 }, do: [{ vectorTo: [d, 9 + wide] }, { altitude: 5000 }, { speed: slow ? 210 : 220 }] },
          { when: { alongAbove: d - 2 }, do: [{ base: true }, { altitude: 3000 }, { speed: 210 }] }, { when: { lateralBelow: 5 }, do: [{ intercept: 30 }] }]
        : [{ do: [{ vectorTo: fix }, { altitude: p.entry === 'south' ? 13000 : 6000 }, { speed: fast }] }, ...(p.entry === 'south' ? [{ when: { lateralAbove: -34 }, do: [{ altitude: 7000 }] }] : []),
          { when: { near: fix, within: 11 }, do: [{ altitude: 3000 }, { speed: 210 }] }, ...(wide ? [{ when: { near: fix, within: 1.5 }, do: [{ base: true as const }] }, { when: { lateralAbove: -5 }, do: [{ intercept: 30 }] }] : [{ when: { near: fix, within: 1.5 }, do: [{ intercept: 30 }] }])];
      out.push({ runway: p.runway, steps, slow });
    }
  }
  return out;
}
const fits = (i: Instruction, a: Aircraft): Instruction => 'speed' in i ? { speed: Math.min(i.speed, a.perf.maxBelow10000Kt) } : i;

/** Fly one route alone and note where the aircraft is every two seconds. */
function tryRoute(start: Aircraft, at: number, r: Route, airport: Airport, shift: ShiftData, realistic: boolean) {
  const a = copyAircraft(start), bot = new ScriptedController(r.steps, airport, r.runway, shift.wind), path = new Map<number, Aircraft>(), due: { t: number; list: Instruction[] }[] = [];
  for (let k = 0; k < 4 * 2400; k++) {
    const t = at + k * TICK;
    if (k % 4 === 0 && !due.length && !onGround(a)) { const c = bot.tick(a, t); if (c.length) due.push({ t: t + 4, list: c.map(i => fits(i, a)) }); }
    while (due[0]?.t <= t) for (const i of due.shift()!.list) { if ('heading' in i) a.cleared.heading = i.heading; if ('altitude' in i) a.cleared.altitude = i.altitude; if ('speed' in i) a.cleared.speed = i.speed; if ('approach' in i) { if (i.approach !== '24') a.cleared.approach = i.approach; else if (clearVisual(a, airport, '24')) return null; } }
    const ev = stepAircraft(a, airport, shift.wind, TICK, realistic);
    if (t % 2 === 0) path.set(t, copyAircraft(a));
    if (ev.includes('go-around') || ev.includes('missed-localizer')) return null; if (ev.includes('touchdown')) return path;
  }
  return null;
}
/** Departures: straight ahead, then towards the exit or to one side of it first, level under the arrivals for as long as needed. */
interface Out { turnNm: number; off: number; levels: [number, number][] }
interface Told { heading: string; level: number }
type Exit = Airport['beacons'][string];
const outs: Out[] = [];
for (const levels of [[[0, 13000]], [[0, 10000]], [[0, 5000], [12, 13000]], [[0, 5000], [18, 13000]], [[0, 4000], [12, 10000]], [[0, 7000], [18, 13000]], [[0, 4000], [22, 13000]], [[0, 5000], [28, 13000]], [[0, 3000], [15, 13000]], [[0, 8000], [30, 14000]]] as [number, number][][])
  for (const turnNm of [3, 6, 10]) for (const off of [0, -25, 25, -50, 50]) outs.push({ turnNm, off, levels });
/** What the departure should be told now. */
function outStep(a: Aircraft, r: Out, exit: Exit, told: Told): Instruction[] {
  const nm = Math.hypot(a.pos.x, a.pos.y), out: Instruction[] = [], want = nm < r.turnNm ? '' : r.off && nm < 22 ? 'beside' : 'exit';
  if (want && want !== told.heading) { told.heading = want; out.push(want === 'exit' ? { direct: exit.id } : { heading: norm360(bearing(a.pos, exit) + r.off) }); }
  const level = r.levels.filter(l => nm >= l[0]).at(-1)![1]; if (level > told.level || !told.heading && level !== told.level) { told.level = level; out.push({ altitude: level }); }
  return out;
}
function tryOut(start: Aircraft, at: number, r: Out, exit: Exit, airport: Airport, shift: ShiftData, realistic: boolean) {
  const a = copyAircraft(start), path = new Map<number, Aircraft>(), told: Told = { heading: '', level: 5000 }, due: { t: number; list: Instruction[] }[] = [], h = airport.arrivals!.departures.handoff;
  for (let k = 0; k < 4 * 1500; k++) {
    const t = at + k * TICK; if (k % 4 === 0 && !due.length) { const list = outStep(a, r, exit, told); if (list.length) due.push({ t: t + 4, list }); }
    while (due[0]?.t <= t) for (const i of due.shift()!.list) { if ('heading' in i) a.cleared.heading = i.heading; if ('altitude' in i) a.cleared.altitude = i.altitude; if ('direct' in i) a.cleared.direct = { name: exit.name, x: exit.x, y: exit.y }; }
    stepAircraft(a, airport, shift.wind, TICK, realistic); if (t % 2 === 0) path.set(t, copyAircraft(a));
    if (airport.terrain.some(v => distance(a.pos, v) < v.radiusNm + 1 && a.altitude < v.minimumFt)) return null;
    if (Math.hypot(a.pos.x, a.pos.y) > h.nm + 1.5 && a.altitude >= h.altitudeFt + 100 && told.heading === 'exit' && Math.abs(turn(a.track, bearing(a.pos, exit))) < 25) return path;
  }
  return null;
}
const clear = (p: Map<number, Aircraft>, q: Map<number, Aircraft>, airport: Airport, finalNm = 0) => { for (const [t, a] of p) { const b = q.get(t); if (!b) continue; const c = check(a, b, airport); if (c && established(a) && established(b) && c.gap < finalNm) return false; if (c && c.gap < c.need + MARGIN && (c.broken || c.vertical < 950 || established(a) && established(b))) return false; } return true; };

export function playShift(airport: Airport, data: ShiftData, fleet: Fleet, traffic: Arrival[], seed: number, realistic: boolean, departures: Departure[] = [], finalNm = data.departures ? 5.5 : 0) {
  const s = new Shift(airport, data, fleet, traffic, seed, realistic, departures), asked = new Map<string, number>(), leaving = new Map<string, { r: Out; told: Told }>(), bots = new Map<string, ScriptedController>(), paths: Map<number, Aircraft>[] = [], stuck: string[] = [];
  while (!s.over && s.time < 3 * 3600) {
    for (const f of s.flights) {
      const a = f.a, id = a.callsign;
      if (f.exit) {
        if (onGround(a)) continue; const exit = airport.beacons[f.exit];
        if (!leaving.has(id)) {
          let best: { r: Out; path: Map<number, Aircraft> } | null = null;
          for (const r of outs) { const path = tryOut(a, s.time, r, exit, airport, data, realistic); if (path && (!best || path.size < best.path.size) && paths.every(q => clear(path, q, airport))) best = { r, path }; }
          if (!best) stuck.push(id); else paths.push(best.path); leaving.set(id, { r: best?.r ?? outs[0], told: { heading: '', level: 5000 } });
        }
        if (s.ticks % 4 || f.queue.length) continue; const b = leaving.get(id)!, list = outStep(a, b.r, exit, b.told);
        if (list.length) s.command(id, list); else if (f.asked && !s.notReady(f)) s.command(id, [{ control: true }]);
        continue;
      }
      if (!bots.has(id)) {
        let best: { r: Route; path: Map<number, Aircraft> } | null = null;
        for (const r of routes(f.plan as Arrival, realistic)) { const path = tryRoute(a, s.time, r, airport, data, realistic); if (path && (!best || path.size < best.path.size) && paths.every(q => clear(path, q, airport, finalNm))) { best = { r, path }; } }
        if (!best) stuck.push(id); else paths.push(best.path);
        bots.set(id, new ScriptedController((best?.r ?? routes(f.plan as Arrival, realistic)[0]).steps, airport, f.plan.runway, data.wind));
      }
      if (s.ticks % 4 || f.queue.length || f.tower || f.a.phase === 'flare' || onGround(a)) continue;
      const c = bots.get(id)!.tick(a, s.time); if (c.length) { s.command(id, c.map(i => fits(i, a))); if (c.some(i => 'approach' in i)) asked.set(id, s.time); }
      else if (asked.has(id) && a.phase === 'vectors' && !a.cleared.approach && s.time - asked.get(id)! > 15) { asked.set(id, s.time); s.command(id, [{ approach: f.runway }]); } // the crew refused: ask again a little later
      else if (established(a) && s.frame(f).along < LOOK) s.command(id, [{ tower: true }]);
    }
    s.step();
  }
  return { s, stuck };
}
