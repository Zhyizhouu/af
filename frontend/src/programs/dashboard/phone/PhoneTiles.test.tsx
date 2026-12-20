import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { clock } from '../../../data/format';
import { PhoneTiles } from './PhoneTiles';

const jak = (iso: string) => new Date(`${iso}+07:00`);
const entry = (id: string, start: string, end: string, subtitle = '') => ({
  kind: 'event', id, title: id, subtitle, start: jak(start), end: jak(end), allDay: false, finished: false, category: '', reminderMinutes: 0,
});

let hidden: string[] = [];
let agenda: unknown[] = [];

vi.mock('../../../app/session', () => ({
  useSession: () => ({ admin: true, revision: 0, settings: { hiddenPrograms: hidden } }),
}));
vi.mock('../AgendaContext', () => ({ useAgenda: () => agenda }));
vi.mock('../upnext/NextSlip', () => ({ NextSlip: () => <div>next slip</div> }));
vi.mock('../../../data/dailyChecks', () => ({ dayScore: async () => {
    if (failDaily) throw new Error('boom');
    return { ticked: 3, total: 9 };
  } }));
vi.mock('../../habits/store', () => ({
  listHabits: async () => [{ id: 'h1' }, { id: 'h2' }, { id: 'h3' }],
  habitsDoneOn: (habits: { id: string }[], day?: { completed: string[] }) =>
    habits.filter((habit) => day?.completed.includes(habit.id)).length,
  readDays: async () =>
    new Map([
      ['2026-12-10', { day: '2026-12-10', completed: ['h1'] }],
      ['2026-12-09', { day: '2026-12-09', completed: ['h1', 'h2'] }],
    ]),
}));
vi.mock('../../todo/store', () => ({
  listTodosInRange: async () => [
    { id: 'a', text: 'Ensure PFBS11', checked: false },
    { id: 'b', text: 'Done thing', checked: true },
  ],
  orderForDisplay: (rows: unknown[]) => rows,
}));
vi.mock('../../tasks/store', () => ({
  listProperties: async () => [
    {
      id: 'st',
      type: 'status',
      deleted: false,
      sortOrder: 0,
      createdAt: 0,
      options: [
        { id: 'o1', label: 'Not started', toneIndex: 0 },
        { id: 'o2', label: 'In progress', toneIndex: 1 },
        { id: 'o3', label: 'Quality check', toneIndex: 2 },
        { id: 'o4', label: 'Done', toneIndex: 3 },
      ],
    },
  ],
  listPages: async () => [
    { id: 'p1', values: { st: 'o1' } },
    { id: 'p2', values: { st: 'o2' } },
    { id: 'p3', values: { st: 'o3' } },
    { id: 'p4', values: { st: 'o4' } },
    { id: 'p5', values: { st: 'o4' } },
  ],
}));
let failDaily = false;
vi.mock('../../checklists/store', () => ({
  nearestSession: async () => null,
}));

beforeEach(() => {
  hidden = [];
  failDaily = false;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(jak('2026-12-10T11:00:00'));
  agenda = [
    entry('Student session', '2026-12-10T11:20:00', '2026-12-10T12:00:00', 'Onsite, Anggrek 405\nsecond line'),
    entry('Material prep', '2026-12-10T12:00:00', '2026-12-10T13:00:00'),
  ];
});
afterEach(() => vi.useRealTimers());

const mount = () =>
  render(
    <MemoryRouter>
      <PhoneTiles />
    </MemoryRouter>,
  );

describe('PhoneTiles', () => {
  it('renders the six tiles with numbers and captions', async () => {
    mount();
    expect(screen.getByText('next slip')).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Habits: 1 of 3, 2 left today' })).toHaveAttribute('href', '/habits');
    expect(screen.getByRole('link', { name: `Calendar: 2, Next ${clock.format(jak('2026-12-10T11:20:00'))}, Student session` })).toHaveAttribute('href', '/calendar');
    expect(await screen.findByRole('link', { name: 'To-Do: 1, Ensure PFBS11' })).toHaveAttribute('href', '/todo');
    expect(await screen.findByRole('link', { name: 'Tasks: 2 of 5, 1 in progress, 1 quality check' })).toHaveAttribute('href', '/tasks');
    expect(await screen.findByRole('link', { name: 'Checklists: -, No session today' })).toHaveAttribute('href', '/checklists');
    expect(screen.getByRole('link', { name: 'QR: Make a code, Link, text or Wi-Fi' })).toHaveAttribute('href', '/qr');
  });

  it('shows the daily tile', async () => {
    mount();
    expect(await screen.findByRole('link', { name: 'Daily: 3/9, today' })).toHaveAttribute('href', '/daily');
  });

  it('leaves out a hidden program', async () => {
    hidden = ['qr', 'habits'];
    mount();
    await screen.findByRole('link', { name: /^To-Do/ });
    expect(screen.queryByRole('link', { name: /^QR/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Habits/ })).toBeNull();
  });

  it('shows the next entries with their first note line and markers', async () => {
    mount();
    const today = screen.getByRole('region', { name: 'Today' });
    expect(within(today).getByText('8h 20m free until 21:00')).toBeInTheDocument();
    expect(within(today).getByText('Student session')).toBeInTheDocument();
    expect(within(today).getByText('Onsite, Anggrek 405')).toBeInTheDocument();
    expect(within(today).queryByText('second line')).toBeNull();
    expect(within(today).getByText('Next')).toBeInTheDocument();
    expect(within(today).getByText('Material prep')).toBeInTheDocument();
    await screen.findByRole('link', { name: /^Habits: 1/ });
  });

  it('logs a load error and leaves the tile blank', async () => {
    failDaily = true;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mount();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(screen.getByRole('link', { name: 'Daily: -' })).toBeInTheDocument();
    spy.mockRestore();
  });
});
