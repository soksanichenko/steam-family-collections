import type { Game } from "./assign.ts";
import type { CollectionApi } from "./collections.ts";
import type { Member } from "./names.ts";
import type { Snapshot } from "./sync.ts";

const GAME = 1;
/** Bit in `eAppOwnershipFlags`: the user only has a free license, which can't be shared. */
const FREE_LICENSE = 2;
const DETAILS_TIMEOUT_MS = 3000;
const FAMILY_CHECK_MS = 60_000;
const FULL_CHECK_MS = 30 * 60_000;

interface AppOverview {
  appid: number;
  app_type: number;
  visible_in_game_list: boolean;
  owner_account_id?: number;
  BIsOwned(): boolean;
  BIsBorrowed(): boolean;
}

interface AppDetails {
  bIsExcludedFromSharing: boolean;
  bIsFreeApp: boolean;
  eAppOwnershipFlags: number;
}

interface SteamCollection {
  id: string;
  displayName: string;
  /** Missing on collections that can't be edited. */
  internalAddedList?: Set<number>;
  Save(): Promise<void>;
}

interface Registration {
  unregister(): void;
}

/** The parts of Steam's own globals that the plugin uses. */
interface SteamGlobals {
  App: {
    BHasCurrentUser(): boolean;
    BIsInFamilyGroup(): boolean;
    BIsOfflineMode(): boolean;
    GetCurrentUser(): { strSteamID: string; rgFamilyGroupMembers: { accountid: number }[] };
  };
  appStore: {
    allApps: AppOverview[];
    GetAppOverviewByAppID(appid: number): AppOverview | null | undefined;
  };
  friendStore: {
    GetFriendState(
      accountId: number,
    ): { persona?: { m_strPlayerName?: string }; nickname?: string } | undefined;
  };
  collectionStore: {
    /** Undefined until Steam has loaded the collections. */
    collectionsFromStorage?: Map<string, SteamCollection>;
    GetCollection(id: string): SteamCollection | undefined;
    NewUnsavedCollection(name: string, filter: undefined, apps: AppOverview[]): SteamCollection;
    BIsSystemCollectionName(name: string): boolean;
    BIsPartnerCollectionName(name: string): boolean;
  };
  SteamClient: {
    FamilySharing: { GetAvailableLenders(appid: number): Promise<{ steamid: string }[]> };
    Apps: {
      RegisterForAppDetails(
        appid: number,
        callback: (details: AppDetails | null) => void,
      ): Registration;
      RegisterForAppOverviewChanges(callback: () => void): Registration;
    };
  };
}

const steam = globalThis as unknown as SteamGlobals;

const accountIdOf = (steamId: string) => Number(BigInt(steamId) & 0xffffffffn);

/** Wait until the user, the library and the stored collections are loaded. */
export async function waitUntilReady(pollMs = 1000): Promise<void> {
  const isReady = () =>
    steam.App?.BHasCurrentUser() &&
    steam.appStore?.allApps?.length > 0 &&
    // Steam's own favorites are always stored, so without them the rest isn't there yet either
    steam.collectionStore?.collectionsFromStorage?.has("favorite");
  while (!isReady()) await new Promise((resolve) => setTimeout(resolve, pollMs));
}

/** Like `Promise.all(items.map(job))`, but with a limited number of jobs at a time. */
async function mapLimited<T, R>(items: T[], limit: number, job: (item: T) => Promise<R>) {
  const results: R[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await job(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}

function readDetails(appid: number): Promise<AppDetails> {
  return new Promise((resolve, reject) => {
    let registration: Registration | undefined;
    const finish = (settle: () => void) => {
      clearTimeout(timer);
      // Steam may call back before `registration` is assigned
      setTimeout(() => registration?.unregister(), 0);
      settle();
    };
    const timer = setTimeout(
      () => finish(() => reject(new Error(`No details for app ${appid}`))),
      DETAILS_TIMEOUT_MS,
    );
    registration = steam.SteamClient.Apps.RegisterForAppDetails(appid, (details) => {
      if (details) finish(() => resolve(details));
    });
  });
}

export function familyMembers(): { accountId: number; members: Member[] } {
  const user = steam.App.GetCurrentUser();
  const accountId = accountIdOf(user.strSteamID);
  const members = user.rgFamilyGroupMembers
    .filter((m) => m.accountid !== accountId)
    .map(({ accountid }) => {
      const friend = steam.friendStore.GetFriendState(accountid);
      return {
        id: accountid,
        name: friend?.persona?.m_strPlayerName ?? "",
        nickname: friend?.nickname,
      };
    });
  return { accountId, members };
}

const listGames = () =>
  steam.appStore.allApps.filter((a) => a.app_type === GAME && a.visible_in_game_list);

/** Read the family library, or return null when any part of it is missing. */
export async function readSnapshot(): Promise<Snapshot | null> {
  if (steam.App.BIsOfflineMode() || !steam.App.BIsInFamilyGroup()) return null;
  const { accountId, members } = familyMembers();
  // Steam loads names on first use
  if (members.some((m) => !m.name)) return null;

  const overviews = listGames();
  const isMine = (a: AppOverview) => a.BIsOwned() && !a.BIsBorrowed();
  try {
    const lenders = await mapLimited(overviews, 8, (a) =>
      steam.SteamClient.FamilySharing.GetAvailableLenders(a.appid),
    );
    const own = overviews.filter(isMine);
    const ownDetails = await mapLimited(own, 4, (a) => readDetails(a.appid));
    const detailsOf = new Map(own.map((a, i) => [a.appid, ownDetails[i]!]));

    const games = overviews.map(({ appid }, i): Game => {
      const details = detailsOf.get(appid);
      const excluded = details?.bIsExcludedFromSharing ?? false;
      return {
        appid,
        mine: details !== undefined,
        lenders: lenders[i]!.map((l) => accountIdOf(l.steamid)),
        excluded,
        // The free flag alone isn't enough: some free games were sold before and can be shared
        free:
          details !== undefined &&
          ((details.eAppOwnershipFlags & FREE_LICENSE) !== 0 || (details.bIsFreeApp && excluded)),
      };
    });
    return { accountId, members, games };
  } catch (e) {
    console.debug("Family Collections: library data is incomplete", e);
    return null;
  }
}

export const steamCollections: CollectionApi = {
  list: () =>
    [...(steam.collectionStore.collectionsFromStorage?.values() ?? [])].map((c) => ({
      id: c.id,
      name: c.displayName,
      appids: [...(c.internalAddedList ?? [])],
    })),
  isReservedName: (name) =>
    steam.collectionStore.BIsSystemCollectionName(name) ||
    steam.collectionStore.BIsPartnerCollectionName(name),
  async create(name, appids, remember) {
    const apps = appids.flatMap((id) => steam.appStore.GetAppOverviewByAppID(id) ?? []);
    const collection = steam.collectionStore.NewUnsavedCollection(name, undefined, apps);
    remember(collection.id);
    await collection.Save();
  },
  async update(id, name, appids) {
    const collection = steam.collectionStore.GetCollection(id);
    if (!collection?.internalAddedList) throw new Error(`Collection ${id} can't be edited`);
    collection.internalAddedList.clear();
    for (const appid of appids) collection.internalAddedList.add(appid);
    collection.displayName = name;
    await collection.Save();
  },
};

/** Everything visible without asking Steam per game. Overview events also fire for unrelated changes. */
const fingerprint = () =>
  JSON.stringify([
    steam.App.BIsOfflineMode(),
    familyMembers(),
    listGames().map((a) => [a.appid, a.owner_account_id]),
  ]);

/** Call back when the library or the family changes. Returns a function that unsubscribes. */
export function onLibraryChange(callback: () => void): () => void {
  let last = fingerprint();
  const check = () => {
    const current = fingerprint();
    if (current === last) return;
    last = current;
    callback();
  };
  const registration = steam.SteamClient.Apps.RegisterForAppOverviewChanges(check);
  // Family changes have no event, and new lenders of a known game leave no trace in the library
  const familyTimer = setInterval(check, FAMILY_CHECK_MS);
  const fullTimer = setInterval(callback, FULL_CHECK_MS);
  return () => {
    registration.unregister();
    clearInterval(familyTimer);
    clearInterval(fullTimer);
  };
}
