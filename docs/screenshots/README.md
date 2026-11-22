# Screenshots

Screenshots of the options page, the toolbar button's list of muted tabs, and the extension's header in Firefox's
add-ons manager, used by the README and the add-on listing on addons.mozilla.org (AMO).

| File | Style | Tab access | Theme |
| --- | --- | --- | --- |
| `options-light.png` | Classic | yes | Light |
| `options-dark.png` | Classic | yes | Dark |
| `options-no-tab-access-light.png` | Classic | no | Light |
| `options-no-tab-access-dark.png` | Classic | no | Dark |
| `options-nova-light.png` | Nova | yes | Light |
| `options-nova-dark.png` | Nova | yes | Dark |
| `options-nova-no-tab-access-light.png` | Nova | no | Light |
| `options-nova-no-tab-access-dark.png` | Nova | no | Dark |

`options.webp`, shown in the main README, is an animation of all eight options page screenshots, each shown for
four seconds: first the four with tab access (Classic light and dark, then Nova light and dark), then the same four without it.

| File | Shows | Theme |
| --- | --- | --- |
| `popup-light.png` | The toolbar button's list of the tabs "mute all" muted | Light |
| `popup-dark.png` | The toolbar button's list of the tabs "mute all" muted | Dark |
| `addon-header-light.png` | Icon, name, description and tabs in `about:addons` | Light |
| `addon-header-dark.png` | Icon, name, description and tabs in `about:addons` | Dark |

The `amo-*.png` images are for the AMO listing, uploaded in the order of their numbers (captions are in
[amo-listing.md](../amo-listing.md)). Each is 1280×800, the size AMO recommends, with cards of the Classic
options page side by side:

| File | Shows | Tab access | Theme |
| --- | --- | --- | --- |
| `amo-1-overview-light.png` | Auto-mute, toolbar button and keyboard shortcuts cards; exceptions card | yes | Light |
| `amo-2-exceptions-light.png` | Exceptions card alone, at full size | yes | Light |
| `amo-3-no-tab-access-light.png` | "Tab access needed" notice and auto-mute card; exceptions card | no | Light |
| `amo-4-dark.png` | Auto-mute and appearance cards; exceptions card | yes | Dark |

## How they are made

### Options page

[`scripts/update-screenshots.mjs`](../../scripts/update-screenshots.mjs) opens the built options page
(`dist/options/`) as a plain file in headless Firefox. A stand-in for the `browser.*` API,
[`scripts/screenshot-stub.js`](../../scripts/screenshot-stub.js), is loaded before `options.js`, with the current
English messages and manifest. It gives the page the same example data every time:

- website exceptions `bücher.example`, `*.example.com` and `localhost:3000`
- containers 2 and 5
- the tab menu option and keyboard shortcuts turned on
- Linux and Firefox 153

The URL hash picks the style, tab access and theme, as in `options.html#nova-noaccess-dark`. The theme is set
through the page's own Theme setting, so the screenshots do not depend on the desktop's colour scheme.

Firefox's `--screenshot` captures only the window, so each shot is taken in a 760 × 2600 window, which also
keeps the scrollbar away. The empty space below the content is then trimmed, leaving 23 pixels under the
last card.

The trimmed screenshots are then joined into the looping, lossless `options.webp`. The frames in an animation must
all be the same size, so each image is extended at the bottom with its own background colour to the height of the
tallest.

### Toolbar button's list

The same stand-in serves the built popup (`dist/popup/`), opened as a plain file like the options page. Its
example data is four tabs muted by "mute all", in two windows. The popup follows the system colour scheme, as
Firefox's popups do, so each theme gets its own profile with `ui.systemUsesDarkTheme` set. Each shot is taken in a
window as wide as the popup (384 pixels) and trimmed below the last row, leaving 8 pixels. Only the popup's page is
captured, not the toolbar or the panel around it, which are part of Firefox itself.

### Add-ons manager header

This part is the real Firefox page, not a copy of it. The script starts headless Firefox with a fresh profile and
drives it over WebDriver BiDi. It installs `dist/` as a temporary add-on, opens the add-on's Preferences tab in
`about:addons` and captures the card from its top down to its tab row, with 16 pixels of the page around it. The
`MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` environment variable, set only for that Firefox process, lets the session open
`about:addons`. The theme comes from the profile's `ui.systemUsesDarkTheme` preference, so these shots do not depend
on the desktop's colour scheme either. Firefox's own look, Nova or Classic, is whatever the installed Firefox uses
by default; the header looks the same in both apart from the accent colour.

### AMO listing images

The script opens the same stubbed options page over WebDriver BiDi, at the same width but twice the pixel density,
and captures each card with 12 pixels of the page around it. Pillow stacks each column's cards from the top, puts
the columns side by side, and scales the result down only as far as it needs to fit 1280×800 with 24 pixels to
spare, centred on the page's background colour. The double density keeps the text sharp when it is scaled down.
`LISTING_SHOTS` in the script lists the cards in each image.

## Requirements

- Firefox, run as `firefox`
- Python 3 with Pillow (`pip install pillow`, or your distribution's `python-pillow` package), which trims the
  images, makes the animated one and lays out the AMO images
- The project's Node dependencies (`npm install`)

## Updating them

```sh
npm run screenshots
```

This builds the extension and replaces the PNG files and `options.webp` in this folder. Everything else goes into a temporary
folder, which is removed afterwards. After a build, `node scripts/update-screenshots.mjs` takes the screenshots
alone.

Look at the new images before committing them. The header shots change when Firefox changes `about:addons`, so
expect differences after a Firefox update even when the extension has not changed. When the page changes, update the example data in
`scripts/screenshot-stub.js` if the change needs data to show, and the README's description of
`options.webp` if the page gains or loses a section.
