import { describe } from 'vitest';
import { shifts } from './dubai';
import { plays } from './dubai-play';

describe('Dubai’s first radar shifts, and fog', () => { for (const k of [0, 1, 2, 3, 5]) plays(shifts[k]); });
