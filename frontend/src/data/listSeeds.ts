import type { ListSection } from './db';
import { uapTemplate, uasTemplate, type TemplateItem } from '../programs/checklists/template';

const section = (id: string, title: string, labels: string[], notes: string[] = []): ListSection => ({
  id,
  title,
  items: labels.map((label, i) => ({ id: `${id}-${i}`, label })),
  notes,
});

export const dailySeed = (): ListSection[] => [
  section('daily-work', 'Work', [
    'Arrive 30 minutes earlier - Time Management & Energy Management',
    'Things that has procedure, ensure there are checklists',
    'Prepare material 3 days ahead - Skimming, Find out, Create Material (VBL)',
    '7 hrs of sleep + 1 hour of sleep routine',
    'Weekly Evaluation',
    'Professionally mannered',
  ]),
  section(
    'daily-personal',
    'Personal Life',
    ['Hygiene - 2x bath a day', 'Learn new skills / deepened new skills'],
    ["Don't forget family time"],
  ),
  section('daily-after-home', 'After Home Routine', [
    'Bath',
    'Wash dishes (if exists)',
    'Our Daily Bread',
    'Study new skills (30 mins a day)',
    'Play / Self Evaluation',
    'Self Evaluation',
    'Bed Routine',
  ]),
];

export const promptsSeed = (): ListSection[] => [
  section('prompts-main', 'Prompts', ['What to keep', 'What to improve', 'What to let go']),
];

/** Consecutive template items sharing a section become one section, in order. */
const fromTemplate = (prefix: string, template: readonly TemplateItem[]): ListSection[] => {
  const sections: ListSection[] = [];
  let last: string | undefined;
  for (const item of template) {
    if (item.section !== last) {
      sections.push({ id: `${prefix}-${sections.length}`, title: item.section, items: [], notes: [] });
      last = item.section;
    }
    const current = sections[sections.length - 1]!;
    current.items.push({ id: `${current.id}-${current.items.length}`, label: item.label });
  }
  return sections;
};

export const seedFor = (list: string): ListSection[] => {
  if (list === 'daily') return dailySeed();
  if (list === 'prompts') return promptsSeed();
  if (list === 'proctor:UAP') return fromTemplate('uap', uapTemplate);
  if (list === 'proctor:UAS') return fromTemplate('uas', uasTemplate);
  return [];
};

export const seededLists = ['daily', 'prompts', 'proctor:UAP', 'proctor:UAS'] as const;
