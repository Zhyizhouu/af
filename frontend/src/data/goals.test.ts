import { beforeEach, describe, expect, it } from 'vitest';
import { openScope, type GoalRow } from './db';
import { jakartaDayKey, weekStartKey } from '../programs/habits/time';
import {
  bumpGoalCount,
  deleteGoal,
  goalProgress,
  goalStatus,
  listGoals,
  saveGoal,
  type GoalContext,
} from './goals';

const at = (jakarta: string) => new Date(`${jakarta}:00+07:00`);

const goal = (over: Partial<GoalRow> = {}): GoalRow => ({
  id: 'g',
  title: 'Goal',
  kind: 'count',
  habitId: null,
  taskId: null,
  target: 7,
  period: 'week',
  due: null,
  count: 0,
  sortOrder: 0,
  createdAt: 0,
  updatedAt: 0,
  deleted: false,
  ...over,
});

const ctx = (now: Date, over: Partial<GoalContext> = {}): GoalContext => ({
  now,
  habitDays: new Map(),
  stepsByTask: new Map(),
  ...over,
});

describe('week start in Jakarta time', () => {
  it('rolls the week over at Monday 00:00 Jakarta, not UTC', () => {
    const start = (now: Date) => weekStartKey(jakartaDayKey(now));
    expect(start(new Date('2026-03-08T17:30:00Z'))).toBe('2026-03-09');
    expect(start(new Date('2026-03-08T16:59:00Z'))).toBe('2026-03-02');
  });
});

describe('goalProgress', () => {
  const habitDays = new Map([
    ['2026-03-08', { completed: ['h1'] }],
    ['2026-03-09', { completed: ['h1', 'h2'] }],
    ['2026-03-10', { completed: ['h2'] }],
    ['2026-03-11', { completed: ['h1'] }],
    ['2026-03-12', { completed: ['h1'] }],
  ]);

  it('counts only this week days of the habit, up to today', () => {
    const g = goal({ kind: 'habit', habitId: 'h1', target: 5 });
    expect(goalProgress(g, ctx(at('2026-03-11T12:00'), { habitDays }))).toEqual({ done: 2, target: 5 });
  });

  it('ignores last week and a habit-less goal', () => {
    const now = at('2026-03-09T08:00');
    expect(goalProgress(goal({ kind: 'habit', habitId: 'h1' }), ctx(now, { habitDays })).done).toBe(1);
    expect(goalProgress(goal({ kind: 'habit' }), ctx(now, { habitDays })).done).toBe(0);
  });

  it('counts a full week through Sunday 23:59', () => {
    const g = goal({ kind: 'habit', habitId: 'h1' });
    expect(goalProgress(g, ctx(at('2026-03-15T23:59'), { habitDays })).done).toBe(3);
  });

  it('task: done steps capped at the goal target', () => {
    const stepsByTask = new Map([['t', { done: 5, total: 8 }]]);
    const g = goal({ kind: 'task', taskId: 't', target: 3, period: 'once' });
    expect(goalProgress(g, ctx(new Date(), { stepsByTask }))).toEqual({ done: 3, target: 3 });
    expect(goalProgress({ ...g, target: 8 }, ctx(new Date(), { stepsByTask }))).toEqual({ done: 5, target: 8 });
    expect(goalProgress({ ...g, taskId: 'missing' }, ctx(new Date(), { stepsByTask })).done).toBe(0);
  });

  it('count: the goal count', () => {
    expect(goalProgress(goal({ count: 4, target: 10 }), ctx(new Date()))).toEqual({ done: 4, target: 10 });
  });
});

describe('goalStatus', () => {
  it('is done at or over target', () => {
    const g = goal({ target: 3 });
    expect(goalStatus(g, { done: 3, target: 3 }, ctx(at('2026-03-09T09:00')))).toBe('done');
  });

  it('week: on track against weekday / 7 of the target', () => {
    const g = goal({ kind: 'habit', target: 7 });
    const wednesday = ctx(at('2026-03-11T12:00'));
    expect(goalStatus(g, { done: 3, target: 7 }, wednesday)).toBe('on track');
    expect(goalStatus(g, { done: 2, target: 7 }, wednesday)).toBe('behind');
  });

  it('week: Monday expects one seventh, Sunday expects all', () => {
    const g = goal({ kind: 'habit', target: 7 });
    expect(goalStatus(g, { done: 1, target: 7 }, ctx(at('2026-03-09T00:00')))).toBe('on track');
    expect(goalStatus(g, { done: 0, target: 7 }, ctx(at('2026-03-09T00:00')))).toBe('behind');
    expect(goalStatus(g, { done: 6, target: 7 }, ctx(at('2026-03-15T23:59')))).toBe('behind');
  });

  it('count goals are one-off whatever the stored period', () => {
    const g = goal({ kind: 'count', period: 'week', target: 7, due: null });
    expect(goalStatus(g, { done: 0, target: 7 }, ctx(at('2026-03-15T23:59')))).toBe('on track');
    const dated = goal({ kind: 'count', period: 'week', target: 10, createdAt: 0, due: 100 });
    expect(goalStatus(dated, { done: 4, target: 10 }, ctx(new Date(50)))).toBe('behind');
  });

  it('derives the period from kind, ignoring the stored value', () => {
    const habit = goal({ kind: 'habit', period: 'once', target: 7, createdAt: 0, due: null });
    expect(goalStatus(habit, { done: 0, target: 7 }, ctx(at('2026-03-15T23:59')))).toBe('behind');
    const task = goal({ kind: 'task', period: 'week', target: 7, due: null });
    expect(goalStatus(task, { done: 0, target: 7 }, ctx(at('2026-03-15T23:59')))).toBe('on track');
  });

  it('once with due: elapsed fraction of the target', () => {
    const g = goal({ period: 'once', target: 10, createdAt: 0, due: 100 });
    const half = ctx(new Date(50));
    expect(goalStatus(g, { done: 5, target: 10 }, half)).toBe('on track');
    expect(goalStatus(g, { done: 4, target: 10 }, half)).toBe('behind');
    expect(goalStatus(g, { done: 0, target: 10 }, ctx(new Date(-50)))).toBe('on track');
    expect(goalStatus(g, { done: 9, target: 10 }, ctx(new Date(500)))).toBe('behind');
  });

  it('once without due is on track until done', () => {
    const g = goal({ period: 'once', target: 10, due: null });
    expect(goalStatus(g, { done: 0, target: 10 }, ctx(new Date()))).toBe('on track');
  });
});

describe('goal store', () => {
  beforeEach(async () => {
    await openScope(`test-${Math.random().toString(36).slice(2)}`);
  });

  it('creates with defaults and appends sortOrder', async () => {
    const a = await saveGoal({ title: 'A', kind: 'count' });
    const b = await saveGoal({ title: 'B', kind: 'task', taskId: 't', target: 4, period: 'once' });
    expect(a).toMatchObject({ target: 1, period: 'week', count: 0, sortOrder: 0, deleted: false });
    expect(b).toMatchObject({ taskId: 't', target: 4, sortOrder: 1 });
    expect((await listGoals()).map((row) => row.title)).toEqual(['A', 'B']);
  });

  it('updates in place keeping createdAt and order', async () => {
    const a = await saveGoal({ title: 'A', kind: 'count' });
    await saveGoal({ title: 'B', kind: 'count' });
    const updated = await saveGoal({ id: a.id, title: 'A2', kind: 'count', target: 9 });
    expect(updated).toMatchObject({ id: a.id, title: 'A2', target: 9, sortOrder: 0, createdAt: a.createdAt });
    expect((await listGoals()).map((row) => row.title)).toEqual(['A2', 'B']);
  });

  it('ignores undefined keys when updating', async () => {
    const a = await saveGoal({ title: 'A', kind: 'count', target: 5 });
    const updated = await saveGoal({ id: a.id, title: 'A', kind: 'count', target: undefined });
    expect(updated.target).toBe(5);
  });

  it('refuses to save over a deleted goal', async () => {
    const a = await saveGoal({ title: 'A', kind: 'count' });
    await deleteGoal(a.id);
    await expect(saveGoal({ id: a.id, title: 'A', kind: 'count', deleted: false })).rejects.toThrow(
      'That goal was deleted.',
    );
    expect(await listGoals()).toEqual([]);
  });

  it('lets an explicit sortOrder win', async () => {
    const a = await saveGoal({ title: 'A', kind: 'count' });
    const moved = await saveGoal({ id: a.id, title: 'A', kind: 'count', sortOrder: 5 });
    expect(moved.sortOrder).toBe(5);
  });

  it('soft deletes and bumps updatedAt', async () => {
    const a = await saveGoal({ title: 'A', kind: 'count', updatedAt: 1 });
    await deleteGoal(a.id);
    expect(await listGoals()).toEqual([]);
    const { db } = await import('./db');
    const stored = await db().goals.get(a.id);
    expect(stored!.deleted).toBe(true);
    expect(stored!.updatedAt).toBeGreaterThan(1);
  });

  it('bumps the stored count, clamps at zero and keeps rapid bumps', async () => {
    const a = await saveGoal({ title: 'A', kind: 'count' });
    await Promise.all([bumpGoalCount(a.id, 1), bumpGoalCount(a.id, 1), bumpGoalCount(a.id, 1)]);
    expect((await listGoals())[0]!.count).toBe(3);
    await bumpGoalCount(a.id, -10);
    expect((await listGoals())[0]!.count).toBe(0);
    await bumpGoalCount('missing', 1);
  });
});
