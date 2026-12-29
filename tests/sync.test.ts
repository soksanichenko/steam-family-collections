import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Game } from "../frontend/assign.ts";
import { DEFAULT_NAMES } from "../frontend/names.ts";
import { createIdStore } from "../frontend/settings.ts";
import { createScheduler, runSync, type Snapshot } from "../frontend/sync.ts";
import { FakeCollections, fakeLocalStorage } from "./fakes.ts";

const own: Game = { appid: 1, mine: true, lenders: [10], excluded: false, free: false };
const borrowed: Game = { appid: 2, mine: false, lenders: [20], excluded: false, free: false };
const snapshot = (games: Game[]): Snapshot => ({
  accountId: 10,
  members: [{ id: 20, name: "anna" }],
  games,
});

let steam: FakeCollections;
beforeEach(() => {
  steam = new FakeCollections();
  fakeLocalStorage();
});
const sync = (read: () => Promise<Snapshot | null>, signal = new AbortController().signal) =>
  runSync(read, steam, createIdStore, () => DEFAULT_NAMES, signal, 1);
/** A reader that returns the given snapshots in turn. */
const reads =
  (...snapshots: Snapshot[]) =>
  async () =>
    snapshots.shift() ?? null;

test("saves the expected collections", async () => {
  const status = await sync(async () => snapshot([own, borrowed]));
  assert.deepEqual(status, { state: "ok", result: { saved: 3, conflicts: [] } });
  assert.deepEqual(
    steam.list().map(({ name, appids }) => [name, appids]),
    [
      ["Mine: shared", [1]],
      ["Mine: not shared", []],
      ["Family: anna", [2]],
    ],
  );
});

test("skips when the library data is incomplete", async () => {
  assert.equal((await sync(async () => null)).state, "skipped");
  assert.equal(steam.saves, 0);
});

test("skips when reading fails", async (t) => {
  t.mock.method(console, "error", () => {});
  const status = await sync(() => Promise.reject(new Error("boom")));
  assert.equal(status.state, "skipped");
  assert.equal(steam.saves, 0);
});

test("reports a failed save instead of throwing", async (t) => {
  t.mock.method(console, "error", () => {});
  steam.create = () => Promise.reject(new Error("boom"));
  assert.equal((await sync(async () => snapshot([own, borrowed]))).state, "skipped");
});

test("does not empty collections when no member lends a game", async () => {
  await sync(async () => snapshot([own, borrowed]));
  const before = steam.list();
  assert.equal((await sync(async () => snapshot([own]))).state, "skipped");
  assert.deepEqual(steam.list(), before);
});

const both: Game = { ...own, lenders: [10, 20] };

test("does not shrink collections while the family library is still loading", async () => {
  await sync(reads(snapshot([both, borrowed])));
  const before = steam.list();
  const status = await sync(reads(snapshot([both]), snapshot([both, borrowed])));
  assert.equal(status.state, "skipped");
  assert.deepEqual(steam.list(), before);
});

test("removes games once a second read confirms it", async () => {
  await sync(reads(snapshot([both, borrowed])));
  const status = await sync(reads(snapshot([both]), snapshot([both])));
  assert.equal(status.state, "ok");
  assert.deepEqual(steam.list().find((c) => c.name === "Family: anna")?.appids, [1]);
});

test("saves nothing once it is stopped", async () => {
  const controller = new AbortController();
  await sync(async () => {
    controller.abort();
    return snapshot([own, borrowed]);
  }, controller.signal);
  assert.equal(steam.saves, 0);
});

test("stops between two saves", async () => {
  const controller = new AbortController();
  const create = steam.create.bind(steam);
  steam.create = async (...args) => {
    await create(...args);
    controller.abort();
  };
  await sync(async () => snapshot([own, borrowed]), controller.signal);
  assert.equal(steam.saves, 1);
});

const flush = () => new Promise((resolve) => setImmediate(resolve));

test("groups triggers within the delay into one run", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let runs = 0;
  const scheduler = createScheduler(async () => runs++, 100);
  for (let i = 0; i < 5; i++) {
    scheduler.trigger();
    t.mock.timers.tick(10);
  }
  assert.equal(runs, 0);
  t.mock.timers.tick(100);
  assert.equal(runs, 1);
});

test("runs once more after triggers during a run", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const finish: (() => void)[] = [];
  const scheduler = createScheduler(() => new Promise<void>((r) => finish.push(r)), 100);
  scheduler.trigger();
  t.mock.timers.tick(100);
  scheduler.trigger();
  scheduler.trigger();
  t.mock.timers.tick(1000);
  assert.equal(finish.length, 1, "runs must not overlap");
  finish[0]!();
  await flush();
  t.mock.timers.tick(100);
  assert.equal(finish.length, 2);
  finish[1]!();
  await flush();
  t.mock.timers.tick(1000);
  assert.equal(finish.length, 2);
});

test("keeps working after a failed run", async (t) => {
  t.mock.method(console, "error", () => {});
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let runs = 0;
  const scheduler = createScheduler(async () => {
    runs++;
    throw new Error("boom");
  }, 100);
  scheduler.trigger();
  t.mock.timers.tick(100);
  await flush();
  scheduler.trigger();
  t.mock.timers.tick(100);
  assert.equal(runs, 2);
});

test("stop cancels a pending run, also one requested during a run", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let runs = 0;
  const pending = createScheduler(async () => runs++, 100);
  pending.trigger();
  pending.stop();
  t.mock.timers.tick(1000);
  assert.equal(runs, 0);

  let finish = () => {};
  const running = createScheduler(() => {
    runs++;
    return new Promise<void>((r) => (finish = r));
  }, 100);
  running.trigger();
  t.mock.timers.tick(100);
  running.trigger();
  running.stop();
  finish();
  await flush();
  t.mock.timers.tick(1000);
  assert.equal(runs, 1);
});
