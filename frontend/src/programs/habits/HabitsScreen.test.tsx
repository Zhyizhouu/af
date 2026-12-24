import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { db, openScope } from '../../data/db';
import { HabitsScreen } from './HabitsScreen';

vi.mock('../../app/session', () => ({
  useSession: () => ({ revision: 0, requestSync: () => {} }),
}));

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

async function openEditor() {
  render(<HabitsScreen />);
  fireEvent.click(screen.getByRole('button', { name: 'New habit' }));
  return screen.findByLabelText('Name');
}

describe('HabitsScreen editor', () => {
  it('saves the habit once when submitted twice', async () => {
    const name = await openEditor();
    fireEvent.change(name, { target: { value: 'Read' } });
    const form = name.closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await settle();
    expect((await db().habits.toArray()).map((h) => h.name)).toEqual(['Read']);
  });

  it('does not save an empty name', async () => {
    const name = await openEditor();
    fireEvent.submit(name.closest('form')!);
    await settle();

    expect(await db().habits.count()).toBe(0);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
