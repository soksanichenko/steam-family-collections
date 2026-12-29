# Architecture

## Parts

Plain functions decide what each collection should contain and be called. Only two adapters touch Steam, so everything else runs under `node --test`.

| File                                     | Responsibility                                               |
| ---------------------------------------- | ------------------------------------------------------------ |
| `frontend/assign.ts`                     | Which games belong in which collection                       |
| `frontend/names.ts`                      | Name formatting and validation                               |
| `frontend/collections.ts`                | Create, update and rename through an injected `CollectionApi` |
| `frontend/sync.ts`                       | One sync run, and grouping of triggers                       |
| `frontend/steam.ts`                      | Reads the library and implements `CollectionApi` for Steam   |
| `frontend/settings.ts`                   | Names and collection IDs in `localStorage`                   |
| `frontend/status.ts`                     | Result of the last sync, for the settings page               |
| `frontend/components/settings-panel.tsx` | Settings page                                                |
| `frontend/index.tsx`                     | Entry point, connects the parts                              |

Relative imports carry the `.ts` extension, so that Node can run the files without a build step.

## Sync

1. Wait until the user, the library and the stored collections are loaded.
2. Read all games, lenders and details of the user's own games.
3. If that would remove a game from a collection, wait 30 seconds and read again. Go on only if both reads agree.
4. Update existing collections, then create missing ones. Skip everything that is already right.

A sync runs at startup, when games, owners, member names or the offline state change, every 30 minutes, and after **Apply**. Triggers within 5 seconds are grouped, and runs never overlap. A skipped sync is tried again after a minute.

## Safety rules

Collections are the user's data and are synced to Steam Cloud. These rules must hold:

- **Only edit collections whose IDs the plugin stored.** IDs are kept per Steam account.
- **Never create a collection under a taken name.** Steam deletes existing collections with the same name when a new one is saved. Names are compared without case, as Steam does, and checked against the plugin's own collections too.
- **Incomplete data changes nothing.** One failed request, missing details or a missing member name skips the whole sync.
- **Store the ID before saving a new collection.** Steam keeps a collection in memory even if writing it fails.

## What the plugin uses in Steam

These are globals of the Steam client. They are undocumented and can change with any update. The plugin doesn't look up minified code.

| Need                          | Source                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------ |
| Games, own or borrowed        | `appStore.allApps`, `BIsOwned()`, `BIsBorrowed()`                              |
| Family members                | `App.GetCurrentUser().rgFamilyGroupMembers`                                    |
| Names and nicknames           | `friendStore.GetFriendState(accountId)`; names load on first use               |
| Who can lend a game           | `SteamClient.FamilySharing.GetAvailableLenders(appid)`                         |
| Own game excluded from sharing | `bIsExcludedFromSharing` in app details                                       |
| Free game                     | bit 2 of `eAppOwnershipFlags`, or `bIsFreeApp` on an excluded game             |
| Collections                   | `collectionStore`                                                              |
| Library changes               | `SteamClient.Apps.RegisterForAppOverviewChanges`                               |

### Free games

`bIsExcludedFromSharing` misses many free games, and `bIsFreeApp` alone is wrong both ways: it misses some free games, and it is set on some that can be shared because they were sold before. Combining both with the free license bit matched Steam's own list of shared games for all but 2 of 479 games in a test library.

### Why not Steam's dynamic collections

Their filters have no "mine" or "borrowed" condition, and the friend filter leaves out games that Steam borrows from that friend.

### Why not `FamilyGroups.GetSharedLibraryApps`

This server method returns owners and exclusion reasons in one answer, but calling it needs Steam's internal message classes. The local functions gave the same owners for every game in the test library and take under a second.
