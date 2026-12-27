// The airports there are to work at: each with its map, its rules and its shifts.
import { GroundNet, loadAirport, type Airport, type AirportData, type ArrivalData, type Fleet, type GroundData, type ShiftData, type TowerRules, type TowerShiftData } from '../../sim/src';
import { LESSONS, type Lesson } from './lessons';
import a21n from '../../../data/aircraft/a21n.json';
import a320 from '../../../data/aircraft/a320.json';
import a333 from '../../../data/aircraft/a333.json';
import a359 from '../../../data/aircraft/a359.json';
import a388 from '../../../data/aircraft/a388.json';
import at76 from '../../../data/aircraft/at76.json';
import b738 from '../../../data/aircraft/b738.json';
import b748 from '../../../data/aircraft/b748.json';
import b752 from '../../../data/aircraft/b752.json';
import b77w from '../../../data/aircraft/b77w.json';
import b789 from '../../../data/aircraft/b789.json';
import e75l from '../../../data/aircraft/e75l.json';
import cgkAirport from '../../../data/airports/wiii/airport.json';
import cgkArrivals from '../../../data/airports/wiii/arrivals.json';
import cgkCoast from '../../../data/airports/wiii/coast.json';
import cgkGround from '../../../data/airports/wiii/ground.json';
import cgkTower from '../../../data/airports/wiii/tower.json';
import dxbAirport from '../../../data/airports/omdb/airport.json';
import dxbArrivals from '../../../data/airports/omdb/arrivals.json';
import dxbCoast from '../../../data/airports/omdb/coast.json';
import dxbGround from '../../../data/airports/omdb/ground.json';
import dxbTower from '../../../data/airports/omdb/tower.json';
import laxAirport from '../../../data/airports/klax/airport.json';
import laxArrivals from '../../../data/airports/klax/arrivals.json';
import laxCoast from '../../../data/airports/klax/coast.json';
import laxGround from '../../../data/airports/klax/ground.json';
import laxTower from '../../../data/airports/klax/tower.json';
import cgk1 from '../../../data/scenarios/shift1.json';
import cgk2 from '../../../data/scenarios/shift2.json';
import cgk3 from '../../../data/scenarios/shift3.json';
import cgk4 from '../../../data/scenarios/shift4.json';
import cgk5 from '../../../data/scenarios/shift5.json';
import cgk6 from '../../../data/scenarios/shift6.json';
import cgk7 from '../../../data/scenarios/shift7.json';
import cgk8 from '../../../data/scenarios/shift8.json';
import cgkT1 from '../../../data/scenarios/tower1.json';
import cgkT2 from '../../../data/scenarios/tower2.json';
import cgkT3 from '../../../data/scenarios/tower3.json';
import cgkT4 from '../../../data/scenarios/tower4.json';
import cgkT5 from '../../../data/scenarios/tower5.json';
import cgkG1 from '../../../data/scenarios/ground1.json';
import cgkG2 from '../../../data/scenarios/ground2.json';
import cgkG3 from '../../../data/scenarios/ground3.json';
import cgkG4 from '../../../data/scenarios/ground4.json';
import dxb1 from '../../../data/scenarios/dxb/shift1.json';
import dxb2 from '../../../data/scenarios/dxb/shift2.json';
import dxb3 from '../../../data/scenarios/dxb/shift3.json';
import dxb4 from '../../../data/scenarios/dxb/shift4.json';
import dxb5 from '../../../data/scenarios/dxb/shift5.json';
import dxb6 from '../../../data/scenarios/dxb/shift6.json';
import dxb7 from '../../../data/scenarios/dxb/shift7.json';
import dxb8 from '../../../data/scenarios/dxb/shift8.json';
import dxbT1 from '../../../data/scenarios/dxb/tower1.json';
import dxbT2 from '../../../data/scenarios/dxb/tower2.json';
import dxbT3 from '../../../data/scenarios/dxb/tower3.json';
import dxbT4 from '../../../data/scenarios/dxb/tower4.json';
import dxbT5 from '../../../data/scenarios/dxb/tower5.json';
import dxbG1 from '../../../data/scenarios/dxb/ground1.json';
import dxbG2 from '../../../data/scenarios/dxb/ground2.json';
import dxbG3 from '../../../data/scenarios/dxb/ground3.json';
import dxbG4 from '../../../data/scenarios/dxb/ground4.json';
import lax1 from '../../../data/scenarios/lax/shift1.json';
import lax2 from '../../../data/scenarios/lax/shift2.json';
import lax3 from '../../../data/scenarios/lax/shift3.json';
import lax4 from '../../../data/scenarios/lax/shift4.json';
import lax5 from '../../../data/scenarios/lax/shift5.json';
import lax6 from '../../../data/scenarios/lax/shift6.json';
import lax7 from '../../../data/scenarios/lax/shift7.json';
import lax8 from '../../../data/scenarios/lax/shift8.json';
import laxT1 from '../../../data/scenarios/lax/tower1.json';
import laxT2 from '../../../data/scenarios/lax/tower2.json';
import laxT3 from '../../../data/scenarios/lax/tower3.json';
import laxT4 from '../../../data/scenarios/lax/tower4.json';
import laxT5 from '../../../data/scenarios/lax/tower5.json';
import laxG1 from '../../../data/scenarios/lax/ground1.json';
import laxG2 from '../../../data/scenarios/lax/ground2.json';
import laxG3 from '../../../data/scenarios/lax/ground3.json';
import laxG4 from '../../../data/scenarios/lax/ground4.json';

/** Commands to show as examples, in the way they are typed here. */
interface Examples { flight: string; heading: number; feet: number; fix: string; runway: string; cross: string; route: string }
export interface Place {
  /** In saved scores and shifts. */ id: string; airport: Airport; coast: number[][][]; ground: GroundData; rules: TowerRules;
  shifts: ShiftData[]; towers: TowerShiftData[]; grounds: TowerShiftData[]; /** The tutorial, where there is one. */ lessons: Lesson[]; /** What sets it apart, for the menu. */ about: string; examples: Examples;
  /** The taxiway network, put together when it is first needed. */ readonly net: GroundNet;
}
function place(id: string, about: string, examples: Examples, data: AirportData, arrivals: unknown, coast: number[][][], ground: unknown, rules: unknown, shifts: unknown[], towers: unknown[], grounds: unknown[], lessons: Lesson[] = []): Place {
  const airport = loadAirport(data, arrivals as ArrivalData); let net: GroundNet | null = null;
  return { id, about, examples, airport, coast, ground: ground as GroundData, rules: rules as TowerRules, shifts: shifts as ShiftData[], towers: towers as TowerShiftData[], grounds: grounds as TowerShiftData[], lessons, get net() { return net ??= new GroundNet(ground as GroundData, airport); } };
}
export const PLACES: Place[] = [
  place('cgk', 'Three runways, far enough apart to work two sides at once.', { flight: 'GIA412', heading: 230, feet: 3000, fix: 'DKI', runway: '25L', cross: 'X25R', route: 'NC4 NP2 N1' },
    cgkAirport, cgkArrivals, cgkCoast, cgkGround, cgkTower, [cgk1, cgk2, cgk3, cgk4, cgk5, cgk6, cgk7, cgk8], [cgkT1, cgkT2, cgkT3, cgkT4, cgkT5], [cgkG1, cgkG2, cgkG3, cgkG4], LESSONS),
  place('dxb', 'Two runways side by side, one stream of A380s and 777s.', { flight: 'UAE412', heading: 280, feet: 2000, fix: 'GIRGO', runway: '30L', cross: 'X30R', route: 'Z L4 M M14A' },
    dxbAirport, dxbArrivals, dxbCoast, dxbGround, dxbTower, [dxb1, dxb2, dxb3, dxb4, dxb5, dxb6, dxb7, dxb8], [dxbT1, dxbT2, dxbT3, dxbT4, dxbT5], [dxbG1, dxbG2, dxbG3, dxbG4]),
  place('lax', 'Four runways in two pairs, one lands and one takes off on each side.', { flight: 'AAL412', heading: 250, feet: 3000, fix: 'BASET', runway: '25L', cross: 'X24L', route: 'D9 E E7' },
    laxAirport, laxArrivals, laxCoast, laxGround, laxTower, [lax1, lax2, lax3, lax4, lax5, lax6, lax7, lax8], [laxT1, laxT2, laxT3, laxT4, laxT5], [laxG1, laxG2, laxG3, laxG4]),
];
export const fleet: Fleet = { A320: a320, A21N: a21n, B738: b738, B752: b752, AT76: at76, E75L: e75l, A333: a333, A359: a359, B789: b789, B77W: b77w, B748: b748, A388: a388 };
