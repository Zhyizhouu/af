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
  dirtyCollections: vi.fn(async () => new Set<string>()),
  reconcileWorkouts: vi.fn(async () => 0),
  watchRemote: vi.fn(),
  unwatch: vi.fn(),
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
vi.mock('../data/gym', () => ({ reconcileWorkouts: h.reconcileWorkouts }));
vi.mock('../data/live', () => ({ watchRemote: h.watchRemote }));
vi.mock('../data/dayTypes', () => ({ ensureDayTypeSeeds: async () => undefined }));

vi.mock('../programs/tasks/archive', () => ({ archiveDueTasks: h.archiveDueTasks }));

vi.mock('../data/sync', () => ({
  syncAll: h.syncAll,
  dirtyCollections: h.dirtyCollections,
  describeFailures: (failed: Map<string, string>) =>
    `Sync failed for ${[...failed].map(([name, message]) => `${name} (${message})`).join('; ')}`,
}));

const MESSAGE =
  'reAFresh could not open its data on this device. Another reAFresh tab or the Home Screen app may be holding it open. Close them, then reload.';

let session: ReturnType<typeof useSession>;

function Probe() {
  session = useSession();
  const { ready, startupError, admin } = session;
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
    h.dirtyCollections.mockReset().mockResolvedValue(new Set());
    h.reconcileWorkouts.mockReset().mockResolvedValue(0);
    h.unwatch.mockReset();
    h.watchRemote.mockReset().mockReturnValue(h.unwatch);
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

  describe('live sync', () => {
    const setVisibility = (state: string) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      return act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
    };

    afterEach(() => {
      delete (document as unknown as Record<string, unknown>).visibilityState;
    });

    const advance = (ms: number) =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
      });

    async function open() {
      h.openScope.mockResolvedValue(undefined);
      await setVisibility('visible');
      await signIn();
      await advance(0);
      h.syncAll.mockClear();
      h.reconcileWorkouts.mockClear();
    }

    const remoteChange = (...names: string[]) =>
      act(async () => {
        (h.watchRemote.mock.lastCall![1] as (n: Set<string>) => void)(new Set(names));
      });

    it('watches only after the first sync has settled', async () => {
      let finish!: () => void;
      h.syncAll.mockReturnValueOnce(new Promise<void>((done) => (finish = done)));
      h.openScope.mockResolvedValue(undefined);
      await setVisibility('visible');
      await signIn();
      await advance(0);
      expect(h.watchRemote).not.toHaveBeenCalled();
      await act(async () => finish());
      expect(h.watchRemote).toHaveBeenCalledExactlyOnceWith('u1', expect.any(Function));
    });

    it('detaches when hidden and attaches again when visible', async () => {
      await open();
      await setVisibility('hidden');
      expect(h.unwatch).toHaveBeenCalledTimes(1);
      await setVisibility('visible');
      expect(h.watchRemote).toHaveBeenCalledTimes(2);
    });

    it('detaches on sign-out before the scope swaps and stays detached', async () => {
      await open();
      const order: string[] = [];
      h.unwatch.mockImplementation(() => order.push('unwatch'));
      h.openScope.mockReset().mockImplementation(async () => void order.push('open'));
      await act(async () => {
        h.authCb!(null);
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(order).toEqual(['unwatch', 'open']);
      await setVisibility('visible');
      expect(h.watchRemote).toHaveBeenCalledTimes(1);
    });

    it('syncs only the collections a remote change names, at once', async () => {
      await open();
      await remoteChange('habits');
      expect(h.syncAll.mock.calls).toEqual([['u1', new Set(['habits']), expect.any(Function)]]);
      expect(h.reconcileWorkouts).not.toHaveBeenCalled();
    });

    it('pushes a workout repair once, as the dirty collections', async () => {
      await open();
      h.reconcileWorkouts.mockResolvedValue(1);
      h.dirtyCollections.mockResolvedValue(new Set(['todoItems']));
      await remoteChange('workouts');
      expect(h.syncAll.mock.calls).toEqual([
        ['u1', new Set(['workouts']), expect.any(Function)],
        ['u1', new Set(['todoItems']), expect.any(Function)],
      ]);
      expect(h.reconcileWorkouts).toHaveBeenCalledTimes(1);
    });

    it('syncs dirty collections 800 ms after an edit, and within 3 s under steady typing', async () => {
      await open();
      h.dirtyCollections.mockResolvedValue(new Set(['goals']));
      await act(async () => session.requestSync());
      await advance(799);
      expect(h.syncAll).not.toHaveBeenCalled();
      await advance(1);
      expect(h.syncAll.mock.calls).toEqual([['u1', new Set(['goals']), expect.any(Function)]]);

      h.syncAll.mockClear();
      for (let typed = 0; typed < 3000; typed += 500) {
        await act(async () => session.requestSync());
        await advance(500);
      }
      expect(h.syncAll).toHaveBeenCalledTimes(1);
      await act(async () => session.requestSync());
      await advance(800);
      expect(h.syncAll).toHaveBeenCalledTimes(2);
    });

    it('keeps an error until the failed collection succeeds, and shows what did arrive', async () => {
      await open();
      const revision = session.revision;
      h.syncAll.mockImplementationOnce(async (_uid, _only, onPulled: (n: number) => void) => {
        onPulled(2);
        throw Object.assign(new Error('x'), { failed: new Map([['goals', 'denied']]) });
      });
      await act(() => session.syncNow());
      expect(session.syncStatus).toBe('failed');
      expect(session.revision).toBe(revision + 1);
      await remoteChange('habits');
      expect(session.syncStatus).toBe('failed');
      expect(session.syncError).toBe('Sync failed for goals (denied)');
      await remoteChange('goals');
      expect(session.syncStatus).toBe('synced');
      expect(session.syncError).toBeNull();
    });
  });
});
