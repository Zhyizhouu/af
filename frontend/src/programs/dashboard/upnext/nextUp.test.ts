import { describe, expect, it } from 'vitest';
import type { AgendaEntry } from '../../../data/agenda';
import { countdown, noteLine, pickNextUp } from './nextUp';

const jak = (iso: string) => new Date(`${iso}+07:00`);
const entry = (id: string, start: string, end: string, extra: Partial<AgendaEntry> = {}): AgendaEntry => ({
  kind: 'event',
  id,
  title: id,
  subtitle: '',
  start: jak(start),
  end: jak(end),
  allDay: false,
  category: '',
  finished: false,
  reminderMinutes: 0,
  ...extra,
});

const now = jak('2026-12-01T10:00:00');

describe('pickNextUp', () => {
  it('separates the current entry from the next and the one after', () => {
    const list = [
      entry('c', '2026-12-01T09:30:00', '2026-12-01T10:30:00'),
      entry('n', '2026-12-01T11:00:00', '2026-12-01T12:00:00'),
      entry('t', '2026-12-01T13:00:00', '2026-12-01T14:00:00'),
    ];
    const pick = pickNextUp(list, now);
    expect(pick.current?.id).toBe('c');
    expect(pick.next?.id).toBe('n');
    expect(pick.then?.id).toBe('n');
  });

  it('then follows next when nothing is current', () => {
    const list = [
      entry('n', '2026-12-01T11:00:00', '2026-12-01T12:00:00'),
      entry('t', '2026-12-01T13:00:00', '2026-12-01T14:00:00'),
    ];
    const pick = pickNextUp(list, now);
    expect(pick.current).toBeNull();
    expect(pick.then?.id).toBe('t');
  });

  it('skips finished and all-day entries', () => {
    const list = [
      entry('f', '2026-12-01T10:30:00', '2026-12-01T11:00:00', { finished: true }),
      entry('a', '2026-12-01T10:30:00', '2026-12-01T11:00:00', { allDay: true }),
      entry('n', '2026-12-01T11:00:00', '2026-12-01T12:00:00'),
    ];
    const pick = pickNextUp(list, now);
    expect(pick.next?.id).toBe('n');
    expect(pick.then).toBeNull();
  });

  it('never treats a point session as current', () => {
    const pick = pickNextUp([entry('p', '2026-12-01T10:00:00', '2026-12-01T10:00:00')], now);
    expect(pick.current).toBeNull();
    expect(pick.next).toBeNull();
  });
});

describe('countdown', () => {
  const at = (start: string) => entry('x', start, '2026-12-03T23:00:00');

  it('live shows Now until the end', () => {
    expect(countdown(entry('x', '2026-12-01T09:00:00', '2026-12-01T10:30:00'), now, true)).toEqual({
      pre: '',
      num: 'Now',
      post: 'until 10:30',
      lead: 'On now',
    });
  });

  it('under a minute', () => {
    expect(countdown(at('2026-12-01T10:00:30'), now, false)).toMatchObject({
      pre: 'in',
      num: 'under a minute',
      post: '',
      lead: 'Starting soon',
    });
  });

  it('minutes, with the lead switching at five', () => {
    expect(countdown(at('2026-12-01T10:12:00'), now, false)).toEqual({ pre: 'in', num: '12', post: 'min', lead: 'Next up' });
    expect(countdown(at('2026-12-01T10:05:00'), now, false).lead).toBe('Starting soon');
    expect(countdown(at('2026-12-01T10:06:00'), now, false).lead).toBe('Next up');
  });

  it('the 59 and 60 minute edge', () => {
    expect(countdown(at('2026-12-01T10:59:00'), now, false)).toMatchObject({ num: '59', post: 'min' });
    expect(countdown(at('2026-12-01T11:00:00'), now, false)).toMatchObject({ num: '1h', post: '' });
  });

  it('hours and minutes', () => {
    expect(countdown(at('2026-12-01T12:25:00'), now, false)).toMatchObject({ pre: 'in', num: '2h 25', post: 'min' });
  });

  it('a later day shows the clock and Tomorrow or the date', () => {
    expect(countdown(at('2026-12-02T08:30:00'), now, false)).toMatchObject({ pre: '', num: '08:30', post: 'Tomorrow' });
    const later = countdown(at('2026-12-03T08:30:00'), now, false);
    expect(later.num).toBe('08:30');
    expect(later.post).not.toBe('Tomorrow');
    expect(later.post).toContain('3');
  });
});

describe('noteLine', () => {
  it('returns the first non-empty trimmed line', () => {
    expect(noteLine(entry('x', '2026-12-01T11:00:00', '2026-12-01T12:00:00', { subtitle: '\n  bring laptop  \nsecond' }))).toBe('bring laptop');
    expect(noteLine(entry('x', '2026-12-01T11:00:00', '2026-12-01T12:00:00'))).toBe('');
  });
});
