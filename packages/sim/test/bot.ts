// Plays a whole shift the way a careful controller would, to show that each shift can be finished without a conflict.
// For every arrival it flies a few possible routes ahead and takes the first landing that stays clear of everyone already planned.
import { check, clearVisual, copyAircraft, established, onGround, ScriptedController, Shift, stepAircraft, TICK, type Aircraft, type Airport, type Arrival, type Fleet, type Instruction, type ShiftData, type Step } from '../src';

interface Route { runway: string; steps: Step[]; slow: boolean }
const MARGIN = 0.7, LOOK = 8;

function routes(p: Arrival, realistic: boolean): Route[] {
  const out: Route[] = [], far = realistic ? 23 : 34;
  for (const slow of [false, true]) {
    const fast = slow ? 210 : 250;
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
const clear = (p: Map<number, Aircraft>, q: Map<number, Aircraft>, airport: Airport) => { for (const [t, a] of p) { const b = q.get(t); if (!b) continue; const c = check(a, b, airport); if (c && c.gap < c.need + MARGIN && (c.broken || c.vertical < 950 || established(a) && established(b))) return false; } return true; };

export function playShift(airport: Airport, data: ShiftData, fleet: Fleet, traffic: Arrival[], seed: number, realistic: boolean) {
  const s = new Shift(airport, data, fleet, traffic, seed, realistic), bots = new Map<string, ScriptedController>(), paths: Map<number, Aircraft>[] = [], stuck: string[] = [];
  while (!s.over && s.time < 3 * 3600) {
    for (const f of s.flights) {
      const a = f.a, id = a.callsign;
      if (!bots.has(id)) {
        let best: { r: Route; path: Map<number, Aircraft> } | null = null;
        for (const r of routes(f.plan, realistic)) { const path = tryRoute(a, s.time, r, airport, data, realistic); if (path && paths.every(q => clear(path, q, airport)) && (!best || path.size < best.path.size)) { best = { r, path }; } }
        if (!best) stuck.push(id); else paths.push(best.path);
        bots.set(id, new ScriptedController((best?.r ?? routes(f.plan, realistic)[0]).steps, airport, f.plan.runway, data.wind));
      }
      if (s.ticks % 4 || f.queue.length || f.tower || f.a.phase === 'flare' || onGround(a)) continue;
      const c = bots.get(id)!.tick(a, s.time); if (c.length) s.command(id, c.map(i => fits(i, a)));
      else if (established(a) && s.frame(f).along < LOOK) s.command(id, [{ tower: true }]);
    }
    s.step();
  }
  return { s, stuck };
}
