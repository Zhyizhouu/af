import type { AgendaEntry } from '../../../data/agenda';
import { clock, dayStamp } from '../../../data/format';

export interface NextUp {
  current: AgendaEntry | null;
  next: AgendaEntry | null;
  then: AgendaEntry | null;
}

export interface Countdown {
  pre: string;
  num: string;
  post: string;
  lead: string;
}

export function pickNextUp(entries: AgendaEntry[], now: Date): NextUp {
  const t = now.getTime();
  const open = entries
    .filter((entry) => !entry.finished && !entry.allDay)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const current = open.find((entry) => entry.start.getTime() <= t && t < entry.end.getTime()) ?? null;
  const next = open.find((entry) => entry.start.getTime() > t) ?? null;
  const shown = current ?? next;
  const then = shown
    ? (open.find((entry) => entry !== shown && entry.start.getTime() > shown.start.getTime()) ?? null)
    : null;
  return { current, next, then };
}

export function countdown(entry: AgendaEntry, now: Date, live: boolean): Countdown {
  if (live) return { pre: '', num: 'Now', post: `until ${clock.format(entry.end)}`, lead: 'On now' };

  const ms = entry.start.getTime() - now.getTime();
  const minutes = Math.ceil(ms / 60000);
  const lead = minutes <= 5 ? 'Starting soon' : 'Next up';
  if (ms < 60000) return { pre: 'in', num: 'under a minute', post: '', lead };
  if (minutes < 60) return { pre: 'in', num: String(minutes), post: 'min', lead };

  if (entry.start.toDateString() === now.toDateString()) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return { pre: 'in', num: rest > 0 ? `${hours}h ${rest}` : `${hours}h`, post: rest > 0 ? 'min' : '', lead };
  }

  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const post = entry.start.toDateString() === tomorrow.toDateString() ? 'Tomorrow' : dayStamp.format(entry.start);
  return { pre: '', num: clock.format(entry.start), post, lead };
}

export function noteLine(entry: AgendaEntry): string {
  return (
    entry.subtitle
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  );
}
