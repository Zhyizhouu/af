import { describe, expect, it } from 'vitest';
import { builtInCategories, suggestCategory, type EventCategory } from './categories';

const past = (title: string, category: string, day = 1) => ({
  title,
  category,
  start: new Date(2026, 0, day),
});
const suggest = (
  title: string,
  history: ReturnType<typeof past>[] = [],
  categories: readonly EventCategory[] = builtInCategories,
) => suggestCategory(title, history, categories);

const custom: EventCategory = { slug: 'c1', label: 'Band Practice', toneIndex: 1, builtIn: false };

describe('suggestCategory', () => {
  it('takes the latest event with the same title', () => {
    expect(suggest('Gym!', [past('gym', 'self', 3), past('GYM', 'social', 9), past('gym', 'study', 1)])).toBe('social');
  });

  it('ignores history filed under other', () => {
    expect(suggest('Gym', [past('Gym', 'other', 9)])).toBe('health');
  });

  it('gives work for teaching titles', () => {
    expect(suggest('  Teaching: Algorithms')).toBe('work');
  });

  it('gives null when unsure and never work from keywords', () => {
    expect(suggest('Meeting with my boss')).toBeNull();
    expect(suggest('Work on slides')).toBeNull();
    expect(suggest('Update resume')).toBeNull();
    expect(suggest('  ', [past('', 'self')])).toBeNull();
  });

  it('matches a custom label as whole words', () => {
    const categories = [...builtInCategories, custom];
    expect(suggest('Weekly band-practice', [], categories)).toBe('c1');
  });

  it('learns a word from at least 3 items at 80%', () => {
    const boss = (category: string) => past('Sync boss', category);
    expect(suggest('boss call', [boss('study'), boss('study')])).toBeNull();
    expect(suggest('boss call', [boss('study'), boss('study'), boss('study')])).toBe('study');
    expect(suggest('boss call', [boss('study'), boss('study'), boss('self')])).toBeNull();
    expect(
      suggest('boss call', [boss('study'), boss('study'), boss('study'), boss('study'), boss('self')]),
    ).toBe('study');
  });

  it('never learns work from words, only from the same title', () => {
    const taught = [1, 2, 3].map(() => past('Teaching: Data Structures', 'work'));
    expect(suggest('Study data structures', taught)).toBe('study');
    expect(suggest('Data structures', taught)).toBeNull();
    expect(suggest('Teaching data structures', taught)).toBe('work');
  });

  it('matches keywords, breaking ties by order', () => {
    expect(suggest('Gym with friends')).toBe('health');
    expect(suggest('Belajar kalkulus')).toBe('study');
  });

  it('never returns a deleted category', () => {
    const history = [past('Jam', 'c1'), past('Jam', 'c1'), past('Jam', 'c1')];
    expect(suggest('Jam', history)).toBeNull();
    expect(suggest('Band Practice', history)).toBe('study');
  });
});
