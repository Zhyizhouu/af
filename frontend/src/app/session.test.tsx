import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { SessionProvider, useSession } from './session';

const h = vi.hoisted(() => ({
  authCb: null as null | ((u: unknown) => void),
  openScope: vi.fn(),
  syncAll: vi.fn(),
  getSettings: vi.fn(async (): Promise<unknown> => undefined),
  loadFont: vi.fn(),
  isAdmin: vi.fn(async () => false),
  ensureSeeds: vi.fn(async () => undefined),
  archiveDueTasks: vi.fn(async () => 0),
}));

vi.mock('./fonts', () => ({ loadFont: h.loadFont }));

vi.mock('../data/firebase', () => ({
  watchAuth: (cb: (u: unknown) => void) => {
    h.authCb = cb;
    return () => {};
  },
  isAdmin: () => h.isAdmin(),
  cachedAdmin: (uid: string) => localStorage.getItem(`af.admin:${uid}`) === '1',
  signOutNow: async () => {},
}));

vi.mock('../data/db', async () => {
  const actual = await vi.importActual<typeof import('../data/db')>('../data/db');
  return {
    ...actual,
    openScope: h.openScope,
    db: () => ({
      settings: { get: h.getSettings, put: async () => undefined },
    }),
  };
});

vi.mock('../data/lists', () => ({ ensureSeeds: h.ensureSeeds }));

vi.mock('../programs/tasks/archive', () => ({ archiveDueTasks: h.archiveDueTasks }));

vi.mock('../data/sync', () => ({ syncAll: h.syncAll }));

const MESSAGE =
  'reAFresh could not open its data on this device. Another reAFresh tab or the Home Screen app may be holding it open. Close them, then reload.';

function Probe() {
  const { ready, startupError, admin } = useSession();
  return (
    <div>
      <span data-testid="ready">{String(ready)}</span>
      <span data-testid="admin">{String(admin)}</span>
      <span data-testid="error">{startupError ?? ''}</span>
    </div>
  );
}

async function signIn() {
  render(
    <SessionProvider>
      <Probe />
    </SessionProvider>,
  );
  await act(async () => {
    h.authCb!({ uid: 'u1' });
  });
}

const text = (id: string) => screen.getByTestId(id).textContent;

describe('SessionProvider startup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    h.authCb = null;
    h.openScope.mockReset();
    h.syncAll.mockReset().mockResolvedValue(undefined);
    h.getSettings.mockReset().mockResolvedValue(undefined);
    h.loadFont.mockReset();
    h.isAdmin.mockReset().mockResolvedValue(false);
    h.ensureSeeds.mockReset().mockResolvedValue(undefined);
    h.archiveDueTasks.mockReset().mockResolvedValue(0);
    localStorage.clear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('gives up when openScope never resolves', async () => {
    h.openScope.mockReturnValue(new Promise(() => {}));
    await signIn();
    expect(text('ready')).toBe('false');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(text('ready')).toBe('true');
    expect(text('error')).toBe(MESSAGE);
    expect(h.syncAll).not.toHaveBeenCalled();
  });

  it('reports a rejecting openScope', async () => {
    h.openScope.mockRejectedValue(new Error('boom'));
    await signIn();
    expect(text('ready')).toBe('true');
    expect(text('error')).toBe(MESSAGE);
    expect(h.syncAll).not.toHaveBeenCalled();
  });

  it('stamps data-font and loads the face for a stored serif font', async () => {
    h.getSettings.mockResolvedValue({ id: 'app', theme: 'system', font: 'garamond' });
    h.openScope.mockResolvedValue(undefined);
    await signIn();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(document.documentElement.dataset.font).toBe('garamond');
    expect(h.loadFont).toHaveBeenCalledWith('garamond');
    delete document.documentElement.dataset.font;
  });

  it('syncs after a successful open', async () => {
    h.openScope.mockResolvedValue(undefined);
    await signIn();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(text('ready')).toBe('true');
    expect(text('error')).toBe('');
    expect(h.syncAll).toHaveBeenCalledTimes(1);
  });

  it('is admin from the cached flag before the Firestore read settles', async () => {
    localStorage.setItem('af.admin:u1', '1');
    h.openScope.mockResolvedValue(undefined);
    h.isAdmin.mockReturnValue(new Promise(() => {}));
    await signIn();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(text('ready')).toBe('true');
    expect(text('admin')).toBe('true');
    expect(h.ensureSeeds).toHaveBeenCalledWith(true);
  });

  it('archives due tasks once after sign-in', async () => {
    h.openScope.mockResolvedValue(undefined);
    await signIn();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(h.archiveDueTasks).toHaveBeenCalledTimes(1);
  });

  it('clears the error on a later successful open', async () => {
    h.openScope.mockReturnValue(new Promise(() => {}));
    await signIn();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(text('error')).toBe(MESSAGE);
    h.openScope.mockResolvedValue(undefined);
    await act(async () => {
      h.authCb!({ uid: 'u1' });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(text('error')).toBe('');
  });

  describe('auto sync', () => {
    const setVisibility = (state: string) =>
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });

    afterEach(() => {
      delete (document as unknown as Record<string, unknown>).visibilityState;
    });

    async function openAndClear() {
      h.openScope.mockResolvedValue(undefined);
      await signIn();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(h.syncAll).toHaveBeenCalledTimes(1);
      h.syncAll.mockClear();
    }

    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });

    it('syncs on a timer while visible', async () => {
      setVisibility('visible');
      await openAndClear();
      await advance(3 * 60_000);
      expect(h.syncAll).toHaveBeenCalledTimes(1);
    });

    it('does not sync on the timer while hidden', async () => {
      setVisibility('hidden');
      await openAndClear();
      await advance(3 * 60_000);
      expect(h.syncAll).not.toHaveBeenCalled();
    });

    it('syncs when the page becomes visible, but not twice within 30 s', async () => {
      setVisibility('visible');
      await openAndClear();
      await advance(31_000);
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(h.syncAll).toHaveBeenCalledTimes(1);
      await advance(1_000);
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(h.syncAll).toHaveBeenCalledTimes(1);
    });

    it('syncs when the network comes back', async () => {
      setVisibility('visible');
      await openAndClear();
      await advance(31_000);
      await act(async () => {
        window.dispatchEvent(new Event('online'));
      });
      expect(h.syncAll).toHaveBeenCalledTimes(1);
    });

    it('does not sync when startup failed', async () => {
      setVisibility('visible');
      h.openScope.mockRejectedValue(new Error('boom'));
      await signIn();
      await advance(3 * 60_000);
      window.dispatchEvent(new Event('online'));
      expect(h.syncAll).not.toHaveBeenCalled();
    });
  });
});
