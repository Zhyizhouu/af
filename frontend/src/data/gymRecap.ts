import { addDaysToKey } from '../programs/habits/time';
import { db, type GymRecap, type WorkoutRow } from './db';

export type { GymRecap };

export const MAX_BESTS = 10;

function heaviest(workouts: WorkoutRow[]): Map<string, { name: string; kg: number }> {
  const found = new Map<string, { name: string; kg: number }>();
  for (const workout of workouts) {
    for (const exercise of workout.exercises) {
      if (exercise.kind !== 'strength') continue;
      const key = exercise.name.trim().toLowerCase();
      for (const set of exercise.sets) {
        if (!set.done || set.kg === null || set.kg <= (found.get(key)?.kg ?? -1)) continue;
        found.set(key, { name: exercise.name, kg: set.kg });
      }
    }
  }
  return found;
}

export async function gymRecap(start: string, end: string, today: string): Promise<GymRecap> {
  const all = await db().workouts.filter((w) => !w.deleted && w.day <= end).toArray();
  const period = all.filter((w) => w.day >= start);
  const done = period.filter((w) => w.doneAt !== null);
  const before = heaviest(all.filter((w) => w.day < start && w.doneAt !== null));
  const planned = period.filter((w) => w.planned);
  const recap: GymRecap = {
    planned: planned.length,
    plannedDone: planned.filter((w) => w.doneAt !== null).length,
    extra: done.filter((w) => !w.planned).length,
    minutes: done.reduce(
      (sum, w) => sum + (w.startedAt !== null && w.endedAt !== null ? Math.round((w.endedAt - w.startedAt) / 60_000) : 0),
      0,
    ),
    sets: done.reduce((sum, w) => sum + w.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0), 0),
    bests: [...heaviest(done)]
      .filter(([key, best]) => best.kg > (before.get(key)?.kg ?? Infinity))
      .map(([, best]) => best)
      .sort((a, b) => b.kg - a.kg)
      .slice(0, MAX_BESTS),
  };
  if (addDaysToKey(start, 6) !== end) return recap;
  recap.days = Array.from({ length: 7 }, (_, i) => {
    const day = addDaysToKey(start, i);
    const on = period.filter((w) => w.day === day);
    const state = on.some((w) => w.doneAt !== null)
      ? 'done'
      : on.some((w) => w.planned)
        ? day < today
          ? 'missed'
          : 'planned'
        : 'rest';
    return { day, state };
  });
  return recap;
}
