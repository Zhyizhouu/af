import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Timestamp } from 'firebase/firestore';
import type { AfDatabase } from './db';

type Data = Record<string, unknown>;
interface Listener {
  path: string;
  after: number;
  next: (snapshot: unknown) => void;
  error: (error: Error) => void;
}

const remote = new Map<string, Data>();
const listeners = new Set<Listener>();
const writes: string[] = [];
let offline = false;
let active: AfDatabase;

const snapshot = (entries: [string, Data][], pending = false) => ({
  metadata: { fromCache: false },
  docChanges: () =>
    entries.map(([path, data]) => ({
      type: 'added',
      doc: { id: path.slice(path.lastIndexOf('/') + 1), data: () => data, metadata: { hasPendingWrites: pending } },
    })),
});

const matches = (listener: { path: string; after: number }, path: string, data: Data) =>
  path.startsWith(`${listener.path}/`) && (data.syncedAt as Timestamp).toMillis() > listener.after;

vi.mock('./firebase', () => ({ firestore: () => ({}) }));
vi.mock('./db', async () => ({ ...(await vi.importActual<typeof import('./db')>('./db')), db: () => active }));
vi.mock('firebase/firestore', async () => ({
  ...(await vi.importActual<typeof import('firebase/firestore')>('firebase/firestore')),
  collection: (_db: unknown, _users: string, uid: string, name: string) => ({ path: `users/${uid}/${name}` }),
  doc: (parent: { path: string }, id: string) => ({ path: `${parent.path}/${id}` }),
  where: (_field: string, _op: string, value: Timestamp) => value.toMillis(),
  query: (ref: { path: string }, after: number) => ({ ...ref, after }),
  serverTimestamp: () => 'now',
  getDocs: async (ref: { path: string; after?: number }) => ({
    docs: [...remote]
      .filter(([path, data]) => matches({ path: ref.path, after: ref.after ?? -1 }, path, data))
      .map(([path, data]) => ({ id: path.slice(ref.path.length + 1), data: () => data })),
  }),
  writeBatch: () => {
    const pending: [string, Data][] = [];
    return {
      set: (ref: { path: string }, data: Data) => pending.push([ref.path, data]),
      commit: async () => {
        for (const [path, data] of pending) {
          const stored = { ...data, syncedAt: Timestamp.fromMillis(Date.now()) };
          remote.set(path, stored);
          writes.push(path);
          for (const l of listeners) if (matches(l, path, stored)) l.next(snapshot([[path, stored]]));
        }
      },
    };
  },
  onSnapshot: (ref: { path: string; after: number }, next: Listener['next'], error: Listener['error']) => {
    const listener = { ...ref, next, error };
    listeners.add(listener);
    queueMicrotask(() => {
      if (!offline && listeners.has(listener)) next(snapshot([...remote].filter(([p, d]) => matches(listener, p, d))));
    });
    return () => listeners.delete(listener);
  },
}));

const { AfDatabase: Database } = await import('./db');
const { collections, syncAll, dirtyCollections } = await import('./sync');
const { watchRemote } = await import('./live');

const realTimeout = globalThis.setTimeout;
const sleep = (ms: number) => new Promise((done) => realTimeout(done, ms));
const device = () => new Database(`live-${Math.random().toString(36).slice(2)}`);
const listenerFor = (name: string) => [...listeners].find((l) => l.path === `users/u/${name}`)!;

const habit = (updatedAt: number) => ({
  id: 'h1',
  name: 'Read',
  toneIndex: 0,
  sortOrder: 0,
  createdAt: 1,
  updatedAt,
  deleted: false,
});

const incoming = (name: string, id: string, updatedAt: number, pending = false) =>
  listenerFor(name).next(
    snapshot([[`users/u/${name}/${id}`, { updatedAt: Timestamp.fromMillis(updatedAt) }]], pending),
  );

describe('watchRemote', () => {
  let stop: () => void;
  const onChanged = vi.fn();

  beforeEach(async () => {
    remote.clear();
    listeners.clear();
    writes.length = 0;
    offline = false;
    onChanged.mockReset();
    active = device();
    await active.habits.put(habit(5000));
  });

  afterEach(() => {
    stop?.();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const watch = async () => {
    stop = watchRemote('u', onChanged);
    await sleep(50);
    expect(listeners.size).toBe(collections.length);
  };

  it('ignores ties, older documents and pending writes', async () => {
    await watch();
    incoming('habits', 'h1', 5000);
    incoming('habits', 'h1', 4000);
    incoming('habits', 'h2', 9000, true);
    await sleep(350);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('reports a newer document once, and a burst as one set', async () => {
    await watch();
    incoming('habits', 'h1', 6000);
    await sleep(350);
    expect(onChanged.mock.calls).toEqual([[new Set(['habits'])]]);
    onChanged.mockClear();
    incoming('habits', 'h1', 7000);
    incoming('goals', 'g1', 1);
    incoming('habits', 'h3', 1);
    await sleep(350);
    expect(onChanged.mock.calls).toEqual([[new Set(['habits', 'goals'])]]);
  });

  it('re-attaches a failed listener with a doubling delay, leaving the others', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await watch();
    offline = true;
    for (const delay of [5_000, 10_000, 20_000]) {
      listenerFor('goals').error(new Error('denied'));
      expect(listeners.size).toBe(collections.length - 1);
      await vi.advanceTimersByTimeAsync(delay - 1);
      await sleep(20);
      expect(listenerFor('goals')).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      await sleep(20);
      expect(listenerFor('goals')).toBeDefined();
    }
    expect(listeners.size).toBe(collections.length);
  });

  it('stays silent after unsubscribe, with a lookup or timer pending or a mark still loading', async () => {
    await watch();
    incoming('habits', 'h1', 6000);
    stop();
    expect(listeners.size).toBe(0);
    await watch();
    incoming('habits', 'h1', 6000);
    await sleep(50);
    stop();
    stop = watchRemote('u', onChanged);
    stop();
    await sleep(350);
    expect(listeners.size).toBe(0);
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('carries an edit from one device to another, then goes quiet', async () => {
    const devices = { a: device(), b: device() };
    const jobs: { id: keyof typeof devices; names: Set<string> }[] = [];
    const runs: string[] = [];
    const sync = async (id: keyof typeof devices, names?: Set<string>) => {
      active = devices[id];
      runs.push(id);
      await syncAll('u', names);
    };
    await sync('a');
    await sync('b');
    const stops = (['a', 'b'] as const).map((id) => {
      active = devices[id];
      return watchRemote('u', (names) => jobs.push({ id, names }));
    });
    stop = () => stops.forEach((s) => s());
    await sleep(50);
    runs.length = 0;

    await devices.a.habits.put(habit(Date.now()));
    active = devices.a;
    await sync('a', await dirtyCollections());
    for (let quiet = 0; quiet < 2; ) {
      await sleep(350);
      const job = jobs.shift();
      if (job) await sync(job.id, job.names);
      quiet = job ? 0 : quiet + 1;
    }

    expect((await devices.b.habits.get('h1'))!.name).toBe('Read');
    expect(writes).toEqual(['users/u/habits/h1']);
    expect(runs).toEqual(['a', 'b']);
  });
});
