import { describe } from 'vitest';
import { plays, shifts } from './lax';

describe('the Santa Ana wind on the radar', () => { for (const k of [6]) plays(shifts[k]); });
