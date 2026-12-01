import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeMediaQueryList {
  matches: boolean;
  media: string;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

function mockMatchMedia(matches: boolean) {
  const listeners: (() => void)[] = [];
  const mql: FakeMediaQueryList = {
    matches,
    media: '(prefers-color-scheme: dark)',
    addEventListener: (_type, listener) => {
      listeners.push(listener);
    },
    removeEventListener: (_type, listener) => {
      const index = listeners.indexOf(listener);
      if (index >= 0) listeners.splice(index, 1);
    },
  };
  window.matchMedia = vi.fn().mockReturnValue(mql) as unknown as typeof window.matchMedia;
  return {
    setMatches(next: boolean) {
      mql.matches = next;
      for (const listener of listeners) listener();
    },
  };
}

async function load() {
  vi.resetModules();
  return import('./index');
}

describe('concepts', () => {
  beforeEach(() => {
    delete document.documentElement.dataset.concept;
    delete document.documentElement.dataset.scheme;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('applies sage for light', async () => {
    mockMatchMedia(false);
    const mod = await load();
    mod.applyThemeConcept('light');
    expect(document.documentElement.dataset.concept).toBe('sage');
    expect(document.documentElement.dataset.scheme).toBe('light');
  });

  it('applies sage-dark for dark', async () => {
    mockMatchMedia(false);
    const mod = await load();
    mod.applyThemeConcept('dark');
    expect(document.documentElement.dataset.concept).toBe('sage-dark');
    expect(document.documentElement.dataset.scheme).toBe('dark');
  });

  it('follows the device for system', async () => {
    const media = mockMatchMedia(true);
    const mod = await load();
    mod.applyThemeConcept('system');
    expect(document.documentElement.dataset.concept).toBe('sage-dark');

    media.setMatches(false);
    expect(document.documentElement.dataset.concept).toBe('sage');

    media.setMatches(true);
    expect(document.documentElement.dataset.concept).toBe('sage-dark');
  });

  it('clears the scheme with the concept', async () => {
    mockMatchMedia(false);
    const mod = await load();
    mod.setConcept('sage');
    mod.setConcept(null);
    expect(document.documentElement.dataset.scheme).toBeUndefined();
  });
});
