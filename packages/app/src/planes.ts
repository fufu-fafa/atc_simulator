// What each type of aircraft looks like from above. Measured by hand from the top views in the makers' airport planning documents, and simplified.
import { clamp, RAD, type Performance } from '../../sim/src';
import { alpha } from './colors';

/** A place on the right half of an aircraft, in metres: out from the middle, and back from the nose. */
type P = [number, number];
interface Look {
  /** The side of the fuselage, from the nose to the tail. */ hull: P[];
  /** From where the front edge leaves the fuselage, round the tip, to where the back edge joins it again. */ wing: P[]; tail: P[];
  /** Middle, front, back and half the width. */ engines: [number, number, number, number][]; /** Middle, front and half the width of a propeller. */ prop?: [number, number, number];
  /** Front, back and half the width of the fin. */ fin: [number, number, number]; /** Fairings that stick out behind the wing: where, and how far. */ tracks?: P[]; /** The wing lies on top of the fuselage. */ high?: boolean;
  /** Edges of flaps, ailerons and elevators. */ flaps: P[][]; /** Edges of the slats. */ slats?: P[][]; /** The cockpit windows. */ glass: P[];
}
const LOOKS: Record<string, Look> = {
  // Round nose, small tail, tips that sweep back into sharklets.
  A320: {
    hull: [[0, 0], [0.72, 0.5], [1.22, 1.6], [1.55, 2.7], [1.81, 4], [1.97, 5.6], [1.97, 27.9], [1.78, 30], [1.3, 32.4], [0.66, 35.6], [0.3, 37.1], [0, 37.6]],
    wing: [[1.8, 11.5], [2.25, 13], [16.4, 20.47], [17.2, 21], [17.6, 21.7], [17.9, 23.35], [17.5, 22.3], [16.4, 21.95], [6.5, 18.94], [1.8, 18.9]], tail: [[1.1, 31.9], [2.06, 32.87], [5.75, 35.2], [6.15, 35.7], [6.23, 36.72], [0.8, 35.75]],
    engines: [[5.75, 11.2, 16, 1.08]], fin: [30, 36.9, 0.27], tracks: [[4.87, 0.55], [8.3, 0.6], [11.91, 0.6]],
    flaps: [[[1.97, 18.3], [6.5, 18.3], [13.4, 20.5]], [[13.7, 21.1], [13.7, 20.4], [16.3, 21.3]], [[1.1, 34.6], [6.2, 36.3]]], slats: [[[2.6, 13.6], [5, 14.9]], [[6.6, 15.7], [16.3, 20.85]]], glass: [[0, 1.3], [0.85, 1.85], [1.6, 3.2], [1.3, 3.35], [0.65, 2.35], [0, 1.8]],
  },
  // The A320 made seven metres longer, with much larger engines.
  A21N: {
    hull: [[0, 0], [0.5, 0.3], [0.95, 1], [1.34, 2], [1.62, 3], [1.84, 4], [1.97, 5.4], [1.97, 34.8], [1.8, 36.6], [1.51, 38.2], [1.2, 39.7], [0.66, 42.5], [0.3, 44], [0, 44.5]],
    wing: [[1.8, 15.75], [2.25, 17.2], [16.4, 24.6], [17.2, 25.1], [17.6, 25.8], [17.9, 27.6], [17.5, 26.6], [16.4, 26.22], [6.3, 23.35], [1.8, 23.35]], tail: [[1.1, 38.85], [2.06, 39.8], [5.75, 42.15], [6.15, 42.65], [6.23, 43.66], [0.8, 42.55]],
    engines: [[5.7, 15.42, 20.8, 1.38]], fin: [36.9, 43.9, 0.27], tracks: [[5.2, 0.55], [7.9, 0.6], [11.2, 0.6]],
    flaps: [[[1.97, 22.7], [6.3, 22.7], [12.4, 24.5]], [[12.6, 25.1], [12.6, 24.4], [15.7, 25.4]], [[1.1, 41.5], [6.2, 43.2]]], slats: [[[2.6, 17.85], [4.5, 18.85]], [[6.9, 20.1], [16.3, 25]]], glass: [[0, 1.3], [0.85, 1.85], [1.6, 3.2], [1.3, 3.35], [0.65, 2.35], [0, 1.8]],
  },
  // Pointed nose, a wing with a bend near the engine, a wide tail and tall winglets.
  B738: {
    hull: [[0, 0], [0.6, 0.6], [1.09, 2], [1.6, 3.8], [1.83, 5.6], [1.88, 8], [1.88, 28.5], [1.76, 31.1], [1.29, 33.8], [0.36, 37.3], [0.16, 38.1], [0, 38.4]],
    wing: [[1.7, 14.85], [5.67, 17.6], [16.2, 22.9], [17, 23.5], [17.6, 24.2], [17.9, 26], [17.55, 25.1], [17, 24.7], [5.6, 21.4], [1.7, 21.4]], tail: [[1.1, 33.6], [6.5, 37.5], [7, 38.2], [7.18, 39.5], [0.3, 37.3]],
    engines: [[4.83, 13.36, 18.6, 1.15]], fin: [30.2, 38.6, 0.4],
    flaps: [[[1.88, 20.5], [5.6, 20.5], [12.9, 22.7]], [[13.1, 23.5], [13.1, 22.75], [16.8, 23.95]], [[0.9, 36.2], [6.95, 38.9]]], slats: [[[6.2, 18.3], [16.1, 23.3]]], glass: [[0, 1.85], [0.8, 2.2], [1.2, 3.4], [0.95, 3.5], [0.6, 2.7], [0, 2.4]],
  },
  // Long and slim, with a large wing for its size and tall winglets.
  B752: {
    hull: [[0, 0], [0.34, 0.3], [0.83, 1], [1.32, 2], [1.6, 3], [1.8, 5], [1.88, 7], [1.88, 38.6], [1.72, 40.5], [1.3, 42.7], [0.88, 44.7], [0.42, 46.7], [0, 47.3]],
    wing: [[1.7, 18.07], [18.2, 27], [19.3, 27.75], [20.05, 28.7], [20.54, 31], [20.1, 30.1], [19.4, 29.6], [18.4, 29.15], [7.6, 26.58], [1.7, 26.58]], tail: [[1.5, 40.5], [7.3, 44.75], [7.62, 45.1], [7.62, 46.88], [0.85, 44.7]],
    engines: [[6.45, 16.68, 22.4, 1.23]], fin: [37.7, 47, 0.3], tracks: [[4.9, 0.5], [9.6, 0.6], [13.2, 0.6]],
    flaps: [[[1.88, 25.3], [7.4, 25.3], [14.3, 26.95]], [[14.6, 28.1], [14.6, 27.15], [18.2, 28.1]], [[1.2, 43.4], [7.55, 46]]], slats: [[[2.6, 19.3], [4.9, 20.55]], [[7.9, 22.15], [18.1, 27.7]]], glass: [[0, 1.25], [0.7, 1.6], [1.25, 2.6], [1, 2.8], [0.55, 2.05], [0, 1.75]],
  },
  // A turboprop: straight wing across the top, two propellers in front of it, and the tailplane at the very end.
  AT76: {
    hull: [[0, 0], [0.6, 0.15], [0.95, 0.75], [1.18, 1.45], [1.36, 2.3], [1.43, 3.2], [1.43, 19], [1.22, 21.7], [0.6, 24.9], [0.36, 26.2], [0.24, 27], [0, 27.2]],
    wing: [[1.2, 11.13], [4.7, 11.13], [13.35, 11.8], [13.53, 12.1], [13.53, 13.37], [5, 13.8], [1.2, 13.8]], tail: [[0.2, 24.7], [3.3, 25.3], [3.6, 25.7], [3.65, 26.6], [0.2, 26.85]],
    engines: [[4.05, 8.5, 12.6, 0.55]], prop: [4.05, 9.07, 1.97], fin: [18.4, 27, 0.24], high: true,
    flaps: [[[0, 13.35], [5, 13.35], [9.8, 13.1]], [[10.1, 13.55], [10.1, 12.85], [13.5, 12.75]], [[0.35, 26.1], [3.6, 26.05]]], glass: [[0, 1], [0.75, 1.55], [1.22, 2.5], [0.95, 2.75], [0.5, 1.95], [0, 1.6]],
  },
  // The smallest jet: a rounded nose with large windows, engines close to the fuselage, and tips that bend up and back.
  E75L: {
    hull: [[0, 0], [0.45, 0.3], [0.8, 0.95], [1.16, 2], [1.36, 3], [1.47, 4.4], [1.5, 5.6], [1.5, 22], [1.36, 23.7], [1.12, 25.2], [0.85, 26.9], [0.55, 29.5], [0.25, 31.1], [0, 31.7]],
    wing: [[1.35, 11.5], [1.9, 12.2], [12.2, 17.3], [13.1, 17.95], [13.8, 19], [14.35, 21.1], [13.75, 20.2], [13, 19.35], [12, 18.76], [4.55, 16.65], [1.35, 16.65]], tail: [[0.75, 26.6], [1.2, 27.15], [4.7, 29.7], [4.95, 30.2], [5, 31.3], [0.5, 29.95]],
    engines: [[4.02, 10.45, 14, 0.78]], fin: [23.6, 31.5, 0.25], tracks: [[3.3, 0.6], [5.65, 0.6], [8.4, 0.6]],
    flaps: [[[1.5, 15.75], [4.5, 15.75], [9.1, 17.05]], [[9.4, 17.95], [9.4, 17.2], [11.9, 17.95]], [[0.7, 28.9], [4.95, 30.75]]], slats: [[[1.9, 12.75], [3.1, 13.35]], [[5, 14.3], [12.1, 17.8]]], glass: [[0, 1.65], [0.75, 1.95], [1.25, 3.05], [0.95, 3.3], [0.5, 2.6], [0, 2.35]],
  },
  // A long, slim wing with winglets that stand out as small hooks.
  A333: {
    hull: [[0, 0], [1.02, 0.95], [1.9, 3.3], [2.45, 5.9], [2.72, 8.2], [2.82, 10.5], [2.82, 42.2], [2.7, 46.5], [2.34, 49.8], [1.54, 55.6], [0.8, 61], [0.42, 62.7], [0, 63.2]],
    wing: [[2.6, 21.4], [3.55, 23], [28.87, 39.1], [30.15, 41.6], [30.15, 42.2], [28.9, 41.5], [8.57, 34.1], [2.6, 33.3]], tail: [[1.3, 55.6], [9, 61.3], [9.5, 62.1], [9.7, 63.7], [0.7, 60.95]],
    engines: [[9.37, 21.2, 28.6, 1.52]], fin: [51.4, 63.3, 0.4], tracks: [[7.46, 1.1], [10.88, 1.3], [14.21, 1.3], [17.65, 1.3]],
    flaps: [[[2.82, 32.4], [8.5, 33.1], [19.6, 37.1]], [[20.2, 38.3], [20.2, 37.3], [27.9, 40.5]], [[1.2, 59.7], [9.3, 62.9]]], slats: [[[4.4, 24.3], [8.4, 26.8]], [[10.6, 28.3], [28.7, 39.8]]], glass: [[0, 1.3], [0.85, 1.8], [1.55, 3.2], [1.2, 3.45], [0.6, 2.4], [0, 1.95]],
  },
  // Wing tips that curve back like a blade, and dark windows that wrap round the nose like a mask.
  A359: {
    hull: [[0, 0], [1.05, 1], [1.68, 2.8], [2.34, 5.3], [2.73, 7.7], [2.93, 10.4], [2.98, 12.5], [2.98, 49], [2.58, 53.2], [1.56, 58], [1.08, 60.4], [0.78, 63.7], [0.35, 65], [0, 65.4]],
    wing: [[2.8, 21.7], [3.5, 22.9], [4.4, 23.72], [29.06, 41.34], [30.8, 42.55], [31.75, 43.6], [32.2, 44.9], [32.4, 46.6], [31.5, 44.95], [30.5, 44.2], [29.12, 43.62], [20.3, 39.78], [13.8, 37], [10.37, 36.07], [8.1, 35.83], [2.8, 35.8]], tail: [[1.2, 58], [8.5, 63.8], [9.1, 64.8], [9.4, 66.8], [0.7, 63.8]],
    engines: [[10.5, 21.97, 29.6, 2]], fin: [54.5, 66.6, 0.42], tracks: [[7.86, 0.95], [12.75, 0.95], [17.02, 0.95]],
    flaps: [[[2.98, 34.4], [10.3, 34.4], [20.1, 38.4]], [[20.6, 39.8], [20.6, 38.8], [29, 42.6]], [[0.95, 62.1], [9, 66]]], slats: [[[5, 25], [9.6, 28.3]], [[11.7, 29.9], [28.9, 42]]], glass: [[0, 1.65], [1, 2.15], [2, 3.5], [1.7, 4.1], [0.7, 3], [0, 2.65]],
  },
  // A wing that sweeps back into a long curved point, and engines with a straight, broad front.
  B789: {
    hull: [[0, 0], [0.64, 0.3], [1.1, 1], [1.6, 2], [2.06, 3.5], [2.45, 5], [2.77, 7], [2.96, 9.2], [2.96, 46.2], [2.7, 49], [2.29, 52], [1.5, 55.5], [1.2, 57.5], [0.85, 59.5], [0.4, 61.2], [0, 62]],
    wing: [[2.8, 21.1], [3.5, 22.15], [5, 23.28], [26.5, 38.15], [28, 39.55], [29, 40.9], [29.75, 42.2], [30.05, 43.45], [29, 42.5], [27.5, 41.3], [26, 40.6], [14, 35.45], [12, 34.67], [10, 34.23], [7, 33.97], [2.8, 33.75]], tail: [[1.5, 53.7], [2.2, 54.4], [9.2, 60.4], [9.7, 61.2], [9.9, 62.75], [0.8, 59.55]],
    engines: [[9.85, 20.8, 27.8, 1.9]], fin: [50, 61.8, 0.4], tracks: [[8.8, 0.7], [14.6, 1.1], [18.9, 1.1]],
    flaps: [[[2.96, 32.4], [9.9, 32.65], [19.8, 36.6]], [[20.2, 37.95], [20.2, 36.95], [27.4, 40.1]], [[0.95, 58.1], [9.6, 61.7]]], slats: [[[4.6, 23.85], [7.9, 26.15]], [[11.8, 28.75], [26.4, 38.8]]], glass: [[0, 1.35], [0.9, 1.8], [1.65, 3.2], [1.35, 3.45], [0.65, 2.5], [0, 2.1]],
  },
  // The longest: very big engines, raked wing tips and a tail that ends in a blade.
  B77W: {
    hull: [[0, 0], [1, 0.75], [1.67, 2.1], [2.5, 4.5], [2.95, 7.2], [3.1, 9.6], [3.1, 55.2], [2.8, 59.4], [2.1, 64.2], [1.37, 68.6], [0.12, 73.2], [0, 73.4]],
    wing: [[2.9, 26.75], [31.35, 46.15], [32.4, 48.4], [32.4, 49.3], [30, 47.3], [23, 44.5], [11.2, 40.5], [8.2, 40.06], [2.9, 40.06]], tail: [[1.8, 63.9], [10.4, 71.3], [10.75, 72.1], [10.75, 73.9], [0.9, 70.3]],
    engines: [[9.61, 25.76, 32.8, 1.98]], fin: [58.8, 73, 0.35], tracks: [[8.4, 0.6], [13.9, 0.7], [19.3, 0.7]],
    flaps: [[[3.1, 38.9], [10.6, 38.9], [22.8, 43.2]], [[23.3, 44.6], [23.3, 43.5], [30.2, 46.3]], [[1.4, 68.6], [10.5, 73.3]]], slats: [[[3.8, 28.1], [7.6, 30.7]], [[11.7, 33.5], [30.9, 46.6]]], glass: [[0, 1.25], [0.95, 1.7], [1.75, 2.9], [1.4, 3.2], [0.65, 2.25], [0, 1.85]],
  },
  // The longest of all: four engines, a wing with sharply raked tips, and a cockpit far behind the nose.
  B748: {
    hull: [[0, 0], [0.62, 0.3], [1.12, 1], [1.72, 2.5], [2.12, 4], [2.52, 6], [2.8, 8], [3.02, 10], [3.25, 13.5], [3.25, 55.5], [3.07, 58], [2.75, 61], [2.25, 64], [1.7, 67.2], [1.15, 70.3], [0.7, 73.2], [0.25, 75.6], [0, 76.25]],
    wing: [[3, 22.4], [3.6, 24.2], [5, 26.12], [31, 49.26], [32, 50.3], [33, 51.9], [34.2, 54.2], [34.2, 55.35], [31, 53.14], [15, 43.85], [13, 42.84], [10, 41.45], [3, 39.25]], tail: [[2, 64.2], [2.6, 64.95], [11, 72.95], [11, 75.55], [0.7, 72.75]],
    engines: [[12.05, 27.15, 34, 1.72], [21.15, 35.25, 42.1, 1.72]], fin: [60.6, 75.9, 0.65], tracks: [[6.1, 1], [8.9, 1], [15, 1.5], [18.4, 1.7]],
    flaps: [[[3.25, 37.7], [10.6, 40], [21.7, 46.1]], [[22.3, 47.4], [22.3, 46.4], [31.1, 51.95]], [[1.2, 70.1], [9.4, 74.25], [9.4, 75.05]]], slats: [[[5.6, 27.5], [10.2, 31.7]], [[13.9, 35], [19.3, 39.95]], [[23, 43.25], [31, 50.15]]], glass: [[0, 4.4], [0.75, 4.7], [1.4, 6], [1.1, 6.3], [0.6, 5.3], [0, 5]],
  },
  // Four engines, a wing that is wider than the aircraft is long, a blunt nose and a tail as wide as a small jet.
  A388: {
    hull: [[0, 0], [1.2, 0.35], [1.95, 1.8], [2.45, 3.6], [2.95, 6], [3.37, 9.5], [3.57, 13.7], [3.57, 50.6], [3.2, 54.8], [2.63, 58], [2.15, 61.5], [1.78, 64.8], [1, 68.2], [0.3, 70.4], [0, 71.2]],
    wing: [[3.3, 18.1], [4.2, 19.3], [5.1, 20.66], [38.63, 46], [39.45, 46.9], [39.8, 48.5], [39.9, 52.07], [39.7, 50.84], [11.65, 39.05], [3.3, 36.9]], tail: [[2.2, 58.4], [2.95, 59.4], [14.1, 67.9], [14.8, 69.2], [15.2, 72.6], [0.9, 67.5]],
    engines: [[14.8, 22.23, 30, 1.92], [25.65, 29.94, 37.6, 1.92]], fin: [53.2, 72.7, 0.62], tracks: [[9.36, 0.9], [13.49, 1.4], [17.65, 2.2], [21.87, 2.1], [25.97, 2.5]],
    flaps: [[[3.7, 34.2], [11.6, 36], [25, 42.7]], [[26.6, 45.3], [26.6, 43.7], [34.9, 47.6], [34.9, 48.7]], [[1.9, 65.1], [14, 71]]], slats: [[[7.1, 23.2], [12.9, 27.5]], [[16.8, 30.4], [23.6, 35.6]], [[27.7, 38.7], [38.2, 46.6]]], glass: [[0, 1.6], [1.2, 2.2], [2.1, 3.6], [1.75, 3.95], [0.85, 2.9], [0, 2.35]],
  },
};

/** The same on the left, and a shape that begins and ends in the middle with its left half. */
const side = (list: P[]): P[] => list.map(([x, y]) => [-x, y]), whole = (list: P[]) => [...list, ...side(list.slice(1, -1)).reverse()], both = <T>(list: T[], other: (v: T) => T) => list.flatMap(v => [v, other(v)]);
/** Where a row of places passes this distance from the middle, or this far back from the nose. */
const cut = (list: P[], v: number, by: 0 | 1) => { const i = Math.max(1, list.findIndex((p, k) => k > 0 && (p[by] - v) * (list[k - 1][by] - v) <= 0)), [p, q] = [list[i - 1], list[i]], k = q[by] === p[by] ? 0 : clamp((v - p[by]) / (q[by] - p[by]), 0, 1); return p[1 - by] + (q[1 - by] - p[1 - by]) * k; };

export interface Drawing { /** The whole outline, to be filled. */ body: string; /** The same for small icons: engines and propellers larger than they are, or they would be lost, and nothing finer. */ small: string; /** Thin lines on it: where its parts meet, and its flaps. */ seams: string; /** Finer ones, for when it is drawn large. */ fine: string; /** The windows and the fin, to be filled. */ light: string }
/** The parts of an aircraft as SVG paths, nose up around the middle, in units of its length. All closed parts turn the same way, so that none cuts a hole in another. */
export function drawing({ hull, wing, tail, engines, prop, fin, tracks = [], high, flaps, slats = [], glass }: Look, lengthM: number): Drawing {
  const at = ([x, y]: P) => `${(x / lengthM).toFixed(4)} ${(y / lengthM - 0.5).toFixed(4)}`, line = (list: P[]) => `M${list.map(at).join('L')}`, mid = (p: P, q: P): P => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const turned = (list: P[]) => list.reduce((s, p, i) => { const q = list[(i + 1) % list.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) < 0 ? [...list].reverse() : list;
  const ring = (list: P[]) => `${line(turned(list))}Z`, soft = (list: P[]) => { const l = turned(list); return `M${at(mid(l[l.length - 1], l[0]))}${l.map((p, i) => `Q${at(p)} ${at(mid(p, l[(i + 1) % l.length]))}`).join('')}Z`; };
  const tip = wing.reduce((m, p, i) => p[0] > wing[m][0] ? i : m, 0), front = wing.slice(0, tip + 1), back = wing.slice(tip), wide = Math.max(...hull.map(p => p[0]));
  const engine = ([x, a, b, h]: Look['engines'][number]): P[] => { const l = b - a, half: P[] = prop ? [[0.12, a], [0.3, a + 0.35], [0.34, a + 0.7], [h * 0.9, a + 1.1], [h, a + 1.8], [h, b]] : [[h * 0.86, a], [h * 0.97, a + l * 0.14], [h, a + l * 0.34], [h * 0.95, a + l * 0.66], [h * 0.75, b]]; return [...half.map(([v, y]): P => [x + v, y]), ...half.reverse().map(([v, y]): P => [x - v, y])]; };
  const track = ([x, out]: P): P[] => { const y = cut(back, x, 0), w = Math.min(0.3, out * 0.3); return [[x - w, y - 0.8], [x + w, y - 0.8], [x + w * 0.8, y + out * 0.45], [x, y + out], [x - w * 0.8, y + out * 0.45]]; };
  const blades = ([x, y, r]: [number, number, number], thick = 0.16): P[] => [[x - r, y - thick], [x, y - thick * 0.4], [x + r, y - thick], [x + r, y + thick], [x, y + thick * 0.4], [x - r, y + thick]], [f0, f1, f] = fin, blade: P[] = [[0, f0], [f * 0.8, f0 + (f1 - f0) * 0.3], [f, f0 + (f1 - f0) * 0.5], [f * 0.5, f0 + (f1 - f0) * 0.8], [0, f1]];
  const outline = (parts: P[][]) => soft(whole(hull)) + both(parts, side).map(ring).join(''), joints: P[][] = high ? [[[0, wing[0][1]], [wide, wing[0][1]]], [[0, wing[wing.length - 1][1]], [wide, wing[wing.length - 1][1]]]] : [[[wide, cut(front, wide, 0)], [wide, cut(back, wide, 0)]]];
  joints.push([[cut(hull, tail[0][1] + 1, 1), tail[0][1] + 1], [cut(hull, tail[tail.length - 1][1], 1), tail[tail.length - 1][1]]], ...engines.flatMap(([x, a, b, h]): P[][] => [[[x - h, cut(front, x - h, 0)], [x + h, cut(front, x + h, 0)]], ...(prop ? [] : [[[x - h * 0.93, a + (b - a) * 0.1], [x + h * 0.93, a + (b - a) * 0.1]] as P[]])]));
  return { body: outline([wing, tail, ...engines.map(engine), ...tracks.map(track), ...(prop ? [blades(prop)] : [])]), small: outline([wing, tail, ...engines.map(([x, a, b, h]) => engine([x * 1.05, a - (b - a) * 0.22, b, h * 1.35])), ...(prop ? [blades([prop[0] * 1.05, prop[1] - 1, prop[2] * 1.15], 0.5)] : [])]), seams: both([...joints, ...flaps], side).map(line).join(''), fine: both(slats, side).map(line).join(''), light: ring(whole(glass)) + ring(whole(blade)) };
}
const known = new Map<string, Drawing>();
/** The drawing of a type. One without a look of its own is drawn as an A320. */
export function drawingOf(type: string) { let d = known.get(type); if (!d) { const look = LOOKS[type] ?? LOOKS.A320; known.set(type, d = drawing(look, Math.max(...[look.hull, look.wing, look.tail].flat().map(p => p[1])))); } return d; }
export const TYPES = Object.keys(LOOKS);

/** How long to draw an aircraft, in pixels: true to scale, but never too small to see its shape. `least` is for a jet the size of a 737; other types stay larger or smaller than that. */
export const sizeOf = ({ lengthM }: Performance, m: number, least: number) => Math.max(lengthM * m, least * Math.sqrt(lengthM / 38.5));
/** How far it reaches from its middle at that size. */
export const reachOf = ({ lengthM, spanM }: Performance, size: number) => size / 2 * Math.max(1, spanM / lengthM);

type Art = Record<keyof Drawing, Path2D>; const ready = new Map<string, Art>();
const art = (type: string) => { let a = ready.get(type); if (!a) { const d = drawingOf(type); ready.set(type, a = { body: new Path2D(d.body), small: new Path2D(d.small), seams: new Path2D(d.seams), fine: new Path2D(d.fine), light: new Path2D(d.light) }); } return a; };
/** Draws an aircraft around (x, y). edge: the color round it, `width` pixels wide. seams: the color of its details, which come up as it gets large enough for them. */
export function drawPlane(g: CanvasRenderingContext2D, type: string, x: number, y: number, heading: number, size: number, fill: string, { edge, width = 2.5, seams }: { edge?: string | null; width?: number; seams?: string } = {}) {
  const a = art(type), shape = size < 34 ? a.small : a.body, bold = edge ? clamp(1.1 - size / 36, 0, 0.7) : 0, show = clamp((size - 34) / 8, 0, 1); // small ones a little bolder, or their wings would be hair-thin
  g.save(); g.translate(x, y); g.rotate(heading * RAD); g.scale(size, size); g.lineJoin = g.lineCap = 'round';
  if (edge) { g.strokeStyle = edge; g.lineWidth = (width + bold) / size; g.stroke(shape); if (bold) { g.strokeStyle = fill; g.lineWidth = bold / size; g.stroke(shape); } }
  g.fillStyle = fill; g.fill(shape);
  if (seams && show) { g.strokeStyle = alpha(seams, 0.6 * show); g.fillStyle = alpha(seams, 0.75 * show); g.lineWidth = clamp(size / 75, 0.6, 1.5) / size; g.stroke(a.seams); g.fill(a.light); if (size > 70) g.stroke(a.fine); }
  g.restore();
}
