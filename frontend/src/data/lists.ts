import { db, type ListSection, type ListVersionRow } from './db';
import { seedFor, seededLists } from './listSeeds';
import { clampSections } from './limits';

const newest = (rows: ListVersionRow[]): ListVersionRow | undefined =>
  rows.reduce<ListVersionRow | undefined>((a, b) => (!a || b.updatedAt > a.updatedAt ? b : a), undefined);

/**
 * The version of a list that applies on a day: a 'day' version made for exactly
 * that day wins, otherwise the latest 'onward' version at or before it.
 */
export function versionAt(rows: ListVersionRow[], day: string): ListVersionRow | undefined {
  const dayOnly = newest(rows.filter((row) => row.scope === 'day' && row.effectiveFrom === day));
  if (dayOnly) return dayOnly;
  const onward = rows.filter((row) => row.scope === 'onward' && row.effectiveFrom <= day);
  const latest = onward.reduce((m, row) => (row.effectiveFrom > m ? row.effectiveFrom : m), '');
  return newest(onward.filter((row) => row.effectiveFrom === latest));
}

export async function versionFor(list: string, day: string): Promise<ListVersionRow | undefined> {
  const rows = await db().listVersions.where('list').equals(list).filter((row) => !row.deleted).toArray();
  return versionAt(rows, day);
}

/**
 * Saves an edit made from today's view. 'onward' also retires today's 'day'
 * version, since the edit supersedes it. Earlier versions are never touched,
 * so past days keep the list they were ticked against.
 */
export async function saveListVersion(
  list: string,
  sections: ListSection[],
  scope: 'onward' | 'day',
  today: string,
): Promise<ListVersionRow> {
  const now = Date.now();
  const id = `${list}@${today}:${scope}`;
  const existing = await db().listVersions.get(id);
  const row: ListVersionRow = {
    id,
    list,
    effectiveFrom: today,
    scope,
    sections: clampSections(sections),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    deleted: false,
  };
  await db().transaction('rw', db().listVersions, async () => {
    await db().listVersions.put(row);
    if (scope === 'onward') {
      const dayRow = await db().listVersions.get(`${list}@${today}:day`);
      if (dayRow && !dayRow.deleted) await db().listVersions.put({ ...dayRow, deleted: true, updatedAt: now });
    }
  });
  return row;
}

/**
 * Admin-only first-run seeding. Ids are stable so two devices that seed before
 * their first sync write the same record instead of two copies.
 */
export async function ensureSeeds(admin: boolean): Promise<void> {
  if (!admin) return;
  const now = Date.now();
  for (const list of seededLists) {
    const any = await db().listVersions.where('list').equals(list).count();
    if (any > 0) continue;
    await db().listVersions.put({
      id: `seed:${list}`,
      list,
      effectiveFrom: '2000-01-01',
      scope: 'onward',
      sections: seedFor(list),
      createdAt: now,
      updatedAt: now,
      deleted: false,
    });
  }
}

/** A proctor type's items for a day, flattened with their section title. */
export async function proctorItemsFor(type: string, day: string): Promise<{ section: string; label: string }[]> {
  const version = await versionFor(`proctor:${type.toUpperCase()}`, day);
  return (version?.sections ?? []).flatMap((s) => s.items.map((item) => ({ section: s.title, label: item.label })));
}

export const newSectionId = (): string => crypto.randomUUID();
export const newItemId = (): string => crypto.randomUUID();
