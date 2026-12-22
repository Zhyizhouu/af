import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { db, defaultSettings, localScope, openScope, type SettingsRow } from '../data/db';
import { readDashboardLayout } from '../programs/dashboard/layout';
import { syncAll } from '../data/sync';
import { ensureSeeds } from '../data/lists';
import { archiveDueTasks } from '../programs/tasks/archive';
import { createSyncQueue } from './syncQueue';
import { cachedAdmin, isAdmin, signOutNow, watchAuth, type User } from '../data/firebase';
import { applyThemeConcept } from '../concepts';
import { loadFont } from './fonts';

export type SyncStatus = 'signedOut' | 'idle' | 'syncing' | 'synced' | 'failed';

const OPEN_TIMEOUT_MS = 10_000;
const AUTO_SYNC_INTERVAL_MS = 3 * 60_000;
const AUTO_SYNC_MIN_GAP_MS = 30_000;

/** Rejects if `promise` has not settled within `ms`, so a blocked database
 *  upgrade cannot hold the startup gate shut forever. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out opening the local database')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Stamps `data-theme`/`data-font` on the root element so `tokens.css`'s
 *  attribute selectors take over from the `prefers-color-scheme` fallback
 *  that only covers first paint before anyone has signed in. */
function applySettings(settings: SettingsRow) {
  const root = document.documentElement;
  if (settings.theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = settings.theme;

  if (settings.font === 'default') delete root.dataset.font;
  else root.dataset.font = settings.font;
  loadFont(settings.font);

  if (settings.fullWidth) root.dataset.width = 'full';
  else delete root.dataset.width;

  applyThemeConcept(settings.theme);
}

/**
 * A stored row brought up to the current shape.
 *
 * Every read of the settings row goes through here — both the initial load
 * and the read-modify-write in `updateSettings` — because a row written by
 * a build before the dashboard used rows carries the flat `dashboardWidgets`
 * shape, and spreading that into a write without migrating it first would
 * quietly persist a record with no layout at all.
 */
function normalizeSettings(existing: SettingsRow | undefined): SettingsRow {
  if (!existing) return defaultSettings();
  const legacy = (existing as unknown as { dashboardWidgets?: unknown }).dashboardWidgets;
  return {
    ...defaultSettings(),
    ...existing,
    dashboard: readDashboardLayout(existing.dashboard ?? legacy),
    hiddenPrograms: existing.hiddenPrograms ?? [],
  };
}

interface SessionValue {
  user: User | null;
  /** False only until Firebase has told us whether anybody is signed in. */
  ready: boolean;
  /** Set when the local database could not be opened; `ready` is still true so the gate can show it. */
  startupError: string | null;
  /**
   * Holds whether `admins/{uid}` exists, which unlocks admin-only programs.
   *
   * Defaults to false and stays false on any error. A program wrongly hidden
   * is a puzzle; a program wrongly shown is a button that 403s, so the
   * uncertain direction is the closed one.
   */
  admin: boolean;
  /** This account's preferences — theme, font, dashboard widget layout. */
  settings: SettingsRow;
  updateSettings: (patch: Partial<Omit<SettingsRow, 'id'>>) => Promise<void>;
  syncStatus: SyncStatus;
  syncError: string | null;
  /** Bumped whenever a sync pulls something down, so views refetch. */
  revision: number;
  requestSync: () => void;
  syncNow: () => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

/**
 * Who is signed in, which database is open, and when it last reconciled.
 *
 * Sync is explicit rather than continuous: it runs on sign-in, after local
 * writes (debounced), and on demand. A live Firestore listener would be nicer,
 * but AF is local-first — Dexie stays the source of truth for reads, so there
 * is nothing to stream into.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [admin, setAdmin] = useState(false);
  const [settings, setSettings] = useState<SettingsRow>(defaultSettings());
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('signedOut');
  const [syncError, setSyncError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);

  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  const uid = useRef<string | null>(null);
  const lastSyncAt = useRef(0);

  /** Reads the local settings row (seeding the default if this is the first
   *  time) and applies it — called after sign-in and after every sync, since
   *  a sync can pull a change made on another device. */
  const loadSettings = useCallback(async () => {
    const existing = await db().settings.get('app');
    const next = normalizeSettings(existing);
    if (!existing) await db().settings.put(next);
    setSettings(next);
    applySettings(next);
  }, []);

  const runSync = useCallback(async () => {
    const current = uid.current;
    if (!current) {
      setSyncStatus('signedOut');
      return;
    }

    lastSyncAt.current = Date.now();
    setSyncStatus('syncing');
    try {
      await syncAll(current);
      await loadSettings();
      setSyncStatus('synced');
      setSyncError(null);
      // Dexie is read through one-shot queries, so anything pulled down is
      // invisible until the views are told to look again.
      setRevision((n) => n + 1);
    } catch (error) {
      setSyncStatus('failed');
      setSyncError(error instanceof Error ? error.message : String(error));
    }
  }, [loadSettings]);

  const queue = useMemo(() => createSyncQueue(runSync), [runSync]);
  const syncNow = queue.request;

  /** Coalesces the burst of writes that a single user action produces. */
  const requestSync = useCallback(() => {
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => void syncNow(), 2000);
  }, [syncNow]);

  useEffect(() => {
    return watchAuth((next) => {
      void (async () => {
        await queue.idle().catch(() => undefined);
        uid.current = next?.uid ?? null;
        let opened = false;
        try {
          setStartupError(null);
          // Signing out swaps to the local scope rather than deleting anything,
          // so signing back in finds everything where it was.
          await withTimeout(openScope(next?.uid ?? localScope), OPEN_TIMEOUT_MS);
          setUser(next);
          // The last answer shows at once; the admin document is then read in
          // the background, so "sign out and back in" picks up a newly added one.
          const cached = next ? cachedAdmin(next.uid) : false;
          setAdmin(cached);
          if (next) {
            const seed = (admin: boolean) =>
              ensureSeeds(admin)
                .then(() => uid.current === next.uid && setRevision((n) => n + 1))
                .catch(console.error);
            void seed(cached);
            void archiveDueTasks()
              .then((moved) => moved > 0 && uid.current === next.uid && setRevision((n) => n + 1))
              .catch(console.error);
            void isAdmin()
              .then((fresh) => {
                if (uid.current !== next.uid || fresh === cached) return;
                setAdmin(fresh);
                return seed(fresh);
              })
              .catch(console.error);
          }
          await loadSettings();
          opened = true;
        } catch (error) {
          console.error(error);
          setStartupError(
            'reAFresh could not open its data on this device. Another reAFresh tab or the Home Screen app may be holding it open. Close them, then reload.',
          );
        } finally {
          setReady(true);
          setRevision((n) => n + 1);
        }
        if (!opened) return;
        if (next) await syncNow();
        else setSyncStatus('signedOut');
      })();
    });
  }, [queue, syncNow, loadSettings]);

  useEffect(() => {
    if (!user || startupError) return;
    const maybeSync = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastSyncAt.current < AUTO_SYNC_MIN_GAP_MS) return;
      void syncNow();
    };
    document.addEventListener('visibilitychange', maybeSync);
    window.addEventListener('online', maybeSync);
    const timer = setInterval(maybeSync, AUTO_SYNC_INTERVAL_MS);
    return () => {
      document.removeEventListener('visibilitychange', maybeSync);
      window.removeEventListener('online', maybeSync);
      clearInterval(timer);
    };
  }, [user, startupError, syncNow]);

  useEffect(
    () => () => {
      if (debounce.current) clearTimeout(debounce.current);
    },
    [],
  );

  const signOut = useCallback(async () => {
    await signOutNow();
  }, []);

  const updateSettings = useCallback(async (patch: Partial<Omit<SettingsRow, 'id'>>) => {
    const next: SettingsRow = {
      ...normalizeSettings(await db().settings.get('app')),
      ...patch,
      id: 'app',
      updatedAt: Date.now(),
    };
    await db().settings.put(next);
    setSettings(next);
    applySettings(next);
    requestSync();
  }, [requestSync]);

  const value = useMemo<SessionValue>(
    () => ({
      user,
      ready,
      startupError,
      admin,
      settings,
      updateSettings,
      syncStatus,
      syncError,
      revision,
      requestSync,
      syncNow,
      signOut,
    }),
    [user, ready, startupError, admin, settings, updateSettings, syncStatus, syncError, revision, requestSync, syncNow, signOut],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession outside a SessionProvider');
  return value;
}
