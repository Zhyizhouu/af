import { onSnapshot, query, where, type DocumentChange } from 'firebase/firestore';
import { db } from './db';
import { collections, millis, stamp, userCollection } from './sync';

const COALESCE_MS = 250;
const RETRY_MS = 5_000;
const MAX_RETRY_MS = 5 * 60_000;

/** Reports the collections another device has changed. Returns the unsubscribe. */
export function watchRemote(uid: string, onChanged: (names: Set<string>) => void): () => void {
  const database = db();
  const changed = new Set<string>();
  let flush: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  const report = (name: string) => {
    changed.add(name);
    flush ??= setTimeout(() => {
      flush = undefined;
      const names = new Set(changed);
      changed.clear();
      onChanged(names);
    }, COALESCE_MS);
  };

  const stops = collections.map(({ name, store }) => {
    let unsubscribe: (() => void) | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let delay = RETRY_MS;

    const inspect = async (changes: DocumentChange[]) => {
      for (const { type, doc } of changes) {
        if (type === 'removed' || doc.metadata.hasPendingWrites) continue;
        const local = await database.table(store).get(doc.id);
        if (stopped) return;
        // A tie is our own write, or one already pulled.
        if (local && local.updatedAt >= millis(doc.data().updatedAt)) continue;
        report(name);
        return;
      }
    };

    const fail = (error: unknown) => {
      if (stopped) return;
      console.error(`sync: watching ${name} failed`, error);
      unsubscribe?.();
      unsubscribe = undefined;
      retry = setTimeout(() => void attach(), delay);
      delay = Math.min(delay * 2, MAX_RETRY_MS);
    };

    const attach = async () => {
      try {
        const mark = await database.syncMarks.get(name);
        if (stopped) return;
        unsubscribe = onSnapshot(
          query(userCollection(uid, name), where('syncedAt', '>', stamp(mark?.syncedAt ?? 0))),
          (snapshot) => {
            if (stopped) return;
            if (!snapshot.metadata.fromCache) delay = RETRY_MS;
            void inspect(snapshot.docChanges()).catch((error) => {
              if (!stopped) console.error(error);
            });
          },
          fail,
        );
      } catch (error) {
        fail(error);
      }
    };

    void attach();
    return () => {
      clearTimeout(retry);
      unsubscribe?.();
    };
  });

  return () => {
    stopped = true;
    clearTimeout(flush);
    for (const stop of stops) stop();
  };
}
