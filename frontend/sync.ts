import { assignGames, type Game } from "./assign.ts";
import {
  applyCollections,
  type ApplyResult,
  type CollectionApi,
  type IdStore,
  removesGames,
} from "./collections.ts";
import { type Member, type NameSettings, resolveNames } from "./names.ts";

export interface Snapshot {
  accountId: number;
  /** Family members without the user. */
  members: Member[];
  games: Game[];
}

export type SyncStatus =
  | { state: "ok"; result: ApplyResult }
  | { state: "skipped"; reason: string };

/** Family data can arrive in parts, so removals wait this long for a second read to confirm them. */
const CONFIRM_DELAY_MS = 30_000;

const sameContents = (a: Map<unknown, number[]>, b: Map<unknown, number[]>) =>
  JSON.stringify([...a]) === JSON.stringify([...b]);

/** Read everything, then update the collections. Incomplete data changes nothing. */
export async function runSync(
  read: () => Promise<Snapshot | null>,
  api: CollectionApi,
  ids: (accountId: number) => IdStore,
  names: () => NameSettings,
  signal: AbortSignal,
  confirmDelayMs = CONFIRM_DELAY_MS,
): Promise<SyncStatus> {
  try {
    const snapshot = await read();
    if (!snapshot)
      return { state: "skipped", reason: "Steam is offline, not in a family, or still loading." };

    const { accountId, members, games } = snapshot;
    const memberIds = members.map((m) => m.id);
    // Lenders are briefly unknown while Steam loads the family library
    if (memberIds.length && !games.some((g) => memberIds.some((id) => g.lenders.includes(id))))
      return { state: "skipped", reason: "No games from family members found." };

    const contents = assignGames(games, memberIds);
    const store = ids(accountId);
    if (removesGames(api, store, contents)) {
      await new Promise((resolve) => setTimeout(resolve, confirmDelayMs));
      const again = await read();
      if (
        again?.accountId !== accountId ||
        !sameContents(contents, assignGames(again.games, memberIds))
      )
        return { state: "skipped", reason: "The family library is still changing." };
    }

    const result = await applyCollections(
      api,
      store,
      contents,
      resolveNames(names(), members),
      signal,
    );
    return { state: "ok", result };
  } catch (e) {
    if (signal.aborted) return { state: "skipped", reason: "The plugin was stopped." };
    console.error("Family Collections: sync failed", e);
    return { state: "skipped", reason: `Sync failed: ${e instanceof Error ? e.message : e}` };
  }
}

/** Group triggers so that a burst causes one run, and runs never overlap. */
export function createScheduler(run: () => Promise<unknown>, delayMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let again = false;
  let stopped = false;

  function trigger() {
    if (stopped) return;
    if (running) again = true;
    else timer ??= setTimeout(start, delayMs);
  }

  async function start() {
    timer = undefined;
    running = true;
    try {
      await run();
    } catch (e) {
      console.error("Family Collections: run failed", e);
    }
    running = false;
    if (again) {
      again = false;
      trigger();
    }
  }

  function stop() {
    stopped = true;
    clearTimeout(timer);
  }

  return { trigger, stop };
}
