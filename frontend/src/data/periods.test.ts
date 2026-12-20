import { describe, expect, it } from 'vitest';
import { dueKinds, evaluationId, lastSundayOf, monthRange, periodLabel, rangeFor, weekRange, yearRange } from './periods';

describe('periods', () => {
  it('finds the last Sunday of a month', () => {
    expect(lastSundayOf(2026, 12)).toBe('2026-12-27');
    expect(lastSundayOf(2027, 1)).toBe('2027-01-31');
    expect(lastSundayOf(2026, 11)).toBe('2026-11-29');
  });

  it('runs weeks Monday to Sunday', () => {
    expect(weekRange('2026-12-17')).toEqual({ start: '2026-12-14', end: '2026-12-20' });
    expect(weekRange('2026-12-20')).toEqual({ start: '2026-12-14', end: '2026-12-20' });
  });

  it('ends a month on its last Sunday and pushes later days to the next month', () => {
    expect(monthRange('2026-12-20')).toEqual({ start: '2026-11-30', end: '2026-12-27', year: 2026, month: 12 });
    expect(monthRange('2026-12-28')).toEqual({ start: '2026-12-28', end: '2027-01-31', year: 2027, month: 1 });
    expect(monthRange('2026-11-30').month).toBe(12);
  });

  it('ends a year on the last December Sunday', () => {
    expect(yearRange('2026-12-27').end).toBe('2026-12-27');
    expect(yearRange('2026-12-28')).toMatchObject({ year: 2027, end: '2027-12-26', start: '2026-12-28' });
  });

  it('says what is due on a day', () => {
    expect(dueKinds('2026-12-27')).toEqual(['week', 'month', 'year']);
    expect(dueKinds('2026-12-20')).toEqual(['week']);
    expect(dueKinds('2026-11-29')).toEqual(['week', 'month']);
    expect(dueKinds('2026-12-21')).toEqual([]);
  });

  it('builds ids, ranges and labels', () => {
    expect(evaluationId('week', '2026-12-20')).toBe('week:2026-12-20');
    expect(rangeFor('month', '2026-12-27')).toEqual({ start: '2026-11-30', end: '2026-12-27' });
    expect(periodLabel('week', '2026-12-14', '2026-12-20')).toBe('14 to 20 Dec 2026');
    expect(periodLabel('month', '2026-11-30', '2026-12-27')).toBe('December 2026');
    expect(periodLabel('year', '2025-12-29', '2026-12-27')).toBe('2026');
  });
});
