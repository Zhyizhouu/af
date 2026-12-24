export interface SyncQueue {
  /** No argument asks for a full sync. */
  request: (only?: ReadonlySet<string>) => Promise<void>;
  idle: () => Promise<void>;
}

export function createSyncQueue(run: (only?: ReadonlySet<string>) => Promise<void>): SyncQueue {
  let current: Promise<void> | null = null;
  // undefined: nothing asked; null: a full sync.
  let pending: Set<string> | null | undefined;

  const request = (only?: ReadonlySet<string>) => {
    pending = !only || pending === null ? null : new Set([...(pending ?? []), ...only]);
    current ??= (async () => {
      try {
        while (pending !== undefined) {
          const next = pending ?? undefined;
          pending = undefined;
          await run(next);
        }
      } finally {
        current = null;
      }
    })();
    return current;
  };

  return { request, idle: () => current ?? Promise.resolve() };
}
