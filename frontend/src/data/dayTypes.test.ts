import { beforeEach, describe, expect, it } from 'vitest';
import { db, openScope, type DayRangeRow } from './db';
import {
  addRange,
  dailyVersionFor,
  deleteDayType,
  editRange,
  endRange,
  ensureDayTypeSeeds,
  listDayTypes,
  loadDayData,
  markOn,
  NORMAL,
  runEnd,
  saveDayType,
  typeIdAt,
} from './dayTypes';
import { saveListVersion } from './lists';
import { addDaysToKey } from '../programs/habits/time';

const today = '2026-12-20';
const at = (n: number) => addDaysToKey(today, n);
const range = (id: string, typeId: string, start: string, end: string, createdAt: number): DayRangeRow => ({
  id, typeId, start, end, createdAt, updatedAt: createdAt, deleted: false,
});
const ranges = async () => (await loadDayData()).ranges;
const past = async () => {
  const rows = await ranges();
  return Array.from({ length: 40 }, (_, i) => typeIdAt(rows, at(i - 40)));
};
const sec = (title: string) => [{ id: 's', title, items: [{ id: 'a', label: 'a' }], notes: [] }];

describe('dayTypes', () => {
  beforeEach(async () => {
    await openScope(`test-${Math.random().toString(36).slice(2)}`);
    await ensureDayTypeSeeds(true);
  });

  it('lets the newest range win, with the id breaking a tie', () => {
    const rows = [range('b', 'exam', at(0), at(5), 2), range('a', 'holiday', at(0), at(9), 1), range('c', 'holiday', at(0), at(0), 2)];
    expect(typeIdAt(rows, at(0))).toBe('holiday');
    expect(typeIdAt(rows, at(1))).toBe('exam');
    expect(typeIdAt(rows, at(6))).toBe('holiday');
    expect(typeIdAt(rows, at(10))).toBe(NORMAL);
  });

  it('ends a run where an overlapping day takes over', async () => {
    await addRange({ typeId: 'holiday', start: at(0), end: at(14) }, today);
    expect(runEnd(await ranges(), at(0))).toBe(at(14));
    await addRange({ typeId: NORMAL, start: at(3), end: at(3) }, today);
    const { types, ranges: rows } = await loadDayData();
    expect(runEnd(rows, at(0))).toBe(at(2));
    expect(markOn(rows, types, at(0))).toBe('Holiday, until 22 Dec');
    expect(markOn(rows, types, at(3))).toBeNull();
  });

  it('never changes a past day, whatever is done to the ranges', async () => {
    await db().dayRanges.bulkPut([
      range('old', 'holiday', at(-30), at(10), 1),
      range('over', 'exam', at(-10), at(-5), 2),
      range('running', 'exam', at(-3), at(4), 3),
      range('done', 'holiday', at(-40), at(-35), 4),
    ]);
    const before = await past();
    const steps = [
      () => addRange({ typeId: 'exam', start: at(-20), end: at(20) }, today),
      () => editRange('old', { typeId: 'exam', start: at(-30), end: at(6) }, today),
      () => endRange('running', today),
      () => endRange('done', today),
      () => deleteDayType('exam', today),
      () => deleteDayType('holiday', today),
    ];
    for (const step of steps) {
      await step();
      expect(await past()).toEqual(before);
    }
    expect((await db().dayRanges.get('done'))!.end).toBe(at(-35));
    expect((await db().dayRanges.get('running'))!.end).toBe(at(-1));
    expect((await db().dayRanges.get('running'))!.createdAt).toBe(3);
    expect(typeIdAt(await ranges(), today)).toBe(NORMAL);
  });

  it('deletes a range that has not begun and clamps a start to today', async () => {
    const row = await addRange({ typeId: 'holiday', start: at(-5), end: at(1) }, today);
    expect(row.start).toBe(today);
    await endRange(row.id, today);
    expect((await db().dayRanges.get(row.id))!.deleted).toBe(true);
  });

  it('rejects ranges that cannot be set', async () => {
    const add = (start: string, end: string, typeId = 'holiday') => addRange({ typeId, start, end }, today);
    await expect(add(at(2), at(1))).rejects.toThrow();
    await expect(add(at(-9), at(-1))).rejects.toThrow();
    await expect(add('2026-13-01', at(1))).rejects.toThrow();
    await expect(add(at(0), at(366))).rejects.toThrow();
    await expect(add(at(0), at(0), 'nope')).rejects.toThrow();
    await expect(add(at(0), at(365))).resolves.toBeTruthy();
  });

  it('keeps the old range when an edit is refused', async () => {
    const row = await addRange({ typeId: 'holiday', start: at(1), end: at(2) }, today);
    await expect(editRange(row.id, { typeId: 'holiday', start: at(3), end: at(1) }, today)).rejects.toThrow();
    expect((await db().dayRanges.get(row.id))!.deleted).toBe(false);
  });

  it('needs a unique name that is not Normal', async () => {
    await expect(saveDayType({ name: '  ' })).rejects.toThrow();
    await expect(saveDayType({ name: 'normal' })).rejects.toThrow();
    await expect(saveDayType({ name: 'HOLIDAY' })).rejects.toThrow();
    const made = await saveDayType({ name: ' Trip ' });
    expect(made.name).toBe('Trip');
    expect((await saveDayType({ id: made.id, name: 'Travel' })).name).toBe('Travel');
    expect((await listDayTypes()).map((t) => t.name)).toEqual(['Holiday', 'Exam week', 'Travel']);
  });

  it('does not seed again over a delete or a rename', async () => {
    await saveDayType({ id: 'exam', name: 'Finals' });
    await deleteDayType('holiday', today);
    await ensureDayTypeSeeds(true);
    expect((await listDayTypes()).map((t) => t.name)).toEqual(['Finals']);
  });

  it('seeds nothing for a non-admin', async () => {
    await openScope(`test-${Math.random().toString(36).slice(2)}`);
    await ensureDayTypeSeeds(false);
    expect(await db().dayTypes.count()).toBe(0);
  });

  it('uses the type list once saved and Normal until then', async () => {
    await saveListVersion('daily', sec('Normal list'), 'onward', at(-10));
    await addRange({ typeId: 'holiday', start: today, end: at(3) }, today);
    expect((await dailyVersionFor(today))!.sections[0]!.title).toBe('Normal list');
    await saveListVersion('daily:holiday', sec('Holiday list'), 'onward', today);
    expect((await dailyVersionFor(today))!.sections[0]!.title).toBe('Holiday list');
    expect((await dailyVersionFor(at(-1)))!.sections[0]!.title).toBe('Normal list');
    expect((await dailyVersionFor(at(4)))!.sections[0]!.title).toBe('Normal list');
  });
});
