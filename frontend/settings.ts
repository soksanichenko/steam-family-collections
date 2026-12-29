import type { IdStore } from "./collections.ts";
import { DEFAULT_NAMES, type NameSettings } from "./names.ts";

const NAMES_KEY = "family-collections:names";

/** Read a stored object. Missing or damaged data counts as empty. */
function read(key: string): Record<string, string> {
  try {
    return { ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  } catch {
    return {};
  }
}

const write = (key: string, value: object) => localStorage.setItem(key, JSON.stringify(value));

export const getNames = (): NameSettings => ({ ...DEFAULT_NAMES, ...read(NAMES_KEY) });

export const setNames = (names: NameSettings): void => write(NAMES_KEY, names);

/** IDs of the collections that the plugin created for one Steam account. */
export function createIdStore(accountId: number): IdStore & { all(): Set<string> } {
  const storageKey = `family-collections:ids:${accountId}`;
  return {
    get: (key) => read(storageKey)[key],
    set: (key, id) => write(storageKey, { ...read(storageKey), [key]: id }),
    all: () => new Set(Object.values(read(storageKey))),
  };
}
