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
