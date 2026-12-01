import { describe, expect, it } from 'vitest';
import { freeMinutesUntil } from './today';

const at = (hour: number, minute = 0) => new Date(Date.UTC(2026, 0, 1, hour, minute));
const entry = (start: Date, end: Date, allDay = false) => ({ start, end, allDay });

describe('freeMinutesUntil', () => {
  it('returns the full span with no entries', () => {
    expect(freeMinutesUntil([], at(9), at(21))).toBe(720);
  });

  it('counts overlapping entries once', () => {
    const entries = [entry(at(10), at(12)), entry(at(11), at(13))];
    expect(freeMinutesUntil(entries, at(9), at(21))).toBe(720 - 180);
  });

  it('clips an entry that started before now', () => {
    expect(freeMinutesUntil([entry(at(8), at(10))], at(9), at(21))).toBe(720 - 60);
  });

  it('counts an entry that started before the day as busy, clipped at now', () => {
    expect(freeMinutesUntil([entry(at(-1), at(1))], at(0, 30), at(21))).toBe(1230 - 30);
  });

  it('ignores all-day entries', () => {
    expect(freeMinutesUntil([entry(at(0), at(23), true)], at(9), at(21))).toBe(720);
  });

  it('returns 0 when now is after until', () => {
    expect(freeMinutesUntil([], at(22), at(21))).toBe(0);
  });
});
