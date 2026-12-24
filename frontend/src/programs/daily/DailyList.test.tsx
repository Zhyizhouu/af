import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { db, openScope } from '../../data/db';
import { ensureSeeds } from '../../data/lists';
import { getDailyCheck } from '../../data/dailyChecks';
import { addDaysToKey, jakartaDayKey } from '../habits/time';
import { DailyList } from './DailyList';

vi.mock('../../app/session', () => ({
  useSession: () => ({ admin: true, revision: 0, requestSync: () => {} }),
}));

const today = jakartaDayKey();
const mount = (day: string) =>
  render(
    <MemoryRouter>
      <DailyList day={day} />
    </MemoryRouter>,
  );

describe('DailyList', () => {
  beforeEach(async () => {
    await openScope(`test-${Math.random().toString(36).slice(2)}`);
    await ensureSeeds(true);
  });

  it('renders seeded sections and the fixed note', async () => {
    mount(today);
    expect(await screen.findByText('Personal Life')).toBeInTheDocument();
    expect(screen.getByText('Notes:')).toBeInTheDocument();
    expect(screen.getByText("- Don't forget family time")).toBeInTheDocument();
  });

  it('ticking updates the count', async () => {
    mount(today);
    const first = (await screen.findAllByRole('checkbox'))[0]!;
    const progress = screen.getByRole('progressbar');
    expect(progress).toHaveAttribute('aria-valuenow', '0');
    fireEvent.click(first);
    await waitFor(() => expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1'));
  });

  it('disables a day two days ago', async () => {
    mount(addDaysToKey(today, -2));
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes.every((box) => box.hasAttribute('disabled'))).toBe(true);
  });

  it('saves the note', async () => {
    mount(today);
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'good day' } });
    await waitFor(async () => expect((await getDailyCheck(today))?.note).toBe('good day'), { timeout: 2000 });
    expect(screen.getByText('Saved')).toBeInTheDocument();
  });

  it('labels a marked day', async () => {
    await db().dayTypes.put({ id: 'holiday', name: 'Holiday', toneIndex: 1, sortOrder: 1, createdAt: 1, updatedAt: 1, deleted: false });
    await db().dayRanges.put({ id: 'r', typeId: 'holiday', start: today, end: today, createdAt: 1, updatedAt: 1, deleted: false });
    mount(today);
    expect(await screen.findByText(/^Holiday, until /)).toBeInTheDocument();
  });
});
