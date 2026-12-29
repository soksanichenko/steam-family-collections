import type { SyncStatus } from "./sync.ts";

export interface LastSync {
  status: SyncStatus;
  time: Date;
}

/** Outcome of the last sync, undefined while one is due. */
export function createStatusStore() {
  let last: LastSync | undefined;
  const listeners = new Set<() => void>();
  return {
    get: () => last,
    set(value: LastSync | undefined) {
      last = value;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type StatusStore = ReturnType<typeof createStatusStore>;
