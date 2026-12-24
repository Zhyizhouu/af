import { beforeEach, describe, expect, it } from 'vitest';
import { db, openScope, type WorkoutRow } from './db';
import { saveEvaluation } from './evaluations';
import { gymRecap } from './gymRecap';

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
});

const workout = (id: string, patch: Partial<WorkoutRow>): WorkoutRow => ({
  id,
  routineId: null,
  name: 'Push',
  day: '2026-12-14',
  time: null,
  eventId: null,
  planned: true,
  startedAt: null,
  endedAt: null,
  doneAt: null,
  exercises: [],
  createdAt: 1,
  updatedAt: 1,
  deleted: false,
  ...patch,
});

const lifted = (name: string, kg: number, done = true) => ({
  id: name,
  name,
  kind: 'strength' as const,
  sets: [{ kg, reps: 5, minutes: null, km: null, done }],
});

async function seed() {
  await db().workouts.bulkPut([
    workout('before', { day: '2026-12-01', doneAt: 1, exercises: [lifted('Bench', 40), lifted('Squat', 90)] }),
    workout('done', {
      doneAt: 1,
      startedAt: 0,
      endedAt: 45 * 60_000,
      exercises: [lifted('bench', 45), lifted('Squat', 80), lifted('Row', 30), lifted('Squat heavy', 200, false)],
    }),
    workout('quick', { day: '2026-12-15', doneAt: 1 }),
    workout('missed', { day: '2026-12-16' }),
    workout('soon', { day: '2026-12-19' }),
    workout('extra', { day: '2026-12-17', planned: false, doneAt: 1 }),
    workout('gone', { deleted: true, doneAt: 1 }),
  ]);
}

describe('gymRecap', () => {
  it('counts planned, unplanned, time, sets, new bests and the seven days', async () => {
    await seed();
    const recap = await gymRecap('2026-12-14', '2026-12-20', '2026-12-18');
    expect(recap).toMatchObject({ planned: 4, plannedDone: 2, extra: 1, minutes: 45, sets: 3 });
    expect(recap.bests).toEqual([{ name: 'bench', kg: 45 }]);
    expect(recap.days!.map((d) => d.state)).toEqual(['done', 'done', 'missed', 'done', 'rest', 'planned', 'rest']);
  });

  it('has no day cells for a month', async () => {
    await seed();
    expect((await gymRecap('2026-12-01', '2026-12-31', '2026-12-18')).days).toBeUndefined();
  });

  it('is stored with the saved evaluation and does not change after', async () => {
    await seed();
    const saved = await saveEvaluation({ kind: 'week', start: '2026-12-14', end: '2026-12-20', prompts: ['a'], answers: ['b'] });
    await db().workouts.clear();
    expect((await db().evaluations.get(saved.id))!.gym).toMatchObject({ planned: 4, plannedDone: 2 });
  });
});
