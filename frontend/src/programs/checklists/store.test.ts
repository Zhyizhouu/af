import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openScope } from '../../data/db';
import { createSession, nearestSession } from './store';

const jak = (iso: string) => new Date(`${iso}+07:00`);
const make = (dateTime: Date, courseCode: string) =>
  createSession({
    type: 'uas',
    dateTime,
    room: 'R1',
    courseCode,
    courseName: '',
    courseClass: '',
    items: [
      { section: 'a', label: 'one' },
      { section: 'a', label: 'two' },
    ],
  });

describe('nearestSession', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(jak('2026-12-10T23:00:00'));
    await openScope(`test-${Math.random().toString(36).slice(2)}`);
  });
  afterEach(() => vi.useRealTimers());

  it('returns null with no sessions', async () => {
    expect(await nearestSession(jak('2026-12-10T23:00:00'), { todayOnly: false })).toBeNull();
  });

  it('picks the nearest session, and today-only skips tomorrow', async () => {
    await make(jak('2026-12-10T20:00:00'), 'TODAY');
    await make(jak('2026-12-11T00:30:00'), 'NEXT');
    const now = jak('2026-12-10T23:00:00');
    const any = await nearestSession(now, { todayOnly: false });
    expect(any?.session.courseCode).toBe('NEXT');
    const today = await nearestSession(now, { todayOnly: true });
    expect(today?.session.courseCode).toBe('TODAY');
    expect(today).toMatchObject({ done: 0, total: 2 });
  });

  it('is null today-only when only tomorrow has a session', async () => {
    await make(jak('2026-12-11T00:30:00'), 'NEXT');
    expect(await nearestSession(jak('2026-12-10T23:00:00'), { todayOnly: true })).toBeNull();
  });
});
