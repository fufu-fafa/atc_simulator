// Typed commands, such as "GIA412 H230 A30 S180". Several can share one line.
import type { Command } from './sim';
import { norm360 } from './geo';
import type { Route, Via } from './ground';

export type Instruction = Command | { direct: string } | { hold: string | null } | { tower: true } | { control: true } | { goAround: true };
export type Parsed = { callsign: string; instructions: Instruction[] } | { error: string };
export interface ParseContext { callsigns: string[]; selected: string | null; fixes: string[]; runways: string[]; variationDeg: number }

const words = (line: string) => line.trim().toUpperCase().split(/[\s,]+/).filter(Boolean);
/** A callsign first: all of it, or just the number. Without one, the selected aircraft is meant. Takes the callsign off the list. */
function addressee(words: string[], c: { callsigns: string[]; selected: string | null }, example: string): { callsign: string } | { error: string } {
  let callsign = c.callsigns.find(v => v === words[0]);
  if (!callsign && /^\d{2,4}$/.test(words[0])) {
    const same = c.callsigns.filter(v => v.replace(/^\D+/, '') === words[0]); if (same.length > 1) return { error: `More than one aircraft is numbered ${words[0]}. Type the whole callsign.` }; callsign = same[0];
    if (!callsign) return { error: `No aircraft on the radar is numbered ${words[0]}.` };
  }
  if (callsign) words.shift();
  else if (/^[A-Z]{3}\d+[A-Z]?$/.test(words[0]) && !/^(APP|HDG|ALT|SPD)/.test(words[0])) return { error: `${words[0]} is not on the radar.` };
  else callsign = c.selected ?? undefined;
  if (!callsign) return { error: 'Select an aircraft, or start with its callsign.' };
  return words.length ? { callsign } : { error: `What should ${callsign} do? For example, ${callsign} ${example}.` };
}

const TOWER_ONLY = /^(LAND|LU|TO|X(\d\d[LR]?)?)$/;
export function parseCommand(line: string, c: ParseContext): Parsed {
  const w0 = words(line); if (!w0.length) return { error: 'Type a command, such as H230 A30.' };
  const to = addressee(w0, c, 'H230'); if ('error' in to) return to; return instructionsFrom(w0, to.callsign, c);
}
function instructionsFrom(words: string[], callsign: string, c: ParseContext): Parsed {
  const out: Instruction[] = [], fix = (w?: string) => w && c.fixes.includes(w) ? w : null;
  while (words.length) {
    const w = words.shift()!, m = /^(HDG|ALT|SPD|H|A|S)(\d+)?$/.exec(w);
    if (m) {
      const kind = m[1][0], text = m[2] ?? (/^\d+$/.test(words[0] ?? '') ? words.shift()! : ''); if (!text) return { error: `${w} needs a number, such as ${kind === 'H' ? 'H230' : kind === 'A' ? 'A30 for 3,000 ft' : 'S180'}.` };
      const v = Number(text);
      if (kind === 'H') { if (v > 360) return { error: `${text} is not a heading. Use 1 to 360.` }; out.push({ heading: norm360(v + c.variationDeg) }); }
      else if (kind === 'A') out.push({ altitude: v >= 1000 ? v : v * 100 }); // A30 and A3000 both mean 3,000 ft
      else out.push({ speed: v });
    } else if (w === 'D' || w === 'DCT') { const f = fix(words[0]); if (!f) return { error: `D needs a fix: ${c.fixes.join(', ')}.` }; words.shift(); out.push({ direct: f }); }
    else if (w === 'HOLD') { const f = fix(words[0]); if (f) words.shift(); out.push({ hold: f }); }
    else if (/^APP/.test(w)) { const r = w.slice(3) || words.shift(); if (!r || !c.runways.includes(r)) return { error: `APP needs a runway in use: ${c.runways.join(' or ')}.` }; out.push({ approach: r }); }
    else if (w === 'TWR') out.push({ tower: true });
    else if (w === 'CTL') out.push({ control: true });
    else if (w === 'GA') out.push({ goAround: true });
    else if (TOWER_ONLY.test(w)) return { error: `${w} is for Tower. Here you are Arrival and Departure.` };
    else if (w === 'TAXI' || w === 'PUSH') return { error: `${w} is for Ground. Here you are Arrival and Departure.` };
    else return { error: `“${w}” is not a command. Use H, A, S, D, APP, HOLD, TWR, CTL or GA.` };
  }
  return { callsign, instructions: out };
}

/** What Tower can say. Typed: LAND, X or X25R, LU, TO, HOLD and GA. */
export type TowerInstruction = { land: true } | { cross: true } | { lineUp: true } | { takeOff: true } | { holdPosition: true } | { goAround: true };
const TOWER_WORDS: Record<string, TowerInstruction> = { LAND: { land: true }, X: { cross: true }, LU: { lineUp: true }, TO: { takeOff: true }, HOLD: { holdPosition: true }, GA: { goAround: true } };
export function parseTower(line: string, c: { callsigns: string[]; selected: string | null }): { callsign: string; instructions: TowerInstruction[] } | { error: string } {
  const list = words(line); if (!list.length) return { error: 'Type a command, such as LAND or TO.' }; const to = addressee(list, c, 'LAND'); if ('error' in to) return to;
  const out: TowerInstruction[] = []; for (const w of list) { const i = TOWER_WORDS[/^X\d\d[LR]?$/.test(w) ? 'X' : w]; if (i) out.push(i); else if (!/^\d\d[LR]?$/.test(w)) return { error: `“${w}” is not a Tower command. Use LAND, X to cross, LU, TO, HOLD or GA.` }; }
  return { callsign: to.callsign, instructions: out };
}

/** What Ground can say. A route is picked on the map, or typed as the taxiways it uses, in order. A pushback may go without one, and an aircraft that was pushed back with a route only needs to be told to taxi. Typed: PUSH, TAXI NP2 N1, HOLD and GO. */
export type GroundInstruction = { push: Route } | { taxi: Route } | { hold: true } | { go: true };
export type FieldInstruction = TowerInstruction | GroundInstruction;
export function parseGround(line: string, c: { callsigns: string[]; selected: string | null; taxiways: Set<string> }): { callsign: string; instructions: GroundInstruction[] } | { error: string } {
  const list = words(line); if (!list.length) return { error: 'Type a command, such as PUSH or TAXI.' }; const to = addressee(list, c, 'TAXI'); if ('error' in to) return to;
  const out: GroundInstruction[] = []; while (list.length) {
    const w = list.shift()!, via: Via[] = []; if (w === 'PUSH' || w === 'TAXI') while (list.length && !/^(PUSH|TAXI|HOLD|GO)$/.test(list[0])) { const t = list.shift()!; if (/^X\d\d[LR]?$/.test(t)) continue; if (!c.taxiways.has(t)) return { error: `“${t}” is not a taxiway. Zoom in on the map to see their names.` }; via.push(t); } // X25R is Tower's to give, so it is allowed here but changes nothing
    if (w === 'PUSH') out.push({ push: via }); else if (w === 'TAXI') out.push({ taxi: via }); else if (w === 'HOLD') out.push({ hold: true }); else if (w === 'GO') out.push({ go: true }); else return { error: `“${w}” is not a Ground command. Use PUSH, TAXI, HOLD or GO.` };
  }
  // PUSH TAXI NP2 N1: the pushback has to know the route too, to face the right way.
  const push = out.find(i => 'push' in i), taxi = out.find(i => 'taxi' in i); if (push && taxi && Array.isArray(push.push) && !push.push.length) { push.push = taxi.taxi; taxi.taxi = []; }
  return { callsign: to.callsign, instructions: out };
}
