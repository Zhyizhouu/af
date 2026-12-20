import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { AgendaEntry } from '../../../data/agenda';
import type { TodoItemRow } from '../../../data/db';
import { db } from '../../../data/db';
import { defaultLedgerSettings } from '../../../data/ledger';
import { bumpGoalCount, deleteGoal, saveGoal } from '../../../data/goals';
import { toggleHabit } from '../../habits/store';
import { toggleTodo } from '../../todo/store';
import { DeskPanel } from './DeskPanel';
import { buildDeskModel, type DeskInputs } from './model';
import type { DeskGoal, DeskModel, DeskObjectId } from './types';

vi.mock('../../todo/store', () => ({ toggleTodo: vi.fn(async () => {}) }));
vi.mock('../../habits/store', () => ({ toggleHabit: vi.fn(async () => {}), todayKey: vi.fn(() => '2026-11-30') }));
vi.mock('../../daily/DailyList', () => ({
  useJakartaToday: () => '2026-11-30',
  DailyList: ({ day, onChange }: { day: string; onChange?: () => void }) => (
    <button type="button" onClick={onChange}>
      {`daily list ${day}`}
    </button>
  ),
}));
vi.mock('../../../data/goals', () => ({
  saveGoal: vi.fn(async () => ({})),
  deleteGoal: vi.fn(async () => {}),
  bumpGoalCount: vi.fn(async () => {}),
}));

const jak = (iso: string) => new Date(`${iso}+07:00`);
const now = jak('2026-11-30T13:40:00');

const todo = (over: Partial<TodoItemRow> & Pick<TodoItemRow, 'id'>): TodoItemRow => ({
  text: over.id,
  day: '2026-11-30',
  checked: false,
  doneAt: null,
  sortOrder: 0,
  createdAt: 0,
  updatedAt: 0,
  deleted: false,
  time: null,
  ...over,
});

const entry = (over: Partial<AgendaEntry> & Pick<AgendaEntry, 'id' | 'start' | 'end'>): AgendaEntry => ({
  kind: 'event',
  title: over.id,
  subtitle: '',
  allDay: false,
  category: '',
  finished: false,
  reminderMinutes: 0,
  ...over,
});

const goals: DeskGoal[] = [
  { id: 'g1', title: 'Read papers', kind: 'count', unit: 'times', done: 2, target: 5, due: null, status: 'behind' },
  { id: 'g2', title: 'Run', kind: 'habit', unit: 'days', done: 3, target: 3, due: null, status: 'done' },
];

function model(over: Partial<DeskInputs> = {}): DeskModel {
  return buildDeskModel({
    now,
    agenda: [
      entry({ id: 'class', start: jak('2026-11-30T09:00:00'), end: jak('2026-11-30T10:30:00') }),
      entry({ id: 'exam', kind: 'session', start: jak('2026-11-30T13:00:00'), end: jak('2026-11-30T13:00:00') }),
      entry({ id: 'later', start: jak('2026-11-30T15:00:00'), end: jak('2026-11-30T16:00:00') }),
    ],
    todosToday: [todo({ id: 'call', time: '11:00' })],
    missedTodos: 1,
    habits: [{ id: 'h1', name: 'Run', toneIndex: 0, sortOrder: 0, createdAt: 0, updatedAt: 0, deleted: false }],
    habitDays: new Map([['2026-11-29', { day: '2026-11-29', completed: ['h1'], updatedAt: 0 }]]),
    tasks: [{ id: 't1', title: 'Thesis', status: 'Doing', done: 1, total: 4 }],
    checklist: { title: 'Exam A', done: 2, total: 5 },
    ledger: defaultLedgerSettings,
    goals,
    ...over,
  });
}

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

const passThrough = async (action: () => Promise<unknown>) => {
  await action();
};

function view(
  id: DeskObjectId,
  m: DeskModel = model(),
  props: { write?: (action: () => Promise<unknown>) => Promise<void>; onOpenObject?: (id: DeskObjectId) => void; onOpenCalendar?: () => void } = {},
) {
  return render(
    <MemoryRouter>
      <Routes>
        <Route
          path="*"
          element={
            <>
              <DeskPanel id={id} model={m} write={props.write ?? passThrough} onOpenObject={props.onOpenObject}
                onOpenCalendar={props.onOpenCalendar}
              />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

function Refreshing({ id, before, after }: { id: DeskObjectId; before: DeskModel; after: DeskModel }) {
  const [current, setCurrent] = useState(before);
  const write = async (action: () => Promise<unknown>) => {
    await action();
    setCurrent(after);
  };
  return <DeskPanel id={id} model={current} write={write} />;
}

const reviewKey = (week: string) => `af.review.${db().name}:${week}`;

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

describe('calendar', () => {
  it('stamps a to-do and shows row words', () => {
    view('calendar', model({ todosToday: [todo({ id: 'call', time: '11:00' }), todo({ id: 'clash', time: '13:30' })] }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Stamp' })[0]!);
    expect(toggleTodo).toHaveBeenCalledWith('call');
    expect(screen.getByText('Ended')).toBeTruthy();
    expect(screen.getByText('Ended').closest('li')?.getAttribute('data-status')).toBe('ended');
    expect(screen.queryByText('Signed')).toBeNull();
    expect(screen.getAllByText('Now').length).toBe(2);
    expect(screen.getByText('Next')).toBeTruthy();
    expect(screen.getByText('Overlaps the row above')).toBeTruthy();
  });

  it('lists an untimed to-do under Anytime and stamps it', () => {
    view('todo', model({ todosToday: [todo({ id: 'loose' })] }));
    expect(screen.getByText('Anytime')).toBeTruthy();
    expect(screen.getByText('loose')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stamp' }));
    expect(toggleTodo).toHaveBeenCalledWith('loose');
  });

  it('offers Unstamp for a stamped to-do', () => {
    view('calendar', model({ todosToday: [todo({ id: 'call', time: '11:00', checked: true })] }));
    fireEvent.click(screen.getByRole('button', { name: 'Unstamp' }));
    expect(toggleTodo).toHaveBeenCalledWith('call');
  });

  it('flips the row to Unstamp once the model refreshes after a stamp', async () => {
    const before = model({ todosToday: [todo({ id: 'call', time: '11:00' })] });
    const after = model({ todosToday: [todo({ id: 'call', time: '11:00', checked: true })] });
    render(
      <MemoryRouter>
        <Refreshing id="calendar" before={before} after={after} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Stamp' }));
    expect(await screen.findByRole('button', { name: 'Unstamp' })).toBeTruthy();
  });

  it('shows an inline alert when a stamp does not save', async () => {
    const failing = vi.fn(async () => {
      throw new Error('boom');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    view('calendar', model({ todosToday: [todo({ id: 'call', time: '11:00' })] }), { write: failing });
    expect(screen.getByRole('status').textContent).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Stamp' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('That did not save. Try again.'));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').getAttribute('aria-live')).toBe('polite');
  });
});

describe('ledger', () => {
  const m = model({
    agenda: [
      entry({ id: 's1', kind: 'session', title: 'Exam A', start: jak('2026-11-03T09:00:00'), end: jak('2026-11-03T09:00:00') }),
      entry({ id: 's2', kind: 'session', title: 'Exam B', start: jak('2026-11-30T20:00:00'), end: jak('2026-11-30T20:00:00') }),
    ],
  });

  it('shows rows, totals, pay line and chart summary', () => {
    view('ledger', m);
    expect(screen.getByText('November 2026')).toBeTruthy();
    const rows = screen.getAllByRole('row');
    expect(rows.length).toBe(3);
    expect(within(rows[1]!).getByText('Proctor')).toBeTruthy();
    expect(within(rows[1]!).getByText('2.0')).toBeTruthy();
    expect(within(rows[2]!).getByText('pending')).toBeTruthy();
    expect(screen.getByText('Proctor 2.0 h')).toBeTruthy();
    expect(screen.getByText('TA 0.0 h')).toBeTruthy();
    expect(screen.getByText('Total 2.0 h logged')).toBeTruthy();
    expect(screen.getByText(m.ledger.payLine)).toBeTruthy();
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe(
      'Logged hours per worked day: 3: 2.0. Highest 2.0 h.',
    );
    expect(screen.getByText('Rates and the proctor session length are in Profile, under Ledger.')).toBeTruthy();
  });

  it('draws a zero-hours month without NaN', () => {
    const zero = { ...m, ledger: { ...m.ledger, rows: m.ledger.rows.map((r) => ({ ...r, hours: 0 })) } };
    const { container } = view('ledger', zero);
    const svg = container.querySelector('svg')!;
    expect(svg.outerHTML).not.toContain('NaN');
    expect(svg.getAttribute('aria-label')).toContain('Highest 0.0 h.');
  });
});

describe('planner', () => {
  const fill = (title: string) =>
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: title } });
  const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Add goal' }));

  it('blocks an empty title', () => {
    view('planner');
    submit();
    expect(saveGoal).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('shows a new goal once the model refreshes after saving', async () => {
    const added: DeskGoal = { id: 'g3', title: 'Write', kind: 'count', unit: 'times', done: 0, target: 4, due: null, status: 'behind' };
    render(
      <MemoryRouter>
        <Refreshing id="planner" before={model()} after={model({ goals: [...goals, added] })} />
      </MemoryRouter>,
    );
    expect(screen.queryByText('Write')).toBeNull();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Write' } });
    submit();
    expect(await screen.findByText('Write')).toBeTruthy();
  });

  it('saves a count goal and resets', async () => {
    view('planner');
    fill('  Write  ');
    fireEvent.change(screen.getByLabelText('Target'), { target: { value: '4' } });
    submit();
    await waitFor(() =>
      expect(saveGoal).toHaveBeenCalledWith({
        title: 'Write', kind: 'count', habitId: null, taskId: null, target: 4, period: 'once', due: null,
      }),
    );
    await waitFor(() => expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe(''));
  });

  it('renders no period control for any kind', () => {
    view('planner');
    for (const kind of ['count', 'habit', 'task']) {
      fireEvent.change(screen.getByLabelText('Kind'), { target: { value: kind } });
      expect(screen.queryByLabelText('Period')).toBeNull();
    }
  });

  it('caps a habit goal target at 7 days', async () => {
    view('planner');
    fill('Run more');
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'habit' } });
    expect(screen.getByLabelText('Target').getAttribute('max')).toBe('7');
    fireEvent.change(screen.getByLabelText('Target'), { target: { value: '8' } });
    submit();
    expect(screen.getByRole('alert').textContent).toBe('A habit goal counts days, so the target is 1 to 7.');
    expect(saveGoal).not.toHaveBeenCalled();
  });

  it('saves a habit goal', async () => {
    view('planner');
    fill('Run more');
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'habit' } });
    fireEvent.change(screen.getByLabelText('Habit'), { target: { value: 'h1' } });
    submit();
    await waitFor(() =>
      expect(saveGoal).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'habit', habitId: 'h1', taskId: null, period: 'week', due: null }),
      ),
    );
  });

  it('saves a task goal with a one-off due date', async () => {
    view('planner');
    fill('Finish');
    fireEvent.change(screen.getByLabelText('Kind'), { target: { value: 'task' } });
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2026-12-05' } });
    submit();
    await waitFor(() =>
      expect(saveGoal).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'task',
          taskId: 't1',
          habitId: null,
          period: 'once',
          due: jak('2026-12-05T23:59:59.999').getTime(),
        }),
      ),
    );
  });

  it('shows a save error inline', async () => {
    vi.mocked(saveGoal).mockRejectedValueOnce(new Error('That goal was deleted.'));
    view('planner');
    fill('x');
    submit();
    expect((await screen.findByRole('alert')).textContent).toBe('That goal was deleted.');
  });

  it('deletes only after Yes', () => {
    view('planner');
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    expect(deleteGoal).not.toHaveBeenCalled();
    expect(screen.getByText('Delete this goal?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(deleteGoal).toHaveBeenCalledWith('g1');
  });

  it('steps a count goal by a delta and only for count goals', () => {
    view('planner');
    expect(screen.getAllByRole('button', { name: '+1' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '+1' }));
    expect(bumpGoalCount).toHaveBeenCalledWith('g1', 1);
    fireEvent.click(screen.getByRole('button', { name: '-1' }));
    expect(bumpGoalCount).toHaveBeenCalledWith('g1', -1);
  });

  it('shows an inline alert when a delete does not save', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(deleteGoal).mockRejectedValueOnce(new Error('boom'));
    view('planner');
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('That did not save. Try again.'));
  });
});

describe('review', () => {
  it('persists ticks per week across a re-render', () => {
    const first = view('review');
    fireEvent.click(screen.getByRole('checkbox', { name: 'What do I drop next week?' }));
    expect(window.localStorage.getItem(reviewKey('2026-11-30'))).toBe('[false,false,true]');
    first.unmount();
    view('review');
    expect(screen.getByRole('checkbox', { name: 'What do I drop next week?' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByText('Missed to-dos this week: 1')).toBeTruthy();
  });

  it('prunes this account review keys older than 8 weeks and leaves others', () => {
    window.localStorage.setItem(reviewKey('2026-01-05'), '[true,true,true]');
    window.localStorage.setItem(reviewKey('2026-10-12'), '[true,true,true]');
    window.localStorage.setItem('af.review.other__uid:2026-01-05', '[true,true,true]');
    view('review');
    fireEvent.click(screen.getByRole('checkbox', { name: 'What do I drop next week?' }));
    expect(window.localStorage.getItem(reviewKey('2026-01-05'))).toBeNull();
    expect(window.localStorage.getItem(reviewKey('2026-10-12'))).not.toBeNull();
    expect(window.localStorage.getItem('af.review.other__uid:2026-01-05')).not.toBeNull();
  });

  it('still works when localStorage throws', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    view('review');
    const box = screen.getByRole('checkbox', { name: 'What do I drop next week?' });
    fireEvent.click(box);
    expect(box.getAttribute('aria-checked')).toBe('true');
    get.mockRestore();
    set.mockRestore();
  });
});

describe('hours chart', () => {
  it('charts only the last 10 worked days and says so', () => {
    const agenda = Array.from({ length: 12 }, (_, i) => {
      const day = String(i + 1).padStart(2, '0');
      return entry({ id: `s${day}`, kind: 'session', start: jak(`2026-11-${day}T09:00:00`), end: jak(`2026-11-${day}T09:00:00`) });
    });
    view('ledger', model({ agenda }));
    expect(screen.getByText('Last 10 worked days; the table lists all.')).toBeTruthy();
    const label = screen.getByRole('img').getAttribute('aria-label')!;
    expect(label.startsWith('Logged hours per worked day: 3: 2.0, 4: 2.0')).toBe(true);
    expect(label).not.toContain(' 2: 2.0');
  });
});

describe('other panels', () => {
  it('shows the timesheet totals', () => {
    view('timesheet');
    expect(screen.getByText(/Planned today/)).toBeTruthy();
    expect(screen.getByText(/Signed:/)).toBeTruthy();
  });

  it('daily shows the list and the open link', () => {
    const onWrite = vi.fn(async (action: () => Promise<unknown>) => {
      await action();
    });
    view('daily', model({ daily: { ticked: 2, total: 5, sections: [] } }), { write: onWrite });
    expect(screen.queryByText('No daily list')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'daily list 2026-11-30' }));
    expect(onWrite).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Open Daily Checklists' }));
    expect(screen.getByTestId('where').textContent).toBe('/daily');
  });

  it('shows the stamp copy and opens the calendar object', () => {
    const onOpenObject = vi.fn();
    view('stamp', model(), { onOpenObject });
    expect(screen.getByText('Open the calendar, then stamp a to-do from its row.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open Calendar on the desk' }));
    expect(onOpenObject).toHaveBeenCalledWith('calendar');
  });

  it('omits the desk button without onOpenObject', () => {
    view('stamp');
    expect(screen.queryByRole('button', { name: 'Open Calendar on the desk' })).toBeNull();
  });

  it.each([
    ['calendar', 'Open Calendar', '/calendar'],
    ['checklist', 'Open Checklists', '/checklists'],
    ['todo', 'Open To-Do', '/todo'],
    ['habits', 'Open Habits', '/habits'],
    ['tasks', 'Open Task Tracker', '/tasks'],
    ['qr', 'Open QR Generator', '/qr'],
  ] as const)('%s links to %s', (id, label, path) => {
    view(id);
    fireEvent.click(screen.getByRole('button', { name: label }));
    expect(screen.getByTestId('where').textContent).toBe(path);
  });

  it('calendar link calls onOpenCalendar instead of navigating', () => {
    const onOpenCalendar = vi.fn();
    view('calendar', model(), { onOpenCalendar });
    fireEvent.click(screen.getByRole('button', { name: 'Open Calendar' }));
    expect(onOpenCalendar).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('where').textContent).toBe('/');
  });

  it('shows checklist progress', () => {
    view('checklist');
    expect(screen.getByText('2 of 5 checked')).toBeTruthy();
  });
});

describe('habits grid', () => {
  it('makes only today a button that toggles the habit', () => {
    const write = vi.fn(async (action: () => Promise<unknown>) => {
      await action();
    });
    view('habits', model(), { write });
    const cells = within(screen.getByRole('row', { name: /Run/ })).getAllByRole('cell');
    expect(cells.filter((c) => c.tagName === 'BUTTON')).toHaveLength(1);
    expect(cells[6]!.tagName).toBe('BUTTON');
    const today = screen.getByRole('cell', { name: 'Run, today, not done' });
    expect(today.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(today);
    expect(write).toHaveBeenCalledTimes(1);
    expect(toggleHabit).toHaveBeenCalledWith('h1', '2026-11-30');
  });
});
