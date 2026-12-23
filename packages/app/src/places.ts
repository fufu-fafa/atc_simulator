// The airports there are to work at: each with its map, its rules and its shifts.
import { GroundNet, loadAirport, type Airport, type AirportData, type ArrivalData, type Fleet, type GroundData, type ShiftData, type TowerRules, type TowerShiftData } from '../../sim/src';
import { LESSONS, type Lesson } from './lessons';
import a320 from '../../../data/aircraft/a320.json';
import a333 from '../../../data/aircraft/a333.json';
import a359 from '../../../data/aircraft/a359.json';
import a388 from '../../../data/aircraft/a388.json';
import at76 from '../../../data/aircraft/at76.json';
import b738 from '../../../data/aircraft/b738.json';
import b77w from '../../../data/aircraft/b77w.json';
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
];
export const fleet: Fleet = { A320: a320, B738: b738, AT76: at76, A333: a333, A359: a359, B77W: b77w, A388: a388 };
