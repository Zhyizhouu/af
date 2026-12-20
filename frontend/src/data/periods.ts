import { addDaysToKey, dayFromKey, keyFromDay } from '../programs/habits/time';

export type EvaluationKind = 'week' | 'month' | 'year';

/** Jakarta day keys are plain calendar dates, so UTC arithmetic on them is exact. */
const isSunday = (day: string) => dayFromKey(day).getUTCDay() === 0;

/** The last Sunday of a month (month is 1-12). Months end on it, not on the 28th to 31st. */
export function lastSundayOf(year: number, month: number): string {
  const last = new Date(Date.UTC(year, month, 0));
  last.setUTCDate(last.getUTCDate() - last.getUTCDay());
  return keyFromDay(last);
}

const prevMonth = (year: number, month: number): [number, number] =>
  month === 1 ? [year - 1, 12] : [year, month - 1];

/** Monday to Sunday of the week holding a day. */
export function weekRange(day: string): { start: string; end: string } {
  const start = addDaysToKey(day, -((dayFromKey(day).getUTCDay() + 6) % 7));
  return { start, end: addDaysToKey(start, 6) };
}

/**
 * A month period ends on its month's last Sunday and starts the day after the
 * previous month's. Days past the last Sunday belong to the next month.
 */
export function monthRange(day: string): { start: string; end: string; year: number; month: number } {
  const d = dayFromKey(day);
  let year = d.getUTCFullYear();
  let month = d.getUTCMonth() + 1;
  if (day > lastSundayOf(year, month)) [year, month] = month === 12 ? [year + 1, 1] : [year, month + 1];
  const [py, pm] = prevMonth(year, month);
  return { start: addDaysToKey(lastSundayOf(py, pm), 1), end: lastSundayOf(year, month), year, month };
}

/** A year period ends on the last Sunday of December. */
export function yearRange(day: string): { start: string; end: string; year: number } {
  let year = dayFromKey(day).getUTCFullYear();
  if (day > lastSundayOf(year, 12)) year += 1;
  return { start: addDaysToKey(lastSundayOf(year - 1, 12), 1), end: lastSundayOf(year, 12), year };
}

/** Evaluations that open on a day: only Sundays, widening on a month's last Sunday and on December's. */
export function dueKinds(day: string): EvaluationKind[] {
  if (!isSunday(day)) return [];
  const d = dayFromKey(day);
  const month = d.getUTCMonth() + 1;
  const kinds: EvaluationKind[] = ['week'];
  if (lastSundayOf(d.getUTCFullYear(), month) === day) {
    kinds.push('month');
    if (month === 12) kinds.push('year');
  }
  return kinds;
}

export function rangeFor(kind: EvaluationKind, day: string): { start: string; end: string } {
  if (kind === 'week') return weekRange(day);
  if (kind === 'month') {
    const { start, end } = monthRange(day);
    return { start, end };
  }
  const { start, end } = yearRange(day);
  return { start, end };
}

export const evaluationId = (kind: EvaluationKind, end: string): string => `${kind}:${end}`;

const monthNames = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** Human label for a period, named after the month and year it ends in. */
export function periodLabel(kind: EvaluationKind, start: string, end: string): string {
  const e = dayFromKey(end);
  if (kind === 'year') return String(e.getUTCFullYear());
  if (kind === 'month') return `${monthNames[e.getUTCMonth()]} ${e.getUTCFullYear()}`;
  const s = dayFromKey(start);
  const short = (m: number) => (monthNames[m] ?? '').slice(0, 3);
  const from = s.getUTCMonth() === e.getUTCMonth() ? '' : ` ${short(s.getUTCMonth())}`;
  const fromYear = s.getUTCFullYear() === e.getUTCFullYear() ? '' : ` ${s.getUTCFullYear()}`;
  return `${s.getUTCDate()}${from}${fromYear} to ${e.getUTCDate()} ${short(e.getUTCMonth())} ${e.getUTCFullYear()}`;
}
