# addons.mozilla.org listing

The text for the add-on's listing on addons.mozilla.org. Paste it under *Developer Hub → Muffle Tabs → Edit
Product Page*. Firefox shows it in about:addons for copies installed from AMO:

- **Summary** is the line under the add-on's name. AMO allows 250 characters, but the manifest `description`
  (`extensionDescription` in `static/_locales/en/messages.json`) has the same text, so the line stays the same
  before and after the listing is published. Keep both the same, and no longer than 132 characters (Chrome's
  limit for the manifest description, kept so the manifest stays portable).
- **Description** fills the *Details* tab. AMO keeps line breaks and takes a limited Markdown: `**bold**`,
  `*italic*`, `` `code` ``, fenced code blocks, `[label](https://…)` links, abbreviations, `> quotes`, and lists
  with `-` or `1.`. HTML is shown as plain text, and there are no headings or images. Leave a blank line
  between paragraphs and before each list. about:addons shows the text without the formatting.

The *Permissions and data* tab comes from the manifest, and *Release Notes* from each version's notes.

## Summary

```text
Mutes every new tab automatically, lets sound play on sites you trust, and mutes or restores all tabs with one click.
```

## Description

```markdown
Muffle Tabs mutes every new tab as it opens, so a video that starts playing on a page you just opened stays silent until you unmute the tab.

**When tabs are muted**

- Every new tab opens muted, in normal and private windows. Each can be turned off.
- Unmute a tab from its speaker icon, and it stays unmuted.
- Websites and containers you allow open with sound on.

**Allow sound where you want it**

- **Websites:** right-click a tab, choose Muffle Tabs, then "Allow sound on this website in new tabs". The same menu undoes it and covers subdomains.
- **Typed in:** `example.com`, `*.example.com` or `localhost:3000`.
- **Containers:** right-click a tab in a Firefox container and allow sound in that container.

**Mute everything with one click**

- The toolbar button mutes every tab. Click again to unmute only the tabs it muted.
- The button shows how many of its tabs are muted. With tab access it opens a list of the "Muffle-tracked tabs": the tabs it muted and every other unmuted tab. Mute or unmute them one by one and they stay listed; a tab you mute there is tracked too. "Unmute all" unmutes them and clears the list. Unmuting a tab with Firefox's own controls keeps it listed; muting one with them takes it off the list. When none of them is muted, the next press mutes all tabs again. The icon on the options page opens that list too.
- Alt+Shift+K mutes or restores all tabs.
- Right-click any tab and choose Muffle Tabs → "Mute all tabs" or "Unmute all tabs".

**Good to know**

- Website exceptions need the "Access browser tabs" permission. Firefox asks when you add the first website.
- Keyboard shortcuts are off after install. Turn them on in the Preferences.
- To mute only the current tab, use Firefox's own shortcut, Ctrl+M by default.
- To mute private tabs, allow the add-on in private windows (about:addons → Muffle Tabs → Run in Private Windows).
- In private windows the tab menu only mutes and unmutes all tabs. Type websites in the Preferences instead.
- Containers are listed by number, such as `firefox-container-3`, and do not sync between devices.
- Empty space below the Preferences page comes from zooming in on about:addons, a Firefox bug. Reset the zoom to remove it.
- Desktop Firefox only.

**Privacy**

Muffle Tabs collects no data and sends nothing anywhere. Your settings, including the websites you allow, sync through Firefox Sync, which you can turn off in the Preferences.

Open source (GPL-3.0): [github.com/tpaananen/muffletabs](https://github.com/tpaananen/muffletabs)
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

Needs Node 22.18 or newer and npm; AMO's default environment (Ubuntu 24.04 on ARM64, Node 24.14, npm 11.9)
works. It builds on x64 and ARM64: the native esbuild and TypeScript binaries for both are in
package-lock.json, and no install scripts run. It runs npm ci and npm run package; dist/ then holds exactly
the files of the package. docs/DEVELOPING.md, "Building from source", has the details.

Permissions:
- storage: the settings (storage.sync, or storage.local if the user turns sync off) and the tabs it muted
  (storage.session).
- menus: the "Muffle Tabs" submenu in the tab context menu, to mute or unmute all tabs and to add or remove a
  website or container exception.
- tabs (optional): reads tab addresses so website exceptions can apply. Requested on the options page when
  the first website exception is added, or the localhost option is turned on.

No network requests of its own (the CSP is default-src 'none' plus 'self' for scripts and styles; images may also be https or data, only so the toolbar list can show tab icons), no remote
code, and no data collection (data_collection_permissions: required ["none"]).

Private windows: nothing from private tabs is stored. Only the tab menu's "mute all" items show there, and
storage.session holds only tab ids, in memory. Websites only get into the settings when the user adds them.

To test:
- The keyboard shortcut (Alt+Shift+K) is off after install; turn on "Use keyboard shortcuts" in the
  add-on's Preferences.
- The container items need a tab in a Firefox container (Multi-Account Containers, or
  privacy.userContext.enabled in about:config).
- The toolbar button opens a list of tabs only with tab access granted. Without tab access, a click mutes
  every tab and the next click unmutes them all.
- In private windows the tab menu shows only "Mute all tabs" and "Unmute all tabs".
```

## Submission checklist

- Commit everything, then run `./build_and_release.sh`. Upload `web-ext-artifacts/muffle_tabs-<version>.zip`
  as the add-on and `web-ext-artifacts/muffletabs-<version>-source.zip` as the source code, both from that same
  run.
- Compatibility comes from the manifest: Firefox 153 and newer, desktop only. There is no `gecko_android`
  key, so AMO leaves Firefox for Android unticked. Don't change AMO's compatibility controls or tick Android:
  the `menus`, `commands` and `windows` APIs do not exist on Android, and the background script's top-level
  `browser.menus` listeners would throw there. A wider range on AMO only makes the add-on look installable
  where the install then fails. There is no `strict_max_version`; changing the range takes a new version.
- Leave *Experimental* unticked. Default locale: English (the only one).
- Licence: GNU General Public License v3.0.
- Categories: *Tabs*. Add a second one only if it clearly fits.
- Tags: `mute`, `audio`, `sound`, `autoplay`, `tabs`, `container`.
- Support: homepage `https://github.com/tpaananen/muffletabs`, support site
  `https://github.com/tpaananen/muffletabs/issues`, and a support email.
- Check that the listing shows the SVG icon; if it does not, upload a PNG on *Edit Product Page* (Extension
  Workshop suggests 32×32 and 64×64; AMO takes 128×128).
- Screenshots: on *Edit Product Page → Media*, upload these 1280×800 images from [screenshots/](screenshots/),
  in this order, each with a caption:
  1. `amo-1-overview-light.png`: "Choose which new tabs open muted, and where sound may play"
  2. `amo-2-exceptions-light.png`: "Allow sound on the websites and containers you choose"
  3. `amo-3-no-tab-access-light.png`: "Website exceptions ask for tab access first"
  4. `amo-4-dark.png`: "Preferences in the dark theme"

  The tall `options-*.png` images and `options.webp` are for the README.
- Paste the Summary, Description, Release notes and Notes to Reviewer above.
