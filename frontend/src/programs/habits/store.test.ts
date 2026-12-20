import { describe, expect, it } from 'vitest';
import type { HabitDayRow, HabitRow } from '../../data/db';
import { habitsDoneOn } from './store';

const habits = [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as HabitRow[];

describe('habitsDoneOn', () => {
  it('counts only live habits completed in the day', () => {
    const day = { day: '2026-12-10', completed: ['a', 'c', 'gone'] } as HabitDayRow;
    expect(habitsDoneOn(habits, day)).toBe(2);
  });

  it('is zero without a day record', () => {
    expect(habitsDoneOn(habits, undefined)).toBe(0);
  });
});
