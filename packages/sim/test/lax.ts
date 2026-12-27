// What the tests about Los Angeles share.
import airportData from '../../../data/airports/klax/airport.json';
import arrivals from '../../../data/airports/klax/arrivals.json';
import groundData from '../../../data/airports/klax/ground.json';
import towerRules from '../../../data/airports/klax/tower.json';
import { GroundNet, loadAirport, type AirportData, type ArrivalData, type Fleet, type GroundData, type Performance, type ShiftData, type TowerRules, type TowerShiftData } from '../src';
import { playsAt } from './play';

const files = import.meta.glob('../../../data/scenarios/lax/*.json', { eager: true, import: 'default' }) as Record<string, unknown>, all = (kind: string) => Object.keys(files).filter(f => f.includes(`/${kind}`)).sort().map(f => files[f]);
const types = import.meta.glob('../../../data/aircraft/{a21n,a320,a333,a359,a388,b738,b748,b752,b77w,b789,e75l}.json', { eager: true, import: 'default' }) as Record<string, Performance>;
export const airport = loadAirport(airportData as AirportData, arrivals as unknown as ArrivalData), net = new GroundNet(groundData as unknown as GroundData, airport), rules = towerRules as TowerRules;
export const fleet: Fleet = Object.fromEntries(Object.values(types).map(p => [p.type, p]));
export const shifts = all('shift') as ShiftData[], towers = all('tower') as TowerShiftData[], grounds = all('ground') as TowerShiftData[];
export const plays = playsAt({ airport, net, rules, fleet });
export { nearest } from './play';
