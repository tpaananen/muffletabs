# addons.mozilla.org listing

The text for the add-on's listing on addons.mozilla.org. Paste it under *Developer Hub → Muffle Tabs → Edit
Product Page*. Firefox shows it in about:addons for copies installed from AMO:

- **Summary** is the line under the add-on's name. The manifest `description` (`extensionDescription` in
  `static/_locales/en/messages.json`) has the same text, so the line stays the same before and after the
  listing is published. Keep both the same, and no longer than 132 characters.
- **Description** fills the *Details* tab. AMO keeps line breaks, so paragraphs are not wrapped, and it
  allows only a few HTML tags: `<b>`, `<i>`, `<code>`, `<ul>`, `<ol>`, `<li>`, `<a>` and `<blockquote>`.
  It shows no headings or images.

The *Permissions and data* tab comes from the manifest, and *Release Notes* from each version's notes.

## Summary

```text
Mutes every new tab automatically, lets sound play on sites you trust, and mutes or restores all tabs with one click.
```

## Description

```html
Muffle Tabs mutes every new tab as it opens, so a video that starts playing on a page you just opened stays silent until you unmute the tab.

<b>When tabs are muted</b>
<ul>
<li>Every new tab opens muted, in normal and private windows. Each can be turned off.</li>
<li>Unmute a tab from its speaker icon, and it stays unmuted.</li>
<li>Websites and containers you allow open with sound on.</li>
</ul>

<b>Allow sound where you want it</b>
<ul>
<li><b>Websites:</b> right-click a tab, choose Muffle Tabs, then "Allow sound on this website in new tabs". The same menu undoes it and covers subdomains.</li>
<li><b>Typed in:</b> <code>example.com</code>, <code>*.example.com</code> or <code>localhost:3000</code>.</li>
<li><b>Containers:</b> right-click a tab in a Firefox container and allow sound in that container.</li>
</ul>

<b>Mute everything with one click</b>
<ul>
<li>The toolbar button mutes every tab. Click again to unmute only the tabs it muted.</li>
<li>The button shows how many tabs it will restore and, with tab access, lists them.</li>
<li>Alt+Shift+M mutes or restores all tabs.</li>
</ul>

<b>Good to know</b>
<ul>
<li>Website exceptions need the "Access browser tabs" permission. Firefox asks when you add the first website.</li>
<li>Keyboard shortcuts are off after install. Turn them on in the Preferences.</li>
<li>To mute only the current tab, use Firefox's own shortcut, Ctrl+M by default.</li>
<li>To mute private tabs, allow the add-on in private windows (about:addons → Muffle Tabs → Run in Private Windows).</li>
<li>The tab menu is not shown in private windows. Type websites in the Preferences instead.</li>
<li>Containers are listed by number, such as <code>firefox-container-3</code>, and do not sync between devices.</li>
<li>Desktop Firefox only.</li>
</ul>

<b>Privacy</b>
Muffle Tabs collects no data and makes no network requests. Settings sync through Firefox Sync, which you can turn off in the Preferences.

Open source (GPL-3.0): <a href="https://github.com/tpaananen/muffletabs">github.com/tpaananen/muffletabs</a>
```

## Release notes (1.0.0)

```text
First release.
```

## Notes to Reviewer

Paste into the version's *Notes to Reviewer* field, next to the source code upload.

```text
The package is built from the attached source with esbuild (bundled, not minified). To build it:

  ./build.sh

Needs Node 22.18 or newer and npm; AMO's default environment (Ubuntu 24.04, Node 24, npm 11) works. It runs
npm ci and npm run package; dist/ then holds exactly the files of the package. docs/DEVELOPING.md,
"Building from source", has the details.

Permissions:
- storage: the settings (storage.sync, or storage.local if the user turns sync off) and the tabs it muted
  (storage.session).
- menus: the "Muffle Tabs" submenu in the tab context menu, to add or remove a website or container exception.
- tabs (optional): reads tab addresses so website exceptions can apply. Requested on the options page when
  the first website exception is added, or the localhost option is turned on.

No network requests (the CSP is default-src 'none' plus 'self' for scripts, styles and images), no remote
code, and no data collection.

To test:
- The keyboard shortcut (Alt+Shift+M) is off after install; turn on "Use keyboard shortcuts" in the
  add-on's Preferences.
- The container items need a tab in a Firefox container (Multi-Account Containers, or
  privacy.userContext.enabled in about:config).
- The toolbar button opens a list of tabs only with tab access granted, while "mute all" is active (the badge
  shows a number). Without tab access, a second click unmutes them all.
- The tab menu items do not show in private windows.
```

## Submission checklist

- Commit everything, then run `./build_and_release.sh`. Upload `web-ext-artifacts/muffle_tabs-<version>.zip`
  as the add-on and `web-ext-artifacts/muffletabs-<version>-source.zip` as the source code, both from that same
  run.
- Platforms: desktop Firefox only; leave Firefox for Android unticked. The `menus`, `commands` and `windows`
  APIs do not exist on Android, and the background script's top-level `browser.menus` listeners would throw
  there.
- Licence: GNU General Public License v3.0.
- Check that the listing shows the SVG icon; if it does not, upload a 128×128 PNG on *Edit Product Page*.
- Screenshots: on *Edit Product Page → Media*, upload these from [screenshots/](screenshots/), in this order,
  each with a caption: `options-light.png` ("Choose which new tabs are muted and which websites and
  containers may play sound"), `options-no-tab-access-light.png` ("Preferences before tab access is
  allowed"), `options-dark.png` ("Preferences in the dark theme"). `options.webp` is only for the README.
- Paste the Summary, Description, Release notes and Notes to Reviewer above.
