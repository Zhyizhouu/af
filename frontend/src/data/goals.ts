import { db, type GoalRow } from './db';
import { addDaysToKey, jakartaDayKey, jakartaNow, weekStartKey } from '../programs/habits/time';

export async function listGoals(): Promise<GoalRow[]> {
  const rows = await db().goals.filter((row) => !row.deleted).toArray();
  return rows.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);
}

export async function saveGoal(
  input: Partial<GoalRow> & { title: string; kind: GoalRow['kind'] },
): Promise<GoalRow> {
  const now = Date.now();
  const existing = input.id ? await db().goals.get(input.id) : undefined;
  if (existing?.deleted) throw new Error('That goal was deleted.');
  const given: Partial<GoalRow> = { ...input };
  for (const key of Object.keys(given) as (keyof GoalRow)[]) if (given[key] === undefined) delete given[key];
  const row: GoalRow = {
    habitId: null,
    taskId: null,
    target: 1,
    period: 'week',
    due: null,
    count: 0,
    ...existing,
    ...given,
    title: input.title,
    kind: input.kind,
    id: input.id ?? crypto.randomUUID(),
    sortOrder: input.sortOrder ?? existing?.sortOrder ?? (await db().goals.count()),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    deleted: false,
  };
  await db().goals.put(row);
  return row;
}

export async function deleteGoal(id: string): Promise<void> {
  const existing = await db().goals.get(id);
  if (!existing || existing.deleted) return;
  await db().goals.put({ ...existing, deleted: true, updatedAt: Date.now() });
}

export async function bumpGoalCount(id: string, delta: number): Promise<void> {
  await db().transaction('rw', db().goals, async () => {
    const existing = await db().goals.get(id);
    if (!existing || existing.deleted) return;
    await db().goals.put({ ...existing, count: Math.max(0, Math.round(existing.count + delta)), updatedAt: Date.now() });
  });
}

export interface GoalContext {
  now: Date;
  habitDays: ReadonlyMap<string, { completed: readonly string[] }>;
  stepsByTask: ReadonlyMap<string, { done: number; total: number }>;
}

const weekdayNumber = (now: Date): number => jakartaNow(now).getUTCDay() || 7;

export function goalProgress(goal: GoalRow, ctx: GoalContext): { done: number; target: number } {
  if (goal.kind === 'count') return { done: goal.count, target: goal.target };
  if (goal.kind === 'task') {
    const steps = goal.taskId ? ctx.stepsByTask.get(goal.taskId) : undefined;
    return { done: Math.min(steps?.done ?? 0, goal.target), target: goal.target };
  }
  const start = weekStartKey(jakartaDayKey(ctx.now));
  let done = 0;
  for (let i = 0; i < weekdayNumber(ctx.now); i++) {
    const day = ctx.habitDays.get(addDaysToKey(start, i));
    if (goal.habitId && day?.completed.includes(goal.habitId)) done++;
  }
  return { done, target: goal.target };
}

export function goalStatus(
  goal: GoalRow,
  progress: { done: number; target: number },
  ctx: GoalContext,
): 'done' | 'on track' | 'behind' {
  if (progress.done >= progress.target) return 'done';
  const period = goal.kind === 'habit' ? 'week' : 'once';
  let fraction: number;
  if (period === 'week') {
    fraction = weekdayNumber(ctx.now) / 7;
  } else if (goal.due !== null) {
    const span = goal.due - goal.createdAt;
    fraction = span > 0 ? Math.min(1, Math.max(0, (ctx.now.getTime() - goal.createdAt) / span)) : 1;
  } else {
    return 'on track';
  }
  return progress.done >= fraction * progress.target ? 'on track' : 'behind';
}
