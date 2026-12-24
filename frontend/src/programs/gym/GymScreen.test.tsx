import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { db, openScope } from '../../data/db';
import { finishWorkout, saveRoutine, startNewWorkout, todoIdOf, workoutForEvent } from '../../data/gym';
import { todoInstant } from '../../data/overlap';
import { saveEvent } from '../calendar/store';
import { jakartaDayKey } from '../habits/time';
import { GymScreen } from './GymScreen';

vi.mock('../../app/session', () => ({
  useSession: () => ({ revision: 0, requestSync: () => {} }),
}));

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
});

const mount = (workoutId?: string) =>
  render(
    <MemoryRouter initialEntries={[{ pathname: '/gym', state: workoutId ? { workoutId } : null }]}>
      <GymScreen />
    </MemoryRouter>,
  );

async function planned() {
  const routine = (await saveRoutine({ name: 'Push', exercises: [{ id: 'e', name: 'Bench press', kind: 'strength', sets: 2 }] }))!;
  const today = jakartaDayKey();
  const event = await saveEvent({ title: 'Push', start: todoInstant(today, '10:00'), end: todoInstant(today, '11:00'), workout: routine.id });
  return (await workoutForEvent(event.id))!;
}

describe('GymScreen', () => {
  it('creates a routine with Enter', async () => {
    mount();
    fireEvent.click(await screen.findByRole('button', { name: 'New routine' }));
    fireEvent.change(screen.getByLabelText('Routine name'), { target: { value: 'Pull' } });
    fireEvent.change(screen.getByLabelText('Exercise 1 name'), { target: { value: 'Row' } });
    fireEvent.submit(screen.getByLabelText('Exercise 1 name').closest('form')!);
    expect(await screen.findByRole('button', { name: 'Edit Pull' })).toBeInTheDocument();
    expect((await db().gymRoutines.toArray())[0]!.exercises).toMatchObject([{ name: 'Row', sets: 3 }]);
  });

  it('starts from a deep link, ticks a set and finishes, which ticks the to-do', async () => {
    const workout = await planned();
    mount(workout.id);

    const tick = await screen.findByRole('button', { name: 'Bench press set 1 done' });
    const kg = screen.getByLabelText('Bench press set 1 kg');
    fireEvent.focus(kg);
    fireEvent.change(kg, { target: { value: '12,' } });
    expect(kg).toHaveValue('12,');
    fireEvent.change(kg, { target: { value: '12,5' } });
    fireEvent.click(tick);
    expect(tick).toHaveAttribute('aria-pressed', 'true');
    await waitFor(async () =>
      expect((await db().workouts.get(workout.id))!.exercises[0]!.sets[0]).toMatchObject({ kg: 12.5, done: true }),
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'Finish' })[1]!);
    fireEvent.submit(screen.getByLabelText('Minutes').closest('form')!);
    await waitFor(async () => expect((await db().todoItems.get(todoIdOf(workout.id)))!.checked).toBe(true));
  });

  it('asks before starting a second workout', async () => {
    const workout = await planned();
    await startNewWorkout(null);
    mount(workout.id);
    expect(await screen.findByText('A workout is already open')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Go back to it' }));
    expect(await screen.findByRole('button', { name: /Hold to discard workout/ })).toBeInTheDocument();
    expect((await db().workouts.get(workout.id))!.startedAt).toBeNull();
  });

  it('counts done sets and removes sets and exercises', async () => {
    const workout = await planned();
    mount(workout.id);

    fireEvent.click(await screen.findByRole('button', { name: 'Bench press set 1 done' }));
    expect(screen.getByText('1 of 2 sets done')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Bench press set 2' }));
    expect(screen.getByText('1 of 1 sets done')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Hold to remove Bench press/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Bench press set 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add set to Bench press' }));
    expect(screen.getByRole('button', { name: 'Bench press set 1 done' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Remove Bench press' }));
    await waitFor(async () => expect((await db().workouts.get(workout.id))!.exercises).toEqual([]));
  });

  it('deletes a done workout after a hold', async () => {
    const workout = await planned();
    await finishWorkout(workout.id, 10);
    mount(workout.id);

    fireEvent.pointerDown(await screen.findByRole('button', { name: /Hold to delete workout/ }));

    await waitFor(async () => expect((await db().workouts.get(workout.id))!.deleted).toBe(true), { timeout: 2000 });
  });
});
