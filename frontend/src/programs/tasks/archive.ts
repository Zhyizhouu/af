import { db, type TaskPageRow } from '../../data/db';
import { addDaysToKey, jakartaDayKey } from '../habits/time';
import { monthRange } from '../../data/periods';
import { statusPropertyOf, statusRole } from './roles';

const endOfJakartaDay = (key: string): number => Date.parse(`${key}T23:59:59.999+07:00`);

export async function archiveDueTasks(now: Date = new Date()): Promise<number> {
  const today = jakartaDayKey(now);
  const cutoff = endOfJakartaDay(monthRange(addDaysToKey(monthRange(today).start, -1)).end);
  const { taskPages, taskProperties } = db();
  return db().transaction('rw', taskPages, taskProperties, async () => {
    const property = statusPropertyOf(await taskProperties.filter((row) => !row.deleted).toArray());
    if (!property) return 0;
    const due = await taskPages
      .filter((page) => {
        if (page.deleted || page.archivedAt) return false;
        const option = property.options.find((candidate) => candidate.id === page.values[property.id]);
        return statusRole(property, option) === 'done' && (page.doneAt ?? page.updatedAt) <= cutoff;
      })
      .toArray();
    if (due.length === 0) return 0;
    const stamp = now.getTime();
    await taskPages.bulkPut(due.map((page) => ({ ...page, archivedAt: stamp, updatedAt: stamp })));
    return due.length;
  });
}

export async function restoreTask(id: string): Promise<void> {
  const page = await db().taskPages.get(id);
  if (!page || page.deleted || !page.archivedAt) return;
  await db().taskPages.put({ ...page, archivedAt: null, updatedAt: Date.now() });
}

export async function listArchivedPages(): Promise<TaskPageRow[]> {
  const rows = await db().taskPages.filter((row) => !row.deleted && !!row.archivedAt).toArray();
  return rows
    .map((row) => ({ ...row, body: row.body ?? '' }))
    .sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0) || a.createdAt - b.createdAt);
}
