import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { CollectionKey } from "../frontend/assign.ts";
import {
  applyCollections,
  type CollectionApi,
  type IdStore,
  isNameTaken,
  type StoredCollection,
} from "../frontend/collections.ts";
import { DEFAULT_NAMES } from "../frontend/names.ts";
import { createIdStore, getNames, setNames } from "../frontend/settings.ts";
import { FakeCollections, fakeLocalStorage } from "./fakes.ts";

const contentsOf = (
  shared: number[],
  notShared: number[],
  members: Record<number, number[]> = {},
) =>
  new Map<CollectionKey, number[]>([
    ["shared", shared],
    ["notShared", notShared],
    ...Object.entries(members).map(([id, apps]) => [`member:${Number(id)}`, apps] as const),
  ]);
const namesOf = (shared: string, notShared: string, members: Record<number, string> = {}) =>
  new Map<CollectionKey, string>([
    ["shared", shared],
    ["notShared", notShared],
    ...Object.entries(members).map(([id, name]) => [`member:${Number(id)}`, name] as const),
  ]);

let steam: FakeCollections;
let ids: IdStore;
beforeEach(() => {
  steam = new FakeCollections();
  const stored = new Map<CollectionKey, string>();
  ids = { get: (key) => stored.get(key), set: (key, id) => void stored.set(key, id) };
});

const apply = (contents: Map<CollectionKey, number[]>, names: Map<CollectionKey, string>) =>
  applyCollections(steam, ids, contents, names);
const byKey = (key: CollectionKey) => steam.list().find((c) => c.id === ids.get(key));

test("creates missing collections, but none for a member without games", async () => {
  const r = await apply(
    contentsOf([1], [2], { 20: [3], 30: [] }),
    namesOf("A", "B", { 20: "C", 30: "D" }),
  );
  assert.deepEqual(r, { saved: 3, conflicts: [] });
  assert.deepEqual(byKey("shared"), { id: ids.get("shared"), name: "A", appids: [1] });
  assert.deepEqual(byKey("member:20")?.appids, [3]);
  assert.equal(ids.get("member:30"), undefined);
  assert.equal(steam.list().length, 3);
});

test("saves nothing when only the order of games differs", async () => {
  const names = namesOf("A", "B");
  await apply(contentsOf([1, 2], [3]), names);
  assert.deepEqual(await apply(contentsOf([2, 1], [3]), names), { saved: 0, conflicts: [] });
});

test("updates games and name in one save and keeps the ID", async () => {
  await apply(contentsOf([1], [2]), namesOf("A", "B"));
  const id = ids.get("shared");
  const r = await apply(contentsOf([1, 5], [2]), namesOf("A2", "B"));
  assert.deepEqual(r, { saved: 1, conflicts: [] });
  assert.deepEqual(byKey("shared"), { id, name: "A2", appids: [1, 5] });
});

test("replaces a game when the number of games stays the same", async () => {
  await apply(contentsOf([1], [2]), namesOf("A", "B"));
  await apply(contentsOf([9], [2]), namesOf("A", "B"));
  assert.deepEqual(byKey("shared")?.appids, [9]);
});

test("empties an existing member collection", async () => {
  const names = namesOf("A", "B", { 20: "C" });
  await apply(contentsOf([1], [2], { 20: [3] }), names);
  await apply(contentsOf([1], [2], { 20: [] }), names);
  assert.deepEqual(byKey("member:20")?.appids, []);
});

test("leaves a foreign collection with a wanted name alone", async () => {
  const foreign = steam.addForeign("a", [7]);
  const r = await apply(contentsOf([1], [2]), namesOf("A", "B"));
  assert.deepEqual(r, { saved: 1, conflicts: ["A"] });
  assert.deepEqual(
    steam.list().find((c) => c.id === foreign.id),
    foreign,
  );
  assert.equal(ids.get("shared"), undefined);
});

test("remembers a new collection even when saving it fails", async () => {
  const create = steam.create.bind(steam);
  steam.create = async (...args) => {
    await create(...args);
    throw new Error("disk full");
  };
  await assert.rejects(apply(contentsOf([1], [2]), namesOf("A", "B")));
  steam.create = create;
  assert.deepEqual((await apply(contentsOf([1], [2]), namesOf("A", "B"))).conflicts, []);
});

test("does not create a collection under a reserved name", async () => {
  steam.reserved.add("A");
  assert.deepEqual((await apply(contentsOf([1], [2]), namesOf("A", "B"))).conflicts, ["A"]);
});

test("keeps the old name but updates games when the new name is taken", async () => {
  await apply(contentsOf([1], [2]), namesOf("A", "B"));
  steam.addForeign("Taken", [7]);
  const r = await apply(contentsOf([1, 5], [2]), namesOf("Taken", "B"));
  assert.deepEqual(r, { saved: 1, conflicts: ["Taken"] });
  assert.equal(byKey("shared")?.name, "A");
  assert.deepEqual(byKey("shared")?.appids, [1, 5]);
});

test("swaps the names of two own collections", async () => {
  await apply(contentsOf([1], [2]), namesOf("A", "B"));
  const before = [ids.get("shared"), ids.get("notShared")];
  const r = await apply(contentsOf([1], [2]), namesOf("B", "A"));
  assert.deepEqual(r.conflicts, []);
  assert.deepEqual([ids.get("shared"), ids.get("notShared")], before);
  assert.deepEqual([byKey("shared")?.name, byKey("notShared")?.name], ["B", "A"]);
});

test("creates a deleted collection again", async () => {
  await apply(contentsOf([1], [2]), namesOf("A", "B"));
  steam.remove(ids.get("shared")!);
  assert.equal((await apply(contentsOf([1], [2]), namesOf("A", "B"))).saved, 1);
  assert.deepEqual(byKey("shared")?.appids, [1]);
});

test("does not touch or replace the collection of a member who left", async () => {
  await apply(contentsOf([1], [2], { 20: [3] }), namesOf("A", "B", { 20: "C" }));
  const left = byKey("member:20");
  const r = await apply(contentsOf([1], [2], { 30: [4] }), namesOf("A", "B", { 30: "c" }));
  assert.deepEqual(r, { saved: 0, conflicts: ["c"] });
  assert.deepEqual(byKey("member:20"), left);
});

test("ignores own collections when checking whether a name is taken", () => {
  const own: StoredCollection = steam.addForeign("Mine", []);
  const api: CollectionApi = steam;
  assert.equal(isNameTaken(api, new Set([own.id]), "mine"), false);
  assert.equal(isNameTaken(api, new Set(), " MINE "), true);
});

test("keeps collection IDs of different accounts apart", () => {
  fakeLocalStorage();
  createIdStore(1).set("shared", "x");
  assert.equal(createIdStore(1).get("shared"), "x");
  assert.deepEqual(createIdStore(1).all(), new Set(["x"]));
  assert.equal(createIdStore(2).get("shared"), undefined);
});

test("falls back to default names until some are stored", () => {
  fakeLocalStorage();
  assert.deepEqual(getNames(), DEFAULT_NAMES);
  const names = { shared: "a", notShared: "b", memberFormat: "{name}" };
  setNames(names);
  assert.deepEqual(getNames(), names);
});

test("treats damaged settings as missing", () => {
  fakeLocalStorage();
  localStorage.setItem("family-collections:names", "{oops");
  localStorage.setItem("family-collections:ids:1", "null");
  assert.deepEqual(getNames(), DEFAULT_NAMES);
  assert.deepEqual(createIdStore(1).all(), new Set());
});
