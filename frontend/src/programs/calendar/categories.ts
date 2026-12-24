import type { AgendaEntry } from '../../data/agenda';
import { db } from '../../data/db';
import { toneColor } from '../../data/tones';

/**
 * What an event *is*. Colour follows from the classification rather than being
 * chosen per event, so two "Work" events can never disagree.
 */

export interface EventCategory {
  /** Stored on the event and synced. The identity — never a position. */
  slug: string;
  label: string;
  toneIndex: number;
  builtIn: boolean;
}

export const builtInCategories: readonly EventCategory[] = [
  { slug: 'study', label: 'Study', toneIndex: 1, builtIn: true },
  { slug: 'work', label: 'Work', toneIndex: 2, builtIn: true },
  { slug: 'university', label: 'University', toneIndex: 3, builtIn: true },
  { slug: 'self', label: 'Self', toneIndex: 4, builtIn: true },
  { slug: 'health', label: 'Health', toneIndex: 5, builtIn: true },
  { slug: 'social', label: 'Social', toneIndex: 6, builtIn: true },
  { slug: 'other', label: 'Other', toneIndex: 0, builtIn: true },
];

/** For events whose category was deleted or never set. */
export const fallbackCategory: EventCategory = {
  slug: 'other',
  label: 'Other',
  toneIndex: 0,
  builtIn: true,
};

export async function listCategories(): Promise<EventCategory[]> {
  const custom = await db().categories.filter((row) => !row.deleted).toArray();
  return [
    ...builtInCategories,
    ...custom.map((row) => ({
      slug: row.id,
      label: row.label,
      toneIndex: row.toneIndex,
      builtIn: false,
    })),
  ];
}

export const categoryBySlug = (
  categories: EventCategory[],
  slug: string,
): EventCategory => categories.find((c) => c.slug === slug) ?? fallbackCategory;

/** The colour an agenda entry is drawn in, everywhere it appears. An event
 *  takes its category's tone; a proctor session or a Task Tracker due date
 *  has no category of its own and reads as one fixed orange. */
export const entryColour = (entry: AgendaEntry, categories: EventCategory[]): string =>
  entry.kind === 'event' ? toneColor(categoryBySlug(categories, entry.category).toneIndex) : '#fb923c';

const normalize = (text: string): string =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const hasPhrase = (text: string, phrase: string): boolean => ` ${text} `.includes(` ${phrase} `);

// Neither keywords nor learned words give 'work', only a repeated title or "Teaching:": an event in Work
// counts as paid hours in data/ledger.ts (workKindOf).
const keywords: readonly (readonly [string, readonly string[]])[] = [
  ['university', ['class', 'lecture', 'lec', 'lab', 'exam', 'midterm', 'final exam', 'quiz', 'assignment', 'thesis', 'seminar', 'campus', 'uts', 'uas', 'kuliah', 'kelas', 'ujian', 'tugas', 'skripsi', 'kampus']],
  ['study', ['study', 'revision', 'revise', 'learn', 'learning', 'reading', 'practice', 'flashcards', 'tutorial', 'belajar', 'latihan']],
  ['health', ['gym', 'workout', 'run', 'running', 'jog', 'jogging', 'swim', 'swimming', 'yoga', 'futsal', 'badminton', 'basketball', 'doctor', 'dentist', 'checkup', 'therapy', 'hospital', 'medicine', 'olahraga', 'lari', 'renang', 'dokter', 'gigi', 'obat']],
  ['social', ['lunch', 'dinner', 'breakfast', 'brunch', 'party', 'birthday', 'wedding', 'hangout', 'date', 'movie', 'concert', 'friends', 'family', 'reunion', 'nongkrong', 'ulang tahun', 'nikahan', 'teman', 'keluarga', 'bukber']],
  ['self', ['laundry', 'groceries', 'grocery', 'shopping', 'haircut', 'clean', 'cleaning', 'errands', 'sleep', 'nap', 'rest', 'journal', 'journaling', 'meditate', 'meditation', 'belanja', 'cuci', 'bersih', 'tidur', 'istirahat', 'potong rambut']],
];

export function suggestCategory(
  title: string,
  history: readonly { title: string; category: string; start: Date }[],
  categories: readonly EventCategory[],
): string | null {
  const text = normalize(title);
  if (!text) return null;
  const known = new Set(categories.map((category) => category.slug));
  const past = history
    .filter((item) => item.category !== 'other' && known.has(item.category))
    .map((item) => ({ ...item, title: normalize(item.title) }));

  const same = past
    .filter((item) => item.title === text)
    .sort((a, b) => b.start.getTime() - a.start.getTime())[0];
  if (same) return same.category;

  if (known.has('work') && title.trim().toLowerCase().startsWith('teaching:')) return 'work';

  const custom = categories.find((category) => {
    const label = normalize(category.label);
    return !category.builtIn && label !== '' && hasPhrase(text, label);
  });
  if (custom) return custom.slug;

  const votes = new Set<string>();
  for (const word of text.split(' ')) {
    if (word.length < 4 || /^\p{N}+$/u.test(word)) continue;
    const seen = past.filter((item) => hasPhrase(item.title, word));
    if (seen.length < 3) continue;
    const counts = new Map<string, number>();
    for (const item of seen) counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    for (const [slug, count] of counts) if (slug !== 'work' && count >= seen.length * 0.8) votes.add(slug);
  }
  if (votes.size === 1) return [...votes][0]!;

  let best: string | null = null;
  let bestCount = 0;
  for (const [slug, words] of keywords) {
    if (!known.has(slug)) continue;
    const count = words.filter((word) => hasPhrase(text, word)).length;
    if (count > bestCount) {
      best = slug;
      bestCount = count;
    }
  }
  return best;
}
