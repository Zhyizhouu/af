import { useId, useState, type FormEvent, type JSX } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '../../../components/ui/button';
import { Checkbox } from '../../../components/ui/checkbox';
import { Input } from '../../../components/ui/input';
import { db } from '../../../data/db';
import { bumpGoalCount, deleteGoal, saveGoal } from '../../../data/goals';
import { addDaysToKey, dayFromKey, jakartaClock, jakartaDayKey, jakartaOffsetMs, weekStartKey } from '../../habits/time';
import { toggleHabit, todayKey } from '../../habits/store';
import { toggleTodo } from '../../todo/store';
import { DailyList, useJakartaToday } from '../../daily/DailyList';
import { formatDuration, oneDecimal } from './model';
import type { DeskGoal, DeskModel, DeskObjectId, DeskRow } from './types';
import './panel.css';

const DAY_MS = 24 * 60 * 60 * 1000;

const PROMPTS = [
  'What moved the thesis forward?',
  'Which missed item gets a new slot?',
  'What do I drop next week?',
];

const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const shortDate = (d: Date): string => dateFormat.format(dayFromKey(jakartaDayKey(d)));

type Run = (action: () => Promise<unknown>) => Promise<void>;

function OpenLink({ slug, label, onOpen }: { slug: string; label: string; onOpen?: () => void }): JSX.Element {
  const navigate = useNavigate();
  return (
    <Button variant="outline" size="sm" className="desk-panel-link" onClick={() => (onOpen ? onOpen() : navigate(`/${slug}`))}>
      {label}
    </Button>
  );
}

function RowList({ rows, stamps, run }: { rows: DeskRow[]; stamps: boolean; run: Run }): JSX.Element {
  if (rows.length === 0) return <p className="desk-panel-muted">Nothing timed today.</p>;
  return (
    <ul className="desk-panel-rows">
      {rows.map((row) => {
        const word =
          row.status === 'now' ? 'Now' : row.status === 'next' ? 'Next' : row.status === 'ended' ? 'Ended' : row.status === 'missed' ? 'Missed' : '';
        return (
          <li key={row.id} className="desk-panel-row" data-status={row.status}>
            <span className="desk-panel-time">
              {jakartaClock(row.start.getTime())}-{jakartaClock(row.end.getTime())}
            </span>
            <span className="desk-panel-rowmain">
              <span className="desk-panel-rowtitle">{row.title}</span>
              {row.sub ? <span className="desk-panel-sub">{row.sub}</span> : null}
              {row.overlapsPrevious ? <span className="desk-panel-note">Overlaps the row above</span> : null}
            </span>
            {word ? <span className="desk-panel-word">{word}</span> : null}
            {stamps && row.stampable ? (
              <Button variant="outline" size="xs" onClick={() => void run(() => toggleTodo(row.id))}>
                {row.status === 'done' ? 'Unstamp' : 'Stamp'}
              </Button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function HabitsGrid({ model, run }: { model: DeskModel; run: Run }): JSX.Element {
  if (model.habits.length === 0) return <p className="desk-panel-muted">No habits yet.</p>;
  return (
    <div className="desk-panel-habits" role="table" aria-label="Habits this week">
      <div className="desk-panel-habitrow" role="row">
        <span role="columnheader" />
        {model.habitDayLabels.map((label, i) => (
          <span key={i} role="columnheader" className="desk-panel-daylabel">
            {label}
          </span>
        ))}
      </div>
      {model.habits.map((habit) => (
        <div key={habit.id} className="desk-panel-habitrow" role="row">
          <span role="rowheader" className="desk-panel-habitname">
            {habit.name}
          </span>
          {habit.week.map((cell, i) =>
            i === 6 ? (
              <button
                key={i}
                type="button"
                role="cell"
                className="desk-panel-cell desk-panel-cell-today"
                data-state={cell === 1 ? 'done' : cell === 0 ? 'missed' : 'open'}
                aria-pressed={cell === 1}
                aria-label={`${habit.name}, today, ${cell === 1 ? 'done' : 'not done'}`}
                onClick={() => void run(() => toggleHabit(habit.id, todayKey()))}
              >
                {cell === 1 ? '✓' : ''}
              </button>
            ) : (
              <span
                key={i}
                role="cell"
                className="desk-panel-cell"
                data-state={cell === 1 ? 'done' : cell === 0 ? 'missed' : i === 6 ? 'open' : 'before'}
                aria-label={cell === 1 ? 'Done' : cell === 0 ? 'Missed' : i === 6 ? 'Open' : 'Before start'}
              >
                {cell === 1 ? '✓' : ''}
              </span>
            ),
          )}
        </div>
      ))}
    </div>
  );
}

function HoursChart({ model }: { model: DeskModel }): JSX.Element | null {
  const perDay = new Map<string, number>();
  for (const row of model.ledger.rows) {
    if (!row.logged) continue;
    const key = jakartaDayKey(row.date);
    perDay.set(key, (perDay.get(key) ?? 0) + row.hours);
  }
  const days = [...perDay.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-10);
  if (days.length === 0) return null;
  const peak = Math.max(...days.map(([, h]) => h));
  const max = peak || 1;
  const slot = 28;
  const left = 30;
  const top = 16;
  const plot = 80;
  const width = left + days.length * slot + 4;
  const height = top + plot + 16;
  const y = (h: number) => top + plot - (h / max) * plot;
  const summary = `Logged hours per worked day: ${days
    .map(([key, h]) => `${dayFromKey(key).getUTCDate()}: ${oneDecimal(h)}`)
    .join(', ')}. Highest ${oneDecimal(peak)} h.`;
  return (
    <div className="desk-panel-chartwrap">
      <p className="desk-panel-muted">Last 10 worked days; the table lists all.</p>
      <div className="desk-panel-chartscroll">
        <svg
          className="desk-panel-chart"
          viewBox={`0 0 ${width} ${height}`}
          width={width}
          role="img"
          aria-label={summary}
        >
          <line className="desk-panel-axis" x1={left} x2={width} y1={top + plot} y2={top + plot} />
          <text className="desk-panel-axistext" x={left - 4} y={top + plot + 3} textAnchor="end">
            0
          </text>
          <text className="desk-panel-axistext" x={left - 4} y={top + 3} textAnchor="end">
            {oneDecimal(peak)}
          </text>
          {days.map(([key, h], i) => {
            const x = left + i * slot + 5;
            return (
              <g key={key}>
                <rect className="desk-panel-bar" x={x} y={y(h)} width={slot - 10} height={top + plot - y(h)} rx={2} />
                <text className="desk-panel-bartext" x={x + (slot - 10) / 2} y={y(h) - 3} textAnchor="middle">
                  {oneDecimal(h)}
                </text>
                <text className="desk-panel-axistext" x={x + (slot - 10) / 2} y={top + plot + 12} textAnchor="middle">
                  {dayFromKey(key).getUTCDate()}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

function Ledger({ model }: { model: DeskModel }): JSX.Element {
  const { ledger } = model;
  return (
    <div className="desk-panel-stack">
      <p className="desk-panel-heading">{ledger.monthLabel}</p>
      {ledger.rows.length === 0 ? (
        <p className="desk-panel-muted">No sessions this month.</p>
      ) : (
        <table className="desk-panel-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Session</th>
              <th>Kind</th>
              <th className="desk-panel-num">Hours</th>
            </tr>
          </thead>
          <tbody>
            {ledger.rows.map((row) => (
              <tr key={row.id}>
                <td className="desk-panel-time">{shortDate(row.date)}</td>
                <td>{row.title}</td>
                <td>{row.kind === 'proctor' ? 'Proctor' : 'TA'}</td>
                <td className="desk-panel-num">{row.logged ? oneDecimal(row.hours) : 'pending'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="desk-panel-totals">
        <span>Proctor {oneDecimal(ledger.loggedHours.proctor)} h</span>
        <span>TA {oneDecimal(ledger.loggedHours.ta)} h</span>
        <strong>Total {oneDecimal(ledger.totalLoggedHours)} h logged</strong>
      </div>
      <p className="desk-panel-line">{ledger.payLine}</p>
      <HoursChart model={model} />
      <p className="desk-panel-muted">Rates and the proctor session length are in Profile, under Ledger.</p>
    </div>
  );
}

type GoalKind = 'habit' | 'task' | 'count';

function GoalForm({ model, write }: { model: DeskModel; write: Run }): JSX.Element {
  const uid = useId();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<GoalKind>('count');
  const [habitId, setHabitId] = useState('');
  const [taskId, setTaskId] = useState('');
  const [target, setTarget] = useState('1');
  const [due, setDue] = useState('');
  const [error, setError] = useState('');
  const effectivePeriod = kind === 'habit' ? 'week' : 'once';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const text = title.trim();
    const n = Number(target);
    const habit = habitId || model.habits[0]?.id || '';
    const task = taskId || model.tasks[0]?.id || '';
    if (!text) return setError('Give the goal a title.');
    if (!Number.isInteger(n) || n < 1 || n > 1000) return setError('Target must be a whole number from 1 to 1000.');
    if (kind === 'habit' && n > 7) return setError('A habit goal counts days, so the target is 1 to 7.');
    if (kind === 'habit' && !habit) return setError('Add a habit first.');
    if (kind === 'task' && !task) return setError('Add a task first.');
    const dueMs =
      effectivePeriod === 'once' && /^\d{4}-\d{2}-\d{2}$/.test(due)
        ? dayFromKey(due).getTime() - jakartaOffsetMs + DAY_MS - 1
        : null;
    try {
      await write(() =>
        saveGoal({
          title: text,
          kind,
          habitId: kind === 'habit' ? habit : null,
          taskId: kind === 'task' ? task : null,
          target: n,
          period: effectivePeriod,
          due: dueMs,
        }),
      );
      setTitle('');
      setKind('count');
      setHabitId('');
      setTaskId('');
      setTarget('1');
      setDue('');
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the goal.');
    }
  };

  return (
    <form className="desk-panel-form" onSubmit={(e) => void submit(e)} noValidate>
      <p className="desk-panel-heading">Add a goal</p>
      <label className="desk-panel-field" htmlFor={`${uid}-title`}>
        Title
        <Input id={`${uid}-title`} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="desk-panel-field" htmlFor={`${uid}-kind`}>
        Kind
        <select
          id={`${uid}-kind`}
          className="desk-panel-select"
          value={kind}
          onChange={(e) => setKind(e.target.value as GoalKind)}
        >
          <option value="habit">Habit</option>
          <option value="task">Task steps</option>
          <option value="count">Count</option>
        </select>
      </label>
      {kind === 'habit' ? (
        <label className="desk-panel-field" htmlFor={`${uid}-habit`}>
          Habit
          <select
            id={`${uid}-habit`}
            className="desk-panel-select"
            value={habitId || model.habits[0]?.id || ''}
            onChange={(e) => setHabitId(e.target.value)}
          >
            {model.habits.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {kind === 'task' ? (
        <label className="desk-panel-field" htmlFor={`${uid}-task`}>
          Task
          <select
            id={`${uid}-task`}
            className="desk-panel-select"
            value={taskId || model.tasks[0]?.id || ''}
            onChange={(e) => setTaskId(e.target.value)}
          >
            {model.tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="desk-panel-field" htmlFor={`${uid}-target`}>
        Target
        <Input
          id={`${uid}-target`}
          type="number"
          min={1}
          max={kind === 'habit' ? 7 : 1000}
          value={target}
          onChange={(e) => setTarget(e.target.value)}
        />
      </label>
      {effectivePeriod === 'once' ? (
        <label className="desk-panel-field" htmlFor={`${uid}-due`}>
          Due date
          <Input id={`${uid}-due`} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
        </label>
      ) : null}
      {error ? (
        <p className="desk-panel-error" role="alert">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="sm">
        Add goal
      </Button>
    </form>
  );
}

function GoalItem({ goal, run }: { goal: DeskGoal; run: Run }): JSX.Element {
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="desk-panel-goal">
      <div className="desk-panel-goalhead">
        <span className="desk-panel-rowtitle">{goal.title}</span>
        <span className="desk-panel-goalstatus" data-status={goal.status}>
          {goal.status}
        </span>
      </div>
      <div className="desk-panel-sub">
        {goal.done} of {goal.target} {goal.unit}
        {goal.due ? `, due ${shortDate(goal.due)}` : ''}
      </div>
      <div className="desk-panel-actions">
        {goal.kind === 'count' ? (
          <>
            <Button variant="outline" size="xs" onClick={() => void run(() => bumpGoalCount(goal.id, -1))}>
              -1
            </Button>
            <Button variant="outline" size="xs" onClick={() => void run(() => bumpGoalCount(goal.id, 1))}>
              +1
            </Button>
          </>
        ) : null}
        {confirming ? (
          <span className="desk-panel-confirm">
            Delete this goal?
            <Button
              variant="outline"
              size="xs"
              onClick={() => {
                setConfirming(false);
                void run(() => deleteGoal(goal.id));
              }}
            >
              Yes
            </Button>
            <Button variant="outline" size="xs" onClick={() => setConfirming(false)}>
              No
            </Button>
          </span>
        ) : (
          <Button variant="outline" size="xs" onClick={() => setConfirming(true)}>
            Delete
          </Button>
        )}
      </div>
    </li>
  );
}

function Planner({ model, run, write }: { model: DeskModel; run: Run; write: Run }): JSX.Element {
  return (
    <div className="desk-panel-stack">
      {model.goals.length === 0 ? (
        <p className="desk-panel-muted">No goals yet.</p>
      ) : (
        <ul className="desk-panel-goals">
          {model.goals.map((goal) => (
            <GoalItem key={goal.id} goal={goal} run={run} />
          ))}
        </ul>
      )}
      <GoalForm model={model} write={write} />
    </div>
  );
}

function readTicks(key: string): boolean[] {
  const none = PROMPTS.map(() => false);
  try {
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? PROMPTS.map((_, i) => parsed[i] === true) : none;
  } catch {
    return none;
  }
}

const reviewPrefix = (): string => `af.review.${db().name}:`;
const WEEKS_KEPT = 8;

function pruneReviews(week: string): void {
  try {
    const prefix = reviewPrefix();
    const cutoff = addDaysToKey(week, -7 * WEEKS_KEPT);
    const stale: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const name = window.localStorage.key(i);
      if (name?.startsWith(prefix) && name.slice(prefix.length) < cutoff) stale.push(name);
    }
    for (const name of stale) window.localStorage.removeItem(name);
  } catch {
    return;
  }
}

function Review({ model, week }: { model: DeskModel; week: string }): JSX.Element {
  const key = `${reviewPrefix()}${week}`;
  const [ticks, setTicks] = useState(() => readTicks(key));

  const toggle = (index: number, value: boolean) => {
    const next = ticks.map((t, i) => (i === index ? value : t));
    setTicks(next);
    try {
      window.localStorage.setItem(key, JSON.stringify(next));
    } catch {
      return;
    }
    pruneReviews(week);
  };

  const todoRows = model.rows.filter((r) => r.source === 'todo');
  const stamped = todoRows.filter((r) => r.status === 'done').length;
  const checkIns = model.habits.reduce((n, h) => n + h.week.filter((c) => c === 1).length, 0);
  return (
    <div className="desk-panel-stack">
      <p className="desk-panel-heading">{model.weekLabel}</p>
      <ul className="desk-panel-facts">
        <li>
          To-dos stamped today: {stamped} of {todoRows.length}
        </li>
        <li>Missed to-dos this week: {model.todos.missed}</li>
        <li>Hours logged this month: {oneDecimal(model.ledger.totalLoggedHours)} h</li>
        <li>Habit check-ins this week: {checkIns}</li>
      </ul>
      {model.goals.length > 0 ? (
        <ul className="desk-panel-goals">
          {model.goals.map((goal) => (
            <li key={goal.id} className="desk-panel-goalhead">
              <span>{goal.title}</span>
              <span className="desk-panel-goalstatus" data-status={goal.status}>
                {goal.status}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="desk-panel-prompts">
        {PROMPTS.map((prompt, i) => (
          <label key={prompt} className="desk-panel-prompt">
            <Checkbox variant="tick" checked={ticks[i] === true} onCheckedChange={(v) => toggle(i, v === true)} />
            {prompt}
          </label>
        ))}
      </div>
    </div>
  );
}

function DailyPanel({ model, run }: { model: DeskModel; run: Run }): JSX.Element {
  const today = useJakartaToday();
  return (
    <div className="desk-panel-stack">
      {!model.daily && <p className="desk-panel-line">No daily list</p>}
      <DailyList day={today} compact onChange={() => void run(async () => {})} />
      <OpenLink slug="daily" label="Open Daily Checklists" />
    </div>
  );
}

interface PanelProps {
  id: DeskObjectId;
  model: DeskModel;
  write: Run;
  onOpenObject?: (id: DeskObjectId) => void;
  onOpenCalendar?: () => void;
}

function PanelBody({ id, model, run, write, onOpenObject, onOpenCalendar }: PanelProps & { run: Run }): JSX.Element {
  switch (id) {
    case 'calendar':
      return (
        <div className="desk-panel-stack">
          <RowList rows={model.rows} stamps run={run} />
          <OpenLink slug="calendar" label="Open Calendar" onOpen={onOpenCalendar} />
        </div>
      );
    case 'checklist':
      return (
        <div className="desk-panel-stack">
          {model.checklist ? (
            <>
              <p className="desk-panel-heading">{model.checklist.title}</p>
              <p className="desk-panel-line">
                {model.checklist.done} of {model.checklist.total} checked
              </p>
            </>
          ) : (
            <p className="desk-panel-muted">No proctor session today.</p>
          )}
          <OpenLink slug="checklists" label="Open Checklists" />
        </div>
      );
    case 'todo':
      return (
        <div className="desk-panel-stack">
          <p className="desk-panel-line">
            {model.todos.open} open, {model.todos.missed} missed this week
          </p>
          {model.todos.next ? (
            <p className="desk-panel-line">
              Next: <span className="desk-panel-time">{model.todos.next.time}</span> {model.todos.next.title}
            </p>
          ) : null}
          <RowList rows={model.rows.filter((r) => r.source === 'todo')} stamps run={run} />
          {model.todos.untimed.length > 0 ? (
            <>
              <p className="desk-panel-line">Anytime</p>
              <ul className="desk-panel-rows">
                {model.todos.untimed.map((item) => (
                  <li key={item.id} className="desk-panel-row" data-status={item.done ? 'done' : 'open'}>
                    <span className="desk-panel-rowmain">
                      <span className="desk-panel-rowtitle">{item.title}</span>
                    </span>
                    <Button variant="outline" size="xs" onClick={() => void run(() => toggleTodo(item.id))}>
                      {item.done ? 'Unstamp' : 'Stamp'}
                    </Button>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <OpenLink slug="todo" label="Open To-Do" />
        </div>
      );
    case 'habits':
      return (
        <div className="desk-panel-stack">
          <HabitsGrid model={model} run={run} />
          <OpenLink slug="habits" label="Open Habits" />
        </div>
      );
    case 'tasks':
      return (
        <div className="desk-panel-stack">
          {model.tasks.length === 0 ? (
            <p className="desk-panel-muted">No tasks yet.</p>
          ) : (
            <ul className="desk-panel-rows">
              {model.tasks.map((task) => (
                <li key={task.id} className="desk-panel-row">
                  <span className="desk-panel-rowmain">
                    <span className="desk-panel-rowtitle">{task.title}</span>
                    <span className="desk-panel-sub">{task.status}</span>
                  </span>
                  <span className="desk-panel-time">
                    {task.done} / {task.total} steps
                  </span>
                </li>
              ))}
            </ul>
          )}
          <OpenLink slug="tasks" label="Open Task Tracker" />
        </div>
      );
    case 'ledger':
      return <Ledger model={model} />;
    case 'planner':
      return <Planner model={model} run={run} write={write} />;
    case 'timesheet':
      return (
        <div className="desk-panel-stack">
          <ul className="desk-panel-facts">
            <li>
              Planned today: <span className="desk-panel-time">{formatDuration(model.plan.plannedMinutes)}</span>
            </li>
            <li>
              Signed: <span className="desk-panel-time">{formatDuration(model.plan.signedMinutes)}</span>
            </li>
          </ul>
          <RowList rows={model.rows} stamps={false} run={run} />
        </div>
      );
    case 'review': {
      const week = weekStartKey(model.dayKey);
      return <Review key={week} model={model} week={week} />;
    }
    case 'daily':
      return <DailyPanel model={model} run={run} />;
    case 'qr':
      return (
        <div className="desk-panel-stack">
          <p className="desk-panel-line">Make a QR code.</p>
          <OpenLink slug="qr" label="Open QR Generator" />
        </div>
      );
    case 'stamp':
      return (
        <div className="desk-panel-stack">
          <p className="desk-panel-line">Open the calendar, then stamp a to-do from its row.</p>
          {onOpenObject ? (
            <Button variant="outline" size="sm" className="desk-panel-link" onClick={() => onOpenObject('calendar')}>
              Open Calendar on the desk
            </Button>
          ) : null}
        </div>
      );
  }
}

export function DeskPanel(props: PanelProps): JSX.Element {
  const [failed, setFailed] = useState(false);
  const run: Run = async (action) => {
    setFailed(false);
    try {
      await props.write(action);
    } catch (cause) {
      console.error('Desk write failed', cause);
      setFailed(true);
    }
  };
  return (
    <>
      <PanelBody {...props} run={run} />
      <div role="status" aria-live="polite" className="desk-panel-status">
        {failed ? <p className="desk-panel-error">That did not save. Try again.</p> : null}
      </div>
    </>
  );
}
