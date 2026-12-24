import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Pencil, Plus } from 'lucide-react';
import { useSession } from '../../app/session';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { EmptyState } from '../../components/ui/empty-state';
import type { GymRoutineRow, WorkoutRow } from '../../data/db';
import { dayStamp } from '../../data/format';
import { getWorkout, listRoutines, listWorkouts, openWorkout, startNewWorkout, startWorkout } from '../../data/gym';
import { dayFromKey, jakartaDayKey } from '../habits/time';
import { RoutineEditor } from './RoutineEditor';
import { WorkoutLog } from './WorkoutLog';

const card = 'surface-3d rounded-2xl p-5';
const heading = 'text-[15px] font-semibold';
const rowText = 'min-w-0 flex-1 text-sm [overflow-wrap:anywhere]';
const RECENT = 10;

type Pending = { start: () => Promise<WorkoutRow | undefined>; openId: string };

export function GymScreen() {
  const { revision, requestSync } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const [workouts, setWorkouts] = useState<WorkoutRow[]>([]);
  const [routines, setRoutines] = useState<GymRoutineRow[]>([]);
  const [viewing, setViewing] = useState<string | null>(null);
  const [editing, setEditing] = useState<GymRoutineRow | 'new' | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const linked = (location.state as { workoutId?: string } | null)?.workoutId;
  const resumed = useRef(!!linked);

  const reload = useCallback(async () => {
    const [nextWorkouts, nextRoutines] = await Promise.all([listWorkouts(), listRoutines()]);
    setWorkouts(nextWorkouts);
    setRoutines(nextRoutines);
  }, []);

  useEffect(() => {
    void reload();
  }, [reload, revision]);

  const begin = useCallback(
    async (start: () => Promise<WorkoutRow | undefined>) => {
      const workout = await start();
      setPending(null);
      if (!workout) return;
      setViewing(workout.id);
      requestSync();
      await reload();
    },
    [reload, requestSync],
  );

  const ask = useCallback(
    async (start: () => Promise<WorkoutRow | undefined>, target?: string) => {
      const open = await openWorkout();
      if (open && open.id !== target) setPending({ start, openId: open.id });
      else await begin(start);
    },
    [begin],
  );

  const open = useCallback(
    async (id: string) => {
      const workout = await getWorkout(id);
      if (!workout) return;
      if (workout.startedAt !== null || workout.doneAt !== null) setViewing(id);
      else await ask(() => startWorkout(id), id);
    },
    [ask],
  );

  useEffect(() => {
    if (!linked) return;
    navigate(location.pathname + location.search, { replace: true, state: null });
    void open(linked);
  }, [linked, location.pathname, location.search, navigate, open]);

  useEffect(() => {
    if (resumed.current) return;
    resumed.current = true;
    void openWorkout().then((workout) => workout && setViewing((current) => current ?? workout.id));
  }, []);

  const close = useCallback(() => {
    setViewing(null);
    void reload();
  }, [reload]);

  const today = jakartaDayKey();
  const running = workouts.filter((w) => w.startedAt !== null && w.doneAt === null);
  const planned = workouts.filter((w) => w.planned && w.day === today && w.startedAt === null && w.doneAt === null);
  const recent = workouts
    .filter((w) => w.doneAt !== null)
    .sort((a, b) => b.doneAt! - a.doneAt!)
    .slice(0, RECENT);

  return (
    <div className="page px-4! py-4! md:px-8! md:py-6! font-sans text-foreground">
      {viewing ? (
        <WorkoutLog key={viewing} id={viewing} onClose={close} />
      ) : (
        <div className="flex flex-col gap-3.5">
          {running.length > 0 && (
            <section className={card} aria-label="Open workout">
              <h2 className={heading}>Open workout</h2>
              <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
                {running.map((workout) => (
                  <li key={workout.id} className="flex items-center gap-2">
                    <span className={rowText}>{workout.name}</span>
                    <Button variant="gradient" className="max-md:h-11" onClick={() => setViewing(workout.id)}>
                      Continue
                    </Button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className={card} aria-label="Today">
            <h2 className={heading}>Today</h2>
            {planned.length === 0 ? (
              <EmptyState className="mt-3">Nothing planned for today.</EmptyState>
            ) : (
              <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
                {planned.map((workout) => (
                  <li key={workout.id} className="flex items-center gap-2">
                    <span className={rowText}>
                      {workout.time && <span className="mr-1.5 text-muted-foreground tabular-nums">{workout.time}</span>}
                      {workout.name}
                    </span>
                    <Button
                      variant="raised"
                      className="max-md:h-11"
                      aria-label={`Start ${workout.name}`}
                      onClick={() => void open(workout.id)}
                    >
                      Start
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <Button variant="outline" className="mt-3 max-md:h-11" onClick={() => void ask(() => startNewWorkout(null))}>
              Start empty workout
            </Button>
          </section>

          <section className={card} aria-label="Routines">
            <div className="flex items-center justify-between gap-2">
              <h2 className={heading}>Routines</h2>
              <Button variant="gradient" className="max-md:h-11" onClick={() => setEditing('new')}>
                <Plus size={16} aria-hidden />
                New routine
              </Button>
            </div>
            {routines.length === 0 ? (
              <EmptyState className="mt-3">No routines yet.</EmptyState>
            ) : (
              <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
                {routines.map((routine) => (
                  <li key={routine.id} className="flex items-center gap-2">
                    <span className={rowText}>
                      {routine.name}
                      <span className="block text-xs text-muted-foreground">
                        {routine.exercises.map((exercise) => exercise.name).join(', ')}
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="max-md:size-11"
                      aria-label={`Edit ${routine.name}`}
                      onClick={() => setEditing(routine)}
                    >
                      <Pencil size={14} aria-hidden />
                    </Button>
                    <Button
                      variant="outline"
                      className="max-md:h-11"
                      aria-label={`Start ${routine.name}`}
                      onClick={() => void ask(() => startNewWorkout(routine.id))}
                    >
                      Start
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {recent.length > 0 && (
            <section className={card} aria-label="Recent">
              <h2 className={heading}>Recent</h2>
              <ul className="m-0 mt-3 flex list-none flex-col gap-2 p-0">
                {recent.map((workout) => (
                  <li key={workout.id}>
                    <button
                      type="button"
                      className="inset-field flex min-h-11 w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left"
                      onClick={() => setViewing(workout.id)}
                    >
                      <span className={rowText}>{workout.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {dayStamp.format(dayFromKey(workout.day))}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      {editing && (
        <RoutineEditor
          initial={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            requestSync();
            void reload();
          }}
        />
      )}

      {pending && (
        <Dialog open onOpenChange={(next) => !next && setPending(null)}>
          <DialogContent className="sm:max-w-[360px]">
            <DialogHeader>
              <DialogTitle className="text-[15px]">A workout is already open</DialogTitle>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={() => void begin(pending.start)}>
                Start anyway
              </Button>
              <Button
                variant="gradient"
                onClick={() => {
                  setViewing(pending.openId);
                  setPending(null);
                }}
              >
                Go back to it
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
