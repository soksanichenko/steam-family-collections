import assert from "node:assert/strict";
import { test } from "node:test";
import { assignGames, type CollectionKey, type Game } from "../frontend/assign.ts";

const game = (appid: number, over: Partial<Game> = {}): Game => ({
  appid,
  mine: false,
  lenders: [],
  excluded: false,
  free: false,
  ...over,
});

test("sorts own and borrowed games", () => {
  const r = assignGames(
    [
      game(1, { mine: true, lenders: [10] }),
      game(2, { mine: true, excluded: true }),
      game(3, { mine: true, free: true }),
      game(4, { mine: true, free: true, excluded: true }),
      game(5, { lenders: [20, 30] }),
      game(6, { mine: true, lenders: [10, 20] }),
    ],
    [20, 30, 40],
  );
  assert.deepEqual(
    r,
    new Map<CollectionKey, number[]>([
      ["shared", [1, 6]],
      ["notShared", [2]],
      ["member:20", [5, 6]],
      ["member:30", [5]],
      ["member:40", []],
    ]),
  );
});
