import { describe } from 'vitest';
import { plays, shifts } from './lax';

describe('Thanksgiving Sunday on the radar', () => { for (const k of [7]) plays(shifts[k]); });
