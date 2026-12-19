// Typed commands, such as "GIA412 H230 A30 S180". Several can share one line.
import type { Command } from './sim';
import { norm360 } from './geo';

export type Instruction = Command | { direct: string } | { hold: string | null } | { tower: true } | { control: true } | { goAround: true };
export type Parsed = { callsign: string; instructions: Instruction[] } | { error: string };
export interface ParseContext { callsigns: string[]; selected: string | null; fixes: string[]; runways: string[]; variationDeg: number }

const LATER = ['TAXI', 'LU', 'TO', 'X'];
export function parseCommand(line: string, c: ParseContext): Parsed {
  const words = line.trim().toUpperCase().split(/[\s,]+/).filter(Boolean); if (!words.length) return { error: 'Type a command, such as H230 A30.' };
  // A callsign first: all of it, or just the number. Without one, the selected aircraft is meant.
  let callsign = c.callsigns.find(v => v === words[0]);
  if (!callsign && /^\d{2,4}$/.test(words[0])) {
    const same = c.callsigns.filter(v => v.replace(/^\D+/, '') === words[0]); if (same.length > 1) return { error: `More than one aircraft is numbered ${words[0]}. Type the whole callsign.` }; callsign = same[0];
    if (!callsign) return { error: `No aircraft on the radar is numbered ${words[0]}.` };
  }
  if (callsign) words.shift();
  else if (/^[A-Z]{3}\d+[A-Z]?$/.test(words[0]) && !/^(APP|HDG|ALT|SPD)/.test(words[0])) return { error: `${words[0]} is not on the radar.` };
  else callsign = c.selected ?? undefined;
  if (!callsign) return { error: 'Select an aircraft, or start with its callsign.' };
  if (!words.length) return { error: `What should ${callsign} do? For example, ${callsign} H230.` };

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
    else if (LATER.includes(w)) return { error: `${w} is for Tower and ground, which come in a later phase.` };
    else return { error: `“${w}” is not a command. Use H, A, S, D, APP, HOLD, TWR, CTL or GA.` };
  }
  return { callsign, instructions: out };
}
