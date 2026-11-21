# Developer guide

The source is TypeScript in `src/`, bundled by esbuild into `dist/` together with the files in `static/`.
The version lives only in `package.json`; the build writes it into `dist/manifest.json`. `tsconfig.json`
covers the extension code and `test/tsconfig.json` the tests, which also see Node's types. GitHub Actions
runs the tests and `npm run lint` on every push and pull request.

## Prerequisites

- Node 22.18 or newer (the project uses Node 26, see `.node-version`) and npm
- git
- Firefox 153 or newer, to try the add-on

All npm scripts except `npm run screenshots`, and the scripts in `scripts/`, are plain Node, so they work
the same on Linux, macOS and Windows. `npm run screenshots` runs `firefox` and `python3` directly, so on
Windows both must be on `PATH` under those names. `build.sh` and `build_and_release.sh` need Bash, see
[Building from source](#building-from-source-for-amo-review).

## Node setup

[fnm](https://github.com/Schniz/fnm) installs the Node version from `.node-version` and switches to it when
you enter the repo. Any other Node version manager, or the installer from nodejs.org, works too.

### Linux

Install fnm with your package manager, or with the install script from the fnm README:

```sh
sudo pacman -S fnm            # Arch
# brew install fnm            # Homebrew on Linux
# curl -fsSL https://fnm.vercel.app/install | bash   # any distro
```

Then add the shell hook:

```sh
# bash
echo 'eval "$(fnm env --use-on-cd --shell bash)"' >> ~/.bashrc
# zsh
echo 'eval "$(fnm env --use-on-cd --shell zsh)"' >> ~/.zshrc
# fish
echo 'fnm env --use-on-cd --shell fish | source' > ~/.config/fish/conf.d/fnm.fish
```

### macOS

```sh
brew install fnm
echo 'eval "$(fnm env --use-on-cd --shell zsh)"' >> ~/.zshrc
```

### Windows

In PowerShell:

```powershell
winget install Schniz.fnm
if (-not (Test-Path $PROFILE)) { New-Item -Force -ItemType File $PROFILE }
Add-Content $PROFILE 'fnm env --use-on-cd --shell powershell | Out-String | Invoke-Expression'
```

Restart the terminal afterwards. [nvm-windows](https://github.com/coreybutler/nvm-windows) or the installer
from nodejs.org work as well. Install [Git for Windows](https://git-scm.com/download/win) too; it also
provides Git Bash, which runs the `.sh` scripts.

### Install the dependencies

In the repo, on every platform:

```sh
fnm install    # with fnm: installs the version in .node-version
npm ci
```

`.npmrc` sets `strict-allow-scripts`, so the install fails when a dependency has an install script that
`allowScripts` in `package.json` does not cover. Review it with `npm approve-scripts` or `npm deny-scripts`.

## Scripts

| Command                    | Does                                                                     |
| -------------------------- | ------------------------------------------------------------------------ |
| `npm run build`            | Type-check, then bundle into `dist/`                                     |
| `npm run watch`            | Rebuild `dist/` and type-check on every change                           |
| `npm test`                 | Unit tests (Node's test runner, from `.ts`) with a coverage report       |
| `npm run test:no-coverage` | Unit tests without the coverage report                                   |
| `npm run format`           | Format and apply safe lint fixes with Biome                              |
| `npm run lint`             | Biome check, build, then `web-ext lint`                                  |
| `npm start`                | Build, then open Firefox with a temporary profile and the extension      |
| `npm run package`          | Build, then create the AMO upload zip in `web-ext-artifacts/`            |
| `npm run package:source`   | Zip the committed source for AMO into `web-ext-artifacts/`               |
| `npm run release`          | Both AMO uploads: source zip and add-on zip (needs a clean working tree) |
| `npm run screenshots`      | Build, then retake the screenshots in `docs/screenshots/`                |

Run `npm run watch` in one terminal and `npm start` in another for live reloading. How the screenshots
are made, and what `npm run screenshots` needs (Firefox as `firefox`, Python 3 with Pillow), is in
[screenshots/README.md](screenshots/README.md).

## Testing locally in Firefox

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

`web-ext` finds the normal Firefox install by itself. To use another Firefox, for example ESR or Developer
Edition, pass its binary:

```sh
npx web-ext run --source-dir dist --firefox=/usr/bin/firefox-esr                              # Linux
npx web-ext run --source-dir dist --firefox=/Applications/Firefox.app/Contents/MacOS/firefox  # macOS
npx web-ext run --source-dir dist --firefox="C:\Program Files\Mozilla Firefox\firefox.exe"    # Windows
```

To use an existing profile instead, close Firefox first, then:
`npx web-ext run --source-dir dist --firefox-profile=<name> --keep-profile-changes`.

**Keeping it installed:** release Firefox only accepts signed add-ons permanently. Either upload the
`npm run package` zip to AMO as an unlisted add-on to get it signed, or use Developer Edition/Nightly with
`xpinstall.signatures.required` set to `false` in `about:config` and install the zip.

## Building from source (for AMO review)

The submitted package is generated code, so AMO reviewers need the source and these steps.

**Environment:** AMO's default build environment works (Ubuntu 24.04 on ARM64, Node 24.14, npm 11.9). Any
OS with Node 22.18 or newer, npm and Bash does; development uses Node 26 (`.node-version`). No other tools are
needed, and all build tools are open source npm packages pinned in `package-lock.json`. It builds on x64 and
ARM64: the native esbuild and TypeScript binaries for both come from the lockfile, and no install scripts
run. On Windows, see the note at the end of this section.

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

- `muffletabs-<version>-source.zip`, the source (`npm run package:source`: `git archive` of `HEAD`)
- `muffle_tabs-<version>.zip`, the add-on (`npm run package`: `web-ext build` of `dist/`, manifest at the
  zip root)

It refuses to run with uncommitted changes, so the source always matches the package built from the same
commit. `npm run release` does the same without the fresh `npm ci`. What to fill in on AMO is in
[amo-listing.md](amo-listing.md).

**Windows:** run the `.sh` scripts from Git Bash or WSL, or skip them and run the same steps by hand in
PowerShell: `npm ci`, then `npm run package` (build) or `npm run release` (both uploads; needs git on `PATH`).
