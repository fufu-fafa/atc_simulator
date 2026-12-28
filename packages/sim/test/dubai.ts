// What the tests about Dubai share.
import airportData from '../../../data/airports/omdb/airport.json';
import arrivals from '../../../data/airports/omdb/arrivals.json';
import groundData from '../../../data/airports/omdb/ground.json';
import towerRules from '../../../data/airports/omdb/tower.json';
import a320 from '../../../data/aircraft/a320.json';
import b738 from '../../../data/aircraft/b738.json';
import a333 from '../../../data/aircraft/a333.json';
import a359 from '../../../data/aircraft/a359.json';
import b77w from '../../../data/aircraft/b77w.json';
import a388 from '../../../data/aircraft/a388.json';
import { GroundNet, loadAirport, type CrewExtra, type Fleet, type GroundData, type ShiftData, type TowerRules, type TowerShiftData } from '../src';

const files = import.meta.glob('../../../data/scenarios/dxb/*.json', { eager: true, import: 'default' }) as Record<string, unknown>, all = (kind: string) => Object.keys(files).filter(f => f.includes(`/${kind}`)).sort().map(f => files[f]);
export const airport = loadAirport(airportData, arrivals), net = new GroundNet(groundData as unknown as GroundData, airport), rules = towerRules as TowerRules;
export const fleet: Fleet = { A320: a320, B738: b738, A333: a333, A359: a359, B77W: b77w, A388: a388 };
export const shifts = all('shift') as ShiftData[], towers = all('tower') as TowerShiftData[], grounds = all('ground') as TowerShiftData[], crews = all('crew')[0] as Record<string, CrewExtra>;
export { nearest } from './play';
