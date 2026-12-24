import { db, type EvaluationRow } from './db';
import { loadDailyRange, scoreOf, type DailyRangeEntry, type DayScore } from './dailyChecks';
import { gymRecap } from './gymRecap';
import { LIMITS } from './limits';
import {
  dueKinds,
  evaluationId,
  monthRange,
  rangeFor,
  type EvaluationKind,
} from './periods';
import { addDaysToKey, dayFromKey, jakartaDayKey } from '../programs/habits/time';

export async function listEvaluations(): Promise<EvaluationRow[]> {
  const rows = await db().evaluations.filter((row) => !row.deleted).toArray();
  return rows.sort((a, b) => (a.end < b.end ? 1 : a.end > b.end ? -1 : 0));
}

export async function getEvaluation(id: string): Promise<EvaluationRow | undefined> {
  const row = await db().evaluations.get(id);
  return row && !row.deleted ? row : undefined;
}

/** Saves an evaluation once. A saved one is locked for good, so a second save throws. */
export async function saveEvaluation(input: {
  kind: EvaluationKind;
  start: string;
  end: string;
  prompts: string[];
  answers: string[];
}): Promise<EvaluationRow> {
  const id = evaluationId(input.kind, input.end);
  const prompts = input.prompts.slice(0, LIMITS.prompts).map((p) => p.slice(0, LIMITS.answer));
  const answers = input.answers.slice(0, LIMITS.prompts).map((a) => a.slice(0, LIMITS.answer));
  const gym = await gymRecap(input.start, input.end, jakartaDayKey());
  return db().transaction('rw', db().evaluations, async () => {
    const existing = await db().evaluations.get(id);
    if (existing && !existing.deleted && existing.savedAt > 0) throw new Error('That evaluation is already saved.');
    const now = Date.now();
    const row: EvaluationRow = { ...input, prompts, answers, gym, id, savedAt: now, updatedAt: now, deleted: false };
    await db().evaluations.put(row);
    return row;
  });
}

export async function firstTickedDay(): Promise<string | undefined> {
  const row = await db().dailyChecks.orderBy('day').filter((r) => !r.deleted && r.ticked.length > 0).first();
  return row?.day;
}

export interface PendingEvaluation {
  kind: EvaluationKind;
  start: string;
  end: string;
  id: string;
}

/**
 * Every unsaved evaluation from the Sundays between the first ticked day and
 * today, newest first. A missed one stays here until it is done late.
 */
export function pendingEvaluations(today: string, saved: EvaluationRow[], firstDay: string | undefined): PendingEvaluation[] {
  if (!firstDay) return [];
  const done = new Set(saved.filter((e) => !e.deleted && e.savedAt > 0).map((e) => e.id));
  let sunday = addDaysToKey(firstDay, (7 - dayFromKey(firstDay).getUTCDay()) % 7);
  const out: PendingEvaluation[] = [];
  for (; sunday <= today; sunday = addDaysToKey(sunday, 7)) {
    for (const kind of dueKinds(sunday)) {
      const { start, end } = rangeFor(kind, sunday);
      const id = evaluationId(kind, end);
      if (!done.has(id)) out.push({ kind, start, end, id });
    }
  }
  return out.reverse();
}

export interface PeriodBar {
  label: string;
  start: string;
  end: string;
  ticked: number;
  total: number;
  filled: boolean;
  sections: DayScore['sections'];
}

const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const monthShort = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function bucket(
  label: string,
  start: string,
  end: string,
  today: string,
  firstDay: string | undefined,
  entries: Map<string, DailyRangeEntry>,
): PeriodBar {
  const bar: PeriodBar = { label, start, end, ticked: 0, total: 0, filled: false, sections: [] };
  for (let day = start; day <= end && day <= today; day = addDaysToKey(day, 1)) {
    if (firstDay && day < firstDay) continue;
    const entry = entries.get(day);
    const score = scoreOf(day, entry?.version, entry?.check);
    bar.ticked += score.ticked;
    bar.total += score.total;
    bar.filled ||= score.filled;
    for (const s of score.sections) {
      const into = bar.sections.find((x) => x.id === s.id);
      if (into) {
        into.ticked += s.ticked;
        into.total += s.total;
      } else bar.sections.push({ ...s });
    }
  }
  return bar;
}

/** The first day whose type may still change: a saved evaluation covering today locks it through that period's end. */
export function firstOpenDay(today: string, saved: EvaluationRow[]): string {
  const locked = saved
    .filter((e) => !e.deleted && e.savedAt > 0 && e.start <= today && today <= e.end)
    .reduce((last, e) => (e.end > last ? e.end : last), '');
  return locked ? addDaysToKey(locked, 1) : today;
}

/**
 * Bars for a period's graph: days of a week, weeks of a month, months of a year.
 * Future days and days before firstDay count for nothing.
 */
export async function periodBars(
  kind: EvaluationKind,
  start: string,
  end: string,
  today: string,
  firstDay?: string,
): Promise<PeriodBar[]> {
  const last = kind === 'week' ? addDaysToKey(start, 6) : end;
  const entries = new Map((await loadDailyRange(start, last)).map((e) => [e.day, e]));
  const bars: PeriodBar[] = [];
  const add = (label: string, s: string, e: string) => bars.push(bucket(label, s, e, today, firstDay, entries));
  if (kind === 'week') {
    for (let i = 0; i < 7; i += 1) {
      const day = addDaysToKey(start, i);
      add(dayNames[i] ?? '', day, day);
    }
  } else if (kind === 'month') {
    for (let s = start, n = 1; s <= end; s = addDaysToKey(s, 7), n += 1) add(`W${n}`, s, addDaysToKey(s, 6));
  } else {
    for (let s = start; s <= end; ) {
      const m = monthRange(s);
      add(monthShort[m.month - 1] ?? '', m.start, m.end);
      s = addDaysToKey(m.end, 1);
    }
  }
  return bars;
}
