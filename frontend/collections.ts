import type { CollectionKey } from "./assign.ts";
import { nameKey } from "./names.ts";

export interface StoredCollection {
  id: string;
  name: string;
  appids: number[];
}

export interface CollectionApi {
  /** Every user and system collection. */
  list(): StoredCollection[];
  /** Whether Steam keeps the name for its own collections. */
  isReservedName(name: string): boolean;
  /**
   * Save a new collection. Steam deletes existing collections with the same name.
   * `remember` gets the ID before saving: Steam keeps the collection even when the save fails.
   */
  create(name: string, appids: number[], remember: (id: string) => void): Promise<void>;
  /** Change games and name in one save. */
  update(id: string, name: string, appids: number[]): Promise<void>;
}

export interface IdStore {
  get(key: CollectionKey): string | undefined;
  set(key: CollectionKey, id: string): void;
}

export interface ApplyResult {
  saved: number;
  /** Names that could not be used because something else has them. */
  conflicts: string[];
}

export function isNameTaken(api: CollectionApi, ownIds: Set<string>, name: string): boolean {
  return (
    api.isReservedName(name) ||
    api.list().some((c) => !ownIds.has(c.id) && nameKey(c.name) === nameKey(name))
  );
}

function hasSameGames(a: number[], b: number[]) {
  const games = new Set(a);
  return games.size === new Set(b).size && b.every((appid) => games.has(appid));
}

/** Whether applying `contents` would remove a game from a collection. */
export function removesGames(
  api: CollectionApi,
  ids: IdStore,
  contents: Map<CollectionKey, number[]>,
): boolean {
  const stored = new Map(api.list().map((c) => [c.id, c.appids]));
  return [...contents].some(([key, appids]) => {
    const wanted = new Set(appids);
    return stored.get(ids.get(key) ?? "")?.some((appid) => !wanted.has(appid));
  });
}

/** Bring the plugin's collections in step with `contents` and `names`, saving only what differs. */
export async function applyCollections(
  api: CollectionApi,
  ids: IdStore,
  contents: Map<CollectionKey, number[]>,
  names: Map<CollectionKey, string>,
  signal?: AbortSignal,
): Promise<ApplyResult> {
  const result: ApplyResult = { saved: 0, conflicts: [] };
  const stored = new Map(api.list().map((c) => [c.id, c]));
  const wanted = [...contents].map(([key, appids]) => ({
    key,
    appids,
    name: names.get(key)!,
    current: stored.get(ids.get(key) ?? ""),
  }));
  const ownIds = new Set(wanted.flatMap(({ current }) => (current ? [current.id] : [])));

  for (const { current, name, appids } of wanted) {
    if (!current) continue;
    const canRename = name === current.name || !isNameTaken(api, ownIds, name);
    if (!canRename) result.conflicts.push(name);
    const newName = canRename ? name : current.name;
    if (newName === current.name && hasSameGames(appids, current.appids)) continue;
    signal?.throwIfAborted();
    await api.update(current.id, newName, appids);
    result.saved++;
  }

  for (const { key, current, name, appids } of wanted) {
    if (current || (key.startsWith("member:") && appids.length === 0)) continue;
    // Checked against the plugin's own collections too, since creating would delete them
    if (isNameTaken(api, new Set(), name)) {
      result.conflicts.push(name);
      continue;
    }
    signal?.throwIfAborted();
    await api.create(name, appids, (id) => ids.set(key, id));
    result.saved++;
  }
  return result;
}
