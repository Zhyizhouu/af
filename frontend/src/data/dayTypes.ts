import { db, type DayRangeRow, type DayTypeRow, type ListVersionRow } from './db';
import { isDayKey, LIMITS } from './limits';
import { versionAt } from './lists';
import { categoryTones } from './tones';
import { addDaysToKey } from '../programs/habits/time';

export const NORMAL = 'normal';

export interface RangeInput {
  typeId: string;
  start: string;
  end: string;
}

export const listForType = (typeId: string): string => (typeId === NORMAL ? 'daily' : `daily:${typeId}`);

export function typeIdAt(ranges: DayRangeRow[], day: string): string {
  let best: DayRangeRow | undefined;
  for (const r of ranges) {
    if (r.deleted || r.start > day || r.end < day) continue;
    if (!best || r.createdAt > best.createdAt || (r.createdAt === best.createdAt && r.id > best.id)) best = r;
  }
  return best?.typeId ?? NORMAL;
}

export function dailyVersionAt(versions: ListVersionRow[], ranges: DayRangeRow[], day: string): ListVersionRow | undefined {
  const list = listForType(typeIdAt(ranges, day));
  return (
    versionAt(versions.filter((v) => v.list === list), day) ??
    versionAt(versions.filter((v) => v.list === 'daily'), day)
  );
}

export function runEnd(ranges: DayRangeRow[], day: string): string {
  const typeId = typeIdAt(ranges, day);
  let end = day;
  for (let i = 0; i < LIMITS.rangeDays; i += 1) {
    const next = addDaysToKey(end, 1);
    if (typeIdAt(ranges, next) !== typeId) break;
    end = next;
  }
  return end;
}

/** "Holiday, until 3 Jan" for a marked day, null for a Normal one. `types` includes deleted ones, so past days keep their name. */
export function markOn(ranges: DayRangeRow[], types: DayTypeRow[], day: string): string | null {
  const typeId = typeIdAt(ranges, day);
  const type = types.find((t) => t.id === typeId);
  if (!type) return null;
  const until = new Date(`${runEnd(ranges, day)}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  return `${type.name}, until ${until}`;
}

const liveRanges = () => db().dayRanges.filter((r) => !r.deleted).toArray();

export async function loadDayData(): Promise<{ types: DayTypeRow[]; ranges: DayRangeRow[] }> {
  const [types, ranges] = await Promise.all([db().dayTypes.toArray(), liveRanges()]);
  return { types, ranges };
}

export async function listDayTypes(): Promise<DayTypeRow[]> {
  const rows = await db().dayTypes.filter((t) => !t.deleted).toArray();
  return rows.sort((a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

export async function loadDailyData(): Promise<{ versions: ListVersionRow[]; ranges: DayRangeRow[] }> {
  const [versions, ranges] = await Promise.all([
    db().listVersions.where('list').startsWith('daily').filter((v) => !v.deleted).toArray(),
    liveRanges(),
  ]);
  return { versions, ranges };
}

export async function dailyVersionFor(day: string): Promise<ListVersionRow | undefined> {
  const { versions, ranges } = await loadDailyData();
  return dailyVersionAt(versions, ranges, day);
}

const write = <T>(run: () => Promise<T>): Promise<T> => db().transaction('rw', db().dayTypes, db().dayRanges, run);

export function saveDayType(input: { id?: string; name: string }): Promise<DayTypeRow> {
  return write(async () => {
    const name = input.name.trim().slice(0, LIMITS.typeName);
    if (!name) throw new Error('Give it a name.');
    const all = await db().dayTypes.toArray();
    const lower = name.toLowerCase();
    if (lower === NORMAL || all.some((t) => !t.deleted && t.id !== input.id && t.name.toLowerCase() === lower)) {
      throw new Error('That name is already used.');
    }
    const now = Date.now();
    const existing = all.find((t) => t.id === input.id && !t.deleted);
    if (input.id && !existing) throw new Error('That day type no longer exists.');
    const row: DayTypeRow = existing
      ? { ...existing, name, updatedAt: now }
      : {
          id: crypto.randomUUID(),
          name,
          toneIndex: (all.length + 1) % categoryTones.length,
          sortOrder: all.reduce((m, t) => Math.max(m, t.sortOrder), 0) + 1,
          createdAt: now,
          updatedAt: now,
          deleted: false,
        };
    await db().dayTypes.put(row);
    return row;
  });
}

/** Takes a range out of today and every later day. What it already covered stays. */
async function close(range: DayRangeRow, today: string): Promise<void> {
  if (range.deleted || range.end < today) return;
  const change = range.start < today ? { end: addDaysToKey(today, -1) } : { deleted: true };
  await db().dayRanges.put({ ...range, ...change, updatedAt: Date.now() });
}

export function deleteDayType(id: string, today: string): Promise<void> {
  return write(async () => {
    const type = await db().dayTypes.get(id);
    if (!type || type.deleted) return;
    for (const range of await db().dayRanges.where('typeId').equals(id).toArray()) await close(range, today);
    await db().dayTypes.put({ ...type, deleted: true, updatedAt: Date.now() });
  });
}

export function addRange(input: RangeInput, today: string): Promise<DayRangeRow> {
  return write(async () => {
    const valid = (k: string) => isDayKey(k) && addDaysToKey(k, 0) === k;
    if (!valid(input.start) || !valid(input.end)) throw new Error('Pick both days.');
    if (input.start > input.end) throw new Error('The last day is before the first day.');
    if (input.end < today) throw new Error('Past days cannot be changed.');
    const start = input.start < today ? today : input.start;
    if (input.end > addDaysToKey(start, LIMITS.rangeDays - 1)) throw new Error('A range can be 366 days at most.');
    if (input.typeId !== NORMAL) {
      const type = await db().dayTypes.get(input.typeId);
      if (!type || type.deleted) throw new Error('That day type no longer exists.');
    }
    const now = Date.now();
    // Strictly after every stored range, so the latest choice wins even within one millisecond or across skewed clocks.
    const createdAt = (await db().dayRanges.toArray()).reduce((m, r) => Math.max(m, r.createdAt + 1), now);
    const row: DayRangeRow = {
      id: crypto.randomUUID(),
      typeId: input.typeId,
      start,
      end: input.end,
      createdAt,
      updatedAt: now,
      deleted: false,
    };
    await db().dayRanges.put(row);
    return row;
  });
}

export function endRange(id: string, today: string): Promise<void> {
  return write(async () => {
    const range = await db().dayRanges.get(id);
    if (range) await close(range, today);
  });
}

export function editRange(id: string, input: RangeInput, today: string): Promise<DayRangeRow> {
  return write(async () => {
    await endRange(id, today);
    return addRange(input, today);
  });
}

const seeds = [
  { id: 'holiday', name: 'Holiday', toneIndex: 1, sortOrder: 1 },
  { id: 'exam', name: 'Exam week', toneIndex: 2, sortOrder: 2 },
];

/** Stamped in the past so any rename or delete from another device beats a fresh seed. Tombstones count as existing. */
export async function ensureDayTypeSeeds(admin: boolean): Promise<void> {
  if (!admin) return;
  const at = Date.UTC(2026, 0, 1);
  await write(async () => {
    for (const seed of seeds) {
      if (await db().dayTypes.get(seed.id)) continue;
      await db().dayTypes.put({ ...seed, createdAt: at, updatedAt: at, deleted: false });
    }
  });
}
