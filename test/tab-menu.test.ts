import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CONTAINER_EXCLUSIONS_KEY, ContainerMenuItem } from "../src/lib/container-exclusions.ts";
import { DEFAULT_SETTINGS, SettingKey } from "../src/lib/settings.ts";
import { SYNC_KEY } from "../src/lib/settings-storage.ts";
import {
  addTabSiteException,
  CONTAINER_ALLOW_MENU_ID,
  CONTAINER_MUTE_MENU_ID,
  containerMenuVisibility,
  handleContainerMenuClick,
  TAB_MENU_ID,
  tabContainerMenuItem,
  tabMenuChanged,
  tabMenuPattern,
  tabMenuVisibility,
} from "../src/lib/tab-menu.ts";
import { ascii, fakeStorage, unicode } from "./fakes.ts";

const none = DEFAULT_SETTINGS;

describe("tabMenuPattern", () => {
  it("applies to the website of a tab", () => {
    assert.equal(tabMenuPattern({ url: "https://www.example.com/page" }, none), "example.com");
  });

  it("keeps the port of a local address", () => {
    assert.equal(tabMenuPattern({ url: "http://localhost:3000/" }, none), "localhost:3000");
  });

  it("does nothing when the address is unknown", () => {
    assert.equal(tabMenuPattern({}, none), null);
  });

  it("does nothing on pages that are not websites", () => {
    for (const url of ["about:blank", "about:newtab", "file:///tmp/a.html", "moz-extension://abc/options.html"]) {
      assert.equal(tabMenuPattern({ url }, none), null, url);
    }
  });

  it("does nothing when an exception already covers the website", () => {
    const tab = { url: "https://news.example.com/" };
    assert.equal(tabMenuPattern(tab, { ...none, autoMuteExclusions: ascii("news.example.com") }), null);
    assert.equal(tabMenuPattern(tab, { ...none, autoMuteExclusions: ascii("*.example.com") }), null);
    assert.equal(tabMenuPattern(tab, { ...none, autoMuteExclusions: ascii("example.com") }), "news.example.com");
  });

  it("applies whatever the auto-mute settings are, in normal and private windows", () => {
    const off = { ...none, autoMuteNormal: false, autoMutePrivate: false, autoMuteExclusionsPrivate: false };
    for (const incognito of [false, true]) {
      assert.equal(tabMenuPattern({ url: "https://example.com/", incognito }, off), "example.com", String(incognito));
    }
  });
});

describe("addTabSiteException", () => {
  it("appends the website to the exceptions", async () => {
    const storage = fakeStorage({ autoMuteExclusions: ascii("a.com") });
    await addTabSiteException(storage, { url: "https://www.example.com/page" });
    assert.deepEqual(storage.data.autoMuteExclusions, [...ascii("a.com"), ...unicode("example.com")]);
  });

  it("stores a website only once", async () => {
    const storage = fakeStorage();
    await addTabSiteException(storage, { url: "https://example.com/" });
    await addTabSiteException(storage, { url: "https://example.com/other" });
    assert.deepEqual(storage.data.autoMuteExclusions, unicode("example.com"));
  });

  it("ignores tabs where the item does not apply", async () => {
    const storage = fakeStorage();
    await addTabSiteException(storage, { url: "about:blank" });
    await addTabSiteException(storage, {});
    assert.deepEqual(storage.data, {});
  });

  it("adds the website of a muted tab, also while the exceptions are off in private windows", async () => {
    const storage = fakeStorage({ autoMuteExclusionsPrivate: false });
    const tab = { url: "https://example.com/", incognito: true, mutedInfo: { muted: true } };
    await addTabSiteException(storage, tab);
    assert.deepEqual(storage.data.autoMuteExclusions, unicode("example.com"));
  });
});

describe("container menu items", () => {
  const work = { cookieStoreId: "firefox-container-1" };
  const listed = () => fakeStorage({ [CONTAINER_EXCLUSIONS_KEY]: [work.cookieStoreId] });

  it("shows only the item that applies, or neither", () => {
    assert.deepEqual(containerMenuVisibility(ContainerMenuItem.Allow), {
      [CONTAINER_ALLOW_MENU_ID]: true,
      [CONTAINER_MUTE_MENU_ID]: false,
    });
    assert.deepEqual(containerMenuVisibility(ContainerMenuItem.Mute), { [CONTAINER_ALLOW_MENU_ID]: false, [CONTAINER_MUTE_MENU_ID]: true });
    assert.deepEqual(containerMenuVisibility(ContainerMenuItem.None), {
      [CONTAINER_ALLOW_MENU_ID]: false,
      [CONTAINER_MUTE_MENU_ID]: false,
    });
  });

  it("reads the item for a tab from storage", async () => {
    assert.equal(await tabContainerMenuItem(none, fakeStorage(), work), ContainerMenuItem.Allow);
    assert.equal(await tabContainerMenuItem(none, listed(), work), ContainerMenuItem.Mute);
    assert.equal(await tabContainerMenuItem({ ...none, tabMenu: false }, listed(), work), ContainerMenuItem.None);
  });

  it("allows sound in the clicked tab's container, and mutes it again", async () => {
    const local = fakeStorage();
    await handleContainerMenuClick(none, local, CONTAINER_ALLOW_MENU_ID, work);
    assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], [work.cookieStoreId]);
    await handleContainerMenuClick(none, local, CONTAINER_MUTE_MENU_ID, work);
    assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], []);
  });

  it("does nothing outside containers", async () => {
    const local = fakeStorage();
    await handleContainerMenuClick(none, local, CONTAINER_ALLOW_MENU_ID, { cookieStoreId: "firefox-default" });
    await handleContainerMenuClick(none, local, CONTAINER_ALLOW_MENU_ID, {});
    assert.deepEqual(local.data, {});
  });

  it("does nothing while the tab menu setting is off", async () => {
    const local = listed();
    await handleContainerMenuClick({ ...none, tabMenu: false }, local, CONTAINER_MUTE_MENU_ID, work);
    await handleContainerMenuClick({ ...none, tabMenu: false }, local, CONTAINER_ALLOW_MENU_ID, { cookieStoreId: "firefox-container-2" });
    assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], [work.cookieStoreId]);
  });
});

describe("tabMenuVisibility", () => {
  it("shows the website item while the setting is on and tab access is allowed", () => {
    assert.deepEqual(tabMenuVisibility({ tabMenu: true }, true, ContainerMenuItem.Allow), {
      [TAB_MENU_ID]: true,
      [CONTAINER_ALLOW_MENU_ID]: true,
      [CONTAINER_MUTE_MENU_ID]: false,
    });
    assert.equal(tabMenuVisibility({ tabMenu: true }, false, ContainerMenuItem.None)[TAB_MENU_ID], false);
    assert.equal(tabMenuVisibility({ tabMenu: false }, true, ContainerMenuItem.None)[TAB_MENU_ID], false);
  });

  it("shows the container item it is given", () => {
    assert.deepEqual(tabMenuVisibility({ tabMenu: true }, true, ContainerMenuItem.Mute), {
      [TAB_MENU_ID]: true,
      [CONTAINER_ALLOW_MENU_ID]: false,
      [CONTAINER_MUTE_MENU_ID]: true,
    });
  });
});

describe("tabMenuChanged", () => {
  it("is true for the settings the items follow, the container exceptions and the sync switch", () => {
    assert.equal(tabMenuChanged({ [SettingKey.TabMenu]: {} }, "sync"), true);
    assert.equal(tabMenuChanged({ [SettingKey.AutoMuteNormal]: {} }, "local"), true);
    assert.equal(tabMenuChanged({ [CONTAINER_EXCLUSIONS_KEY]: {} }, "local"), true);
    assert.equal(tabMenuChanged({ [SYNC_KEY]: {} }, "local"), true);
  });

  it("is false for other settings and storages", () => {
    assert.equal(tabMenuChanged({ [SettingKey.AutoMuteExclusions]: {} }, "sync"), false);
    assert.equal(tabMenuChanged({ [CONTAINER_EXCLUSIONS_KEY]: {} }, "sync"), false);
    assert.equal(tabMenuChanged({ [SettingKey.TabMenu]: {} }, "session"), false);
  });
});
