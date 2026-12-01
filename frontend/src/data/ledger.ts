import { jakartaDayKey } from '../programs/habits/time';
import type { AgendaEntry } from './agenda';
import { NOMINAL_MS } from './overlap';

export type WorkKind = 'proctor' | 'ta';

export interface LedgerRate {
  amount: number;
  per: 'session' | 'hour';
}

export interface LedgerSettings {
  proctorMinutes: number;
  currency: string;
  rates: { proctor: LedgerRate | null; ta: LedgerRate | null };
}

export const defaultLedgerSettings: Readonly<{
  proctorMinutes: number;
  currency: string;
  rates: Readonly<LedgerSettings['rates']>;
}> = {
  proctorMinutes: 120,
  currency: 'IDR',
  rates: { proctor: null, ta: null },
};

export const PROCTOR_MINUTES_MIN = 15;
export const PROCTOR_MINUTES_MAX = 480;

export function isCurrencyCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z]{3}$/.test(value);
}

const MINUTE_MS = 60 * 1000;
const workKinds: readonly WorkKind[] = ['proctor', 'ta'];

export function workKindOf(entry: AgendaEntry): WorkKind | null {
  if (entry.allDay) return null;
  if (entry.kind === 'session') return 'proctor';
  if (entry.kind !== 'event') return null;
  if (entry.title.trim().toLowerCase().startsWith('teaching:')) return 'ta';
  return entry.category.toLowerCase() === 'work' ? 'ta' : null;
}

export function entrySpan(
  entry: AgendaEntry,
  settings: LedgerSettings,
): { start: Date; end: Date; minutes: number } {
  const start = entry.start;
  let end: Date;
  if (entry.kind === 'session') end = new Date(start.getTime() + settings.proctorMinutes * MINUTE_MS);
  else if (entry.end.getTime() > start.getTime()) end = entry.end;
  else end = new Date(start.getTime() + NOMINAL_MS);
  return { start, end, minutes: Math.round((end.getTime() - start.getTime()) / MINUTE_MS) };
}

export interface WorkSession {
  id: string;
  kind: WorkKind;
  title: string;
  start: Date;
  end: Date;
  minutes: number;
  logged: boolean;
}

export function monthKeyOf(instant: Date): string {
  return jakartaDayKey(instant).slice(0, 7);
}

export function workSessionsForMonth(
  agenda: readonly AgendaEntry[],
  monthKey: string,
  now: Date,
  settings: LedgerSettings,
): WorkSession[] {
  const sessions: WorkSession[] = [];
  for (const entry of agenda) {
    const kind = workKindOf(entry);
    if (!kind || monthKeyOf(entry.start) !== monthKey) continue;
    const { end, minutes } = entrySpan(entry, settings);
    sessions.push({
      id: entry.id,
      kind,
      title: entry.title,
      start: entry.start,
      end,
      minutes,
      logged: end.getTime() <= now.getTime(),
    });
  }
  return sessions.sort((a, b) => a.start.getTime() - b.start.getTime());
}

export interface LedgerTotals {
  loggedMinutes: Record<WorkKind, number>;
  pendingMinutes: Record<WorkKind, number>;
  loggedSessions: Record<WorkKind, number>;
  pendingSessions: Record<WorkKind, number>;
  pay: { amount: number; currency: string; missingRates: WorkKind[] } | null;
}

export function ledgerTotals(sessions: readonly WorkSession[], settings: LedgerSettings): LedgerTotals {
  const zero = (): Record<WorkKind, number> => ({ proctor: 0, ta: 0 });
  const totals: LedgerTotals = {
    loggedMinutes: zero(),
    pendingMinutes: zero(),
    loggedSessions: zero(),
    pendingSessions: zero(),
    pay: null,
  };
  for (const session of sessions) {
    if (session.logged) {
      totals.loggedMinutes[session.kind] += session.minutes;
      totals.loggedSessions[session.kind] += 1;
    } else {
      totals.pendingMinutes[session.kind] += session.minutes;
      totals.pendingSessions[session.kind] += 1;
    }
  }

  let amount = 0;
  let rated = false;
  const missingRates: WorkKind[] = [];
  for (const kind of workKinds) {
    if (totals.loggedSessions[kind] === 0) continue;
    const rate = settings.rates[kind];
    if (!rate) {
      missingRates.push(kind);
      continue;
    }
    rated = true;
    amount += rate.per === 'session' ? rate.amount * totals.loggedSessions[kind] : (rate.amount * totals.loggedMinutes[kind]) / 60;
  }
  if (rated) totals.pay = { amount, currency: settings.currency, missingRates };
  return totals;
}

export interface DayPlan {
  plannedMinutes: number;
  signedMinutes: number;
}

export function planForDay(
  agenda: readonly AgendaEntry[],
  todos: readonly { day: string; time?: string | null; checked: boolean; deleted: boolean }[],
  dayKey: string,
  now: Date,
  settings: LedgerSettings,
): DayPlan {
  const todoMinutes = NOMINAL_MS / MINUTE_MS;
  let plannedMinutes = 0;
  let signedMinutes = 0;
  for (const entry of agenda) {
    if (entry.allDay || jakartaDayKey(entry.start) !== dayKey) continue;
    const { end, minutes } = entrySpan(entry, settings);
    plannedMinutes += minutes;
    if (end.getTime() <= now.getTime()) signedMinutes += minutes;
  }
  for (const todo of todos) {
    if (todo.deleted || todo.day !== dayKey || !todo.time) continue;
    plannedMinutes += todoMinutes;
    if (todo.checked) signedMinutes += todoMinutes;
  }
  return { plannedMinutes, signedMinutes };
}

const readRate = (value: unknown): LedgerRate | null => {
  if (!value || typeof value !== 'object') return null;
  const { amount, per } = value as { amount?: unknown; per?: unknown };
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return null;
  if (per !== 'session' && per !== 'hour') return null;
  return { amount, per };
};

export function readLedgerSettings(value: unknown): LedgerSettings {
  const data = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const rates = data.rates && typeof data.rates === 'object' ? (data.rates as Record<string, unknown>) : {};
  const minutes = data.proctorMinutes;
  return {
    proctorMinutes:
      typeof minutes === 'number' && Number.isInteger(minutes) && minutes >= PROCTOR_MINUTES_MIN && minutes <= PROCTOR_MINUTES_MAX
        ? minutes
        : defaultLedgerSettings.proctorMinutes,
    currency:
      isCurrencyCode(data.currency)
        ? data.currency
        : defaultLedgerSettings.currency,
    rates: { proctor: readRate(rates.proctor), ta: readRate(rates.ta) },
  };
}
