import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { HabitsWidget } from './HabitsWidget';
import { toggleHabit } from '../../habits/store';

vi.mock('../../../app/session', () => ({
  useSession: () => ({ revision: 0, requestSync: () => {} }),
}));

vi.mock('../../habits/store', () => ({
  habitsDoneOn: (habits: { id: string }[], day: { completed: string[] } | undefined) =>
    habits.filter((habit) => day?.completed.includes(habit.id)).length,
  listHabits: async () => [
    { id: 'h1', name: 'Run', toneIndex: 0, sortOrder: 0, createdAt: 0, updatedAt: 0, deleted: false },
    { id: 'h2', name: 'Read', toneIndex: 1, sortOrder: 1, createdAt: 0, updatedAt: 0, deleted: false },
  ],
  readDays: async () =>
    new Map([
      ['2026-12-01', { day: '2026-12-01', completed: ['h1'], updatedAt: 0 }],
      ['2026-12-02', { day: '2026-12-02', completed: ['h1'], updatedAt: 0 }],
    ]),
  toggleHabit: vi.fn(async () => {}),
  todayKey: () => '2026-12-03',
}));

describe('HabitsWidget', () => {
  it('renders seven day column headers', async () => {
    render(<HabitsWidget />);
    await screen.findByText('Run');
    expect(screen.getAllByRole('columnheader')).toHaveLength(8);
  });

  it('stamps the days a habit was done', async () => {
    const { container } = render(<HabitsWidget />);
    await screen.findByText('Run');
    expect(container.querySelectorAll('.af-stamp')).toHaveLength(2);
  });

  it('toggles today when the checkbox is clicked', async () => {
    render(<HabitsWidget />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Run' }));
    expect(toggleHabit).toHaveBeenCalledWith('h1', '2026-12-03');
  });
});
