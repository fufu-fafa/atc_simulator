// Flat map in nautical miles around the airport: x is east, y is north. Angles are degrees true.
export type Point = { x: number; y: number };
export const NM_M = 1852, NM_FT = 6076.12, RAD = Math.PI / 180;

export function projection(lat0: number, lon0: number) {
  // Length of one degree at this latitude on the WGS84 ellipsoid, in NM.
  const c = Math.cos(lat0 * RAD), s2 = Math.sin(lat0 * RAD) ** 2, e2 = 0.00669438, a = 6378137;
  const perLat = (a * (1 - e2)) / (1 - e2 * s2) ** 1.5 * RAD / NM_M;
  const perLon = (a * c) / Math.sqrt(1 - e2 * s2) * RAD / NM_M;
  return {
    toXY: (lat: number, lon: number): Point => ({ x: (lon - lon0) * perLon, y: (lat - lat0) * perLat }),
    toLatLon: (p: Point): [number, number] => [lat0 + p.y / perLat, lon0 + p.x / perLon],
  };
}
export const norm360 = (d: number) => ((d % 360) + 360) % 360;
/** Shortest signed turn from a to b, -180..180. */
export const turn = (a: number, b: number) => norm360(b - a + 180) - 180;
export const bearing = (a: Point, b: Point) => norm360(Math.atan2(b.x - a.x, b.y - a.y) / RAD);
export const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
export const move = (p: Point, deg: number, nm: number): Point => ({ x: p.x + Math.sin(deg * RAD) * nm, y: p.y + Math.cos(deg * RAD) * nm });
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
