import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/ui/select';
import type { ExerciseKind, GymRoutineRow, RoutineExercise } from '../../data/db';
import { deleteRoutine, saveRoutine } from '../../data/gym';
import { LIMITS } from '../../data/limits';

const blank = (): RoutineExercise => ({ id: crypto.randomUUID(), name: '', kind: 'strength', sets: 3 });

export function RoutineEditor({
  initial,
  onDone,
  onCancel,
}: {
  initial: GymRoutineRow | null;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? '');
  const [exercises, setExercises] = useState<RoutineExercise[]>(initial?.exercises ?? [blank()]);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const patch = (at: number, change: Partial<RoutineExercise>) =>
    setExercises((all) => all.map((exercise, i) => (i === at ? { ...exercise, ...change } : exercise)));

  const submit = async () => {
    if (busy || !name.trim()) return;
    setBusy(true);
    await saveRoutine({ id: initial?.id, name, exercises });
    onDone();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[440px]">
        <DialogHeader>
          <DialogTitle className="text-[15px]">{initial ? 'Edit routine' : 'New routine'}</DialogTitle>
        </DialogHeader>
        <form
          className="flex min-w-0 flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <Input
            autoFocus
            className="inset-field"
            aria-label="Routine name"
            placeholder="Push day"
            maxLength={LIMITS.gymName}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {exercises.map((exercise, i) => (
              <li key={exercise.id} className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
                <Input
                  className="inset-field min-w-0 basis-full"
                  aria-label={`Exercise ${i + 1} name`}
                  placeholder="Exercise"
                  maxLength={LIMITS.gymName}
                  value={exercise.name}
                  onChange={(event) => patch(i, { name: event.target.value })}
                />
                <Select value={exercise.kind} onValueChange={(value) => patch(i, { kind: value as ExerciseKind })}>
                  <SelectTrigger aria-label={`Exercise ${i + 1} kind`} className="inset-field">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="strength">Strength</SelectItem>
                    <SelectItem value="cardio">Cardio</SelectItem>
                  </SelectContent>
                </Select>
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  Sets
                  <Input
                    className="inset-field w-16 text-foreground"
                    inputMode="numeric"
                    aria-label={`Exercise ${i + 1} sets`}
                    value={exercise.sets || ''}
                    onChange={(event) =>
                      /^\d*$/.test(event.target.value) &&
                      patch(i, { sets: Math.min(Number(event.target.value), LIMITS.sets) })
                    }
                  />
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="ml-auto"
                  aria-label={`Remove exercise ${i + 1}`}
                  onClick={() => setExercises((all) => all.filter((_, n) => n !== i))}
                >
                  <X size={14} aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
          {exercises.length < LIMITS.exercises && (
            <Button type="button" variant="ghost" className="self-start" onClick={() => setExercises((all) => [...all, blank()])}>
              <Plus size={14} aria-hidden />
              Add exercise
            </Button>
          )}
          <DialogFooter className="flex-row flex-wrap gap-2 sm:justify-start">
            <Button type="button" variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
            {initial &&
              (confirming ? (
                <Button type="button" variant="destructive" onClick={() => void deleteRoutine(initial.id).then(onDone)}>
                  Really delete
                </Button>
              ) : (
                <Button type="button" variant="ghost" onClick={() => setConfirming(true)}>
                  Delete
                </Button>
              ))}
            <Button type="submit" variant="gradient" className="ml-auto" disabled={!name.trim()}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
