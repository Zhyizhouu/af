import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { cn } from 'cn';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import type { AgendaEntry } from '../../data/agenda';
import type { TodoItemRow, WorkoutRow } from '../../data/db';
import { getWorkout, workoutIdOf } from '../../data/gym';
import { StepMark } from './StepMark';
import { deleteTodo, toggleTodo, type TodoWithStep } from './store';
import type { After } from './useTodoDrag';

export interface TodoMeta {
  task: TodoWithStep['task'];
  clash: AgendaEntry[];
}

export type TodoVariant = 'day' | 'week';

/** The accent chip naming the agenda entry a to-do overlaps. */
export function DuringChip({ clash }: { clash: AgendaEntry[] }) {
  const first = clash[0];
  if (!first) return null;
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold text-[var(--af-accent)]">
      <span aria-hidden className="size-2 shrink-0 rounded-[2px] bg-[var(--af-accent)]" />
      <span className="truncate">{`during ${first.title}${clash.length > 1 ? ` +${clash.length - 1}` : ''}`}</span>
    </span>
  );
}

export function WorkoutLink({ todo }: { todo: TodoItemRow }) {
  const id = workoutIdOf(todo.id);
  const [workout, setWorkout] = useState<WorkoutRow>();

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    void getWorkout(id).then((row) => !cancelled && setWorkout(row));
    return () => {
      cancelled = true;
    };
  }, [id, todo]);

  if (!id || !workout) return null;
  const label = workout.doneAt !== null ? 'Open' : workout.startedAt !== null ? 'Continue' : 'Start';
  return (
    <Button asChild variant="outline" size="xs" className="shrink-0">
      <Link to="/gym" state={{ workoutId: id }} aria-label={`${label} ${todo.text}`} draggable={false}>
        {label}
      </Link>
    </Button>
  );
}

const addClasses = {
  day: { text: 'min-w-[8rem] flex-1', time: '', button: 'h-9' },
  week: { text: 'h-8 min-w-[8rem] flex-1 text-[13px]', time: 'h-8 text-[13px]', button: '' },
};

/** Text, time and Add controls; clears itself once `onAdd` resolves true. `onDismiss` adds Escape and blur-when-empty closing. */
export function AddForm({
  variant,
  onAdd,
  onDismiss,
}: {
  variant: TodoVariant;
  onAdd: (text: string, time: string | null) => Promise<boolean>;
  onDismiss?: () => void;
}) {
  const [text, setText] = useState('');
  const [time, setTime] = useState('');
  const classes = addClasses[variant];

  const submit = () => {
    if (!text.trim()) return;
    void onAdd(text, time || null).then((saved) => {
      if (!saved) return;
      setText('');
      setTime('');
    });
  };

  return (
    <div
      className="flex flex-wrap gap-2"
      onBlur={(event) => {
        if (onDismiss && !event.currentTarget.contains(event.relatedTarget) && !text.trim()) onDismiss();
      }}
      onKeyDown={(event) => {
        if (onDismiss && event.key === 'Escape') onDismiss();
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) submit();
      }}
    >
      <Input
        autoFocus={variant === 'week'}
        className={cn('inset-field', classes.text)}
        placeholder="Add an item…"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <Input
        type="time"
        step={300}
        aria-label="Time"
        className={cn('inset-field w-auto', classes.time)}
        value={time}
        onChange={(event) => setTime(event.target.value)}
      />
      <Button variant="raised" size="sm" className={classes.button} disabled={!text.trim()} onClick={submit}>
        Add
      </Button>
    </div>
  );
}

const checkClasses = {
  day: 'inset-field mt-px size-[18px] rounded-[5px]',
  week: 'inset-field mt-0.5 size-[18px] shrink-0 rounded-[5px]',
};

const deleteClasses = {
  day: undefined,
  week: 'shrink-0 opacity-0 group-focus-within/item:opacity-100 group-hover/item:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100',
};

/** Tick checkbox, text with step and clash strip, and delete button, as sibling cells of a row; `chip` shows the clash chip. */
export function RowCells({
  variant,
  item,
  meta,
  chip,
  after,
}: {
  variant: TodoVariant;
  item: TodoItemRow;
  meta: TodoMeta;
  chip: boolean;
  after: After;
}) {
  const week = variant === 'week';
  return (
    <>
      <Checkbox
        variant="tick"
        checked={item.checked}
        onCheckedChange={() => void after(() => toggleTodo(item.id))}
        aria-label={item.text}
        className={checkClasses[variant]}
      />
      <div className={cn('flex min-w-0 items-start gap-2', week && 'flex-1')}>
        <div className="min-w-0 flex-1">
          {week ? (
            <div className="text-sm [overflow-wrap:anywhere]">
              {item.time && <span className="mr-1.5 font-semibold text-muted-foreground tabular-nums">{item.time}</span>}
              <span className={cn(item.checked && 'is-done-text')}>{item.text}</span>
            </div>
          ) : (
            <span className={cn('block truncate text-sm', item.checked && 'is-done-text')}>{item.text}</span>
          )}
          {(meta.task || chip) && (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
              {meta.task && <StepMark task={meta.task} compact={week} />}
              {chip && <DuringChip clash={meta.clash} />}
            </div>
          )}
        </div>
        <WorkoutLink todo={item} />
      </div>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Delete"
        className={deleteClasses[variant]}
        onClick={() => void after(() => deleteTodo(item.id))}
      >
        <X size={14} aria-hidden />
      </Button>
    </>
  );
}
