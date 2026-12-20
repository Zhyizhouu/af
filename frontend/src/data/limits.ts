import type { ListSection } from './db';

export const LIMITS = {
  label: 200,
  title: 200,
  note: 4000,
  answer: 4000,
  sections: 30,
  items: 60,
  notes: 20,
  prompts: 20,
  ticks: 2000,
} as const;

export const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export const isDayKey = (v: unknown): v is string => typeof v === 'string' && DAY_KEY.test(v);

export const clampSections = (sections: ListSection[]): ListSection[] =>
  sections.slice(0, LIMITS.sections).map((s) => ({
    ...s,
    title: s.title.trim().slice(0, LIMITS.title),
    items: s.items.slice(0, LIMITS.items).map((item) => ({ ...item, label: item.label.trim().slice(0, LIMITS.label) })),
    notes: s.notes.slice(0, LIMITS.notes).map((n) => n.trim().slice(0, LIMITS.note)),
  }));
