import './base.css';
import './sage.css';

export interface Concept {
  readonly id: string;
  readonly name: string;
  readonly scheme: 'light' | 'dark';
}

export const concepts: readonly Concept[] = [
  { id: 'sage', name: 'Sage', scheme: 'light' },
  { id: 'sage-dark', name: 'Sage (dark)', scheme: 'dark' },
];

export function setConcept(id: string | null) {
  if (typeof window === 'undefined') return;
  const root = document.documentElement;

  if (id === null) {
    delete root.dataset.concept;
    delete root.dataset.scheme;
    return;
  }

  const concept = concepts.find((entry) => entry.id === id);
  if (!concept) return;

  root.dataset.concept = concept.id;
  root.dataset.scheme = concept.scheme;
}

let systemQuery: MediaQueryList | null = null;
let currentTheme: 'system' | 'light' | 'dark' = 'system';

export function applyThemeConcept(theme: 'system' | 'light' | 'dark') {
  if (typeof window === 'undefined') return;
  currentTheme = theme;

  const hasMatchMedia = typeof window.matchMedia === 'function';

  const resolve = () => {
    if (theme === 'light') return 'sage';
    if (theme === 'dark') return 'sage-dark';
    if (!hasMatchMedia) return 'sage';
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'sage-dark' : 'sage';
  };

  setConcept(resolve());

  if (theme === 'system' && !systemQuery && hasMatchMedia) {
    systemQuery = window.matchMedia('(prefers-color-scheme: dark)');
    systemQuery.addEventListener('change', () => {
      if (currentTheme === 'system') setConcept(resolve());
    });
  }
}
