import { jakartaClock, jakartaDayKey, dayFromKey } from '../programs/habits/time';
import {
  db,
  type CalendarEventRow,
  type ExerciseKind,
  type GymRoutineRow,
  type RoutineExercise,
  type TodoItemRow,
  type WorkoutExercise,
  type WorkoutRow,
  type WorkoutSet,
} from './db';
import { LIMITS, todoIdOf, workoutIdOf } from './limits';
import { todoInstant } from './overlap';

export const EMPTY_WORKOUT = 'empty';
export const FINISH_CAP_MINUTES = 240;
export const AMOUNT_MAX = { kg: 1000, reps: 1000, minutes: 1440, km: 1000 } as const;

const DAY_MS = 86_400_000;

export { todoIdOf, workoutIdOf };

export const gymTables = () => [db().workouts, db().todoItems, db().calendarEvents, db().gymRoutines];

const inTransaction = <T>(task: () => Promise<T>): Promise<T> => db().transaction('rw', gymTables(), task);

export function clampAmount(value: unknown, field: keyof typeof AMOUNT_MAX): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  const capped = Math.min(value, AMOUNT_MAX[field]);
  return field === 'reps' ? Math.floor(capped) : capped;
}

export function parseAmount(text: string, field: keyof typeof AMOUNT_MAX): number | null {
  const trimmed = text.trim().replace(',', '.');
  return trimmed === '' ? null : clampAmount(Number(trimmed), field);
}

const emptySet = (): WorkoutSet => ({ kg: null, reps: null, minutes: null, km: null, done: false });

const cleanName = (value: unknown): string => (typeof value === 'string' ? value.trim() : '').slice(0, LIMITS.gymName);

const cleanKind = (value: unknown): ExerciseKind => (value === 'cardio' ? 'cardio' : 'strength');

const records = (value: unknown, max: number): Record<string, unknown>[] =>
  (Array.isArray(value) ? value : [])
    .filter((entry): entry is Record<string, unknown> => !!entry && typeof entry === 'object')
    .slice(0, max);

const setCount = (value: unknown): number => Math.min(Math.max(Math.trunc(Number(value)) || 1, 1), LIMITS.sets);

export const cleanRoutineExercises = (value: unknown): RoutineExercise[] =>
  records(value, LIMITS.exercises).map((e) => ({
    id: typeof e.id === 'string' && e.id ? e.id : crypto.randomUUID(),
    name: cleanName(e.name),
    kind: cleanKind(e.kind),
    sets: setCount(e.sets),
  }));

export const cleanExercises = (value: unknown): WorkoutExercise[] =>
  records(value, LIMITS.exercises).map((e) => ({
    id: typeof e.id === 'string' && e.id ? e.id : crypto.randomUUID(),
    name: cleanName(e.name),
    kind: cleanKind(e.kind),
    sets: records(e.sets, LIMITS.sets).map((s) => ({
      kg: clampAmount(s.kg, 'kg'),
      reps: clampAmount(s.reps, 'reps'),
      minutes: clampAmount(s.minutes, 'minutes'),
      km: clampAmount(s.km, 'km'),
      done: Boolean(s.done),
    })),
  }));

const unstarted = (w: WorkoutRow): boolean => w.startedAt === null && w.doneAt === null;

const liveWorkouts = () => db().workouts.filter((w) => !w.deleted).toArray();

export async function getWorkout(id: string): Promise<WorkoutRow | undefined> {
  const row = await db().workouts.get(id);
  return row && !row.deleted ? row : undefined;
}

export async function workoutForEvent(eventId: string): Promise<WorkoutRow | undefined> {
  return db().workouts.where('eventId').equals(eventId).filter((w) => !w.deleted).first();
}

export const listWorkouts = liveWorkouts;

export async function openWorkout(): Promise<WorkoutRow | undefined> {
  const open = (await liveWorkouts()).filter((w) => w.startedAt !== null && w.doneAt === null);
  return open.sort((a, b) => b.startedAt! - a.startedAt!)[0];
}

async function save(workout: WorkoutRow): Promise<WorkoutRow> {
  const row = { ...workout, updatedAt: Date.now() };
  await db().workouts.put(row);
  return row;
}

async function mirror(workout: WorkoutRow): Promise<boolean> {
  const id = todoIdOf(workout.id);
  const old = await db().todoItems.get(id);
  if (old?.deleted) return false;
  if (!old && (!workout.planned || workout.doneAt !== null)) return false;
  const next = {
    text: workout.name,
    day: workout.day,
    time: workout.time,
    checked: workout.doneAt !== null,
    doneAt: workout.doneAt,
  };
  if (
    old &&
    old.text === next.text &&
    old.day === next.day &&
    (old.time ?? null) === next.time &&
    old.checked === next.checked &&
    old.doneAt === next.doneAt
  ) {
    return false;
  }
  const now = Date.now();
  const row: TodoItemRow = {
    id,
    sortOrder: old?.sortOrder ?? (await db().todoItems.where('day').equals(workout.day).count()),
    createdAt: old?.createdAt ?? now,
    taskId: null,
    deleted: false,
    ...next,
    updatedAt: now,
  };
  await db().todoItems.put(row);
  return true;
}

async function remove(workout: WorkoutRow): Promise<void> {
  await save({ ...workout, deleted: true });
  const todo = await db().todoItems.get(todoIdOf(workout.id));
  if (todo && !todo.deleted) await db().todoItems.put({ ...todo, deleted: true, updatedAt: Date.now() });
}

const eventSlot = (event: CalendarEventRow) => ({
  day: jakartaDayKey(new Date(event.start)),
  time: event.allDay ? null : jakartaClock(event.start),
});

const slotDiffers = (event: CalendarEventRow, workout: { day: string; time: string | null }): boolean => {
  const slot = eventSlot(event);
  return slot.day !== workout.day || (workout.time !== null && workout.time !== slot.time);
};

async function moveEventTo(event: CalendarEventRow, day: string, time: string | null): Promise<void> {
  if (!slotDiffers(event, { day, time })) return;
  const days = (dayFromKey(day).getTime() - dayFromKey(eventSlot(event).day).getTime()) / DAY_MS;
  const start = time === null ? event.start + days * DAY_MS : todoInstant(day, time).getTime();
  const timedNow = event.allDay && time !== null;
  const end = start + (timedNow ? 3_600_000 : event.end - event.start);
  await db().calendarEvents.put({ ...event, start, end, allDay: timedNow ? false : event.allDay, updatedAt: Date.now() });
}

async function unlinkEvent(workout: WorkoutRow): Promise<void> {
  if (unstarted(workout)) await remove(workout);
  else await save({ ...workout, eventId: null });
}

export async function eventSaved(
  event: CalendarEventRow,
  previous: CalendarEventRow | undefined,
  choice: string | null | undefined,
): Promise<void> {
  let workout = await workoutForEvent(event.id);
  if (choice === null) {
    if (workout) await unlinkEvent(workout);
    return;
  }
  const moved = !previous || previous.start !== event.start || previous.allDay !== event.allDay;
  const routineId = choice === undefined || choice === EMPTY_WORKOUT ? null : choice;
  const routine = routineId ? await db().gymRoutines.get(routineId) : undefined;
  const name = cleanName(routine?.name) || cleanName(event.title) || 'Workout';

  if (!workout) {
    if (choice === undefined) return;
    const now = Date.now();
    workout = await save({
      id: crypto.randomUUID(),
      routineId,
      name,
      ...eventSlot(event),
      eventId: event.id,
      planned: true,
      startedAt: null,
      endedAt: null,
      doneAt: null,
      exercises: [],
      createdAt: now,
      updatedAt: now,
      deleted: false,
    });
  } else {
    let next = workout;
    if (choice !== undefined && unstarted(workout) && (workout.routineId !== routineId || routineId === null)) {
      next = { ...next, routineId, name };
    }
    if (moved) next = { ...next, ...eventSlot(event) };
    if (next.name !== workout.name || next.routineId !== workout.routineId || next.day !== workout.day || next.time !== workout.time) {
      workout = await save(next);
    }
  }
  await mirror(workout);
}

export async function eventDeleted(eventId: string): Promise<void> {
  const linked = await db().workouts.where('eventId').equals(eventId).filter((w) => !w.deleted).toArray();
  for (const workout of linked) await unlinkEvent(workout);
}

const withTick = (workout: WorkoutRow, todo: TodoItemRow): WorkoutRow => {
  if (todo.checked === (workout.doneAt !== null)) return workout;
  return todo.checked
    ? { ...workout, doneAt: todo.doneAt ?? todo.updatedAt }
    : { ...workout, doneAt: null, endedAt: null };
};

export async function todoChanged(todoId: string): Promise<void> {
  const workoutId = workoutIdOf(todoId);
  if (!workoutId) return;
  const workout = await getWorkout(workoutId);
  const todo = await db().todoItems.get(todoId);
  if (!workout || !todo || todo.deleted) return;
  const time = todo.time ?? null;
  const next = { ...withTick(workout, todo), day: todo.day, time };
  if (next.day === workout.day && next.time === workout.time && next.doneAt === workout.doneAt) return;
  await save(next);
  if (!workout.eventId || (next.day === workout.day && next.time === workout.time)) return;
  const event = await db().calendarEvents.get(workout.eventId);
  if (event && !event.deleted) await moveEventTo(event, next.day, next.time);
}

export async function todoDeleted(todoId: string): Promise<void> {
  const workoutId = workoutIdOf(todoId);
  const workout = workoutId ? await getWorkout(workoutId) : undefined;
  if (workout && unstarted(workout)) await save({ ...workout, deleted: true });
}

/**
 * Brings each workout, its to-do and its event back in line after a sync.
 * Rows changed within `settleMs` are left for a later pass: the three arrive in
 * separate reads, and repairing from half of a change would save the old half over the new.
 */
export function reconcileWorkouts(settleMs = 0): Promise<number> {
  return inTransaction(async () => {
    const settled = settleMs > 0 ? Date.now() - settleMs : Infinity;
    let repaired = 0;
    for (const original of await liveWorkouts()) {
      let workout = original;
      let event = workout.eventId ? await db().calendarEvents.get(workout.eventId) : undefined;
      const todo = await db().todoItems.get(todoIdOf(workout.id));
      if ([workout, event, todo].some((row) => row && row.updatedAt > settled)) continue;
      if (event?.deleted) {
        repaired += 1;
        if (unstarted(workout)) {
          await remove(workout);
          continue;
        }
        workout = { ...workout, eventId: null };
        event = undefined;
      }
      if (todo?.deleted && unstarted(workout)) {
        await remove(workout);
        repaired += 1;
        continue;
      }
      const live = todo && !todo.deleted ? todo : undefined;
      if (live && live.updatedAt > original.updatedAt) {
        workout = withTick(workout, live);
        if (live.day !== workout.day || (live.time ?? null) !== workout.time) {
          workout = { ...workout, day: live.day, time: live.time ?? null };
        }
      }
      let eventMoved = false;
      if (event && slotDiffers(event, workout)) {
        if (event.updatedAt > (live?.updatedAt ?? original.updatedAt)) {
          workout = { ...workout, ...eventSlot(event) };
        } else {
          await moveEventTo(event, workout.day, workout.time);
          eventMoved = true;
        }
      }
      const changed = workout !== original;
      if (changed) await save(workout);
      const mirrored = await mirror(workout);
      if (changed || eventMoved || mirrored) repaired += 1;
    }
    return repaired;
  });
}

export async function listRoutines(): Promise<GymRoutineRow[]> {
  const rows = await db().gymRoutines.filter((r) => !r.deleted).toArray();
  return rows.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt);
}

export async function saveRoutine(input: {
  id?: string;
  name: string;
  exercises: RoutineExercise[];
}): Promise<GymRoutineRow | null> {
  const name = cleanName(input.name);
  if (!name) return null;
  const now = Date.now();
  return db().transaction('rw', db().gymRoutines, async () => {
    const existing = input.id ? await db().gymRoutines.get(input.id) : undefined;
    const row: GymRoutineRow = {
      id: input.id ?? crypto.randomUUID(),
      name,
      exercises: cleanRoutineExercises(input.exercises).filter((e) => e.name),
      sortOrder: existing?.sortOrder ?? (await db().gymRoutines.count()),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      deleted: false,
    };
    await db().gymRoutines.put(row);
    return row;
  });
}

export async function deleteRoutine(id: string): Promise<void> {
  const existing = await db().gymRoutines.get(id);
  if (!existing || existing.deleted) return;
  await db().gymRoutines.put({ ...existing, deleted: true, updatedAt: Date.now() });
}

const exerciseKey = (name: string): string => name.trim().toLowerCase();

async function lastDone(exceptId?: string): Promise<Map<string, WorkoutExercise>> {
  const done = (await liveWorkouts())
    .filter((w) => w.doneAt !== null && w.id !== exceptId)
    .sort((a, b) => b.doneAt! - a.doneAt!);
  const found = new Map<string, WorkoutExercise>();
  for (const workout of done) {
    for (const exercise of workout.exercises) {
      const key = exerciseKey(exercise.name);
      if (!found.has(key)) found.set(key, exercise);
    }
  }
  return found;
}

async function prefill(routineId: string | null): Promise<WorkoutExercise[]> {
  const routine = routineId ? await db().gymRoutines.get(routineId) : undefined;
  if (!routine || routine.deleted) return [];
  const last = await lastDone();
  return routine.exercises.map((exercise) => {
    const ticked = last.get(exerciseKey(exercise.name))?.sets.filter((s) => s.done) ?? [];
    return {
      id: exercise.id,
      name: exercise.name,
      kind: exercise.kind,
      sets: Array.from({ length: exercise.sets }, (_, i) => ({ ...(ticked[i] ?? emptySet()), done: false })),
    };
  });
}

export async function lastLabels(workout: WorkoutRow): Promise<Map<string, string>> {
  const last = await lastDone(workout.id);
  const labels = new Map<string, string>();
  for (const exercise of workout.exercises) {
    const before = last.get(exerciseKey(exercise.name));
    const ticked = before?.sets.filter((s) => s.done) ?? [];
    const cardio = exercise.kind === 'cardio';
    const best = [...ticked].sort((a, b) => (cardio ? (b.minutes ?? 0) - (a.minutes ?? 0) : (b.kg ?? 0) - (a.kg ?? 0)))[0];
    if (!best) continue;
    const parts = cardio
      ? [best.minutes !== null && `${best.minutes} min`, best.km !== null && `${best.km} km`].filter(Boolean).join(', ')
      : [best.kg !== null && `${best.kg} kg`, best.reps !== null && `${best.reps}`].filter(Boolean).join(' x ');
    if (parts) labels.set(exercise.id, `Last: ${!cardio && best.kg === null ? `${parts} reps` : parts}`);
  }
  return labels;
}

export function startWorkout(id: string): Promise<WorkoutRow | undefined> {
  return inTransaction(async () => {
    const workout = await getWorkout(id);
    if (!workout || !unstarted(workout)) return workout;
    const exercises = workout.exercises.length ? workout.exercises : await prefill(workout.routineId);
    return save({ ...workout, startedAt: Date.now(), exercises });
  });
}

export function startNewWorkout(routineId: string | null): Promise<WorkoutRow> {
  return inTransaction(async () => {
    const now = Date.now();
    const routine = routineId ? await db().gymRoutines.get(routineId) : undefined;
    return save({
      id: crypto.randomUUID(),
      routineId,
      name: cleanName(routine?.name) || 'Workout',
      day: jakartaDayKey(new Date(now)),
      time: jakartaClock(now),
      eventId: null,
      planned: false,
      startedAt: now,
      endedAt: null,
      doneAt: null,
      exercises: await prefill(routineId),
      createdAt: now,
      updatedAt: now,
      deleted: false,
    });
  });
}

export function saveExercises(id: string, exercises: WorkoutExercise[]): Promise<void> {
  return db().transaction('rw', db().workouts, async () => {
    const workout = await getWorkout(id);
    if (workout) await save({ ...workout, exercises: cleanExercises(exercises) });
  });
}

export function finishWorkout(id: string, minutes: number): Promise<void> {
  return inTransaction(async () => {
    const workout = await getWorkout(id);
    if (!workout || workout.doneAt !== null) return;
    const now = Date.now();
    const length = Math.round(clampAmount(minutes, 'minutes') ?? 0) * 60_000;
    const startedAt = workout.startedAt ?? now - length;
    const endedAt = startedAt + length;
    let eventId = workout.eventId;
    if (!workout.planned && !eventId) {
      eventId = crypto.randomUUID();
      await db().calendarEvents.put({
        id: eventId,
        title: workout.name,
        notes: '',
        start: startedAt,
        end: Math.max(endedAt, startedAt + 60_000),
        allDay: false,
        category: 'health',
        createdAt: now,
        updatedAt: now,
        deleted: false,
        reminderMinutes: 0,
      });
    }
    await mirror(await save({ ...workout, eventId, startedAt, endedAt, doneAt: now }));
  });
}

export function discardWorkout(id: string): Promise<void> {
  return inTransaction(async () => {
    const workout = await getWorkout(id);
    if (!workout || workout.doneAt !== null || workout.exercises.some((e) => e.sets.some((s) => s.done))) return;
    if (workout.planned) await save({ ...workout, startedAt: null, exercises: [] });
    else await remove(workout);
  });
}

export function deleteWorkout(id: string): Promise<void> {
  return inTransaction(async () => {
    const workout = await getWorkout(id);
    if (!workout || workout.doneAt === null) return;
    await remove(workout);
    if (workout.planned || !workout.eventId) return;
    const event = await db().calendarEvents.get(workout.eventId);
    if (event && !event.deleted) await db().calendarEvents.put({ ...event, deleted: true, updatedAt: Date.now() });
  });
}
