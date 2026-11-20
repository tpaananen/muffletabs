# addons.mozilla.org listing

The text for the add-on's listing on addons.mozilla.org. Paste it under *Developer Hub → Mute Tabs → Edit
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
New tabs start muted, except on websites you allow. One click mutes every tab, and the next unmutes only those it muted.
```

## Description

```html
Mute Tabs keeps new tabs quiet until you want to hear them. Every new tab starts muted, so a video that starts playing on a page you just opened stays silent. When you do want the sound, unmute the tab from its speaker icon.

<b>What it does</b>
<ul>
<li><b>Mutes new tabs automatically</b>, in normal and private windows. You can turn each one off separately.</li>
<li><b>Lets sound play on websites you choose.</b> Add <code>example.com</code>, <code>*.example.com</code> to include all its subdomains, or <code>localhost</code> / <code>localhost:3000</code> for local development. You can also right-click a tab and choose "Allow sound on this website in new tabs", and later "Mute new tabs on this website again" to undo it.</li>
<li><b>Works with containers.</b> Right-click a tab in a Firefox container and choose "Allow sound in this container in new tabs" to keep new tabs in that container unmuted. Choose "Mute new tabs in this container again" to undo it.</li>
<li><b>Mutes every tab with one click</b> on the toolbar button. Clicking it again unmutes only the tabs it muted, so tabs you muted yourself stay muted. The button shows how many tabs it will restore. With tab access allowed, clicking it then lists those tabs, so you can switch to one, unmute some of them or unmute them all.</li>
<li><b>Keyboard shortcuts:</b> Alt+K mutes or unmutes the active tab, and Alt+Shift+K mutes or restores all tabs. You can change both.</li>
</ul>

<b>Good to know</b>
<ul>
<li>Keyboard shortcuts are <b>off after install</b>, so they do not take over keys you already use. Turn them on in the add-on's Preferences.</li>
<li>Website exceptions need the "Access browser tabs" permission so the add-on can see tab addresses. Firefox asks for it the first time you add a website. Without it, every new tab stays muted.</li>
<li>Container exceptions are listed by the number in the container's cookie store ID, such as <code>firefox-container-3</code>, not by name. Showing a container's name, colour and icon needs the <code>contextualIdentities</code> permission. Firefox does not let add-ons ask for it as an optional permission, and having it turns containers on in Firefox for everyone, so Mute Tabs does without it. Container exceptions are kept on each device and do not sync, because the same container can have a different ID on another device.</li>
<li>To mute private tabs, allow the add-on in private windows (about:addons → Mute Tabs → Run in Private Windows).</li>
<li>On macOS, the tab menu item starts off, because Firefox's native menus there can leave duplicate copies of it. You can turn it on under Website and container exceptions.</li>
<li>The toolbar button's list of tabs to restore is cleared when Firefox restarts.</li>
<li>Preferences come in Firefox's Classic or Nova look, in a light or dark theme or following Firefox's website appearance.</li>
</ul>

<b>Privacy</b>
Mute Tabs collects no data and makes no network requests. Settings stay in Firefox and sync through Firefox Sync if you use it, unless you turn syncing off in the preferences. Container exceptions always stay on each device.

Open source (GPL-3.0): <a href="https://github.com/tpaananen/mutetabs">github.com/tpaananen/mutetabs</a>
```
