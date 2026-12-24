import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { db, openScope } from '../../data/db';
import { ChecklistsScreen } from './ChecklistsScreen';

vi.mock('../../app/session', () => ({
  useSession: () => ({ revision: 0, requestSync: () => {} }),
}));

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

describe('ChecklistsScreen new session', () => {
  it('creates one session when submitted twice quickly', async () => {
    render(<ChecklistsScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'New session' }));
    const code = await screen.findByLabelText('Course code');
    fireEvent.change(code, { target: { value: 'comp1234' } });
    const form = code.closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await settle();
    expect((await db().proctorSessions.toArray()).map((s) => s.courseCode)).toEqual(['COMP1234']);
  });
});
