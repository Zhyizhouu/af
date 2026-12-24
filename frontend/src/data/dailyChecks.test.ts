import { beforeEach, describe, expect, it } from 'vitest';
import { db, openScope, type EvaluationRow } from './db';
import { dayScore, getDailyCheck, isDayEditable, loadDailyRange, setDailyNote, toggleDailyItem } from './dailyChecks';
import { saveListVersion } from './lists';

const saved = (start: string, end: string): EvaluationRow => ({
  id: `week:${end}`, kind: 'week', start, end, prompts: [], answers: [], savedAt: 1, updatedAt: 1, deleted: false,
});

describe('dailyChecks', () => {
  beforeEach(async () => {
    await openScope(`test-${Math.random().toString(36).slice(2)}`);
  });

  it('allows today and yesterday unless inside a saved period', () => {
    expect(isDayEditable('2026-12-20', '2026-12-20', [])).toBe(true);
    expect(isDayEditable('2026-12-19', '2026-12-20', [])).toBe(true);
    expect(isDayEditable('2026-12-18', '2026-12-20', [])).toBe(false);
    expect(isDayEditable('2026-12-20', '2026-12-20', [saved('2026-12-14', '2026-12-20')])).toBe(false);
  });

  it('toggles ticks and notes', async () => {
    await toggleDailyItem('2026-12-20', 'a');
    await toggleDailyItem('2026-12-20', 'b');
    await toggleDailyItem('2026-12-20', 'a');
    await setDailyNote('2026-12-20', 'hi');
    expect(await getDailyCheck('2026-12-20')).toMatchObject({ ticked: ['b'], note: 'hi' });
  });

  it('scores against that day version and ignores unknown ids', async () => {
    await saveListVersion('daily', [
      { id: 's1', title: 'One', items: [{ id: 'a', label: 'a' }, { id: 'b', label: 'b' }], notes: [] },
      { id: 's2', title: 'Two', items: [{ id: 'c', label: 'c' }], notes: [] },
    ], 'onward', '2026-12-01');
    expect((await dayScore('2026-12-20')).filled).toBe(false);
    await toggleDailyItem('2026-12-20', 'a');
    await toggleDailyItem('2026-12-20', 'gone');
    const score = await dayScore('2026-12-20');
    expect(score).toMatchObject({ filled: true, ticked: 1, total: 3 });
    expect(score.sections).toEqual([
      { id: 's1', title: 'One', ticked: 1, total: 2 },
      { id: 's2', title: 'Two', ticked: 0, total: 1 },
    ]);
  });

  it('keeps two concurrent toggles on different items', async () => {
    await Promise.all([toggleDailyItem('2026-12-20', 'a'), toggleDailyItem('2026-12-20', 'b')]);
    expect((await getDailyCheck('2026-12-20'))!.ticked.sort()).toEqual(['a', 'b']);
  });

  it('clamps a note to 4000 characters', async () => {
    await setDailyNote('2026-12-20', 'x'.repeat(5000));
    expect((await getDailyCheck('2026-12-20'))!.note).toHaveLength(4000);
  });

  it('loads one entry per day with the version that applied', async () => {
    await saveListVersion('daily', [{ id: 's', title: 'A', items: [{ id: 'a', label: 'a' }], notes: [] }], 'onward', '2026-12-01');
    await saveListVersion('daily', [{ id: 's', title: 'B', items: [{ id: 'a', label: 'a' }], notes: [] }], 'onward', '2026-12-19');
    await toggleDailyItem('2026-12-19', 'a');
    const range = await loadDailyRange('2026-12-18', '2026-12-20');
    expect(range.map((e) => e.day)).toEqual(['2026-12-18', '2026-12-19', '2026-12-20']);
    expect(range.map((e) => e.version?.sections[0]?.title)).toEqual(['A', 'B', 'B']);
    expect(range.map((e) => Boolean(e.check))).toEqual([false, true, false]);
  });

  it('scores a marked day against its type list', async () => {
    await saveListVersion('daily', [{ id: 's', title: 'N', items: [{ id: 'a', label: 'a' }], notes: [] }], 'onward', '2026-12-01');
    await saveListVersion('daily:holiday', [{ id: 's', title: 'H', items: [{ id: 'a', label: 'a' }, { id: 'b', label: 'b' }], notes: [] }], 'onward', '2026-12-01');
    await db().dayRanges.put({ id: 'r', typeId: 'holiday', start: '2026-12-19', end: '2026-12-19', createdAt: 1, updatedAt: 1, deleted: false });
    await toggleDailyItem('2026-12-19', 'b');
    expect(await dayScore('2026-12-19')).toMatchObject({ ticked: 1, total: 2 });
    expect((await loadDailyRange('2026-12-18', '2026-12-20')).map((e) => e.version!.sections[0]!.title)).toEqual(['N', 'H', 'N']);
  });
});
