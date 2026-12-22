import { beforeEach, describe, expect, it } from 'vitest';
import { db, openScope } from '../../data/db';
import { archiveDueTasks, listArchivedPages, restoreTask } from './archive';
import { createPage, listPages, listProperties, savePageValue, seedDefaultProperties } from './store';
import { statusPropertyOf } from './roles';

beforeEach(async () => {
  await openScope(`test-${Math.random().toString(36).slice(2)}`);
  await seedDefaultProperties();
});

const jakarta = (day: string, time = '12:00:00') => new Date(`${day}T${time}+07:00`);

async function donePage(title: string, doneDay: string | null) {
  const status = statusPropertyOf(await listProperties())!;
  const done = status.options.find((o) => o.label === 'Done')!;
  const page = await createPage(title);
  await savePageValue(page.id, status.id, done.id);
  if (doneDay) await db().taskPages.update(page.id, { doneAt: jakarta(doneDay).getTime() });
  return page;
}

describe('archiveDueTasks', () => {
  it('archives on Monday 2026-12-28 what was done by Sunday 2026-12-27 and keeps newer ones', async () => {
    const old = await donePage('old', '2026-12-20');
    const fresh = await donePage('fresh', '2026-12-28');
    const open = await createPage('open');

    expect(await archiveDueTasks(jakarta('2026-12-28'))).toBe(1);
    expect(await archiveDueTasks(jakarta('2026-12-28'))).toBe(0);

    expect((await db().taskPages.get(old.id))!.archivedAt).toBe(jakarta('2026-12-28').getTime());
    expect((await db().taskPages.get(fresh.id))!.archivedAt).toBeFalsy();
    expect((await listPages()).map((p) => p.id).sort()).toEqual([fresh.id, open.id].sort());
    expect((await listArchivedPages()).map((p) => p.id)).toEqual([old.id]);
  });

  it('archives nothing from the closing month on Sunday 2026-12-27 itself', async () => {
    await donePage('dec', '2026-12-20');
    expect(await archiveDueTasks(jakarta('2026-12-27'))).toBe(0);
  });

  it('falls back to updatedAt when doneAt is missing', async () => {
    const page = await donePage('legacy', null);
    await db().taskPages.update(page.id, { doneAt: undefined, updatedAt: jakarta('2026-12-20').getTime() });
    expect(await archiveDueTasks(jakarta('2026-12-28'))).toBe(1);
  });

  it('restoreTask brings a task back as Done', async () => {
    const page = await donePage('old', '2026-12-20');
    await archiveDueTasks(jakarta('2026-12-28'));
    await restoreTask(page.id);
    const back = (await listPages()).find((p) => p.id === page.id)!;
    expect(back.archivedAt).toBeNull();
    expect(await listArchivedPages()).toHaveLength(0);
  });
});
