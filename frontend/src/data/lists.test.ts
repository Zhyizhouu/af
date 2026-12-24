import { beforeEach, describe, expect, it } from 'vitest';
import { db, openScope, type ListSection } from './db';
import { ensureSeeds, proctorItemsFor, saveListVersion, versionAt, versionFor } from './lists';

const sec = (title: string): ListSection[] => [{ id: title, title, items: [{ id: `${title}-1`, label: title }], notes: [] }];

describe('lists', () => {
  beforeEach(async () => {
    await openScope(`test-${Math.random().toString(36).slice(2)}`);
  });

  it('prefers a day version over onward, and onward by latest effectiveFrom', async () => {
    await saveListVersion('daily', sec('A'), 'onward', '2026-12-01');
    await saveListVersion('daily', sec('B'), 'day', '2026-12-10');
    expect((await versionFor('daily', '2026-12-10'))!.sections[0]!.title).toBe('B');
    expect((await versionFor('daily', '2026-12-11'))!.sections[0]!.title).toBe('A');
    expect(await versionFor('daily', '2026-11-30')).toBeUndefined();
  });

  it('keeps an earlier day on its older version after a later onward save', async () => {
    await saveListVersion('daily', sec('A'), 'onward', '2026-12-01');
    await saveListVersion('daily', sec('C'), 'onward', '2026-12-15');
    expect((await versionFor('daily', '2026-12-14'))!.sections[0]!.title).toBe('A');
    expect((await versionFor('daily', '2026-12-16'))!.sections[0]!.title).toBe('C');
  });

  it('retires the same-day day version on an onward save', async () => {
    await saveListVersion('daily', sec('B'), 'day', '2026-12-10');
    await saveListVersion('daily', sec('D'), 'onward', '2026-12-10');
    expect((await db().listVersions.get('daily@2026-12-10:day'))!.deleted).toBe(true);
    expect((await versionFor('daily', '2026-12-10'))!.sections[0]!.title).toBe('D');
  });

  it('seeds only for admins and only once', async () => {
    await ensureSeeds(false);
    expect(await db().listVersions.count()).toBe(0);
    await ensureSeeds(true);
    await ensureSeeds(true);
    expect(await db().listVersions.count()).toBe(4);
    const daily = await versionFor('daily', '2026-12-20');
    expect(daily!.sections.map((s) => s.title)).toEqual(['Work', 'Personal Life', 'After Home Routine']);
    expect(daily!.sections[1]!.notes).toEqual(["Don't forget family time"]);
    expect((await proctorItemsFor('uap', '2026-12-20')).length).toBeGreaterThan(0);
    expect(await proctorItemsFor('zzz', '2026-12-20')).toEqual([]);
  });

  it('versionAt applies the same rule as versionFor', async () => {
    await saveListVersion('daily', sec('A'), 'onward', '2026-12-01');
    await saveListVersion('daily', sec('B'), 'day', '2026-12-10');
    await saveListVersion('daily', sec('C'), 'onward', '2026-12-15');
    const rows = await db().listVersions.where('list').equals('daily').toArray();
    for (const day of ['2026-11-30', '2026-12-01', '2026-12-10', '2026-12-11', '2026-12-15', '2026-12-20']) {
      expect(versionAt(rows, day)?.id).toBe((await versionFor('daily', day))?.id);
    }
  });

  it('keeps the list of a day type apart from Normal', async () => {
    await saveListVersion('daily', sec('A'), 'onward', '2026-12-01');
    await saveListVersion('daily:holiday', sec('H'), 'onward', '2026-12-01');
    expect((await versionFor('daily', '2026-12-10'))!.sections[0]!.title).toBe('A');
    expect((await versionFor('daily:holiday', '2026-12-10'))!.sections[0]!.title).toBe('H');
  });
});
