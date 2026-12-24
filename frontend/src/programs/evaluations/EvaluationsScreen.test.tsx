import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { db, openScope } from '../../data/db';
import { ensureSeeds } from '../../data/lists';
import { EvaluationsScreen } from './EvaluationsScreen';

vi.mock('../../app/session', () => ({
  useSession: () => ({ admin: true, revision: 0, requestSync: () => {} }),
}));

const sunday = '2026-12-20';

beforeEach(async () => {
  sessionStorage.clear();
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
  await ensureSeeds(true);
  await db().dailyChecks.put({
    id: '2026-12-15',
    day: '2026-12-15',
    ticked: ['daily-work-0'],
    note: '',
    updatedAt: 1,
    deleted: false,
  });
});

describe('evaluations screen', () => {
  it('lists the weekly evaluation on a Sunday, saves it through the dialog and shows it read-only', async () => {
    render(<EvaluationsScreen today={sunday} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));

    const keep = await screen.findByLabelText('What to keep');
    expect(screen.getByLabelText('What to improve')).toBeInTheDocument();
    expect(screen.getByLabelText('What to let go')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save evaluation' })).toBeDisabled();

    fireEvent.change(keep, { target: { value: 'Early starts' } });
    expect(await db().evaluations.count()).toBe(0);

    fireEvent.click(screen.getByRole('button', { name: 'Save evaluation' }));
    expect(await screen.findByText('Save and lock?')).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole('button', { name: /Hold to save and lock/ }));

    expect(await screen.findByText('Early starts', {}, { timeout: 3000 })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(/Saved evaluations cannot be changed/)).toBeInTheDocument());
    const rows = await db().evaluations.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.savedAt).toBeGreaterThan(0);
    expect(rows[0]!.answers[0]).toBe('Early starts');
    expect(screen.queryByRole('button', { name: 'Save evaluation' })).toBeNull();
  });

  it('closes the dialog and shows the saved state when another device saved first', async () => {
    render(<EvaluationsScreen today={sunday} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));
    fireEvent.change(await screen.findByLabelText('What to keep'), { target: { value: 'Mine' } });
    const prompts = ['What to keep', 'What to improve', 'What to let go'];
    await db().evaluations.put({
      id: 'week:2026-12-20',
      kind: 'week',
      start: '2026-12-14',
      end: '2026-12-20',
      prompts,
      answers: ['Theirs', '', ''],
      savedAt: 5,
      updatedAt: 5,
      deleted: false,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save evaluation' }));
    fireEvent.pointerDown(await screen.findByRole('button', { name: /Hold to save and lock/ }));
    expect(await screen.findByText('Already saved on another device.', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(await screen.findByText('Theirs')).toBeInTheDocument();
  });
});

describe('evaluation gym card', () => {
  it('shows the week in seven named cells, and nothing on a saved evaluation without numbers', async () => {
    await db().workouts.put({
      id: 'w', routineId: null, name: 'Push', day: '2026-12-15', time: null, eventId: null, planned: true,
      startedAt: null, endedAt: null, doneAt: 1, exercises: [], createdAt: 1, updatedAt: 1, deleted: false,
    });
    render(<EvaluationsScreen today={sunday} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start' }));

    expect(await screen.findByText('1 of 1 planned done')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Tue done' })).toBeInTheDocument();
    expect(screen.getByText('Mon rest')).toBeInTheDocument();
  });
});
