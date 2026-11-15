# mutetabs

Mute tabs in Firefox with keyboard shortcut support.

## Features

- **Auto-mute new tabs**, with separate switches for normal and private windows (both on by default).
  Private tabs are only affected once the extension is allowed to run in private windows.
- **Auto-mute exceptions**: list sites on the options page where auto-mute does not apply. `example.com`
  matches that site with or without `www.`, `*.example.com` also matches every subdomain. A tab that
  auto-mute muted is unmuted when it opens or navigates to a listed site, and is not muted again when it
  leaves. Tabs you muted yourself stay muted.
- **Toggle the active tab**: `Alt+Shift+M` by default.
- **Toggle all tabs**: `Alt+Shift+A` by default. The first press mutes every
  unmuted tab and remembers which ones it muted. The second press unmutes only those, so tabs you had muted
  yourself stay muted. Closed tabs and tabs you unmute by hand are dropped from the list, and the list is
  cleared when Firefox restarts.

Shortcuts can be changed on the extension's options page, or under
*about:addons → ⚙ → Manage Extension Shortcuts*.

Supports Firefox 153 ESR and newer. The extension needs only the `storage` permission. Adding the first
auto-mute exception asks for the optional `tabs` permission ("Access browser tabs"), which lets it read tab
addresses; without it the exceptions do nothing. The extension collects no data.

## Development

The source is TypeScript in `src/`, bundled by esbuild into `dist/` together with the files in `static/`.

### Node setup

The project uses Node 26 (see `.node-version`); any version from 22.18 works. With
[fnm](https://github.com/Schniz/fnm):

```sh
sudo pacman -S fnm                                    # or see the fnm README for other systems
echo 'eval "$(fnm env --use-on-cd --shell zsh)"' >> ~/.zshrc
# fish: echo 'fnm env --use-on-cd --shell fish | source' > ~/.config/fish/conf.d/fnm.fish
fnm install                                           # in the repo: installs the version in .node-version
npm ci
```

### Scripts

| Command           | Does                                                                     |
| ----------------- | ------------------------------------------------------------------------ |
| `npm run build`   | Type-check, then bundle into `dist/`                                     |
| `npm run watch`   | Rebuild `dist/` on every change                                          |
| `npm test`        | Unit tests (Node's built-in test runner, run straight from `.ts`)        |
| `npm run lint`    | Build, then `web-ext lint`                                               |
| `npm start`       | Build, then open Firefox with a temporary profile and the extension      |
| `npm run package` | Build, then create the AMO upload zip in `web-ext-artifacts/`            |

Run `npm run watch` in one terminal and `npm start` in another for live reloading. To try another Firefox,
for example ESR: `npx web-ext run --source-dir dist --firefox=/path/to/firefox`.

### Testing locally in Firefox

**Temporary add-on in your own Firefox** (no signing needed):

1. `npm run build`
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `dist/manifest.json`.
4. After code changes, rebuild (or keep `npm run watch` running) and click **Reload** on the add-on's card.

The add-on is removed when Firefox restarts. Click **Inspect** on its card to open the background script
console. Shortcuts can be checked or rebound at `about:addons` → gear icon → **Manage Extension Shortcuts**.

**With `web-ext`** (fresh profile, reloads automatically):

```sh
npm run watch     # terminal 1
npm start         # terminal 2
```

To use an existing profile instead, close Firefox first, then:
`npx web-ext run --source-dir dist --firefox-profile=<name> --keep-profile-changes`.

**Keeping it installed:** release Firefox only accepts signed add-ons permanently. Either upload the
`npm run package` zip to AMO as an unlisted add-on to get it signed, or use Developer Edition/Nightly with
`xpinstall.signatures.required` set to `false` in `about:config` and install the zip.

### Building from source (for AMO review)

The submitted package is generated code, so AMO reviewers need the source and these steps. Any OS with
Node 22.18 or newer and npm works:

```sh
npm ci
npm run build
```

`dist/` then holds exactly the files in the package. esbuild bundles without minification.

## Licence

GPL-3.0, see [LICENSE](LICENSE).
