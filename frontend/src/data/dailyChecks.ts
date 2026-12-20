import { db, type DailyCheckRow, type EvaluationRow, type ListVersionRow } from './db';
import { LIMITS } from './limits';
import { versionAt } from './lists';
import { addDaysToKey } from '../programs/habits/time';

export async function getDailyCheck(day: string): Promise<DailyCheckRow | undefined> {
  const row = await db().dailyChecks.get(day);
  return row && !row.deleted ? row : undefined;
}

function mutate(day: string, change: (row: DailyCheckRow) => void): Promise<DailyCheckRow> {
  return db().transaction('rw', db().dailyChecks, async () => {
    const row: DailyCheckRow = (await db().dailyChecks.get(day)) ?? {
      id: day,
      day,
      ticked: [],
      note: '',
      updatedAt: 0,
      deleted: false,
    };
    change(row);
    row.deleted = false;
    row.updatedAt = Date.now();
    await db().dailyChecks.put(row);
    return row;
  });
}

export const toggleDailyItem = (day: string, itemId: string): Promise<DailyCheckRow> =>
  mutate(day, (row) => {
    if (row.ticked.includes(itemId)) row.ticked = row.ticked.filter((id) => id !== itemId);
    else if (row.ticked.length < LIMITS.ticks) row.ticked = [...row.ticked, itemId];
  });

export const setDailyNote = (day: string, note: string): Promise<DailyCheckRow> =>
  mutate(day, (row) => {
    row.note = note.slice(0, LIMITS.note);
  });

/**
 * Only today and yesterday can be ticked, and never a day inside an evaluation
 * that was already saved, because saving fixes that period's graph.
 */
export function isDayEditable(day: string, today: string, saved: EvaluationRow[]): boolean {
  if (day !== today && day !== addDaysToKey(today, -1)) return false;
  return !saved.some((e) => !e.deleted && e.savedAt > 0 && e.start <= day && day <= e.end);
}

export interface DayScore {
  day: string;
  filled: boolean;
  ticked: number;
  total: number;
  sections: { id: string; title: string; ticked: number; total: number }[];
}

export function scoreOf(day: string, version: ListVersionRow | undefined, check: DailyCheckRow | undefined): DayScore {
  const ticked = new Set(check?.ticked ?? []);
  const sections = (version?.sections ?? []).map((s) => ({
    id: s.id,
    title: s.title,
    ticked: s.items.filter((item) => ticked.has(item.id)).length,
    total: s.items.length,
  }));
  return {
    day,
    filled: Boolean(check && check.ticked.length > 0),
    ticked: sections.reduce((n, s) => n + s.ticked, 0),
    total: sections.reduce((n, s) => n + s.total, 0),
    sections,
  };
}

export interface DailyRangeEntry {
  day: string;
  version: ListVersionRow | undefined;
  check: DailyCheckRow | undefined;
}

export async function loadDailyRange(start: string, end: string): Promise<DailyRangeEntry[]> {
  const [versions, checks] = await Promise.all([
    db().listVersions.where('list').equals('daily').filter((row) => !row.deleted).toArray(),
    db().dailyChecks.where('day').between(start, end, true, true).filter((row) => !row.deleted).toArray(),
  ]);
  const byDay = new Map(checks.map((row) => [row.day, row]));
  const out: DailyRangeEntry[] = [];
  for (let day = start; day <= end; day = addDaysToKey(day, 1)) {
    out.push({ day, version: versionAt(versions, day), check: byDay.get(day) });
  }
  return out;
}

/** Ticks against the list version that applied that day; stale ids from edited lists are ignored. */
export async function dayScore(day: string): Promise<DayScore> {
  const [entry] = await loadDailyRange(day, day);
  return scoreOf(day, entry?.version, entry?.check);
}
