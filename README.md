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

Needs Node 22.18 or newer (the project uses the version in `.node-version`).

```sh
npm ci
npm test
npm start    # opens Firefox with the add-on loaded
```

Setup for Linux, macOS and Windows, all scripts, local testing and the AMO build are in the
[developer guide](docs/DEVELOPING.md).

## Licence

GPL-3.0, see [LICENSE](LICENSE).
