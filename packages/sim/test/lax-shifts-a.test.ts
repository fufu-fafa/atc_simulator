import { describe } from 'vitest';
import { plays, shifts } from './lax';

describe('Los Angeles’ first radar shifts', () => { for (const k of [0, 1, 2, 3]) plays(shifts[k]); });
