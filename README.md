# <img src="static/icons/icon.svg" width="32" height="32" alt=""> Mute Tabs

A Firefox extension that keeps new tabs quiet until you want to hear them. New tabs are muted
automatically, in normal and private windows as you choose, except on the websites you list: whole domains,
all their subdomains, or local development servers on `localhost`, either on every port or just one.
The toolbar button mutes every tab at once and remembers which ones it muted, so pressing it again unmutes
only those and tabs you muted yourself stay muted. Optional keyboard shortcuts do the same, and also mute or
unmute the active tab.

## Features

- **Auto-mute new tabs**, with separate switches for normal and private windows (both on by default).
  Private tabs are only affected once the extension is allowed to run in private windows. With both off,
  the options page warns that nothing is muted and "Allow sound on new localhost tabs" cannot be changed.
- **Auto-mute exceptions**: list websites on the options page where auto-mute does not apply. `example.com`
  matches that website with or without `www.`, `*.example.com` also matches every subdomain. Local addresses
  may name a port: `localhost` matches every port, `localhost:3000` only that one. A wildcard for a
  whole top-level domain, such as `*.com`, is refused. "Allow sound on new localhost tabs" (off by default) adds every
  local address at once: `localhost`, `*.localhost`, `127.0.0.0/8` and `[::1]`, on any port. A tab that
  auto-mute muted is unmuted when it opens or navigates to a listed website, and is not muted again when it
  leaves. Adding a website also unmutes auto-muted tabs that are already open on it. Tabs you muted yourself
  stay muted, and while "mute all" is active exceptions wait until it is restored. Exceptions also apply in
  private windows unless you turn that off, "Allow sound on new localhost tabs" included; the switch can be changed while
  private tabs are auto-muted.
- **Container exceptions**: right-click a tab in a Firefox container (such as one from Multi-Account
  Containers) and choose "Allow sound in this container in new tabs". New tabs in that container then stay
  unmuted, whatever their address, and auto-muted tabs already open in it are unmuted. "Mute new tabs in this
  container again" takes it back. Only the item that applies shows: elsewhere than macOS it follows the tab you
  right-click, and on macOS, where Firefox cannot change a menu while it is open, it follows the active tab, so
  on another tab it may show the item that does nothing there. Containers are listed in the exceptions table with
  a container icon, by number ("Container 3"): their names need the `contextualIdentities` permission, which
  Firefox does not allow as optional and which switches containers on for everyone, so the extension does not ask
  for it. Container ids differ between Firefox profiles, so container exceptions are kept per device in
  `storage.local` and not synced. A container you delete stays in the table until you remove it. Container
  exceptions need no tab access, and like the website exceptions they wait while "mute all" is active.
- **Tab menu**: right-click a tab and choose "Mute Tabs" › "Allow sound on this website in new tabs" to add its
  website to the exceptions. In normal windows it adds the website whether or not the tab is muted and whatever
  the auto-mute settings are. On a website that is itself an exception the item reads "Mute new tabs on this website again"
  instead, and removes it. It removes only an exception that is exactly the website, as the add item would
  have written it (`www.`, and ports other than a local host's, make no difference); a wildcard such as
  `*.example.com` is never removed from the menu, nor is `localhost` for a tab on `localhost:3000`. Below it,
  "Allow sound on this website and all subdomains in new tabs" adds a wildcard for the tab's website, such as
  `*.news.example.com` for a tab on `news.example.com`; exceptions it covers, such as `finance.news.example.com`
  added before, stay in the list. Where exactly that wildcard is an exception the item reads "Mute new tabs on this website
  and all subdomains again", and removes the wildcard together with every exception for the website or its
  subdomains (a local wildcard with a port, such as `*.app.localhost:3000`, only those on that port). A broader
  wildcard such as `*.example.com` stays. The item is greyed out for IP addresses and for single-label hosts such
  as `localhost`. A separator sets the container items apart. One item of each pair always shows in the
  "Mute Tabs" submenu, those that do not apply greyed out. The website items need tab access: without it they
  read "… (needs tab access)", and clicking one asks Firefox for that access first, then adds the website once
  it is granted; the items return to their usual titles as soon as access is granted, wherever that happens.
  With tab access, elsewhere than macOS a website item is greyed out on a page that is not a website or on a
  website covered only by a broader exception. On macOS it follows the active tab, like the
  container item, and on another tab it may show an item that does nothing there. When no item applies,
  the submenu does not show. A switch in the
  website exceptions on the options page hides it and the container items. On macOS that switch starts off, as
  Firefox's native context menus there can leave dead copies of the items in the tab menu. The submenu does not
  show in private windows, so nothing from private browsing is saved or synced (Firefox, too, keeps site
  permissions set there for the session only); exceptions can still be typed on the options page.
- **Toggle the active tab**: `Alt+K` once keyboard shortcuts are turned on.
- **Toggle all tabs**: `Alt+Shift+K` once keyboard shortcuts are turned on, or the toolbar button. The first press mutes every
  unmuted tab and remembers which ones it muted. The second press unmutes only those, so tabs you had muted
  yourself stay muted. Closed tabs and tabs you unmute by hand are dropped from the list, and the list is
  cleared when Firefox restarts. While active, the toolbar button shows how many tabs it will restore; it
  briefly shows 0 when there was nothing to mute. With tab access granted (see the options page), clicking
  the button while it shows a number opens a list of those tabs instead: click a tab to switch to it, unmute
  tabs one by one, or choose "Unmute all". Without tab access, and with the shortcut, it unmutes them all at once.

Keyboard shortcuts are off after install: check them on the options page and turn on "Use keyboard
shortcuts"; they can be changed once they are on. Turning them off again keeps them, so they come back as they were, but Firefox
stops reserving their keys meanwhile. The switch is per device, like the shortcuts themselves, and setting a
shortcut in Firefox's own shortcut page turns it on.

Shortcuts can be changed on the extension's options page, or under
*about:addons → ⚙ → Manage Extension Shortcuts*. The options page records the key as your keyboard layout
types it, and refuses a shortcut the other command already uses.

Settings are kept in `storage.sync`, so they follow Firefox Sync when it is on; container exceptions are the
exception, see above. Turn off *Sync settings across devices* on the options page to keep them on this device
only, in `storage.local`. Turning it back on takes the synced settings; this device's are uploaded only if
nothing has been synced yet. Texts are in
`static/_locales/`; English is the only translation so far.

Supports Firefox 153 ESR and newer on desktop (Windows, macOS, Linux). Firefox for Android is not supported: it
has no tab context menu, keyboard shortcuts or window API, which the extension relies on. The extension needs only the `storage` and `menus` permissions, neither of which shows a prompt. Adding the first
auto-mute exception asks for the optional `tabs` permission ("Access browser tabs"), which lets it read tab
addresses; without it the exceptions do nothing. Turning on "Allow sound on new localhost tabs" asks for the same permission. The extension collects no data, and its content security
policy blocks every network request from its own pages.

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

Classic:

![Mute Tabs options page in the Classic look: auto-mute switches for normal and private windows, the website and container exceptions with folded instructions, the localhost and tab menu options, and a table of websites and containers whose icons tell a container from a website and whether an address is plain ASCII or has letters from other alphabets, the keyboard shortcuts with their on/off switch, the Appearance choices of theme and style as cards with a small picture of each, and the Sync settings switch](docs/screenshots/options-light.png)

Nova:

![Mute Tabs options page in the Nova look: the same settings on white cards with violet checkboxes and rounded, outlined buttons](docs/screenshots/options-nova-light.png)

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
