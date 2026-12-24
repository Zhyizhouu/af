import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from '../../../app/session';
import { dayScore } from '../../../data/dailyChecks';
import { dailyVersionFor } from '../../../data/dayTypes';
import { entryFromSession, eventEntries, type AgendaEntry } from '../../../data/agenda';
import { db } from '../../../data/db';
import { nearestSession, sessionLabel } from '../../checklists/store';
import { listHabits, readDays } from '../../habits/store';
import { goalProgress, goalStatus, listGoals, type GoalContext } from '../../../data/goals';
import { addDaysToKey, jakartaDayKey, weekStartKey } from '../../habits/time';
import { statusPropertyOf } from '../../tasks/roles';
import { liveTodosOf } from '../../tasks/store';
import { listTodosForDay, listTodosInRange } from '../../todo/store';
import { buildDeskModel, countMissed, monthWindow } from './model';
import type { DeskChecklist, DeskDaily, DeskGoal, DeskModel, DeskTask } from './types';
import type { GoalRow, HabitDayRow, HabitRow, TodoItemRow } from '../../../data/db';

async function readWindow(now: Date): Promise<AgendaEntry[]> {
  const { from, to } = monthWindow(now);
  const [events, sessions] = await Promise.all([
    db().calendarEvents.where('start').between(from, to, true, false).filter((row) => !row.deleted).toArray(),
    db().proctorSessions.where('dateTime').between(from, to, true, false).filter((row) => !row.deleted).toArray(),
  ]);
  return [...(await eventEntries(events)), ...sessions.map(entryFromSession)].sort(
    (a, b) => a.start.getTime() - b.start.getTime(),
  );
}

async function readTasks(): Promise<DeskTask[]> {
  const [properties, pages] = await Promise.all([
    db().taskProperties.filter((row) => !row.deleted).toArray(),
    db().taskPages.filter((row) => !row.deleted && !row.archivedAt).toArray(),
  ]);
  const status = statusPropertyOf(properties);
  const steps = new Map<string, { done: number; total: number }>();
  for (const step of await liveTodosOf(...pages.map((page) => page.id))) {
    const tally = steps.get(step.taskId!) ?? { done: 0, total: 0 };
    tally.total++;
    if (step.checked) tally.done++;
    steps.set(step.taskId!, tally);
  }
  return pages.map((page) => {
    const option = status?.options.find((candidate) => candidate.id === page.values[status.id]);
    const tally = steps.get(page.id);
    return {
      id: page.id,
      title: page.title,
      status: option?.label ?? 'No status',
      done: tally?.done ?? 0,
      total: tally?.total ?? 0,
    };
  });
}

async function readDaily(day: string): Promise<DeskDaily | null> {
  if (!(await dailyVersionFor(day))) return null;
  const score = await dayScore(day);
  return {
    ticked: score.ticked,
    total: score.total,
    sections: score.sections.map(({ title, ticked, total }) => ({ title, ticked, total })),
  };
}

async function readChecklist(now: Date): Promise<DeskChecklist | null> {
  const nearest = await nearestSession(now, { todayOnly: false });
  return nearest && { title: sessionLabel(nearest.session), done: nearest.done, total: nearest.total };
}

interface Loaded {
  agenda: AgendaEntry[];
  todosToday: TodoItemRow[];
  recent: TodoItemRow[];
  habits: HabitRow[];
  habitDays: Map<string, HabitDayRow>;
  tasks: DeskTask[];
  checklist: DeskChecklist | null;
  goals: GoalRow[];
  daily: DeskDaily | null;
}

const GOAL_UNITS: Record<GoalRow['kind'], string> = { habit: 'days', task: 'steps', count: 'times' };

function deskGoals(rows: readonly GoalRow[], ctx: GoalContext): DeskGoal[] {
  return rows.map((goal) => {
    const progress = goalProgress(goal, ctx);
    return {
      id: goal.id,
      title: goal.title,
      kind: goal.kind,
      unit: GOAL_UNITS[goal.kind],
      done: progress.done,
      target: progress.target,
      due: goal.due === null ? null : new Date(goal.due),
      status: goalStatus(goal, progress, ctx),
    };
  });
}

export function useDeskModel(now: Date): { model: DeskModel | null; error: string | null; reload: () => Promise<void> } {
  const { revision, settings, admin } = useSession();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const minute = Math.floor(now.getTime() / 60000);
  const at = useMemo(() => new Date(minute * 60000), [minute]);
  const dayKey = jakartaDayKey(at);
  const ledger = settings.ledger;
  const latest = useRef(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    const ticket = ++latest.current;
    const load = new Date(Date.now());
    const weekKeys = Array.from({ length: 7 }, (_, i) => addDaysToKey(dayKey, i - 6));
    try {
      const [agenda, todosToday, recent, habits, habitDays, tasks, checklist, goals, daily] = await Promise.all([
        readWindow(load),
        listTodosForDay(dayKey),
        listTodosInRange(weekStartKey(dayKey), dayKey),
        listHabits(),
        readDays(weekKeys),
        readTasks(),
        readChecklist(load),
        listGoals(),
        admin ? readDaily(dayKey) : Promise.resolve(null),
      ]);
      if (!alive.current || ticket !== latest.current) return;
      setLoaded({ agenda, todosToday, recent, habits, habitDays, tasks, checklist, goals, daily });
      setError(null);
    } catch (cause) {
      console.error('Desk model load failed', cause);
      if (alive.current && ticket === latest.current) setError('Could not read your data on this device.');
    }
  }, [dayKey, admin]);

  useEffect(() => {
    void reload();
  }, [reload, revision]);

  const model = useMemo(() => {
    if (!loaded) return null;
    const { recent, goals, ...rest } = loaded;
    const stepsByTask = new Map(loaded.tasks.map((task) => [task.id, { done: task.done, total: task.total }]));
    return buildDeskModel({
      ...rest,
      now: at,
      missedTodos: countMissed(recent, weekStartKey(dayKey), at),
      ledger,
      goals: deskGoals(goals, { now: at, habitDays: loaded.habitDays, stepsByTask }),
    });
  }, [loaded, at, ledger, dayKey]);

  return { model, error, reload };
}
