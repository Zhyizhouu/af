import { beforeEach, describe, expect, it } from 'vitest';
import { db, openScope } from './db';
import { addRange, deleteDayType, editRange, endRange, ensureDayTypeSeeds, loadDayData, typeIdAt } from './dayTypes';
import { firstOpenDay, firstTickedDay, listEvaluations, pendingEvaluations, periodBars, saveEvaluation } from './evaluations';
import { setDailyNote, toggleDailyItem } from './dailyChecks';
import { saveListVersion } from './lists';

const week = { kind: 'week' as const, start: '2026-12-14', end: '2026-12-20', prompts: ['p'], answers: ['a'] };

describe('evaluations', () => {
  beforeEach(async () => {
    await openScope(`test-${Math.random().toString(36).slice(2)}`);
  });

  it('locks an evaluation once saved', async () => {
    await saveEvaluation(week);
    await expect(saveEvaluation({ ...week, answers: ['b'] })).rejects.toThrow();
    expect((await listEvaluations())[0]!.answers).toEqual(['a']);
  });

  it('lists unsaved Sunday evaluations newest first', async () => {
    expect(pendingEvaluations('2026-12-27', [], undefined)).toEqual([]);
    const all = pendingEvaluations('2026-12-27', [], '2026-12-14');
    expect(all.map((p) => p.id)).toEqual(['year:2026-12-27', 'month:2026-12-27', 'week:2026-12-27', 'week:2026-12-20']);
    const saved = [await saveEvaluation(week)];
    expect(pendingEvaluations('2026-12-27', saved, '2026-12-14').map((p) => p.id)).not.toContain('week:2026-12-20');
  });

  it('buckets a week by day and skips the future', async () => {
    await saveListVersion('daily', [{ id: 's', title: 'S', items: [{ id: 'a', label: 'a' }], notes: [] }], 'onward', '2026-12-01');
    await toggleDailyItem('2026-12-15', 'a');
    const bars = await periodBars('week', '2026-12-14', '2026-12-20', '2026-12-16');
    expect(bars.map((b) => b.label)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(bars[1]).toMatchObject({ ticked: 1, total: 1, filled: true });
    expect(bars[3]).toMatchObject({ total: 0 });
    const month = await periodBars('month', '2026-11-30', '2026-12-27', '2026-12-20');
    expect(month.map((b) => b.label)).toEqual(['W1', 'W2', 'W3', 'W4']);
    const year = await periodBars('year', '2025-12-29', '2026-12-27', '2026-12-20');
    expect(year).toHaveLength(12);
    expect(year[11]!.label).toBe('Dec');
  });

  it('skips days before firstDay in every bucket', async () => {
    await saveListVersion('daily', [{ id: 's', title: 'S', items: [{ id: 'a', label: 'a' }], notes: [] }], 'onward', '2026-12-01');
    await toggleDailyItem('2026-12-15', 'a');
    const bars = await periodBars('week', '2026-12-14', '2026-12-20', '2026-12-20', '2026-12-16');
    expect(bars[0]).toMatchObject({ total: 0, filled: false });
    expect(bars[1]).toMatchObject({ total: 0, filled: false });
    expect(bars[2]).toMatchObject({ total: 1 });
    const month = await periodBars('month', '2026-11-30', '2026-12-27', '2026-12-20', '2026-12-16');
    expect(month[0]).toMatchObject({ total: 0, filled: false });
    expect(month[2]!.total).toBe(5);
  });

  it('finds the first ticked day and ignores note-only rows', async () => {
    expect(await firstTickedDay()).toBeUndefined();
    await setDailyNote('2026-12-10', 'only a note');
    expect(await firstTickedDay()).toBeUndefined();
    await toggleDailyItem('2026-12-15', 'a');
    await toggleDailyItem('2026-12-12', 'a');
    expect(await firstTickedDay()).toBe('2026-12-12');
  });

  it('refuses a second save', async () => {
    await saveEvaluation(week);
    await expect(saveEvaluation(week)).rejects.toThrow('already saved');
  });

  it('scores each day of a week against its own type', async () => {
    await saveListVersion('daily', [{ id: 's', title: 'S', items: [{ id: 'a', label: 'a' }], notes: [] }], 'onward', '2026-12-01');
    await saveListVersion('daily:holiday', [{ id: 's', title: 'S', items: [{ id: 'a', label: 'a' }, { id: 'b', label: 'b' }], notes: [] }], 'onward', '2026-12-01');
    await db().dayRanges.put({ id: 'r', typeId: 'holiday', start: '2026-12-15', end: '2026-12-16', createdAt: 1, updatedAt: 1, deleted: false });
    const bars = await periodBars('week', '2026-12-14', '2026-12-20', '2026-12-20');
    expect(bars.slice(0, 4).map((b) => b.total)).toEqual([1, 2, 2, 1]);
  });

  it('keeps today as it is once a saved evaluation covers it', async () => {
    await ensureDayTypeSeeds(true);
    const today = '2026-12-20';
    const held = await addRange({ typeId: 'holiday', start: today, end: '2026-12-25' }, today);
    await saveEvaluation(week);
    const open = firstOpenDay(today, await listEvaluations());
    expect(open).toBe('2026-12-21');
    const actions = [
      () => addRange({ typeId: 'exam', start: today, end: '2026-12-23' }, open),
      () => editRange(held.id, { typeId: 'exam', start: today, end: '2026-12-24' }, open),
      () => endRange(held.id, open),
      () => deleteDayType('exam', open),
      () => deleteDayType('holiday', open),
    ];
    for (const action of actions) {
      await action();
      expect(typeIdAt((await loadDayData()).ranges, today)).toBe('holiday');
    }
  });

  it('leaves today open without a covering evaluation', async () => {
    await ensureDayTypeSeeds(true);
    const today = '2026-12-21';
    await saveEvaluation(week);
    const open = firstOpenDay(today, await listEvaluations());
    expect(open).toBe(today);
    const row = await addRange({ typeId: 'holiday', start: today, end: today }, open);
    expect(typeIdAt((await loadDayData()).ranges, today)).toBe('holiday');
    await endRange(row.id, open);
    expect(typeIdAt((await loadDayData()).ranges, today)).toBe('normal');
  });
});
