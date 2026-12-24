import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import type { AgendaEntry } from '../../data/agenda';
import { db, type WorkoutRow } from '../../data/db';
import { workoutForEvent } from '../../data/gym';
import { SessionPanel, useSessionEvent, useSessionSections } from '../tasks/SessionSteps';
import { clock, dayStamp } from '../../data/format';
import { entryColour, type EventCategory } from './categories';

const kindLabel = { event: '', session: 'Proctor session', task: 'Task' } as const;

export function entryWhen(entry: AgendaEntry): string {
  if (entry.allDay) {
    const same = entry.start.toDateString() === entry.end.toDateString();
    return same
      ? `${dayStamp.format(entry.start)}, all day`
      : `${dayStamp.format(entry.start)} - ${dayStamp.format(entry.end)}, all day`;
  }
  if (entry.end.getTime() <= entry.start.getTime()) {
    return `${dayStamp.format(entry.start)}, ${clock.format(entry.start)}`;
  }
  if (entry.start.toDateString() === entry.end.toDateString()) {
    return `${dayStamp.format(entry.start)}, ${clock.format(entry.start)} - ${clock.format(entry.end)}`;
  }
  return `${dayStamp.format(entry.start)}, ${clock.format(entry.start)} - ${dayStamp.format(entry.end)}, ${clock.format(entry.end)}`;
}

export function EventDetails({
  entry,
  categories,
  onClose,
  onEdit,
  onDelete,
}: {
  entry: AgendaEntry;
  categories: EventCategory[];
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const owned = entry.kind === 'event';
  const label = kindLabel[entry.kind];
  const session = useSessionEvent(entry.id);
  const { sections, toggle } = useSessionSections(session);
  const [taskTitle, setTaskTitle] = useState('');
  const taskId = session?.taskId;
  const [workout, setWorkout] = useState<WorkoutRow>();

  useEffect(() => {
    if (!owned) return;
    let cancelled = false;
    void workoutForEvent(entry.id).then((row) => !cancelled && setWorkout(row));
    return () => {
      cancelled = true;
    };
  }, [entry.id, owned]);

  useEffect(() => {
    if (!taskId) return;
    let cancelled = false;
    void db()
      .taskPages.get(taskId)
      .then((page) => {
        if (!cancelled) setTaskTitle(page?.title ?? '');
      });
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="surface-3d rounded-2xl border-white/[0.07] font-sans text-foreground sm:max-w-[420px]"
        aria-label="Event details"
      >
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-start gap-2.5 pr-6 text-left text-[15px] font-semibold">
            <span
              aria-hidden="true"
              className="mt-0.5 w-[3px] shrink-0 self-stretch rounded-full"
              style={{ background: entryColour(entry, categories) }}
            />
            <span className="min-w-0 break-words">{entry.title}</span>
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-col gap-2">
          {label && (
            <span className="text-[11px] tracking-wide text-muted-foreground uppercase">{label}</span>
          )}
          <span className="font-mono text-[12.5px] text-muted-foreground">{entryWhen(entry)}</span>
          {taskId && taskTitle && (
            <Link to="/tasks" className="text-[13px] text-primary underline-offset-2 hover:underline">
              {taskTitle}
            </Link>
          )}
          {workout && (
            <Button asChild variant="outline" className="self-start">
              <Link to="/gym" state={{ workoutId: workout.id }}>
                {workout.doneAt !== null ? 'Open' : workout.startedAt !== null ? 'Continue' : 'Start'} workout
              </Link>
            </Button>
          )}
          {session && <SessionPanel sections={sections} onToggle={(id) => void toggle(id)} />}
          {entry.subtitle && (
            <p className="max-h-60 overflow-y-auto text-[13px] whitespace-pre-wrap">{entry.subtitle}</p>
          )}
        </div>

        <DialogFooter className="mt-2 flex-row flex-wrap gap-2 sm:justify-start">
          {owned &&
            (confirming ? (
              <Button variant="destructive" onClick={onDelete}>
                Really delete
              </Button>
            ) : (
              <Button variant="ghost" onClick={() => setConfirming(true)}>
                Delete
              </Button>
            ))}
          {owned && (
            <Button variant="gradient" className="ml-auto" onClick={onEdit}>
              Edit
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
