import { describe, expect, it } from 'vitest';
import type { AgendaEntry } from '../../../data/agenda';
import type { HabitDayRow, HabitRow, TodoItemRow } from '../../../data/db';
import { defaultLedgerSettings, type LedgerSettings } from '../../../data/ledger';
import { buildDeskModel, countMissed, isTodoMissed, monthWindow, type DeskInputs } from './model';
import type { DeskObjectId } from './types';

const jak = (iso: string) => new Date(`${iso}+07:00`);
const now = jak('2026-11-30T13:40:00');

const entry = (over: Partial<AgendaEntry> & Pick<AgendaEntry, 'id' | 'start' | 'end'>): AgendaEntry => ({
  kind: 'event',
  title: over.id,
  subtitle: '',
  allDay: false,
  category: '',
  finished: false,
  reminderMinutes: 0,
  ...over,
});

const todo = (over: Partial<TodoItemRow> & Pick<TodoItemRow, 'id'>): TodoItemRow => ({
  text: over.id,
  day: '2026-11-30',
  checked: false,
  doneAt: null,
  sortOrder: 0,
  createdAt: 0,
  updatedAt: 0,
  deleted: false,
  time: null,
  ...over,
});

const habit = (id: string, sortOrder = 0): HabitRow => ({
  id,
  name: id,
  toneIndex: 0,
  sortOrder,
  createdAt: 0,
  updatedAt: 0,
  deleted: false,
});

const inputs = (over: Partial<DeskInputs> = {}): DeskInputs => ({
  now,
  agenda: [],
  todosToday: [],
  missedTodos: 0,
  habits: [],
  habitDays: new Map(),
  tasks: [],
  checklist: null,
  ledger: defaultLedgerSettings,
  goals: [],
  servers: { ai: true, audio: true },
  ...over,
});

const rates: LedgerSettings = {
  ...defaultLedgerSettings,
  rates: { proctor: { amount: 100000, per: 'session' }, ta: { amount: 50000, per: 'hour' } },
};

describe('rows', () => {
  const agenda = [
    entry({ id: 'class', start: jak('2026-11-30T09:00:00'), end: jak('2026-11-30T10:30:00') }),
    entry({ id: 'exam', kind: 'session', start: jak('2026-11-30T13:00:00'), end: jak('2026-11-30T13:00:00') }),
    entry({ id: 'later', start: jak('2026-11-30T15:00:00'), end: jak('2026-11-30T16:00:00') }),
    entry({ id: 'allday', allDay: true, start: jak('2026-11-30T00:00:00'), end: jak('2026-11-30T23:59:00') }),
    entry({ id: 'task', kind: 'task', start: jak('2026-11-30T11:00:00'), end: jak('2026-11-30T11:00:00') }),
    entry({ id: 'yesterday', start: jak('2026-11-29T23:30:00'), end: jak('2026-11-29T23:59:00') }),
    entry({ id: 'tomorrow', start: jak('2026-12-01T00:10:00'), end: jak('2026-12-01T01:00:00') }),
  ];

  it('keeps timed events and sessions of the Jakarta day plus timed to-dos, sorted', () => {
    const m = buildDeskModel(
      inputs({ agenda, todosToday: [todo({ id: 'call', time: '11:00' }), todo({ id: 'untimed' })] }),
    );
    expect(m.rows.map((r) => r.id)).toEqual(['class', 'call', 'exam', 'later']);
  });

  it('uses the Jakarta day, not UTC, at the boundary', () => {
    const late = jak('2026-11-30T23:50:00');
    const m = buildDeskModel(inputs({ now: late, agenda: [entry({ id: 'e', start: jak('2026-12-01T00:10:00'), end: jak('2026-12-01T01:00:00') })] }));
    expect(m.dayKey).toBe('2026-11-30');
    expect(m.rows).toHaveLength(0);
  });

  it('derives statuses, session end and stampable, with ended only for events', () => {
    const m = buildDeskModel(
      inputs({
        agenda,
        todosToday: [todo({ id: 'call', time: '11:00' }), todo({ id: 'done', time: '12:00', checked: true })],
      }),
    );
    const by = Object.fromEntries(m.rows.map((r) => [r.id, r]));
    expect(by.class!.status).toBe('ended');
    expect(by.call!.status).toBe('missed');
    expect(by.done!.status).toBe('done');
    expect(by.exam!.status).toBe('now');
    expect(by.exam!.end.getTime()).toBe(jak('2026-11-30T15:00:00').getTime());
    expect(by.later!.status).toBe('next');
    expect(by.call!.stampable).toBe(true);
    expect(by.class!.stampable).toBe(false);
    expect(by.call!.end.getTime() - by.call!.start.getTime()).toBe(30 * 60000);
  });

  it('marks later rows after the next one and flags overlaps', () => {
    const more = [
      ...agenda,
      entry({ id: 'evening', start: jak('2026-11-30T18:00:00'), end: jak('2026-11-30T19:00:00') }),
    ];
    const m = buildDeskModel(inputs({ agenda: more }));
    const by = Object.fromEntries(m.rows.map((r) => [r.id, r]));
    expect(by.later!.status).toBe('next');
    expect(by.evening!.status).toBe('later');
    expect(by.exam!.overlapsPrevious).toBe(false);
    const clash = buildDeskModel(inputs({ agenda, todosToday: [todo({ id: 'clash', time: '13:30' })] }));
    expect(clash.rows.find((r) => r.id === 'clash')!.overlapsPrevious).toBe(true);
  });
});

describe('todos', () => {
  it('counts open, passes missed and finds the next timed one', () => {
    const m = buildDeskModel(
      inputs({
        missedTodos: 2,
        todosToday: [
          todo({ id: 'a', time: '16:00' }),
          todo({ id: 'b', time: '14:30' }),
          todo({ id: 'c', time: '09:00' }),
          todo({ id: 'd', checked: true, time: '14:00' }),
          todo({ id: 'e', deleted: true }),
          todo({ id: 'f' }),
        ],
      }),
    );
    expect(m.todos).toEqual({
      open: 4,
      missed: 2,
      next: { time: '14:30', title: 'b' },
      untimed: [{ id: 'f', title: 'f', done: false }],
    });
  });

  it('has no next when nothing timed is ahead', () => {
    expect(buildDeskModel(inputs()).todos.next).toBeNull();
  });
});

describe('countMissed', () => {
  const at = jak('2026-11-30T13:40:00');
  const from = '2026-11-30';

  it('counts unchecked timed to-dos whose time has passed, from the week start', () => {
    const todos = [
      todo({ id: 'past', time: '09:00' }),
      todo({ id: 'later', time: '15:00' }),
      todo({ id: 'checked', time: '09:00', checked: true }),
      todo({ id: 'deleted', time: '09:00', deleted: true }),
      todo({ id: 'untimed' }),
      todo({ id: 'broken', time: '25:99' }),
      todo({ id: 'before', day: '2026-11-29', time: '09:00' }),
      todo({ id: 'future', day: '2026-12-01', time: '09:00' }),
    ];
    expect(countMissed(todos, from, at)).toBe(1);
    expect(countMissed(todos, '2026-11-29', at)).toBe(2);
  });

  it('excludes days before the given start', () => {
    const wednesday = jak('2026-12-02T10:00:00');
    const todos = [todo({ id: 'mon', day: '2026-11-30', time: '09:00' }), todo({ id: 'sun', day: '2026-11-29', time: '09:00' })];
    expect(countMissed(todos, '2026-11-30', wednesday)).toBe(1);
  });
});

describe('habits', () => {
  const days = new Map<string, HabitDayRow>([
    ['2026-11-28', { day: '2026-11-28', completed: ['run'], updatedAt: 0 }],
    ['2026-11-30', { day: '2026-11-30', completed: ['read'], updatedAt: 0 }],
  ]);

  it('builds the seven day week with today open or done', () => {
    const m = buildDeskModel(inputs({ habits: [habit('run'), habit('read', 1)], habitDays: days }));
    expect(m.habitDayLabels).toEqual(['Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon']);
    expect(m.habits[0]!.week).toEqual([0, 0, 0, 0, 1, 0, null]);
    expect(m.habits[1]!.week).toEqual([0, 0, 0, 0, 0, 0, 1]);
    expect(m.labels.habits.line).toBe('1 left today');
  });
});

describe('ledger', () => {
  const agenda = [
    entry({ id: 'ta1', title: 'Teaching: Algo', start: jak('2026-11-03T09:00:00'), end: jak('2026-11-03T11:00:00') }),
    entry({ id: 'p1', kind: 'session', start: jak('2026-11-10T08:00:00'), end: jak('2026-11-10T08:00:00') }),
    entry({ id: 'p2', kind: 'session', start: jak('2026-11-30T16:00:00'), end: jak('2026-11-30T16:00:00') }),
  ];

  it('totals hours and says add rates when there are none', () => {
    const m = buildDeskModel(inputs({ agenda }));
    expect(m.ledger.monthLabel).toBe('November 2026');
    expect(m.ledger.loggedHours).toEqual({ proctor: 2, ta: 2 });
    expect(m.ledger.pendingHours).toEqual({ proctor: 2, ta: 0 });
    expect(m.ledger.totalLoggedHours).toBe(4);
    expect(m.ledger.rows.map((r) => r.hours)).toEqual([2, 2, 2]);
    expect(m.ledger.payLine).toBe('Pay: add your rates in Profile to see it.');
    expect(m.labels.ledger.line).toBe('4.0 h this month');
  });

  it('formats the pay estimate', () => {
    const m = buildDeskModel(inputs({ agenda, ledger: rates }));
    const money = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(200000);
    expect(m.ledger.payLine).toBe(`Pay estimate: ${money}`);
  });

  it('names a missing TA rate', () => {
    const m = buildDeskModel(inputs({ agenda, ledger: { ...rates, rates: { ...rates.rates, ta: null } } }));
    expect(m.ledger.payLine).toMatch(/^Pay estimate: .*\(no rate for TA\)$/);
  });

  it('names a missing proctoring rate', () => {
    const m = buildDeskModel(inputs({ agenda, ledger: { ...rates, rates: { ...rates.rates, proctor: null } } }));
    expect(m.ledger.payLine).toMatch(/\(no rate for proctoring\)$/);
  });
});

describe('labels and dates', () => {
  it('writes the date and week labels for the Jakarta week', () => {
    const m = buildDeskModel(inputs());
    expect(m.dateLabel).toBe('Monday 30 November');
    expect(m.weekLabel).toBe('Mon 30 Nov to Sun 6 Dec');
  });

  it('passes goals through and labels them', () => {
    const goals = [
      { id: 'g1', title: 'a', kind: 'count' as const, unit: 'h', done: 1, target: 2, due: null, status: 'on track' as const },
      { id: 'g2', title: 'b', kind: 'count' as const, unit: 'h', done: 0, target: 2, due: null, status: 'behind' as const },
    ];
    const m = buildDeskModel(inputs({ goals }));
    expect(m.goals).toEqual(goals);
    expect(m.labels.planner).toEqual({ title: 'Goals', line: '1 of 2 on track' });
    expect(buildDeskModel(inputs()).labels.planner.line).toBe('No goals yet');
  });

  it('keeps goal status and unit as given', () => {
    const due = new Date('2026-12-05T00:00:00Z');
    const goals = [{ id: 'g', title: 'Read', kind: 'habit' as const, unit: 'days', done: 3, target: 5, due, status: 'done' as const }];
    const m = buildDeskModel(inputs({ goals }));
    expect(m.goals[0]).toMatchObject({ unit: 'days', due, status: 'done' });
    expect(m.labels.planner.line).toBe('1 of 1 on track');
  });

  it('has every label with plain lines', () => {
    const m = buildDeskModel(
      inputs({
        missedTodos: 1,
        servers: { ai: true, audio: false },
        checklist: { title: 'x', done: 31, total: 86 },
        tasks: [
          { id: 't1', title: 'a', status: 'Doing', done: 1, total: 3 },
          { id: 't2', title: 'b', status: 'Done', done: 2, total: 2 },
        ],
        agenda: [entry({ id: 'class', start: jak('2026-11-30T09:00:00'), end: jak('2026-11-30T10:00:00') })],
      }),
    );
    const ids: DeskObjectId[] = ['calendar', 'checklist', 'todo', 'habits', 'tasks', 'stamp', 'ai', 'audio', 'qr', 'ledger', 'planner', 'timesheet', 'review'];
    for (const id of ids) {
      expect(m.labels[id].title).not.toBe('');
      expect(m.labels[id].line).not.toBe('');
    }
    expect(m.labels.calendar.line).toBe('Nothing else today');
    const upcoming = buildDeskModel(inputs({ agenda: [entry({ id: 'n', title: 'Lab', start: jak('2026-11-30T15:00:00'), end: jak('2026-11-30T16:00:00') })] }));
    expect(upcoming.labels.calendar.line).toBe('Next: Lab at 15:00');
    expect(m.labels.checklist.line).toBe('31 of 86 checked');
    expect(m.labels.todo.line).toBe('0 open, 1 missed this week');
    expect(m.labels.tasks.line).toBe('1 active');
    expect(m.labels.timesheet.line).toBe('1h of 1h signed');
    expect(m.labels.review.line).toBe('1 missed this week');
    expect(m.labels.ai.line).toBe('Ready');
    expect(m.labels.audio.line).toBe('Not configured');
    expect(buildDeskModel(inputs()).labels.checklist.line).toBe('No session today');
  });
});

describe('caption', () => {
  it('names the running entry', () => {
    const m = buildDeskModel(
      inputs({ agenda: [entry({ id: 'Lab', start: jak('2026-11-30T13:00:00'), end: jak('2026-11-30T14:15:00') })] }),
    );
    expect(m.caption).toBe('Now: Lab until 14:15.');
  });

  it('gives the free time and the next entry', () => {
    const m = buildDeskModel(
      inputs({ agenda: [entry({ id: 'Lab', start: jak('2026-11-30T15:00:00'), end: jak('2026-11-30T16:00:00') })] }),
    );
    expect(m.caption).toBe('Free for 1h 20m. Next: Lab at 15:00.');
  });

  it('formats short gaps in minutes', () => {
    const m = buildDeskModel(inputs({ todosToday: [todo({ id: 'Call', time: '14:25' })] }));
    expect(m.caption).toBe('Free for 45m. Next: Call at 14:25.');
  });

  it('says nothing else is timed', () => {
    expect(buildDeskModel(inputs()).caption).toBe('Nothing else is timed today.');
  });
});

describe('monthWindow', () => {
  it('covers the whole Jakarta month', () => {
    expect(monthWindow(jak('2026-11-03T09:00:00'))).toEqual({
      from: jak('2026-11-01T00:00:00').getTime(),
      to: jak('2026-12-01T00:00:00').getTime(),
    });
  });

  it('uses the Jakarta month near a UTC boundary and rolls the year', () => {
    expect(monthWindow(new Date('2026-11-30T20:00:00Z'))).toEqual({
      from: jak('2026-12-01T00:00:00').getTime(),
      to: jak('2027-01-01T00:00:00').getTime(),
    });
  });
});

describe('isTodoMissed', () => {
  const t = todo({ id: 'a', time: '13:30' });

  it('is not missed while its slot is running', () => {
    expect(isTodoMissed(t, jak('2026-11-30T13:40:00'))).toBe(false);
    expect(countMissed([t], '2026-11-30', jak('2026-11-30T13:40:00'))).toBe(0);
    const m = buildDeskModel(inputs({ todosToday: [t] }));
    expect(m.rows[0]!.status).toBe('now');
  });

  it('is missed once the slot ends, in both the count and the row', () => {
    const at = jak('2026-11-30T14:00:00');
    expect(isTodoMissed(t, at)).toBe(true);
    expect(countMissed([t], '2026-11-30', at)).toBe(1);
    expect(buildDeskModel(inputs({ now: at, todosToday: [t] })).rows[0]!.status).toBe('missed');
  });
});

describe('habit week before start', () => {
  it('leaves days before the habit existed blank', () => {
    const born: HabitRow = { ...habit('new'), createdAt: jak('2026-11-28T09:00:00').getTime() };
    const m = buildDeskModel(inputs({ habits: [born] }));
    expect(m.habits[0]!.week).toEqual([null, null, null, null, 0, 0, null]);
  });
});
