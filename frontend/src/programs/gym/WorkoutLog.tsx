import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Plus, X } from 'lucide-react';
import { cn } from 'cn';
import { useSession } from '../../app/session';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { DoneMark } from '../../components/ui/done-mark';
import { HoldButton } from '../../components/ui/hold-button';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import type { ExerciseKind, WorkoutExercise, WorkoutRow, WorkoutSet } from '../../data/db';
import { dayStamp } from '../../data/format';
import {
  AMOUNT_MAX,
  deleteWorkout,
  discardWorkout,
  FINISH_CAP_MINUTES,
  finishWorkout,
  getWorkout,
  lastLabels,
  parseAmount,
  saveExercises,
} from '../../data/gym';
import { LIMITS } from '../../data/limits';
import { dayFromKey } from '../habits/time';

const card = 'surface-3d rounded-2xl p-3 md:p-5';
const iconCell = 'size-11 shrink-0 md:size-9';
const iconColumn = 'w-11 shrink-0 md:w-9';

const fields: Record<ExerciseKind, readonly (keyof typeof AMOUNT_MAX)[]> = {
  strength: ['kg', 'reps'],
  cardio: ['minutes', 'km'],
};

const shown = (value: number | null) => (value === null ? '' : String(value));

function AmountInput({
  value,
  field,
  label,
  onChange,
}: {
  value: number | null;
  field: keyof typeof AMOUNT_MAX;
  label: string;
  onChange: (value: number | null) => void;
}) {
  const [text, setText] = useState(shown(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(shown(value));
  }, [value]);

  return (
    <Input
      className="inset-field h-11 min-w-0 flex-1 px-1 text-center tabular-nums md:h-9"
      inputMode={field === 'reps' ? 'numeric' : 'decimal'}
      aria-label={label}
      placeholder={field}
      value={text}
      onFocus={() => {
        focused.current = true;
      }}
      onBlur={() => {
        focused.current = false;
        setText(shown(value));
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
      onChange={(event) => {
        const next = event.target.value;
        if (!/^\d*([.,]\d*)?$/.test(next)) return;
        setText(next);
        onChange(parseAmount(next, field));
      }}
    />
  );
}

export function WorkoutLog({ id, onClose }: { id: string; onClose: () => void }) {
  const { revision, requestSync } = useSession();
  const [workout, setWorkout] = useState<WorkoutRow>();
  const [exercises, setExercises] = useState<WorkoutExercise[]>([]);
  const [last, setLast] = useState<Map<string, string>>(new Map());
  const [finishing, setFinishing] = useState<{ minutes: string; capped: boolean } | null>(null);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<ExerciseKind>('strength');
  const edits = useRef(0);

  const load = useCallback(async () => {
    const before = edits.current;
    const row = await getWorkout(id);
    const labels = row ? await lastLabels(row) : new Map<string, string>();
    if (edits.current !== before) return;
    if (!row) return onClose();
    setWorkout(row);
    setExercises(row.exercises);
    setLast(labels);
  }, [id, onClose]);

  useEffect(() => {
    void load();
  }, [load, revision]);

  if (!workout) return null;

  const write = (next: WorkoutExercise[]) => {
    edits.current += 1;
    setExercises(next);
    void saveExercises(id, next).then(requestSync);
  };

  const writeSet = (e: number, s: number, patch: Partial<WorkoutSet>) =>
    write(
      exercises.map((exercise, i) =>
        i === e ? { ...exercise, sets: exercise.sets.map((set, n) => (n === s ? { ...set, ...patch } : set)) } : exercise,
      ),
    );

  const blank = (): WorkoutSet => ({ kg: null, reps: null, minutes: null, km: null, done: false });

  const addExercise = () => {
    if (!name.trim()) return;
    const added = { id: crypto.randomUUID(), name: name.trim(), kind, sets: [blank()] };
    write([...exercises, added]);
    setName('');
    void lastLabels({ ...workout, exercises: [...exercises, added] }).then(setLast);
  };

  const removeExercise = (e: number) => write(exercises.filter((_, i) => i !== e));

  const removeSet = (e: number, s: number) =>
    write(exercises.map((exercise, i) => (i === e ? { ...exercise, sets: exercise.sets.filter((_, n) => n !== s) } : exercise)));

  const allSets = exercises.flatMap((exercise) => exercise.sets);
  const done = workout.doneAt !== null;
  const open = !done && workout.startedAt !== null;
  const empty = !exercises.some((exercise) => exercise.sets.some((set) => set.done));

  const askFinish = () => {
    const minutes = Math.max(0, Math.round((Date.now() - workout.startedAt!) / 60_000));
    setFinishing({ minutes: String(Math.min(minutes, FINISH_CAP_MINUTES)), capped: minutes > FINISH_CAP_MINUTES });
  };

  const finish = async () => {
    const minutes = parseAmount(finishing?.minutes ?? '', 'minutes');
    if (minutes === null) return;
    await finishWorkout(id, minutes);
    setFinishing(null);
    requestSync();
    await load();
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" className="max-md:h-11" onClick={onClose}>
          <ArrowLeft aria-hidden="true" />
          Back
        </Button>
        <span className="page__spacer" />
        {open && (
          <Button variant="gradient" className="max-md:h-11" onClick={askFinish}>
            Finish
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-3.5">
        <div className={card}>
          <div className="flex items-center gap-2">
            <h2 className="min-w-0 flex-1 text-[15px] font-semibold [overflow-wrap:anywhere]">{workout.name}</h2>
            {done && <DoneMark label="Done" />}
          </div>
          <p className="text-xs text-muted-foreground">
            {dayStamp.format(dayFromKey(workout.day))}
            {workout.startedAt !== null && workout.endedAt !== null &&
              `, ${Math.round((workout.endedAt - workout.startedAt) / 60_000)} min`}
          </p>
          <p className="text-xs text-muted-foreground">
            {allSets.filter((set) => set.done).length} of {allSets.length} sets done
          </p>
        </div>

        {exercises.map((exercise, e) => (
          <section key={exercise.id} className={card} aria-label={exercise.name}>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="min-w-0 flex-1 text-[14px] font-semibold [overflow-wrap:anywhere]">{exercise.name}</h3>
              {exercise.sets.some((set) => set.done) ? (
                <HoldButton
                  size="sm"
                  variant="ghost"
                  className="max-md:h-11"
                  action="remove"
                  aria-label={`Hold to remove ${exercise.name}`}
                  onConfirm={() => removeExercise(e)}
                />
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  className="max-md:h-11"
                  aria-label={`Remove ${exercise.name}`}
                  onClick={() => removeExercise(e)}
                >
                  Remove
                </Button>
              )}
            </div>
            {last.get(exercise.id) && <p className="text-xs text-muted-foreground">{last.get(exercise.id)}</p>}
            {exercise.sets.length > 0 && (
              <div aria-hidden="true" className="mt-3 flex gap-1 text-xs text-muted-foreground md:gap-2">
                <span className="w-4 shrink-0" />
                {fields[exercise.kind].map((field) => (
                  <span key={field} className="min-w-0 flex-1 text-center">
                    {field === 'minutes' ? 'min' : field}
                  </span>
                ))}
                <span className={iconColumn} />
                <span className={iconColumn} />
              </div>
            )}
            <ul className="m-0 mt-1 flex list-none flex-col gap-2 p-0">
              {exercise.sets.map((set, s) => (
                <li key={`${exercise.sets.length}-${s}`} className="flex items-center gap-1 md:gap-2">
                  <span className="w-4 shrink-0 text-xs text-muted-foreground tabular-nums">{s + 1}</span>
                  {fields[exercise.kind].map((field) => (
                    <AmountInput
                      key={field}
                      value={set[field]}
                      field={field}
                      label={`${exercise.name} set ${s + 1} ${field}`}
                      onChange={(value) => writeSet(e, s, { [field]: value })}
                    />
                  ))}
                  <button
                    type="button"
                    aria-pressed={set.done}
                    aria-label={`${exercise.name} set ${s + 1} done`}
                    className={cn(
                      iconCell,
                      'inset-field grid place-items-center rounded-[10px] outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                      set.done && 'border-primary! bg-primary! text-primary-foreground',
                    )}
                    onClick={() => writeSet(e, s, { done: !set.done })}
                  >
                    <Check size={16} aria-hidden className={cn(!set.done && 'opacity-25')} />
                  </button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={iconCell}
                    aria-label={`Remove ${exercise.name} set ${s + 1}`}
                    onClick={() => removeSet(e, s)}
                  >
                    <X size={14} aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
            {exercise.sets.length < LIMITS.sets && (
              <Button
                variant="ghost"
                size="sm"
                className="mt-2 max-md:h-11"
                aria-label={`Add set to ${exercise.name}`}
                onClick={() =>
                  write(
                    exercises.map((other, i) =>
                      i === e
                        ? { ...other, sets: [...other.sets, { ...(other.sets.at(-1) ?? blank()), done: false }] }
                        : other,
                    ),
                  )
                }
              >
                <Plus size={14} aria-hidden />
                Add set
              </Button>
            )}
          </section>
        ))}

        {exercises.length < LIMITS.exercises && (
          <form
            className={cn(card, 'flex flex-wrap gap-2')}
            onSubmit={(event) => {
              event.preventDefault();
              addExercise();
            }}
          >
            <Input
              className="inset-field min-w-[8rem] flex-1"
              aria-label="Exercise name"
              placeholder="Add an exercise…"
              maxLength={LIMITS.gymName}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <Select value={kind} onValueChange={(value) => setKind(value as ExerciseKind)}>
              <SelectTrigger aria-label="Kind" className="inset-field">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="strength">Strength</SelectItem>
                <SelectItem value="cardio">Cardio</SelectItem>
              </SelectContent>
            </Select>
            <Button type="submit" variant="raised" disabled={!name.trim()}>
              Add
            </Button>
          </form>
        )}

        {open && (
          <Button variant="gradient" className="w-full max-md:h-11" onClick={askFinish}>
            Finish
          </Button>
        )}

        {done && (
          <HoldButton
            className="self-start max-md:h-11"
            action="delete workout"
            onConfirm={() =>
              void deleteWorkout(id).then(() => {
                requestSync();
                onClose();
              })
            }
          />
        )}

        {open && empty && (
          <HoldButton
            className="self-start"
            action="discard workout"
            onConfirm={() =>
              void discardWorkout(id).then(() => {
                requestSync();
                onClose();
              })
            }
          />
        )}
      </div>

      {finishing && (
        <Dialog open onOpenChange={(next) => !next && setFinishing(null)}>
          <DialogContent className="sm:max-w-[360px]">
            <DialogHeader>
              <DialogTitle className="text-[15px]">Finish workout</DialogTitle>
            </DialogHeader>
            <form
              className="contents"
              onSubmit={(event) => {
                event.preventDefault();
                void finish();
              }}
            >
              <label className="flex flex-col gap-1.5 text-[12px] text-muted-foreground">
                Minutes
                <Input
                  autoFocus
                  inputMode="numeric"
                  className="inset-field text-foreground"
                  value={finishing.minutes}
                  onChange={(event) =>
                    /^\d*$/.test(event.target.value) && setFinishing({ ...finishing, minutes: event.target.value })
                  }
                />
              </label>
              {finishing.capped && (
                <p className="text-xs text-muted-foreground">
                  It was started over {FINISH_CAP_MINUTES} minutes ago. Set the real length.
                </p>
              )}
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setFinishing(null)}>
                  Cancel
                </Button>
                <Button type="submit" variant="gradient" disabled={finishing.minutes === ''}>
                  Save
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
