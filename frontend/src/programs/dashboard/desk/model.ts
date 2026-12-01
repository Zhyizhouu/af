import type { AgendaEntry } from '../../../data/agenda';
import type { HabitDayRow, HabitRow, TodoItemRow } from '../../../data/db';
import {
  entrySpan,
  ledgerTotals,
  monthKeyOf,
  planForDay,
  workSessionsForMonth,
  type LedgerSettings,
  type WorkKind,
} from '../../../data/ledger';
import { formatDuration } from '../../../data/format';
import { NOMINAL_MS, todoInstant, todoInstantOrNull } from '../../../data/overlap';
import { addDaysToKey, dayFromKey, jakartaClock, jakartaDayKey, jakartaOffsetMs, weekdayShort, weekStartKey } from '../../habits/time';
import type {
  DeskChecklist,
  DeskGoal,
  DeskHabit,
  DeskLabel,
  DeskLedger,
  DeskModel,
  DeskObjectId,
  DeskRow,
  DeskTask,
  DeskTodos,
  RowStatus,
} from './types';

export type { DeskChecklist, DeskGoal, DeskTask };
export { formatDuration };

export interface DeskInputs {
  now: Date;
  agenda: readonly AgendaEntry[];
  todosToday: readonly TodoItemRow[];
  missedTodos: number;
  habits: readonly HabitRow[];
  habitDays: ReadonlyMap<string, HabitDayRow>;
  tasks: readonly DeskTask[];
  checklist: DeskChecklist | null;
  ledger: LedgerSettings;
  goals: readonly DeskGoal[];
  servers: { ai: boolean; audio: boolean };
}

const MINUTE_MS = 60 * 1000;
const weekdayLong = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
const monthLong = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' });
const monthShort = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' });

export const oneDecimal = (n: number): string => n.toFixed(1);

/** The Jakarta month containing `now` as [from, to) in epoch ms. */
export function monthWindow(now: Date): { from: number; to: number } {
  const first = dayFromKey(`${jakartaDayKey(now).slice(0, 8)}01`);
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  return { from: first.getTime() - jakartaOffsetMs, to: next.getTime() - jakartaOffsetMs };
}

/** An unchecked, timed to-do is missed once its nominal slot has fully passed. */
export function isTodoMissed(todo: TodoItemRow, at: Date): boolean {
  if (todo.deleted || todo.checked || !todo.time) return false;
  const instant = todoInstantOrNull(todo.day, todo.time);
  return instant !== null && instant.getTime() + NOMINAL_MS <= at.getTime();
}

/** Unchecked, timed to-dos from `fromDayKey` through today whose slot has passed. */
export function countMissed(todos: readonly TodoItemRow[], fromDayKey: string, at: Date): number {
  const today = jakartaDayKey(at);
  return todos.filter((todo) => todo.day >= fromDayKey && todo.day <= today && isTodoMissed(todo, at)).length;
}

const hours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;

function buildRows(inputs: DeskInputs, dayKey: string): DeskRow[] {
  const { now, agenda, todosToday, ledger } = inputs;
  const rows: DeskRow[] = [];
  for (const entry of agenda) {
    if (entry.allDay || (entry.kind !== 'event' && entry.kind !== 'session')) continue;
    if (jakartaDayKey(entry.start) !== dayKey) continue;
    const { end } = entrySpan(entry, ledger);
    rows.push({
      id: entry.id,
      source: entry.kind,
      title: entry.title,
      sub: entry.subtitle,
      start: entry.start,
      end,
      status: 'later',
      stampable: false,
      overlapsPrevious: false,
    });
  }
  const checked = new Set<string>();
  const missed = new Set<string>();
  for (const todo of todosToday) {
    if (todo.deleted || todo.day !== dayKey || !todo.time) continue;
    const start = todoInstant(dayKey, todo.time);
    if (todo.checked) checked.add(todo.id);
    if (isTodoMissed(todo, now)) missed.add(todo.id);
    rows.push({
      id: todo.id,
      source: 'todo',
      title: todo.text,
      sub: 'To-do',
      start,
      end: new Date(start.getTime() + NOMINAL_MS),
      status: 'later',
      stampable: true,
      overlapsPrevious: false,
    });
  }
  rows.sort((a, b) => a.start.getTime() - b.start.getTime());

  const t = now.getTime();
  let nextTaken = false;
  let prevEnd = -Infinity;
  for (const row of rows) {
    const ended = row.end.getTime() <= t;
    let status: RowStatus;
    if (row.source === 'todo' && checked.has(row.id)) status = 'done';
    else if (row.source === 'todo' ? missed.has(row.id) : ended) status = row.source === 'todo' ? 'missed' : 'ended';
    else if (row.start.getTime() <= t) status = 'now';
    else if (!nextTaken) {
      status = 'next';
      nextTaken = true;
    } else status = 'later';
    row.status = status;
    row.overlapsPrevious = row.start.getTime() < prevEnd;
    prevEnd = Math.max(prevEnd, row.end.getTime());
  }
  return rows;
}

function buildCaption(rows: readonly DeskRow[], now: Date): string {
  const running = rows.find((row) => row.status === 'now');
  if (running) return `Now: ${running.title} until ${jakartaClock(running.end.getTime())}.`;
  const next = rows.find((row) => row.status === 'next');
  if (next) {
    const free = (next.start.getTime() - now.getTime()) / MINUTE_MS;
    return `Free for ${formatDuration(free)}. Next: ${next.title} at ${jakartaClock(next.start.getTime())}.`;
  }
  return 'Nothing else is timed today.';
}

function buildTodos(inputs: DeskInputs, dayKey: string): DeskTodos {
  const open = inputs.todosToday.filter((todo) => !todo.deleted && todo.day === dayKey && !todo.checked);
  const next = open
    .filter((todo) => todo.time && todoInstant(dayKey, todo.time).getTime() > inputs.now.getTime())
    .sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''))[0];
  return {
    open: open.length,
    missed: inputs.missedTodos,
    next: next?.time ? { time: next.time, title: next.text } : null,
    untimed: inputs.todosToday
      .filter((todo) => !todo.deleted && todo.day === dayKey && !todo.time)
      .map((todo) => ({ id: todo.id, title: todo.text, done: todo.checked })),
  };
}

function buildHabits(inputs: DeskInputs, dayKey: string) {
  const keys = Array.from({ length: 7 }, (_, i) => addDaysToKey(dayKey, i - 6));
  const habits: DeskHabit[] = inputs.habits.map((habit) => ({
    id: habit.id,
    name: habit.name,
    week: keys.map((key, i): 0 | 1 | null => {
      if (inputs.habitDays.get(key)?.completed.includes(habit.id)) return 1;
      if (i === 6 || key < jakartaDayKey(new Date(habit.createdAt))) return null;
      return 0;
    }),
  }));
  const dayLabels = keys.map((key) => weekdayShort[dayFromKey(key).getUTCDay()]!);
  return { habits, dayLabels };
}

function buildLedger(inputs: DeskInputs) {
  const { now, agenda, ledger } = inputs;
  const monthKey = monthKeyOf(now);
  const sessions = workSessionsForMonth(agenda, monthKey, now, ledger);
  const totals = ledgerTotals(sessions, ledger);
  const [year, month] = monthKey.split('-').map(Number);
  const perKind = (minutes: Record<WorkKind, number>): Record<WorkKind, number> => ({
    proctor: hours(minutes.proctor),
    ta: hours(minutes.ta),
  });
  const loggedHours = perKind(totals.loggedMinutes);

  let payLine = 'Pay: add your rates in Profile to see it.';
  if (totals.pay) {
    const money = new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: totals.pay.currency,
      maximumFractionDigits: 0,
    }).format(totals.pay.amount);
    const missing = totals.pay.missingRates.map((kind) => (kind === 'ta' ? 'TA' : 'proctoring'));
    payLine = `Pay estimate: ${money}${missing.length > 0 ? ` (no rate for ${missing.join(' or ')})` : ''}`;
  }

  const result: DeskLedger = {
    monthLabel: `${monthLong.format(new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, 1)))} ${year}`,
    rows: sessions.map((session) => ({
      id: session.id,
      date: session.start,
      title: session.title,
      kind: session.kind,
      hours: hours(session.minutes),
      logged: session.logged,
    })),
    loggedHours,
    pendingHours: perKind(totals.pendingMinutes),
    totalLoggedHours: Math.round((loggedHours.proctor + loggedHours.ta) * 100) / 100,
    payLine,
  };
  return result;
}

export function buildDeskModel(inputs: DeskInputs): DeskModel {
  const { now, goals, servers } = inputs;
  const dayKey = jakartaDayKey(now);
  const today = dayFromKey(dayKey);
  const rows = buildRows(inputs, dayKey);
  const todos = buildTodos(inputs, dayKey);
  const { habits, dayLabels } = buildHabits(inputs, dayKey);
  const ledger = buildLedger(inputs);
  const plan = planForDay(inputs.agenda, inputs.todosToday, dayKey, now, inputs.ledger);

  const monday = weekStartKey(dayKey);
  const mon = dayFromKey(monday);
  const sun = dayFromKey(addDaysToKey(monday, 6));
  const short = (d: Date) => `${d.getUTCDate()} ${monthShort.format(d)}`;
  const weekLabel = `Mon ${short(mon)} to Sun ${short(sun)}`;
  const dateLabel = `${weekdayLong.format(today)} ${today.getUTCDate()} ${monthLong.format(today)}`;

  const nextRow = rows.find((row) => row.status === 'next');
  const habitsLeft = habits.filter((habit) => habit.week[6] === null).length;
  const activeTasks = inputs.tasks.filter((task) => !(task.total > 0 && task.done === task.total)).length;
  const onTrack = goals.filter((goal) => goal.status !== 'behind').length;
  const label = (title: string, line: string): DeskLabel => ({ title, line });
  const labels: Record<DeskObjectId, DeskLabel> = {
    calendar: label('Calendar', nextRow ? `Next: ${nextRow.title} at ${jakartaClock(nextRow.start.getTime())}` : 'Nothing else today'),
    checklist: label(
      'Checklists',
      inputs.checklist ? `${inputs.checklist.done} of ${inputs.checklist.total} checked` : 'No session today',
    ),
    todo: label('To-Do', `${todos.open} open, ${todos.missed} missed this week`),
    habits: label('Habits', `${habitsLeft} left today`),
    tasks: label('Task Tracker', `${activeTasks} active`),
    ledger: label('Ledger', `${oneDecimal(ledger.totalLoggedHours)} h this month`),
    planner: label('Goals', goals.length === 0 ? 'No goals yet' : `${onTrack} of ${goals.length} on track`),
    timesheet: label(
      'Time sheet',
      `${formatDuration(plan.signedMinutes)} of ${formatDuration(plan.plannedMinutes)} signed`,
    ),
    review: label('Weekly review', todos.missed === 0 ? 'Nothing missed' : `${todos.missed} missed this week`),
    ai: label('AI', servers.ai ? 'Ready' : 'Not configured'),
    audio: label('Audio Converter', servers.audio ? 'Ready' : 'Not configured'),
    stamp: label('Stamp', 'Open the calendar, then click a to-do to stamp it'),
    qr: label('QR Generator', 'Make a QR code'),
  };

  return {
    now,
    dayKey,
    dateLabel,
    weekLabel,
    caption: buildCaption(rows, now),
    rows,
    checklist: inputs.checklist,
    todos,
    habits,
    habitDayLabels: dayLabels,
    tasks: [...inputs.tasks],
    ledger,
    plan,
    goals: [...goals],
    servers,
    labels,
  };
}
