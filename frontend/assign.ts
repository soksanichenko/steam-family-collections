export interface Game {
  appid: number;
  /** Owned by the user, as opposed to borrowed from a family member. */
  mine: boolean;
  /** Account IDs of everyone who can lend the game, possibly the user too. */
  lenders: number[];
  excluded: boolean;
  free: boolean;
}

export type CollectionKey = "shared" | "notShared" | `member:${number}`;

/** Decide which games belong in which collection. `memberIds` leaves out the user. */
export function assignGames(games: Game[], memberIds: number[]): Map<CollectionKey, number[]> {
  const idsOf = (matches: (game: Game) => boolean) => games.filter(matches).map((g) => g.appid);
  return new Map<CollectionKey, number[]>([
    ["shared", idsOf((g) => g.mine && !g.free && !g.excluded)],
    ["notShared", idsOf((g) => g.mine && !g.free && g.excluded)],
    ...memberIds.map((id) => [`member:${id}`, idsOf((g) => g.lenders.includes(id))] as const),
  ]);
}
