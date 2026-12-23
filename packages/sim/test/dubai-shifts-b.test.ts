import { describe } from 'vitest';
import { shifts } from './dubai';
import { plays } from './dubai-play';

describe('Dubai’s radar shifts with storms and the sea breeze', () => { for (const k of [4, 6]) plays(shifts[k]); });
