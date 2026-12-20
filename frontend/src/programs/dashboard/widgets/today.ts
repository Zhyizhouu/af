import { entryEnd } from '../../../data/overlap';
import type { AgendaEntry } from '../../../data/agenda';
import { startOfJakartaDay } from './statMath';

interface Span {
  start: Date;
  end: Date;
  allDay: boolean;
}

export function freeMinutesUntil(entries: Span[], now: Date, until: Date): number {
  const from = now.getTime();
  const to = until.getTime();
  if (from >= to) return 0;
  const spans = entries
    .filter((entry) => !entry.allDay)
    .map((entry) => ({ start: Math.max(entry.start.getTime(), from), end: Math.min(entry.end.getTime(), to) }))
    .filter((span) => span.end > span.start)
    .sort((a, b) => a.start - b.start);
  let busy = 0;
  let cursor = from;
  for (const span of spans) {
    const begin = Math.max(span.start, cursor);
    if (span.end > begin) {
      busy += span.end - begin;
      cursor = span.end;
    }
  }
  return Math.max(0, Math.floor((to - from - busy) / 60_000));
}

export function todaySheet(entries: readonly AgendaEntry[], now: Date) {
  const start = startOfJakartaDay(now);
  const until = start + 21 * 3_600_000;
  const today = entries
    .filter((entry) => entry.start.getTime() < start + 86_400_000 && entryEnd(entry) > start)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const nextIndex = today.findIndex((entry) => !entry.allDay && entry.start > now);
  const free = freeMinutesUntil(
    entries
      .filter((entry) => entryEnd(entry) > now.getTime() && entry.start.getTime() < until)
      .map((entry) => ({ start: entry.start, end: new Date(entryEnd(entry)), allDay: entry.allDay })),
    now,
    new Date(until),
  );
  return { start, until, today, nextIndex, free };
}
