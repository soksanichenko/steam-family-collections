# Family Collections

A [Millennium](https://steambrew.app/) plugin for Steam that keeps your library collections in step with your Steam Family library.

Steam can filter your library by "shared", but it can't tell you who a game comes from, or which of your own games the family can't use. This plugin answers both with ordinary collections in the library list:

| Collection        | Default name       | Content                                                                |
| ----------------- | ------------------ | ---------------------------------------------------------------------- |
| One per member    | `Family: {name}`   | Every game the member can lend, even if you or someone else has it too |
| Yours, shared     | `Mine: shared`     | Your own games that the family can use                                 |
| Yours, not shared | `Mine: not shared` | Your own games that the family can't use                               |

## Features

- Updates the collections when your library or family changes
- Custom names, with a live preview and a check for names that are already taken
- Never touches collections it didn't create
- Saves only what changed, so Steam Cloud isn't flooded
- Works with Steam's local data only: the plugin makes no web requests of its own

## Requirements

- Steam for desktop with [Millennium](https://steambrew.app/). Tested with Millennium 3.8 beta on Windows.
- Membership in a Steam Family

## Installation

1. Download `family-collections.star` from the [latest release](https://github.com/soksanichenko/steam-family-collections/releases/latest).
2. Copy it to the `millennium/plugins` folder inside your Steam folder.
3. Enable **Family Collections** in Millennium's settings. If it isn't listed, restart Steam first.
4. Restart Steam. The collections appear a few seconds after the library has loaded.

To update, replace the file and restart Steam.

## Settings

Open the plugin's page in Millennium, change the names and press **Apply**. Existing collections are renamed, not recreated.

The name for family members is a format. It needs at least one placeholder:

| Placeholder  | Value                                                        |
| ------------ | ------------------------------------------------------------ |
| `{name}`     | Steam profile name                                           |
| `{nickname}` | Nickname you gave them, or the profile name if there is none |

If two members end up with the same name, their account IDs are added. When a member changes their profile name, their collection follows.

## Good to know

- **Changes by hand are undone.** Games you add or remove in the plugin's collections are reset at the next sync, and a deleted collection is created again. Disable the plugin before you delete its collections.
- **Free games** that Steam doesn't share are in neither of your own collections, since everyone can get them. In rare cases Steam's data doesn't tell such a game apart, and it ends up in `Mine: shared`.
- **Only games count.** Software, soundtracks, demos and tools are left out as far as Steam labels them correctly.
- **Removals take about 30 seconds longer** than additions, because the plugin checks twice before it removes a game.
- **A new owner** of a game that is already in your library can take up to 30 minutes to show up.
- **When a member leaves the family,** their collection stays as it is.
- **Use it on one computer.** The plugin remembers which collections are its own on that computer only. On a second one it finds the names taken.

## Troubleshooting

The bottom line of the plugin's page shows the result of the last sync.

| Message                                                            | Meaning                                                                                                                                                                                  |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Names taken by other collections: ...`                            | Pick other names, or rename or delete the listed collections. If they came from this plugin, for example after Steam's browser data was cleared, delete them and they are created again. |
| `Not synced: Steam is offline, not in a family, or still loading.` | Some data is missing. The plugin tries again every minute.                                                                                                                               |
| `Not synced: No games from family members found.`                  | Nobody shares a game, or Steam is still loading the family library.                                                                                                                      |
| `Not synced: The family library is still changing.`                | Two checks gave different results, so nothing was removed. The plugin tries again.                                                                                                       |

A Steam update can change the client functions the plugin relies on. If collections stop updating after one, please open an issue with your Steam and Millennium versions.

## Development

You need [Node.js](https://nodejs.org/) 24.

```sh
corepack pnpm install
corepack pnpm test    # unit tests
corepack pnpm check   # types, lint and formatting
corepack pnpm build   # .millennium/family-collections.star
```

See [docs/architecture.md](docs/architecture.md) for how the plugin works and what it relies on in Steam.

### Releases

Every push to `main` that changes the plugin or its dependencies is released automatically. The patch number goes up by one, unless `version` in `millennium.toml` was set to a version without a release. Release notes come from the subjects of `feat`, `fix` and `perf` commits.

## License

[MIT](LICENSE)

This project is not affiliated with Valve or Millennium.
