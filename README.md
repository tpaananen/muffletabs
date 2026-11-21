# <img src="static/icons/icon.svg" width="32" height="32" alt=""> Mute Tabs

A Firefox extension that keeps new tabs quiet until you want to hear them. New tabs are muted
automatically, in normal and private windows as you choose, except on the websites you list: whole domains,
all their subdomains, or local development servers on `localhost`, either on every port or just one.
The toolbar button mutes every tab at once and remembers which ones it muted, so pressing it again unmutes
only those and tabs you muted yourself stay muted. Optional keyboard shortcuts do the same, and also mute or
unmute the active tab.

## Features

- **Auto-mute new tabs**: new tabs are muted automatically, with separate switches for normal and private
  windows (both on by default). Private windows require the extension to be allowed to run in them.
- **Website exceptions**: websites listed on the options page are not auto-muted. `example.com` matches the
  website with or without `www.`, `*.example.com` also matches its subdomains, and local addresses may include
  a port, such as `localhost:3000`. "Allow sound on new localhost tabs" adds every local address at once. An
  auto-muted tab is unmuted when it opens a listed website; tabs muted manually stay muted.
- **Container exceptions**: new tabs in a chosen Firefox container stay unmuted. Containers are added and
  removed from the tab context menu and are stored per device, as container ids differ between profiles.
- **Tab menu**: the "Mute Tabs" submenu in the tab context menu adds or removes the tab's website, the website
  with all its subdomains, or the tab's container as an exception. It is not shown in private windows and can be
  hidden on the options page. A greyed-out item says why when it can. On macOS the menu cannot change
  once open, so the container items follow every tab in the window rather than the right-clicked one.
- **Mute or unmute the active tab**: `Alt+K`.
- **Mute or unmute all tabs**: `Alt+Shift+K` or the toolbar button. The first press mutes every unmuted tab;
  the second unmutes only the tabs it muted. While active, the button shows how many tabs will be restored and,
  with tab access, opens a list of them.

Keyboard shortcuts are off after install. They can be turned on and changed on the options page, or under
*about:addons → ⚙ → Manage Extension Shortcuts*.

Settings are stored in `storage.sync` and follow Firefox Sync; syncing can be turned off on the options page.
Container exceptions are always stored locally. Translations are in `static/_locales/`; English is currently
the only language.

Supports Firefox 153 ESR and newer on desktop (Windows, macOS, Linux). Firefox for Android is not supported.
The extension requires only the `storage` and `menus` permissions. Exceptions require the optional `tabs`
permission to read tab addresses, which is requested when first needed. The extension collects no data, and
its content security policy blocks all network requests from its own pages.

## Options page

Open it from *about:addons → Mute Tabs → Preferences*. Under *Appearance*, its **Theme** is Automatic (the
default), which follows Firefox's *Website appearance* setting, or always Light or Dark. Its **Style** is one
of two looks:

- **Automatic** (the default): Nova from Firefox 157, when Nova became the default, and Classic before it.
  Firefox does not tell extensions whether Nova is on (`browser.nova.enabled`), so Automatic goes by version.
  If you have switched Nova on or off yourself, pick the matching look.
- **Nova**: like Firefox's Nova redesign.
- **Classic**: like Firefox's settings page before the Nova redesign.

Both choices sync with the other settings. Automatic is worked out on each device from its own Firefox
version and appearance setting.

The image below cycles through the Classic and Nova looks in light and dark, with and without tab access:

![Mute Tabs options page, cycling through the Classic and Nova looks in light and dark themes, then the same without tab access: auto-mute switches for normal and private windows, the website and container exceptions with a table of websites and containers, the localhost and tab menu options, the keyboard shortcuts with their on/off switch, the Appearance choices of theme and style, and the Sync settings switch](docs/screenshots/options.webp)

Without the optional `tabs` permission, exceptions cannot work. The page then shows a "Tab access needed"
section with a button to allow it, and a note in the exceptions.

More screenshots, including dark mode and the page without tab access: [docs/screenshots](docs/screenshots/), which also explains how
to update them with `npm run screenshots`.

## Development

The source is TypeScript in `src/`, bundled by esbuild into `dist/` together with the files in `static/`.
The version lives only in `package.json`; the build writes it into `dist/manifest.json`. `tsconfig.json`
covers the extension code and `test/tsconfig.json` the tests, which also see Node's types. GitHub Actions
runs the tests and `npm run lint` on every push and pull request.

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

`.npmrc` sets `strict-allow-scripts`, so the install fails when a dependency has an install script that
`allowScripts` in `package.json` does not cover. Review it with `npm approve-scripts` or `npm deny-scripts`.

### Scripts

| Command                  | Does                                                                     |
| ------------------------ | ------------------------------------------------------------------------ |
| `npm run build`          | Type-check, then bundle into `dist/`                                     |
| `npm run watch`          | Rebuild `dist/` and type-check on every change                           |
| `npm test`               | Unit tests (Node's built-in test runner, run straight from `.ts`)        |
| `npm run format`         | Format and apply safe lint fixes with Biome                              |
| `npm run lint`           | Biome check, build, then `web-ext lint`                                  |
| `npm start`              | Build, then open Firefox with a temporary profile and the extension      |
| `npm run package`        | Build, then create the AMO upload zip in `web-ext-artifacts/`            |
| `npm run package:source` | Zip the committed source for AMO into `web-ext-artifacts/`               |
| `npm run release`        | Both AMO uploads: source zip and add-on zip (needs a clean working tree) |
| `npm run screenshots`    | Build, then retake the screenshots in `docs/screenshots/`                |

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

The submitted package is generated code, so AMO reviewers need the source and these steps.

**Environment:** AMO's default build environment works (Ubuntu 24.04, Node 24, npm 11). Any OS with
Node 22.18 or newer, npm and Bash does; development uses Node 26 (`.node-version`). No other tools are
needed, and all build tools are open source npm packages pinned in `package-lock.json`.

**Build:** from the source root, run

```sh
./build.sh
```

It runs `npm ci` and `npm run package`: a type-check, the esbuild bundle (no minification) of `src/`
together with `static/` into `dist/`, and the zip in `web-ext-artifacts/`. `dist/` then holds exactly the
files in the submitted package.

**Making the uploads:** from a clean, committed tree, run

```sh
./build_and_release.sh
```

It runs `npm ci` and `npm run release`, which writes both files to `web-ext-artifacts/`, then lists them:

- `mutetabs-<version>-source.zip`, the source (`npm run package:source`: `git archive` of `HEAD`)
- `mute_tabs-<version>.zip`, the add-on (`npm run package`: `web-ext build` of `dist/`, manifest at the zip root)

It refuses to run with uncommitted changes, so the source always matches the package built from the same
commit. `npm run release` does the same without the fresh `npm ci`. What to fill in on AMO is in
[docs/amo-listing.md](docs/amo-listing.md).

## Licence

GPL-3.0, see [LICENSE](LICENSE).
