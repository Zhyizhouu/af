import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { db, openScope } from '../../data/db';
import { addRange, ensureDayTypeSeeds, loadDayData } from '../../data/dayTypes';
import { saveEvaluation } from '../../data/evaluations';
import { DayRangeDialog } from './DayRangeDialog';

const today = '2026-12-20';

const mount = async (initialStart: string) => {
  const onChanged = vi.fn();
  const { types, ranges } = await loadDayData();
  render(
    <DayRangeDialog initialStart={initialStart} today={today} types={types} ranges={ranges} onChanged={onChanged} onClose={() => {}} />,
  );
  return onChanged;
};

describe('DayRangeDialog', () => {
  beforeEach(async () => {
    await openScope(`test-${Math.random().toString(36).slice(2)}`);
    await ensureDayTypeSeeds(true);
  });

  it('adds a range starting today when a past day is selected', async () => {
    const onChanged = await mount('2026-12-01');
    expect(screen.getByLabelText('First day')).toHaveValue(today);
    fireEvent.change(screen.getByLabelText('Last day'), { target: { value: '2026-12-24' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add days' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect((await db().dayRanges.toArray())[0]).toMatchObject({ typeId: 'holiday', start: today, end: '2026-12-24' });
  });

  it('says why a range is refused', async () => {
    const onChanged = await mount(today);
    fireEvent.change(screen.getByLabelText('Last day'), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add days' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('before the first day');
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('removes a coming range', async () => {
    const row = await addRange({ typeId: 'exam', start: '2026-12-22', end: '2026-12-23' }, today);
    const onChanged = await mount(today);
    fireEvent.click(screen.getByRole('button', { name: /^Remove Exam week/ }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect((await db().dayRanges.get(row.id))!.deleted).toBe(true);
  });

  const saveWeek = () =>
    saveEvaluation({ kind: 'week', start: '2026-12-14', end: today, prompts: ['p'], answers: ['a'] });

  it('starts after a locked period and says so', async () => {
    await saveWeek();
    await mount(today);
    expect(await screen.findByText('Days through 20 Dec 2026 are locked by a saved evaluation.')).toBeInTheDocument();
    expect(screen.getByLabelText('First day')).toHaveValue('2026-12-21');
    expect(screen.getByLabelText('First day')).toHaveAttribute('min', '2026-12-21');
  });

  it('reads evaluations saved after it opened', async () => {
    const onChanged = await mount(today);
    await saveWeek();
    fireEvent.click(screen.getByRole('button', { name: 'Add days' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Past days cannot be changed.');
    expect(onChanged).not.toHaveBeenCalled();
    expect(await db().dayRanges.count()).toBe(0);
  });
});
