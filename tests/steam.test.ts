import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import {
  onLibraryChange,
  readSnapshot,
  steamCollections,
  waitUntilReady,
} from "../frontend/steam.ts";

const steamId = (accountId: number) => String(76561197960265728n + BigInt(accountId));
const overview = (appid: number, over: object = {}) => ({
  appid,
  app_type: 1,
  visible_in_game_list: true,
  owner_account_id: 0,
  BIsOwned: () => true,
  BIsBorrowed: () => false,
  ...over,
});

const ME = 10;
const g = globalThis as any;
let details: Record<number, object | undefined>;
let lenders: Record<number, number[]>;
let registered: number;
let detailRequests: number[];
let overviewCallback: () => void;

beforeEach(() => {
  details = {
    1: { bIsExcludedFromSharing: false, bIsFreeApp: false, eAppOwnershipFlags: 2049 },
    2: { bIsExcludedFromSharing: true, bIsFreeApp: false, eAppOwnershipFlags: 2049 },
  };
  lenders = { 1: [ME], 2: [], 3: [20] };
  registered = 0;
  detailRequests = [];
  g.App = {
    BHasCurrentUser: () => true,
    BIsInFamilyGroup: () => true,
    BIsOfflineMode: () => false,
    GetCurrentUser: () => ({
      strSteamID: steamId(ME),
      rgFamilyGroupMembers: [{ accountid: ME }, { accountid: 20 }],
    }),
  };
  g.friendStore = {
    GetFriendState: () => ({ persona: { m_strPlayerName: "anna" }, nickname: "Аня" }),
  };
  g.appStore = {
    allApps: [
      overview(1),
      overview(2),
      overview(3, { BIsBorrowed: () => true, owner_account_id: 20 }),
      overview(4, { app_type: 8192 }),
      overview(5, { visible_in_game_list: false }),
    ],
    GetAppOverviewByAppID: (id: number) => g.appStore.allApps.find((a: any) => a.appid === id),
  };
  g.SteamClient = {
    FamilySharing: {
      GetAvailableLenders: async (id: number) =>
        (lenders[id] ?? []).map((account) => ({ steamid: steamId(account) })),
    },
    Apps: {
      RegisterForAppDetails: (id: number, callback: (d: unknown) => void) => {
        registered++;
        detailRequests.push(id);
        // Steam may answer before the registration has returned
        if (details[id]) callback(details[id]);
        return { unregister: () => registered-- };
      },
      RegisterForAppOverviewChanges: (callback: () => void) => {
        overviewCallback = callback;
        registered++;
        return { unregister: () => registered-- };
      },
    },
  };
});

// Taken before any test replaces the timers
const { setTimeout: realSetTimeout } = globalThis;
const settle = () => new Promise((resolve) => realSetTimeout(resolve, 5));
// Registrations end on a later tick, which must not leak into the next test
afterEach(settle);

test("reads games, members and account IDs", async () => {
  assert.deepEqual(await readSnapshot(), {
    accountId: ME,
    members: [{ id: 20, name: "anna", nickname: "Аня" }],
    games: [
      { appid: 1, mine: true, lenders: [ME], excluded: false, free: false },
      { appid: 2, mine: true, lenders: [], excluded: true, free: false },
      { appid: 3, mine: false, lenders: [20], excluded: false, free: false },
    ],
  });
  assert.deepEqual(detailRequests, [1, 2], "details are only read for own games");
});

test("counts a game as free by its license, or by its flag when excluded", async () => {
  const free = async (bIsExcludedFromSharing: boolean, bIsFreeApp: boolean, flags: number) => {
    details[1] = { bIsExcludedFromSharing, bIsFreeApp, eAppOwnershipFlags: flags };
    return (await readSnapshot())!.games[0]!.free;
  };
  assert.equal(await free(false, false, 2051), true, "Call to Arms");
  assert.equal(await free(true, true, 2049), true, "Counter-Strike 2");
  assert.equal(await free(false, true, 2049), false, "PUBG, which can be shared");
  assert.equal(await free(true, false, 2049), false, "DayZ");
});

test("returns null when offline, outside a family, or without a member's name", async () => {
  g.App.BIsOfflineMode = () => true;
  assert.equal(await readSnapshot(), null);
  g.App.BIsOfflineMode = () => false;
  g.App.BIsInFamilyGroup = () => false;
  assert.equal(await readSnapshot(), null);
  g.App.BIsInFamilyGroup = () => true;
  g.friendStore.GetFriendState = () => ({ persona: { m_strPlayerName: "" } });
  assert.equal(await readSnapshot(), null);
});

test("returns null when one lender request fails", async (t) => {
  t.mock.method(console, "debug", () => {});
  const get = g.SteamClient.FamilySharing.GetAvailableLenders;
  g.SteamClient.FamilySharing.GetAvailableLenders = (id: number) =>
    id === 3 ? Promise.reject(new Error("boom")) : get(id);
  assert.equal(await readSnapshot(), null);
  await settle();
  assert.equal(registered, 0);
});

test("returns null when details do not arrive within 3 s, and leaves nothing registered", async (t) => {
  t.mock.method(console, "debug", () => {});
  t.mock.timers.enable({ apis: ["setTimeout"] });
  details[2] = undefined;
  const result = readSnapshot();
  for (let i = 0; i < 20; i++) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
  t.mock.timers.tick(3000);
  assert.equal(await result, null);
  t.mock.timers.tick(1);
  assert.equal(registered, 0);
});

test("unregisters every details callback", async () => {
  await readSnapshot();
  await settle();
  assert.equal(registered, 0);
});

test("becomes ready only with user, library and stored collections", async () => {
  let ready = false;
  const stored = new Map();
  g.App.BHasCurrentUser = () => false;
  const { allApps } = g.appStore;
  g.appStore.allApps = [];
  g.collectionStore = { collectionsFromStorage: undefined };
  const wait = waitUntilReady(1).then(() => (ready = true));
  const isReady = async () => (await settle(), await settle(), ready);
  assert.equal(await isReady(), false);
  g.App.BHasCurrentUser = () => true;
  assert.equal(await isReady(), false);
  g.appStore.allApps = allApps;
  assert.equal(await isReady(), false);
  g.collectionStore.collectionsFromStorage = stored;
  assert.equal(await isReady(), false);
  stored.set("favorite", {});
  await wait;
});

test("changes games and name of a collection in one save", async () => {
  let saves = 0;
  const c = {
    id: "uc-1",
    displayName: "A",
    internalAddedList: new Set([1, 2]),
    Save: async () => void saves++,
  };
  g.collectionStore = {
    collectionsFromStorage: new Map([["uc-1", c]]),
    GetCollection: (id: string) => g.collectionStore.collectionsFromStorage.get(id),
  };
  await steamCollections.update("uc-1", "B", [2, 3]);
  assert.equal(saves, 1);
  assert.deepEqual(steamCollections.list(), [{ id: "uc-1", name: "B", appids: [2, 3] }]);
});

test("creates a collection from app IDs and returns its ID", async () => {
  const created: unknown[] = [];
  g.collectionStore = {
    NewUnsavedCollection: (name: string, filter: unknown, apps: { appid: number }[]) => ({
      id: "uc-9",
      Save: async () => void created.push([name, filter, apps.map((a) => a.appid)]),
    }),
  };
  await steamCollections.create("A", [1, 3], (id) => created.push(id));
  assert.deepEqual(created, ["uc-9", ["A", undefined, [1, 3]]], "the ID is reported before saving");
});

test("treats system and partner names as reserved", () => {
  g.collectionStore = {
    BIsSystemCollectionName: (n: string) => n === "Favorites",
    BIsPartnerCollectionName: (n: string) => n === "EA Play",
  };
  const reserved = ["Favorites", "EA Play", "A"].map((n) => steamCollections.isReservedName(n));
  assert.deepEqual(reserved, [true, true, false]);
});

test("reports library and family changes, and nothing after unsubscribing", (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let calls = 0;
  const unsubscribe = onLibraryChange(() => calls++);
  overviewCallback();
  assert.equal(calls, 0, "nothing relevant changed");
  g.appStore.allApps.push(overview(6));
  overviewCallback();
  assert.equal(calls, 1);
  g.friendStore.GetFriendState = () => ({ persona: { m_strPlayerName: "renamed" } });
  t.mock.timers.tick(60_000);
  assert.equal(calls, 2);
  t.mock.timers.tick(30 * 60_000);
  assert.equal(calls, 3, "a full check runs every 30 minutes");
  unsubscribe();
  assert.equal(registered, 0);
  t.mock.timers.tick(60 * 60_000);
  assert.equal(calls, 3);
});
