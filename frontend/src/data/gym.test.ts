import { beforeEach, describe, expect, it } from 'vitest';
import { deleteEvent, saveEvent } from '../programs/calendar/store';
import { addTodo, deleteTodo, listTodosForDay, moveTodo, setTodoTime, tickAllTodos, toggleTodo } from '../programs/todo/store';
import { jakartaClock, jakartaDayKey } from '../programs/habits/time';
import { db, openScope, type CalendarEventRow, type RoutineExercise } from './db';
import {
  deleteWorkout,
  discardWorkout,
  EMPTY_WORKOUT,
  finishWorkout,
  getWorkout,
  lastLabels,
  openWorkout,
  parseAmount,
  reconcileWorkouts,
  saveExercises,
  saveRoutine,
  startNewWorkout,
  startWorkout,
  todoIdOf,
  workoutForEvent,
  workoutIdOf,
} from './gym';
import { todoInstant } from './overlap';

const day = '2030-01-07';
const next = '2030-01-09';
const at = (d: string, time: string) => todoInstant(d, time);

const bench: RoutineExercise = { id: 'e1', name: 'Bench press', kind: 'strength', sets: 2 };
const run: RoutineExercise = { id: 'e2', name: 'Treadmill', kind: 'cardio', sets: 1 };

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
});

const routine = async () => (await saveRoutine({ name: 'Push', exercises: [bench, run] }))!;

async function plan(choice?: string, time = '18:00') {
  const push = await routine();
  const event = await saveEvent({ title: 'Push', start: at(day, time), end: at(day, '19:30'), workout: choice ?? push.id });
  const workout = (await workoutForEvent(event.id))!;
  return { push, event, workout };
}

const todoOf = async (workoutId: string) => (await db().todoItems.get(todoIdOf(workoutId)))!;
const eventOf = async (id: string) => (await db().calendarEvents.get(id))!;
const slot = (event: CalendarEventRow) => [jakartaDayKey(new Date(event.start)), jakartaClock(event.start), jakartaClock(event.end)];

const resave = (event: CalendarEventRow, patch: Partial<Parameters<typeof saveEvent>[0]>) =>
  saveEvent({
    id: event.id,
    title: event.title,
    start: new Date(event.start),
    end: new Date(event.end),
    allDay: event.allDay,
    ...patch,
  });

async function stamps() {
  const rows = [
    ...(await db().workouts.toArray()),
    ...(await db().todoItems.toArray()),
    ...(await db().calendarEvents.toArray()),
  ];
  return rows.map((row) => [row.id, row.updatedAt]);
}

describe('linking an event', () => {
  it('creates one workout and one to-do with the day and start time, and saving again adds nothing', async () => {
    const { push, event, workout } = await plan();
    expect(workout).toMatchObject({ routineId: push.id, name: 'Push', day, time: '18:00', planned: true });
    await resave(event, { workout: push.id });
    expect(await db().workouts.count()).toBe(1);
    const todos = await listTodosForDay(day);
    expect(todos).toHaveLength(1);
    expect(todos[0]).toMatchObject({ id: `workout-${workout.id}`, text: 'Push', time: '18:00', checked: false });
    expect(workoutIdOf(todos[0]!.id)).toBe(workout.id);
    expect(workoutIdOf('abc')).toBeNull();
  });

  it('gives an all-day event an untimed to-do, and an event over midnight its start day', async () => {
    const allDay = await saveEvent({ title: 'Legs', start: at(day, '00:00'), end: at(day, '01:00'), allDay: true, workout: EMPTY_WORKOUT });
    const a = (await workoutForEvent(allDay.id))!;
    expect((await todoOf(a.id)).time).toBeNull();
    const late = await saveEvent({ title: 'Night', start: at(day, '23:30'), end: at(next, '00:30'), workout: EMPTY_WORKOUT });
    expect((await workoutForEvent(late.id))!).toMatchObject({ day, time: '23:30', name: 'Night' });
  });

  it('None removes an unstarted workout with its to-do, and keeps a started one without the event', async () => {
    const { event, workout } = await plan();
    await resave(event, { workout: null });
    expect(await getWorkout(workout.id)).toBeUndefined();
    expect((await todoOf(workout.id)).deleted).toBe(true);

    const second = await plan();
    await startWorkout(second.workout.id);
    await resave(second.event, { workout: null });
    expect(await getWorkout(second.workout.id)).toMatchObject({ eventId: null });
    expect((await todoOf(second.workout.id)).deleted).toBe(false);
  });

  it('keeps the link when the event is moved, and moves workout and to-do', async () => {
    const { event, workout } = await plan();
    await resave(event, { start: at(next, '07:00'), end: at(next, '08:00') });
    expect(await getWorkout(workout.id)).toMatchObject({ day: next, time: '07:00' });
    expect(await todoOf(workout.id)).toMatchObject({ day: next, time: '07:00' });
  });

  it('deletes an unstarted workout with its event, and keeps a done one', async () => {
    const { event, workout } = await plan();
    await deleteEvent(event.id);
    expect(await getWorkout(workout.id)).toBeUndefined();
    expect((await todoOf(workout.id)).deleted).toBe(true);

    const second = await plan();
    await toggleTodo(todoIdOf(second.workout.id));
    await deleteEvent(second.event.id);
    expect(await getWorkout(second.workout.id)).toMatchObject({ eventId: null });
  });
});

describe('the to-do', () => {
  it('moves and re-times the event, keeping its length', async () => {
    const { event, workout } = await plan();
    await setTodoTime(todoIdOf(workout.id), '06:15');
    expect(slot(await eventOf(event.id))).toEqual([day, '06:15', '07:45']);
    await moveTodo(todoIdOf(workout.id), next, 0);
    expect(slot(await eventOf(event.id))).toEqual([next, '06:15', '07:45']);
    expect(await getWorkout(workout.id)).toMatchObject({ day: next, time: '06:15' });
  });

  it('cleared to any time leaves the event, until a later event move', async () => {
    const { event, workout } = await plan();
    await setTodoTime(todoIdOf(workout.id), null);
    expect(slot(await eventOf(event.id))).toEqual([day, '18:00', '19:30']);
    await reconcileWorkouts();
    expect((await todoOf(workout.id)).time).toBeNull();
    await moveTodo(todoIdOf(workout.id), next, 0);
    expect(slot(await eventOf(event.id))).toEqual([next, '18:00', '19:30']);
    await resave(await eventOf(event.id), { start: at(next, '20:00'), end: at(next, '21:00') });
    expect((await todoOf(workout.id)).time).toBe('20:00');
  });

  it('marks the workout done when ticked, and reopens it keeping logged sets', async () => {
    const { workout } = await plan();
    const started = (await startWorkout(workout.id))!;
    started.exercises[0]!.sets[0] = { ...started.exercises[0]!.sets[0]!, kg: 50, done: true };
    await saveExercises(workout.id, started.exercises);
    await toggleTodo(todoIdOf(workout.id));
    expect((await getWorkout(workout.id))!.doneAt).not.toBeNull();
    await toggleTodo(todoIdOf(workout.id));
    const reopened = (await getWorkout(workout.id))!;
    expect(reopened.doneAt).toBeNull();
    expect(reopened.exercises[0]!.sets[0]).toMatchObject({ kg: 50, done: true });
  });

  it('deleted: takes an unstarted workout and leaves the event, but only itself once started', async () => {
    const { event, workout } = await plan();
    await deleteTodo(todoIdOf(workout.id));
    expect(await getWorkout(workout.id)).toBeUndefined();
    expect((await eventOf(event.id)).deleted).toBe(false);

    const second = await plan();
    await startWorkout(second.workout.id);
    await deleteTodo(todoIdOf(second.workout.id));
    await reconcileWorkouts();
    expect(await getWorkout(second.workout.id)).toBeDefined();
    expect((await todoOf(second.workout.id)).deleted).toBe(true);
  });

  it('is skipped by tick all', async () => {
    const { workout } = await plan();
    await addTodo('Milk', day);
    await tickAllTodos(day);
    expect((await getWorkout(workout.id))!.doneAt).toBeNull();
    expect((await listTodosForDay(day)).map((t) => t.checked).sort()).toEqual([false, true]);
  });
});

describe('reconcileWorkouts', () => {
  const later = () => Date.now() + 1000;

  it('writes nothing on rows that agree, and nothing on a second run after a repair', async () => {
    const { event, workout } = await plan();
    const before = await stamps();
    expect(await reconcileWorkouts()).toBe(0);
    expect(await stamps()).toEqual(before);

    await db().calendarEvents.update(event.id, { start: at(next, '09:00').getTime(), end: at(next, '10:00').getTime(), updatedAt: later() });
    expect(await reconcileWorkouts()).toBe(1);
    expect(await todoOf(workout.id)).toMatchObject({ day: next, time: '09:00' });
    const after = await stamps();
    expect(await reconcileWorkouts()).toBe(0);
    expect(await stamps()).toEqual(after);
  });

  it('takes a to-do another tool moved and ticked, and moves the event', async () => {
    const { event, workout } = await plan();
    await db().todoItems.update(todoIdOf(workout.id), { day: next, checked: true, doneAt: 5, updatedAt: later() });
    await reconcileWorkouts();
    expect(await getWorkout(workout.id)).toMatchObject({ day: next, doneAt: 5 });
    expect(slot(await eventOf(event.id))).toEqual([next, '18:00', '19:30']);
  });

  it('lets a newer workout win over the to-do tick', async () => {
    const { workout } = await plan();
    await db().workouts.update(workout.id, { doneAt: 9, updatedAt: later() });
    await reconcileWorkouts();
    expect(await todoOf(workout.id)).toMatchObject({ checked: true, doneAt: 9 });
  });

  it('applies the deletion rules to rows deleted elsewhere', async () => {
    const a = await plan();
    await db().calendarEvents.update(a.event.id, { deleted: true, updatedAt: later() });
    const b = await plan();
    await db().todoItems.update(todoIdOf(b.workout.id), { deleted: true, updatedAt: later() });
    await reconcileWorkouts();
    expect(await getWorkout(a.workout.id)).toBeUndefined();
    expect((await todoOf(a.workout.id)).deleted).toBe(true);
    expect(await getWorkout(b.workout.id)).toBeUndefined();
    expect((await eventOf(b.event.id)).deleted).toBe(false);
  });

  it('recreates only a to-do that never existed, for a planned open workout', async () => {
    const { workout } = await plan();
    await db().todoItems.delete(todoIdOf(workout.id));
    const extra = await startNewWorkout(null);
    await reconcileWorkouts();
    expect((await todoOf(workout.id)).deleted).toBe(false);
    expect(await db().todoItems.get(todoIdOf(extra.id))).toBeUndefined();
  });
});

describe('reconcileWorkouts while a change is still arriving', () => {
  it('leaves a workout alone until its rows have settled, so a late log is not overwritten', async () => {
    const { workout } = await plan();
    await startWorkout(workout.id);
    const old = (await getWorkout(workout.id))!;
    const now = Date.now();
    await db().todoItems.update(todoIdOf(workout.id), { checked: true, doneAt: now, updatedAt: now + 1 });

    expect(await reconcileWorkouts(15_000)).toBe(0);
    expect(await getWorkout(workout.id)).toEqual(old);

    const past = now - 60_000;
    await db().workouts.update(workout.id, { updatedAt: past });
    await db().calendarEvents.update(workout.eventId!, { updatedAt: past });
    await db().todoItems.update(todoIdOf(workout.id), { updatedAt: past + 1 });
    expect(await reconcileWorkouts(15_000)).toBe(1);
    expect((await getWorkout(workout.id))!.doneAt).toBe(now);
  });
});

describe('the log', () => {
  it('prefills from the last done workout with that exercise, without case', async () => {
    const earlier = await startNewWorkout(null);
    await saveExercises(earlier.id, [
      { id: 'x', name: ' bench PRESS ', kind: 'strength', sets: [{ kg: 40, reps: 8, minutes: null, km: null, done: true }] },
      { id: 'y', name: 'Treadmill', kind: 'cardio', sets: [{ kg: null, reps: null, minutes: 30, km: 5, done: true }] },
    ]);
    await finishWorkout(earlier.id, 30);
    const { workout } = await plan();
    const started = (await startWorkout(workout.id))!;
    expect(started.exercises[0]!.sets).toEqual([
      { kg: 40, reps: 8, minutes: null, km: null, done: false },
      { kg: null, reps: null, minutes: null, km: null, done: false },
    ]);
    const labels = await lastLabels(started);
    expect(labels.get('e1')).toBe('Last: 40 kg x 8');
    expect(labels.get('e2')).toBe('Last: 30 min, 5 km');
    expect((await openWorkout())!.id).toBe(workout.id);
  });

  it('finishing ticks the to-do, saves the times and leaves the event times', async () => {
    const { event, workout } = await plan();
    await startWorkout(workout.id);
    await finishWorkout(workout.id, 45);
    const done = (await getWorkout(workout.id))!;
    expect(done.endedAt! - done.startedAt!).toBe(45 * 60_000);
    expect((await todoOf(workout.id)).checked).toBe(true);
    expect(slot(await eventOf(event.id))).toEqual([day, '18:00', '19:30']);
    expect(await db().calendarEvents.count()).toBe(1);
  });

  it('adds a Health event at the real time for an unplanned workout, and no to-do', async () => {
    const extra = await startNewWorkout(null);
    await finishWorkout(extra.id, 20);
    const done = (await getWorkout(extra.id))!;
    expect(await eventOf(done.eventId!)).toMatchObject({ category: 'health', start: done.startedAt, end: done.endedAt });
    expect(done.planned).toBe(false);
    expect(await db().todoItems.count()).toBe(0);
    const before = await stamps();
    await reconcileWorkouts();
    expect(await stamps()).toEqual(before);
  });

  it('discards only a workout with nothing ticked', async () => {
    const { workout } = await plan();
    await startWorkout(workout.id);
    await discardWorkout(workout.id);
    expect(await getWorkout(workout.id)).toMatchObject({ startedAt: null, exercises: [] });
    const extra = await startNewWorkout(null);
    await discardWorkout(extra.id);
    expect(await getWorkout(extra.id)).toBeUndefined();
  });

  it('parses amounts: empty, comma, negative and out of range', () => {
    expect(parseAmount('', 'kg')).toBeNull();
    expect(parseAmount('12,5', 'kg')).toBe(12.5);
    expect(parseAmount('-1', 'kg')).toBeNull();
    expect(parseAmount('abc', 'km')).toBeNull();
    expect(parseAmount('5000', 'minutes')).toBe(1440);
    expect(parseAmount('8.7', 'reps')).toBe(8);
  });
});

describe('deleteWorkout', () => {
  it('takes the to-do, keeps a planned event and removes the event an unplanned one added', async () => {
    const { event, workout } = await plan();
    await finishWorkout(workout.id, 30);
    await deleteWorkout(workout.id);
    expect(await getWorkout(workout.id)).toBeUndefined();
    expect((await todoOf(workout.id)).deleted).toBe(true);
    expect((await eventOf(event.id)).deleted).toBe(false);

    const extra = await startNewWorkout(null);
    await finishWorkout(extra.id, 20);
    const { eventId } = (await getWorkout(extra.id))!;
    await deleteWorkout(extra.id);
    expect((await eventOf(eventId!)).deleted).toBe(true);
    const before = await stamps();
    expect(await reconcileWorkouts()).toBe(0);
    expect(await stamps()).toEqual(before);
  });
});
