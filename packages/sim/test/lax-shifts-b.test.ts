import { describe } from 'vitest';
import { plays, shifts } from './lax';

describe('Los Angeles in the marine layer and over the ocean', () => { for (const k of [4, 5]) plays(shifts[k]); });
