import { describe, expect, it } from 'vitest';
import type { AgendaEntry } from './agenda';
import {
  defaultLedgerSettings,
  PROCTOR_MINUTES_MAX,
  PROCTOR_MINUTES_MIN,
  entrySpan,
  isCurrencyCode,
  ledgerTotals,
  monthKeyOf,
  planForDay,
  readLedgerSettings,
  workKindOf,
  workSessionsForMonth,
  type LedgerSettings,
} from './ledger';

const at = (jakarta: string) => new Date(`${jakarta}:00+07:00`);

const entry = (over: Partial<AgendaEntry> & { start: Date }): AgendaEntry => ({
  kind: 'event',
  id: 'e',
  title: 'Event',
  subtitle: '',
  end: over.start,
  allDay: false,
  category: '',
  finished: false,
  reminderMinutes: 0,
  ...over,
});

const proctor = (id: string, jakarta: string) =>
  entry({ kind: 'session', id, title: 'Exam · Room 1', start: at(jakarta), end: at(jakarta) });

const lab = (id: string, from: string, to: string, over: Partial<AgendaEntry> = {}) =>
  entry({ id, title: 'Teaching: Algo', start: at(from), end: at(to), ...over });

describe('workKindOf', () => {
  it('maps sessions to proctor', () => {
    expect(workKindOf(proctor('p', '2026-11-10T09:00'))).toBe('proctor');
  });

  it('detects TA by Teaching prefix, ignoring case and padding', () => {
    expect(workKindOf(lab('a', '2026-11-10T09:00', '2026-11-10T11:00'))).toBe('ta');
    expect(workKindOf(entry({ title: '  teaching: Lab', start: at('2026-11-10T09:00') }))).toBe('ta');
  });

  it('detects TA by Work or work category', () => {
    expect(workKindOf(entry({ category: 'Work', start: at('2026-11-10T09:00') }))).toBe('ta');
    expect(workKindOf(entry({ category: 'work', start: at('2026-11-10T09:00') }))).toBe('ta');
  });

  it('ignores other events, tasks and all-day events', () => {
    expect(workKindOf(entry({ title: 'Lunch', start: at('2026-11-10T12:00') }))).toBeNull();
    expect(workKindOf(entry({ kind: 'task', category: 'work', start: at('2026-11-10T12:00') }))).toBeNull();
    expect(workKindOf(lab('a', '2026-11-10T00:00', '2026-11-11T00:00', { allDay: true }))).toBeNull();
    expect(workKindOf(entry({ kind: 'session', allDay: true, start: at('2026-11-10T09:00') }))).toBeNull();
  });
});

describe('monthKeyOf', () => {
  it('uses Jakarta time', () => {
    expect(monthKeyOf(at('2026-11-30T23:30'))).toBe('2026-11');
    expect(monthKeyOf(at('2026-12-01T00:10'))).toBe('2026-12');
  });
});

describe('workSessionsForMonth', () => {
  const agenda = [
    lab('late', '2026-11-30T23:30', '2026-12-01T00:30'),
    proctor('p1', '2026-11-05T09:00'),
    lab('ta1', '2026-11-03T13:00', '2026-11-03T15:30'),
    lab('dec', '2026-12-01T00:10', '2026-12-01T02:10'),
    entry({ id: 'x', title: 'Lunch', start: at('2026-11-04T12:00') }),
    lab('allday', '2026-11-06T00:00', '2026-11-07T00:00', { allDay: true }),
  ];
  const now = at('2026-11-05T10:00');

  it('keeps the Jakarta month, oldest first', () => {
    const sessions = workSessionsForMonth(agenda, '2026-11', now, defaultLedgerSettings);
    expect(sessions.map((s) => s.id)).toEqual(['ta1', 'p1', 'late']);
    expect(workSessionsForMonth(agenda, '2026-12', now, defaultLedgerSettings).map((s) => s.id)).toEqual(['dec']);
  });

  it('gives proctor sessions the configured duration', () => {
    const settings = { ...defaultLedgerSettings, proctorMinutes: 90 };
    const p = workSessionsForMonth(agenda, '2026-11', now, settings).find((s) => s.id === 'p1')!;
    expect(p.minutes).toBe(90);
    expect(p.end).toEqual(at('2026-11-05T10:30'));
  });

  it('uses the entry end for TA and splits logged from pending', () => {
    const sessions = workSessionsForMonth(agenda, '2026-11', now, defaultLedgerSettings);
    const ta = sessions.find((s) => s.id === 'ta1')!;
    expect(ta.minutes).toBe(150);
    expect(ta.logged).toBe(true);
    expect(sessions.find((s) => s.id === 'p1')!.logged).toBe(false);
    expect(workSessionsForMonth(agenda, '2026-11', at('2026-11-05T11:00'), defaultLedgerSettings).find((s) => s.id === 'p1')!.logged).toBe(true);
  });

  it('treats an end before the start as a point in time, never negative', () => {
    const odd = [lab('odd', '2026-11-03T15:00', '2026-11-03T14:00')];
    expect(workSessionsForMonth(odd, '2026-11', now, defaultLedgerSettings)[0]!.minutes).toBe(30);
  });
});

describe('ledgerTotals', () => {
  const agenda = [
    proctor('p1', '2026-11-02T09:00'),
    proctor('p2', '2026-11-03T09:00'),
    proctor('p3', '2026-11-20T09:00'),
    lab('t1', '2026-11-04T13:00', '2026-11-04T15:00'),
    lab('t2', '2026-11-05T13:00', '2026-11-05T14:30'),
  ];
  const now = at('2026-11-10T00:00');
  const sessions = workSessionsForMonth(agenda, '2026-11', now, defaultLedgerSettings);
  const rated: LedgerSettings = {
    ...defaultLedgerSettings,
    rates: { proctor: { amount: 100, per: 'session' }, ta: { amount: 60, per: 'hour' } },
  };

  it('sums minutes and counts per kind and state', () => {
    const totals = ledgerTotals(sessions, defaultLedgerSettings);
    expect(totals.loggedMinutes).toEqual({ proctor: 240, ta: 210 });
    expect(totals.pendingMinutes).toEqual({ proctor: 120, ta: 0 });
    expect(totals.loggedSessions).toEqual({ proctor: 2, ta: 2 });
    expect(totals.pendingSessions).toEqual({ proctor: 1, ta: 0 });
  });

  it('pays logged sessions per session and per hour', () => {
    expect(ledgerTotals(sessions, rated).pay).toEqual({ amount: 2 * 100 + 3.5 * 60, currency: 'IDR', missingRates: [] });
  });

  it('lists kinds with logged sessions but no rate', () => {
    const half = { ...rated, rates: { ...rated.rates, ta: null } };
    expect(ledgerTotals(sessions, half).pay).toEqual({ amount: 200, currency: 'IDR', missingRates: ['ta'] });
  });

  it('has no pay without any applicable rate', () => {
    expect(ledgerTotals(sessions, defaultLedgerSettings).pay).toBeNull();
    expect(ledgerTotals([], rated).pay).toBeNull();
  });

  it('ignores rates of kinds with only pending sessions', () => {
    const pendingOnly = workSessionsForMonth([proctor('p', '2026-11-20T09:00')], '2026-11', now, rated);
    expect(ledgerTotals(pendingOnly, rated).pay).toBeNull();
  });
});

describe('planForDay', () => {
  const day = '2026-11-10';
  const agenda = [
    proctor('p', '2026-11-10T08:00'),
    lab('t', '2026-11-10T13:00', '2026-11-10T14:00'),
    entry({ id: 'pt', title: 'Call', start: at('2026-11-10T16:00') }),
    entry({ id: 'ad', title: 'Holiday', allDay: true, start: at('2026-11-10T00:00'), end: at('2026-11-11T00:00') }),
    lab('other', '2026-11-11T13:00', '2026-11-11T15:00'),
  ];
  const todo = (over: Partial<{ day: string; time: string | null; checked: boolean; deleted: boolean }>) => ({
    day,
    time: '10:00',
    checked: false,
    deleted: false,
    ...over,
  });

  it('plans entries and timed to-dos, skipping all-day and other days', () => {
    const plan = planForDay(agenda, [todo({}), todo({ time: null }), todo({ deleted: true }), todo({ day: '2026-11-11' })], day, at('2026-11-10T07:00'), defaultLedgerSettings);
    expect(plan).toEqual({ plannedMinutes: 120 + 60 + 30 + 30, signedMinutes: 0 });
  });

  it('signs entries that have ended and checked timed to-dos', () => {
    const now = at('2026-11-10T14:30');
    const open = planForDay(agenda, [todo({})], day, now, defaultLedgerSettings);
    expect(open.signedMinutes).toBe(120 + 60);
    const done = planForDay(agenda, [todo({ checked: true })], day, now, defaultLedgerSettings);
    expect(done.signedMinutes).toBe(120 + 60 + 30);
    expect(done.plannedMinutes).toBe(open.plannedMinutes);
  });

  it('uses the configured proctor length', () => {
    const plan = planForDay(agenda, [], day, at('2026-11-10T09:00'), { ...defaultLedgerSettings, proctorMinutes: 60 });
    expect(plan.signedMinutes).toBe(60);
  });
});

describe('ledger bounds', () => {
  it('exports the proctor minute bounds and accepts them', () => {
    expect([PROCTOR_MINUTES_MIN, PROCTOR_MINUTES_MAX]).toEqual([15, 480]);
    expect(readLedgerSettings({ proctorMinutes: 15 }).proctorMinutes).toBe(15);
    expect(readLedgerSettings({ proctorMinutes: 480 }).proctorMinutes).toBe(480);
    expect(readLedgerSettings({ proctorMinutes: 14 }).proctorMinutes).toBe(120);
  });

  it('isCurrencyCode accepts three capital letters only', () => {
    expect(isCurrencyCode('USD')).toBe(true);
    expect(isCurrencyCode('usd')).toBe(false);
    expect(isCurrencyCode('US')).toBe(false);
    expect(isCurrencyCode(5)).toBe(false);
  });
});

describe('readLedgerSettings', () => {
  it('falls back to defaults for junk', () => {
    expect(readLedgerSettings(undefined)).toEqual(defaultLedgerSettings);
    expect(readLedgerSettings('x')).toEqual(defaultLedgerSettings);
  });

  it('accepts a valid value', () => {
    const value = {
      proctorMinutes: 90,
      currency: 'USD',
      rates: { proctor: { amount: 0, per: 'session' }, ta: { amount: 12.5, per: 'hour' } },
    };
    expect(readLedgerSettings(value)).toEqual(value);
  });

  it('rejects bad values field by field', () => {
    const read = readLedgerSettings({
      proctorMinutes: 5,
      currency: 'rupiah',
      rates: { proctor: { amount: -1, per: 'session' }, ta: { amount: 10, per: 'day' } },
    });
    expect(read).toEqual(defaultLedgerSettings);
    expect(readLedgerSettings({ proctorMinutes: 90.5 }).proctorMinutes).toBe(120);
    expect(readLedgerSettings({ proctorMinutes: 500 }).proctorMinutes).toBe(120);
    expect(readLedgerSettings({ currency: 'usd' }).currency).toBe('IDR');
    expect(readLedgerSettings({ rates: { ta: { amount: Infinity, per: 'hour' } } }).rates.ta).toBeNull();
  });

  it('keeps good fields next to bad ones', () => {
    const read = readLedgerSettings({
      proctorMinutes: 60,
      currency: 'rupiah',
      rates: { proctor: { amount: 5, per: 'hour' }, ta: { amount: -2, per: 'hour' } },
    });
    expect(read.proctorMinutes).toBe(60);
    expect(read.currency).toBe('IDR');
    expect(read.rates).toEqual({ proctor: { amount: 5, per: 'hour' }, ta: null });
  });
});

describe('entrySpan', () => {
  it('uses the proctor length, the own end, or 30 minutes for a point', () => {
    const settings = { ...defaultLedgerSettings, proctorMinutes: 90 };
    expect(entrySpan(proctor('p', '2026-11-10T08:00'), settings).minutes).toBe(90);
    expect(entrySpan(lab('t', '2026-11-10T13:00', '2026-11-10T14:15'), settings).minutes).toBe(75);
    const point = entrySpan(lab('z', '2026-11-10T13:00', '2026-11-10T13:00'), settings);
    expect(point.minutes).toBe(30);
    expect(point.end).toEqual(at('2026-11-10T13:30'));
  });

  it('counts a zero-length TA event as 30 minutes in the month and the day plan', () => {
    const agenda = [lab('z', '2026-11-10T13:00', '2026-11-10T13:00')];
    const now = at('2026-11-11T00:00');
    expect(workSessionsForMonth(agenda, '2026-11', now, defaultLedgerSettings)[0]!.minutes).toBe(30);
    expect(planForDay(agenda, [], '2026-11-10', now, defaultLedgerSettings)).toEqual({
      plannedMinutes: 30,
      signedMinutes: 30,
    });
  });
});
