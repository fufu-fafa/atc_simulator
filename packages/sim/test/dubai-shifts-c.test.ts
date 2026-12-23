import { describe } from 'vitest';
import { shifts } from './dubai';
import { plays } from './dubai-play';

describe('Dubai’s midnight wave on the radar', () => plays(shifts[7]));
