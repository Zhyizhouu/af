import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import { readAgenda } from '../../data/agenda';
import { db, openScope } from '../../data/db';
import { todoInstant } from '../../data/overlap';
import { keyFromDay } from '../habits/time';
import { addTodo, listTodosForDay, listTodosInRange } from '../todo/store';
import { MemoryRouter } from 'react-router-dom';
import { CalendarScreen } from './CalendarScreen';
import { saveEvent } from './store';
import { addSection } from '../tasks/sections';
import { createPage } from '../tasks/store';

vi.mock('../../data/agenda', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../data/agenda')>();
  return { ...actual, readAgenda: vi.fn(actual.readAgenda) };
});

vi.mock('../todo/store', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../todo/store')>();
  return { ...actual, listTodosInRange: vi.fn(actual.listTodosInRange) };
});

let admin = false;
vi.mock('../../app/session', () => ({
  useSession: () => ({ revision: 0, requestSync: () => {}, admin }),
}));

const localToday = () => {
  const now = new Date();
  return keyFromDay(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
};

const render = (ui: ReactElement, state?: { view?: string; newSession?: { taskId: string } }) =>
  rtlRender(<MemoryRouter initialEntries={[{ pathname: '/calendar', state }]}>{ui}</MemoryRouter>);

const today = localToday();
const eventTitle = 'Proctor UAS';
const todoText = 'Review with the coordinator';
const chipText = 'Buy printer paper';

const originalWidth = window.innerWidth;
afterEach(() => {
  window.innerWidth = originalWidth;
});

beforeEach(async () => {
  vi.mocked(readAgenda).mockClear();
  vi.mocked(listTodosInRange).mockClear();
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
  await saveEvent({
    title: eventTitle,
    start: todoInstant(today, '10:00'),
    end: todoInstant(today, '12:00'),
  });
});

const percentOf = (element: HTMLElement | null, property: 'left' | 'width') => {
  const match = /calc\(([\d.]+)%/.exec(element!.style[property]);
  return Number(match![1]);
};

const checkedInStore = async (text: string) =>
  (await listTodosForDay(today)).find((row) => row.text === text)!.checked;

describe('CalendarScreen to-dos', () => {
  it('draws a timed to-do in its own lane beside an event on a wide day view', async () => {
    await addTodo(todoText, today, { time: '10:00' });
    render(<CalendarScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));

    const todoBlock = (await screen.findByText(todoText)).closest<HTMLElement>('[title]');
    const eventBlock = screen.getByText(eventTitle).closest<HTMLElement>('[title]');
    expect(todoBlock).toHaveClass('border-dashed');
    expect(within(todoBlock!).getByRole('checkbox', { name: todoText })).toBeInTheDocument();
    expect(percentOf(eventBlock, 'width')).toBeGreaterThan(percentOf(todoBlock, 'width'));
    expect(percentOf(eventBlock, 'width')).toBeCloseTo(70);
    expect(percentOf(todoBlock, 'left')).toBeCloseTo(70);
  });

  it('docks a clashing to-do on the event in a narrow pane and ticks it from the panel', async () => {
    await addTodo(todoText, today, { time: '10:00' });
    render(<CalendarScreen paneWidth="split" />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));

    const pill = await screen.findByRole('button', { name: `1 to-do during ${eventTitle}` });
    expect(pill).toHaveTextContent('1');
    expect(screen.queryByText(`During ${eventTitle}`)).not.toBeInTheDocument();

    fireEvent.click(pill);
    expect(screen.getByText(`During ${eventTitle}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: todoText }));
    await waitFor(async () => expect(await checkedInStore(todoText)).toBe(true));

    fireEvent.click(pill);
    expect(screen.queryByText(`During ${eventTitle}`)).not.toBeInTheDocument();
  });

  it('lists an untimed to-do in the all-day strip and ticks it there', async () => {
    await addTodo(chipText, today);
    render(<CalendarScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));

    const strip = await screen.findByLabelText('All day');
    fireEvent.click(within(strip).getByRole('checkbox', { name: chipText }));
    await waitFor(async () => expect(await checkedInStore(chipText)).toBe(true));
  });

  it('lists the selected day to-do in the month agenda', async () => {
    await addTodo(chipText, today);
    render(<CalendarScreen />);

    expect(await screen.findByText(chipText)).toBeInTheDocument();
    expect(screen.getByText('any time')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: chipText }));
    await waitFor(async () => expect(await checkedInStore(chipText)).toBe(true));
  });

  it('keeps the selected day to-do in the month agenda after paging away', async () => {
    await addTodo(chipText, today);
    render(<CalendarScreen />);
    expect(await screen.findByText(chipText)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled());
    expect(await screen.findByText(chipText)).toBeInTheDocument();
  });

  it('gives to-dos at 10:00 and 10:30 separate lanes on a wide day view', async () => {
    await addTodo('First', today, { time: '10:00' });
    await addTodo('Second', today, { time: '10:30' });
    render(<CalendarScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));

    const first = (await screen.findByText('First')).closest<HTMLElement>('[title]');
    const second = screen.getByText('Second').closest<HTMLElement>('[title]');
    expect(first!.style.left).not.toBe(second!.style.left);
  });

  it('reloads only the to-dos after a tick', async () => {
    await addTodo(chipText, today);
    render(<CalendarScreen />);
    await screen.findByText(chipText);
    const calls = vi.mocked(readAgenda).mock.calls.length;

    fireEvent.click(screen.getByRole('checkbox', { name: chipText }));
    await waitFor(async () => expect(await checkedInStore(chipText)).toBe(true));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: chipText })).toBeChecked());
    expect(vi.mocked(readAgenda).mock.calls.length).toBe(calls);
  });

  it('counts to-dos among the entries of the selected day', async () => {
    await addTodo(chipText, today);
    render(<CalendarScreen />);
    expect(await screen.findByText(/^2 entries/)).toHaveTextContent('2 entries · 1 to-do');
  });

  it('labels the all-day strip as a group and links the dock pill to its panel', async () => {
    await addTodo(chipText, today);
    await addTodo(todoText, today, { time: '10:00' });
    render(<CalendarScreen paneWidth="split" />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));

    expect(await screen.findByRole('group', { name: 'All day' })).toBeInTheDocument();
    const pill = await screen.findByRole('button', { name: `1 to-do during ${eventTitle}` });
    expect(pill).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(pill);
    expect(pill).toHaveAttribute('aria-expanded', 'true');
    const panel = screen.getByText(`During ${eventTitle}`).parentElement!;
    expect(pill.getAttribute('aria-controls')).toBe(panel.id);
  });

  it('gives tick boxes a 44px hit area in a narrow pane', async () => {
    await addTodo(chipText, today);
    render(<CalendarScreen paneWidth="split" />);
    expect(await screen.findByRole('checkbox', { name: chipText })).toHaveClass('after:size-11');
  });

  it('shows timed to-dos as per-hour pills, not blocks, in a narrow week', async () => {
    window.innerWidth = 375;
    await addTodo('Lunch call', today, { time: '15:20' });
    render(<CalendarScreen />);
    fireEvent.change(screen.getByRole('combobox', { name: 'View' }), { target: { value: 'week' } });

    const pill = await screen.findByRole('button', { name: '1 to-do around 15:00' });
    expect(screen.queryByRole('checkbox', { name: 'Lunch call' })).not.toBeInTheDocument();
    fireEvent.click(pill);
    expect(screen.getByRole('checkbox', { name: 'Lunch call' })).toBeInTheDocument();
  });

  it('gives stacked all-day to-do rows a 44px height so their hit areas never overlap', async () => {
    await addTodo('First chore', today);
    await addTodo('Second chore', today);
    render(<CalendarScreen paneWidth="split" />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));

    const strip = await screen.findByRole('group', { name: 'All day' });
    const first = within(strip).getByRole('checkbox', { name: 'First chore' });
    const second = within(strip).getByRole('checkbox', { name: 'Second chore' });
    expect(first.parentElement).toHaveClass('min-h-11');
    expect(second.parentElement).toHaveClass('min-h-11');

    fireEvent.click(second);
    await waitFor(async () => expect(await checkedInStore('Second chore')).toBe(true));
    expect(await checkedInStore('First chore')).toBe(false);
  });

  it('does not reload to-dos when another day inside the month is picked', async () => {
    await addTodo(chipText, today);
    render(<CalendarScreen />);
    await screen.findByText(chipText);
    const calls = vi.mocked(listTodosInRange).mock.calls.length;

    const days = screen.getAllByRole('button', { name: /^\d+$/ });
    fireEvent.click(days[days.length - 1]!);
    fireEvent.click(days[0]!);
    expect(vi.mocked(listTodosInRange).mock.calls.length).toBe(calls);
  });
});

describe('CalendarScreen compact week docks', () => {
  beforeEach(async () => {
    await openScope(`test-${Math.random().toString(36).slice(2)}`);
    await saveEvent({
      title: 'Standup',
      start: todoInstant(today, '10:15'),
      end: todoInstant(today, '10:45'),
    });
  });

  it('folds a free to-do into the event dock of its hour as one pill', async () => {
    window.innerWidth = 375;
    await addTodo('During one', today, { time: '10:20' });
    await addTodo('Free one', today, { time: '10:50' });
    render(<CalendarScreen />);
    fireEvent.change(screen.getByRole('combobox', { name: 'View' }), { target: { value: 'week' } });

    const pill = await screen.findByRole('button', { name: '2 to-dos during Standup' });
    expect(pill).toHaveTextContent('2');
    expect(screen.queryByRole('button', { name: /around 10:00/ })).not.toBeInTheDocument();
    fireEvent.click(pill);
    expect(screen.getByText('During Standup')).toBeInTheDocument();
    expect(screen.getByText('Around 10:00')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Free one' })).toBeInTheDocument();
  });

  it('folds a next-hour free to-do into an event dock less than a pill above it', async () => {
    window.innerWidth = 375;
    await saveEvent({ title: 'Late sync', start: todoInstant(today, '10:45'), end: todoInstant(today, '11:15') });
    await addTodo('During late', today, { time: '10:50' });
    await addTodo('Next hour', today, { time: '11:20' });
    render(<CalendarScreen />);
    fireEvent.change(screen.getByRole('combobox', { name: 'View' }), { target: { value: 'week' } });

    expect(await screen.findByRole('button', { name: '2 to-dos during Late sync' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /around 11:00/ })).not.toBeInTheDocument();
  });

  it('lists around to-dos from two hours under one heading each', async () => {
    window.innerWidth = 375;
    await saveEvent({ title: 'Late sync', start: todoInstant(today, '10:45'), end: todoInstant(today, '11:15') });
    await addTodo('During late', today, { time: '10:50' });
    await addTodo('Early free', today, { time: '10:05' });
    await addTodo('Next hour', today, { time: '11:20' });
    render(<CalendarScreen />);
    fireEvent.change(screen.getByRole('combobox', { name: 'View' }), { target: { value: 'week' } });

    fireEvent.click(await screen.findByRole('button', { name: '3 to-dos during Late sync' }));

    expect(screen.getByText('Around 10:00')).toBeInTheDocument();
    expect(screen.getByText('Around 11:00')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Early free/ })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Next hour/ })).toBeInTheDocument();
  });
});

describe('CalendarScreen compact week untimed to-dos', () => {
  it('shows an untimed to-do as its tick only', async () => {
    await openScope(`test-${Math.random().toString(36).slice(2)}`);
    window.innerWidth = 375;
    await addTodo('Untimed one', today);
    render(<CalendarScreen />);
    fireEvent.change(screen.getByRole('combobox', { name: 'View' }), { target: { value: 'week' } });

    expect(await screen.findByRole('checkbox', { name: 'Untimed one' })).toBeInTheDocument();
    expect(screen.queryByText('Untimed one')).not.toBeInTheDocument();
  });
});

describe('CalendarScreen past events', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('marks an event that has ended and not one still to come', async () => {
    await saveEvent({ title: 'Later today', start: todoInstant(today, '16:00'), end: todoInstant(today, '18:00') });
    const now = new Date();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(now.getFullYear(), now.getMonth(), now.getDate(), 14, 0));
    render(<CalendarScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));

    await screen.findByText('Later today');
    expect(screen.getByTitle(eventTitle).textContent).toContain('Ended');
    expect(screen.getByTitle('Later today').textContent).not.toContain('Ended');
  });
});

describe('CalendarScreen now-line', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const nowAt = (hour: number, minute = 0) => {
    const now = new Date();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute));
  };
  const zOf = (element: HTMLElement) => Number(element.className.match(/z-\[(\d+)\]/)?.[1]);

  it('draws the now-line above event and to-do blocks and renders no notch', async () => {
    await saveEvent({ title: 'Holds now', start: todoInstant(today, '13:00'), end: todoInstant(today, '15:00') });
    await addTodo('Holds now todo', today, { time: '14:00' });
    nowAt(14, 10);
    render(<CalendarScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));

    const todoBlock = await screen.findByTitle('Holds now todo');
    const line = screen.getByTestId('now-line');
    expect(zOf(line)).toBeGreaterThan(zOf(screen.getByTitle('Holds now')));
    expect(zOf(line)).toBeGreaterThan(zOf(todoBlock));
    expect(screen.queryByTestId('now-notch')).toBeNull();
  });

  it('shows only the first note line under the title of a tall event', async () => {
    await saveEvent({
      title: 'Tall note',
      start: todoInstant(today, '13:00'),
      end: todoInstant(today, '15:00'),
      notes: 'Room 0712\nCollect phones',
    });
    render(<CalendarScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));

    const block = await screen.findByTitle(/^Tall note/);
    expect(block.textContent).toContain('Room 0712');
    expect(block.textContent).not.toContain('Collect phones');
  });

  it('puts the note after the title on one row in a short event', async () => {
    await saveEvent({
      title: 'Short note',
      start: todoInstant(today, '13:00'),
      end: todoInstant(today, '13:30'),
      notes: 'Lab 721',
    });
    render(<CalendarScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));

    const block = await screen.findByTitle(/^Short note/);
    const row = block.firstElementChild as HTMLElement;
    expect(row.children).toHaveLength(2);
    expect(row.children[0]?.textContent).toBe('Short note');
    expect(row.children[1]?.textContent?.trimStart().startsWith('- Lab 721')).toBe(true);
  });

  it('renders no note span when the event has no notes', async () => {
    await saveEvent({ title: 'No note', start: todoInstant(today, '13:00'), end: todoInstant(today, '15:00'), notes: '' });
    render(<CalendarScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));

    const block = await screen.findByTitle('No note');
    expect(block.querySelectorAll('span.opacity-80')).toHaveLength(0);
  });
});

describe('CalendarScreen transition hooks', () => {
  it.each([['Week', 7], ['3 Day', 3], ['Day', 1]])('marks the grid geometry in the %s view', async (name, count) => {
    const { container } = render(<CalendarScreen />);
    fireEvent.click(screen.getByRole('button', { name }));

    await waitFor(() => expect(container.querySelector('[data-cal-grid]')).not.toBeNull());
    expect(container.querySelector('[data-cal-gutter]')).not.toBeNull();
    expect(container.querySelector('[data-cal-toolbar]')).not.toBeNull();
    const cols = container.querySelectorAll<HTMLElement>('[data-cal-col]');
    expect(cols).toHaveLength(count);
    expect(Array.from(cols).every((c) => /^\d{4}-\d{2}-\d{2}$/.test(c.dataset.calCol!))).toBe(true);
    const marked = container.querySelectorAll('[data-cal-today]');
    expect(marked).toHaveLength(1);
    expect((marked[0] as HTMLElement).dataset.calCol).toBe(today);
  });

  it('sets data-cal-ready once the data has loaded and the first scroll has run', async () => {
    const { container } = render(<CalendarScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Week' }));
    await waitFor(() => expect(container.querySelector('[data-cal-grid]')).not.toBeNull());
    await waitFor(() =>
      expect(container.querySelector('[data-cal-grid]')?.hasAttribute('data-cal-ready')).toBe(true),
    );
  });

  it('opens the week grid on a fresh mount when the transition asks for it', async () => {
    const { container } = render(<CalendarScreen />, { view: 'week' });
    await waitFor(() => expect(container.querySelector('[data-cal-grid]')).not.toBeNull());
    expect(container.querySelectorAll('[data-cal-col]')).toHaveLength(7);
    expect(container.querySelector('[data-cal-view]')?.getAttribute('data-cal-view')).toBe('week');
  });

  it('still opens the month view on a plain visit', () => {
    const { container } = render(<CalendarScreen />);
    expect(container.querySelector('[data-cal-grid]')).toBeNull();
    expect(container.querySelector('[data-cal-view]')?.getAttribute('data-cal-view')).toBe('month');
  });
});

describe('CalendarScreen details', () => {
  it('opens details from an event in the day view, then the editor from Edit', async () => {
    await saveEvent({
      title: 'With notes',
      start: todoInstant(today, '13:00'),
      end: todoInstant(today, '14:00'),
      notes: 'Room 0712\nCollect phones',
    });
    render(<CalendarScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Day' }));

    fireEvent.click(await screen.findByRole('button', { name: /^With notes, 13:00/ }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('With notes')).toBeInTheDocument();
    expect(dialog.textContent).toContain('Collect phones');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Edit' }));
    expect(await screen.findByLabelText('Title')).toHaveValue('With notes');
  });

  it('opens details from a month agenda row', async () => {
    render(<CalendarScreen />);
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(eventTitle) }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(eventTitle)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getAllByRole('button', { name: 'Close' }).at(-1)!);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('CalendarScreen scheduled sessions', () => {
  it('opens the event form with the task preselected when sent from a task', async () => {
    const page = await createPage('Launch');
    await addSection(page.id, 'Ideation');
    render(<CalendarScreen />, { newSession: { taskId: page.id } });

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Ideation' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Task' })).toHaveTextContent('Launch');
  });
});

describe('CalendarScreen day types', () => {
  afterEach(() => {
    admin = false;
  });

  it('offers Set days only to the admin, and names a marked day', async () => {
    await db().dayTypes.put({ id: 'holiday', name: 'Holiday', toneIndex: 1, sortOrder: 1, createdAt: 1, updatedAt: 1, deleted: false });
    await db().dayRanges.put({ id: 'r', typeId: 'holiday', start: today, end: today, createdAt: 1, updatedAt: 1, deleted: false });
    const { unmount } = render(<CalendarScreen />);
    expect(screen.queryByRole('button', { name: 'Set days' })).toBeNull();
    unmount();

    admin = true;
    render(<CalendarScreen />);
    expect(screen.getByRole('button', { name: 'Set days' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /, Holiday$/ })).toBeInTheDocument();
  });

  it('shows a legend instead of cell text when narrow', async () => {
    admin = true;
    window.innerWidth = 360;
    await db().dayTypes.put({ id: 'holiday', name: 'Holiday', toneIndex: 1, sortOrder: 1, createdAt: 1, updatedAt: 1, deleted: false });
    await db().dayRanges.put({ id: 'r', typeId: 'holiday', start: today, end: today, createdAt: 1, updatedAt: 1, deleted: false });
    render(<CalendarScreen />);
    const cell = await screen.findByRole('button', { name: /, Holiday$/ });
    expect(cell).not.toHaveTextContent('Holiday');
    expect(screen.getByRole('list', { name: 'Day types this month' })).toHaveTextContent('Holiday');
  });
});

describe('CalendarScreen workouts', () => {
  it('plans a workout from the event form as one to-do, and keeps it on a re-save', async () => {
    render(<CalendarScreen />);
    fireEvent.click(await screen.findByRole('button', { name: 'New event' }));
    Element.prototype.hasPointerCapture = () => false;
    Element.prototype.scrollIntoView = () => {};
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Leg day' } });
    const trigger = screen.getByRole('combobox', { name: 'Workout' });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.click(await screen.findByRole('option', { name: 'Empty workout' }));
    fireEvent.submit(screen.getByLabelText('Title').closest('form')!);

    await waitFor(async () => expect(await db().workouts.count()).toBe(1));
    const todos = (await db().todoItems.toArray()).filter((row) => row.text === 'Leg day');
    expect(todos).toHaveLength(1);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Leg day/ })).toBeInTheDocument();
      expect(screen.queryByRole('checkbox', { name: /Leg day/ })).toBeNull();
      expect(screen.getByText('2 entries')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Leg day/ }));
    expect(await screen.findByRole('link', { name: 'Start workout' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Workout' })).toHaveTextContent('Empty workout'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await db().workouts.count()).toBe(1);
  });

  it('shows a workout once in the time grid, and its to-do when it has no event', async () => {
    await saveEvent({ title: 'Leg day', start: todoInstant(today, '14:00'), end: todoInstant(today, '15:00'), workout: 'empty' });
    await saveEvent({ title: 'Back day', start: todoInstant(today, '16:00'), end: todoInstant(today, '17:00'), workout: 'empty' });
    const back = (await db().calendarEvents.toArray()).find((row) => row.title === 'Back day')!;
    await db().calendarEvents.update(back.id, { deleted: true });
    render(<CalendarScreen />, { view: 'day' });

    expect(await screen.findByRole('checkbox', { name: /Back day/ })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Leg day/ })).toBeInTheDocument();
      expect(screen.queryByRole('checkbox', { name: /Leg day/ })).toBeNull();
    });
  });
});
