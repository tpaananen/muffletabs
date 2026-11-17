import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_SETTINGS } from "../src/lib/settings.ts";
import { addTabSiteException, tabMenuPattern } from "../src/lib/tab-menu.ts";
import { fakeStorage } from "./fakes.ts";

const unmuted = { muted: false };
const none = DEFAULT_SETTINGS;

describe("tabMenuPattern", () => {
  it("applies to the website of an unmuted tab", () => {
    assert.equal(tabMenuPattern({ url: "https://www.example.com/page", mutedInfo: unmuted }, none), "example.com");
  });

  it("keeps the port of a local address", () => {
    assert.equal(tabMenuPattern({ url: "http://localhost:3000/", mutedInfo: unmuted }, none), "localhost:3000");
  });

  it("does nothing on muted tabs", () => {
    assert.equal(tabMenuPattern({ url: "https://example.com/", mutedInfo: { muted: true } }, none), null);
  });

  it("does nothing when the address is unknown", () => {
    assert.equal(tabMenuPattern({ mutedInfo: unmuted }, none), null);
  });

  it("does nothing on pages that are not websites", () => {
    for (const url of ["about:blank", "about:newtab", "file:///tmp/a.html", "moz-extension://abc/options.html"]) {
      assert.equal(tabMenuPattern({ url, mutedInfo: unmuted }, none), null, url);
    }
  });

  it("does nothing when an exception already covers the website", () => {
    const tab = { url: "https://news.example.com/", mutedInfo: unmuted };
    assert.equal(tabMenuPattern(tab, { ...none, autoMuteExclusions: ["news.example.com"] }), null);
    assert.equal(tabMenuPattern(tab, { ...none, autoMuteExclusions: ["*.example.com"] }), null);
    assert.equal(tabMenuPattern(tab, { ...none, autoMuteExclusions: ["example.com"] }), "news.example.com");
  });

  it("applies to private tabs only while auto-mute and the exceptions are on in private windows", () => {
    const tab = { url: "https://example.com/", incognito: true, mutedInfo: unmuted };
    assert.equal(tabMenuPattern(tab, { ...none, autoMutePrivate: true, autoMuteExclusionsPrivate: true }), "example.com");
    assert.equal(tabMenuPattern(tab, { ...none, autoMutePrivate: true, autoMuteExclusionsPrivate: false }), null);
    assert.equal(tabMenuPattern(tab, { ...none, autoMutePrivate: false, autoMuteExclusionsPrivate: true }), null);
  });

  it("applies to normal tabs only while auto-mute is on in normal windows", () => {
    const tab = { url: "https://example.com/", incognito: false, mutedInfo: unmuted };
    assert.equal(tabMenuPattern(tab, { ...none, autoMuteNormal: false }), null);
    assert.equal(tabMenuPattern(tab, { ...none, autoMutePrivate: false, autoMuteExclusionsPrivate: false }), "example.com");
  });

  it("ignores the normal-window switch for private tabs", () => {
    const tab = { url: "https://example.com/", incognito: true, mutedInfo: unmuted };
    assert.equal(tabMenuPattern(tab, { ...none, autoMuteNormal: false }), "example.com");
  });
});

describe("addTabSiteException", () => {
  it("appends the website to the exceptions", async () => {
    const storage = fakeStorage({ autoMuteExclusions: ["a.com"] });
    await addTabSiteException(storage, { url: "https://www.example.com/page" });
    assert.deepEqual(storage.data.autoMuteExclusions, ["a.com", "example.com"]);
  });

  it("stores a website only once", async () => {
    const storage = fakeStorage();
    await addTabSiteException(storage, { url: "https://example.com/" });
    await addTabSiteException(storage, { url: "https://example.com/other" });
    assert.deepEqual(storage.data.autoMuteExclusions, ["example.com"]);
  });

  it("ignores tabs where the item does not apply", async () => {
    const storage = fakeStorage();
    await addTabSiteException(storage, { url: "about:blank" });
    await addTabSiteException(storage, {});
    assert.deepEqual(storage.data, {});
  });

  it("ignores private tabs while the exceptions are off in private windows", async () => {
    const storage = fakeStorage({ autoMuteExclusionsPrivate: false });
    await addTabSiteException(storage, { url: "https://example.com/", incognito: true });
    assert.deepEqual(storage.data, { autoMuteExclusionsPrivate: false });
  });
});
