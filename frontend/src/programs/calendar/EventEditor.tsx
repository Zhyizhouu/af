import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select';
import type { AgendaEntry } from '../../data/agenda';
import { EMPTY_WORKOUT } from '../../data/gym';
import { notificationPermission, requestNotificationPermission } from '../../data/notifications';
import { reminderOptions } from '../../data/reminders';
import { suggestCategory, type EventCategory } from './categories';
import { toneColor } from '../../data/tones';
import { taskProgress } from '../tasks/sections';
import { stateText } from '../tasks/SessionSteps';

const NO_TASK = '__none';
const NO_WORKOUT = '__none';
const NO_ROUTINES: readonly { id: string; name: string }[] = [];
const NO_HISTORY: readonly { title: string; category: string; start: Date }[] = [];

interface SectionOption {
  id: string;
  title: string;
  done: number;
  total: number;
  state: keyof typeof stateText;
}

const localInput = (value: Date): string => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}` +
    `T${pad(value.getHours())}:${pad(value.getMinutes())}`
  );
};

/**
 * Create or edit one event.
 *
 * Deleting asks first. That is inconsistent with the calendar's own delete
 * elsewhere in AF and consistent with the session one — the two patterns are a
 * known wrinkle, and the safer of them is the one to copy.
 */
export function EventEditor({
  initial,
  start,
  categories,
  tasks = [],
  initialTask = null,
  initialSectionIds = [],
  history = NO_HISTORY,
  routines = NO_ROUTINES,
  initialWorkout = null,
  workoutLocked = false,
  onSave,
  onCancel,
  onDelete,
}: {
  initial: AgendaEntry | null;
  start: Date;
  categories: EventCategory[];
  tasks?: { id: string; title: string }[];
  initialTask?: string | null;
  initialSectionIds?: string[];
  history?: typeof NO_HISTORY;
  routines?: typeof NO_ROUTINES;
  initialWorkout?: string | null;
  workoutLocked?: boolean;
  onSave: (input: {
    title: string;
    start: Date;
    end: Date;
    notes: string;
    allDay: boolean;
    category: string;
    reminderMinutes: number;
    taskId: string | null;
    sectionIds: string[];
    workout?: string | null;
  }) => void | Promise<void>;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [title, setTitle] = useState(
    initial?.title ?? (initialTask ? (tasks.find((task) => task.id === initialTask)?.title ?? '') : ''),
  );
  const [notes, setNotes] = useState(initial?.subtitle ?? '');
  const [allDay, setAllDay] = useState(initial?.allDay ?? false);
  const [clicked, setCategory] = useState(initial ? initial.category || 'other' : null);
  const [from, setFrom] = useState(localInput(initial?.start ?? start));
  const [to, setTo] = useState(
    localInput(initial?.end ?? new Date(start.getTime() + 3600_000)),
  );
  const length = useRef(Math.max(new Date(to).getTime() - new Date(from).getTime(), 0) || 3600_000);
  const changeFrom = (value: string) => {
    setFrom(value);
    const at = new Date(value).getTime();
    if (Number.isFinite(at)) setTo(localInput(new Date(at + length.current)));
  };
  const changeTo = (value: string) => {
    setTo(value);
    const span = new Date(value).getTime() - new Date(from).getTime();
    if (span > 0) length.current = span;
  };
  const [reminderMinutes, setReminderMinutes] = useState(initial?.reminderMinutes ?? 0);
  const [reminderBlocked, setReminderBlocked] = useState(
    (initial?.reminderMinutes ?? 0) > 0 && notificationPermission() === 'denied',
  );
  const [confirming, setConfirming] = useState(false);
  const [taskId, setTaskId] = useState<string | null>(initialTask);
  const [sectionIds, setSectionIds] = useState<string[]>(initialSectionIds);
  const [options, setOptions] = useState<SectionOption[]>([]);
  const [workout, setWorkout] = useState<string | null>(initialWorkout);
  const autoTitle = useRef<string | null>(null);
  const pickWorkout = (value: string) => {
    const next = value === NO_WORKOUT ? null : value;
    setWorkout(next);
    if (!next) return;
    setTaskId(null);
    setSectionIds([]);
    const name = routines.find((routine) => routine.id === next)?.name;
    if (name && (!title.trim() || title === autoTitle.current)) {
      autoTitle.current = name;
      setTitle(name);
    }
  };
  const unknownRoutine = workout && workout !== EMPTY_WORKOUT && !routines.some((routine) => routine.id === workout);

  useEffect(() => {
    if (!taskId) {
      setOptions([]);
      return;
    }
    let cancelled = false;
    void taskProgress(taskId).then((rows) => {
      if (cancelled) return;
      setOptions(rows.map(({ section, ...progress }) => ({ id: section.id, title: section.title, ...progress })));
    });
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  const picked = sectionIds
    .map((id) => options.find((option) => option.id === id))
    .filter((option): option is SectionOption => !!option);
  const available = options.filter((option) => !sectionIds.includes(option.id));

  const readOnly = initial?.kind === 'session';

  const suggestion = clicked === null && !workout ? suggestCategory(title, history, categories) : null;
  const category = clicked ?? (workout ? 'health' : suggestion) ?? 'other';

  const valid =
    !!title.trim() &&
    Number.isFinite(new Date(from).getTime()) &&
    Number.isFinite(new Date(to).getTime());
  const saving = useRef(false);
  const submit = async () => {
    if (saving.current || !valid) return;
    saving.current = true;
    const startAt = new Date(from);
    const endAt = new Date(to);
    try {
      await onSave({
        title: title.trim(),
        start: startAt,
        // An end at or before its start is repaired to an hour rather
        // than refused: the time is a guess either way, the event is not.
        end: endAt > startAt ? endAt : new Date(startAt.getTime() + 3600_000),
        notes,
        allDay,
        category,
        reminderMinutes,
        taskId,
        sectionIds: taskId ? sectionIds : [],
        workout: workoutLocked || (workout === null && initialWorkout === null) ? undefined : workout,
      });
    } finally {
      saving.current = false;
    }
  };

  const footer = (
    <DialogFooter className="mt-2 flex-row flex-wrap gap-2 sm:justify-start">
      <Button type="button" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
      {onDelete && !readOnly && (
        confirming ? (
          <Button type="button" variant="destructive" onClick={onDelete}>
            Really delete
          </Button>
        ) : (
          <Button type="button" variant="ghost" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        )
      )}
      {!readOnly && (
        <Button type="submit" variant="gradient" className="ml-auto" disabled={!valid}>
          Save
        </Button>
      )}
    </DialogFooter>
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        className="surface-3d rounded-2xl border-white/[0.07] font-sans text-foreground sm:max-w-[420px]"
        aria-label="Event"
      >
        <DialogHeader>
          <DialogTitle className="text-[15px] font-semibold">
            {readOnly ? 'Session' : initial ? 'Edit event' : 'New event'}
          </DialogTitle>
        </DialogHeader>

        {readOnly ? (
          <p className="text-[13px] text-muted-foreground">
            This is a proctor session. Edit it in Checklists — the calendar shows it but
            does not own it.
          </p>
        ) : (
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="event-title" className="text-[12px] text-muted-foreground">
                  Title
                </Label>
                <Input
                  id="event-title"
                  className="inset-field rounded-[10px]"
                  value={title}
                  autoFocus
                  onChange={(event) => setTitle(event.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="event-start" className="text-[12px] text-muted-foreground">
                  Start
                </Label>
                <Input
                  id="event-start"
                  className="inset-field rounded-[10px]"
                  type="datetime-local"
                  value={from}
                  onChange={(event) => changeFrom(event.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="event-end" className="text-[12px] text-muted-foreground">
                  End
                </Label>
                <Input
                  id="event-end"
                  className="inset-field rounded-[10px]"
                  type="datetime-local"
                  value={to}
                  onChange={(event) => changeTo(event.target.value)}
                />
              </div>

              <Label className="flex items-center gap-2">
                <Checkbox
                  checked={allDay}
                  onCheckedChange={(checked) => setAllDay(checked === true)}
                />
                <span className="text-[12px] text-muted-foreground">All day</span>
              </Label>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-baseline gap-2">
                  <span className="text-[12px] text-muted-foreground">Category</span>
                  {suggestion && (
                    <span className="text-[11px] text-muted-foreground">From the title</span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {categories.map((option) => (
                    <button
                      key={option.slug}
                      type="button"
                      aria-pressed={category === option.slug}
                      className={cn(
                        'inset-field inline-flex items-center gap-1.5 rounded-[10px] px-2 py-1 text-[11px] text-muted-foreground',
                        category === option.slug && 'border-[var(--c-accent)]! bg-[var(--c-sunken)]! font-semibold text-foreground',
                      )}
                      onClick={() => setCategory(option.slug)}
                    >
                      <span
                        className="size-1.5 rounded-full"
                        style={{ background: toneColor(option.toneIndex) }}
                      />
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="event-task" className="text-[12px] text-muted-foreground">
                  Task
                </Label>
                <Select
                  value={taskId ?? NO_TASK}
                  disabled={workoutLocked}
                  onValueChange={(value) => {
                    setTaskId(value === NO_TASK ? null : value);
                    setSectionIds([]);
                    if (value !== NO_TASK) setWorkout(null);
                  }}
                >
                  <SelectTrigger id="event-task" className="inset-field w-full rounded-[10px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_TASK}>None</SelectItem>
                    {tasks.map((task) => (
                      <SelectItem key={task.id} value={task.id}>
                        {task.title || 'Untitled'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {taskId && options.length === 0 && (
                  <p className="text-xs text-muted-foreground">This task has no sections yet.</p>
                )}
                {available.length > 0 && (
                  <div className="flex flex-wrap gap-1.5" role="group" aria-label="Sections to add">
                    {available.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className="inset-field rounded-[4px] px-2 py-1 text-[11px] text-muted-foreground hover:bg-primary/[0.07] hover:text-foreground"
                        onClick={() => setSectionIds((ids) => [...ids, option.id])}
                      >
                        {option.title}
                      </button>
                    ))}
                  </div>
                )}
                {picked.length > 0 && (
                  <div className="flex flex-col gap-1.5" role="list" aria-label="This session">
                    <span className="text-[11px] font-bold tracking-[0.06em] text-muted-foreground uppercase">
                      This session
                    </span>
                    {picked.map((option) => (
                      <div
                        key={option.id}
                        role="listitem"
                        className="flex items-center gap-2 rounded-[4px] border border-border bg-card px-2.5 py-1.5 text-[13px] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-top-1 motion-safe:duration-[160ms]"
                      >
                        <span className="min-w-0 flex-1 truncate">{option.title}</span>
                        <span className={cn('font-mono text-xs tabular-nums', stateText[option.state])}>
                          {option.done}/{option.total}
                        </span>
                        <button
                          type="button"
                          aria-label={`Remove ${option.title}`}
                          className="rounded-[4px] p-0.5 text-muted-foreground hover:bg-primary/[0.07] hover:text-foreground"
                          onClick={() => setSectionIds((ids) => ids.filter((id) => id !== option.id))}
                        >
                          <X className="size-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="event-workout" className="text-[12px] text-muted-foreground">
                  Workout
                </Label>
                <Select value={workout ?? NO_WORKOUT} disabled={workoutLocked} onValueChange={pickWorkout}>
                  <SelectTrigger id="event-workout" className="inset-field w-full rounded-[10px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_WORKOUT}>None</SelectItem>
                    {routines.map((routine) => (
                      <SelectItem key={routine.id} value={routine.id}>
                        {routine.name}
                      </SelectItem>
                    ))}
                    {unknownRoutine && <SelectItem value={workout}>Deleted routine</SelectItem>}
                    <SelectItem value={EMPTY_WORKOUT}>Empty workout</SelectItem>
                  </SelectContent>
                </Select>
                {workoutLocked && (
                  <p className="text-xs text-muted-foreground">This workout has been started, so it cannot change.</p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="event-notes" className="text-[12px] text-muted-foreground">
                  Notes
                </Label>
                <textarea
                  id="event-notes"
                  className="inset-field min-h-16 w-full rounded-[10px] px-3 py-2 text-sm outline-none"
                  rows={2}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="event-reminder" className="text-[12px] text-muted-foreground">
                  Remind me
                </Label>
                <Select
                  value={String(reminderMinutes)}
                  onValueChange={async (value) => {
                    const minutes = Number(value);
                    setReminderMinutes(minutes);
                    if (minutes > 0) {
                      const permission = await requestNotificationPermission();
                      setReminderBlocked(permission === 'denied' || permission === 'unsupported');
                    } else {
                      setReminderBlocked(false);
                    }
                  }}
                >
                  <SelectTrigger id="event-reminder" className="inset-field w-full rounded-[10px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {reminderOptions.map((option) => (
                      <SelectItem key={option.minutes} value={String(option.minutes)}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {reminderBlocked && (
                <p className="text-[13px] text-muted-foreground">
                  Notifications are blocked for this site, so this reminder will not show. Allow
                  them in your browser's site settings to fix that.
                </p>
              )}
            </div>
            {footer}
          </form>
        )}

        {readOnly && footer}
      </DialogContent>
    </Dialog>
  );
}
