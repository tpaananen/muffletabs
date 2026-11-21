import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CONTAINER_EXCLUSIONS_KEY, ContainerMenuItem } from "../src/lib/container-exclusions.ts";
import { DEFAULT_SETTINGS, SettingKey } from "../src/lib/settings.ts";
import { SYNC_KEY } from "../src/lib/settings-storage.ts";
import {
  addTabSiteException,
  CONTAINER_ALLOW_MENU_ID,
  CONTAINER_MUTE_MENU_ID,
  handleContainerMenuClick,
  removeTabSiteException,
  SITE_MUTE_MENU_ID,
  TAB_MENU_ID,
  tabContainerMenuItem,
  tabMenuChanged,
  tabMenuPattern,
  tabMenuRemovablePattern,
  tabMenuState,
  tabWebsiteMenuItem,
  WebsiteMenuItem,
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

  it("applies whatever the auto-mute settings are", () => {
    const off = { ...none, autoMuteNormal: false, autoMutePrivate: false, autoMuteExclusionsPrivate: false };
    assert.equal(tabMenuPattern({ url: "https://example.com/", incognito: false }, off), "example.com");
  });

  it("does nothing in private windows, so nothing from private browsing is saved", () => {
    assert.equal(tabMenuPattern({ url: "https://example.com/", incognito: true }, none), null);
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

  it("adds the website of a muted tab", async () => {
    const storage = fakeStorage();
    const tab = { url: "https://example.com/", incognito: false, mutedInfo: { muted: true } };
    await addTabSiteException(storage, tab);
    assert.deepEqual(storage.data.autoMuteExclusions, unicode("example.com"));
  });

  it("adds nothing from a private window", async () => {
    const storage = fakeStorage();
    await addTabSiteException(storage, { url: "https://example.com/", incognito: true });
    assert.deepEqual(storage.data, {});
  });
});

describe("tabMenuRemovablePattern", () => {
  const removable = (url: string, ...patterns: string[]) => tabMenuRemovablePattern({ url }, { autoMuteExclusions: ascii(...patterns) });

  it("finds the exception that is exactly the tab's website, as it would be added", () => {
    assert.equal(removable("https://example.com/page", "a.com", "example.com"), "example.com");
    assert.equal(removable("https://www.example.com/", "example.com"), "example.com");
    assert.equal(removable("http://example.com:8080/", "example.com"), "example.com");
  });

  it("matches local addresses by port, the scheme's default port counting as none", () => {
    assert.equal(removable("http://localhost:3000/", "localhost:3000"), "localhost:3000");
    assert.equal(removable("http://localhost:3000/", "localhost"), null);
    assert.equal(removable("http://localhost/", "localhost:3000"), null);
    assert.equal(removable("http://localhost:80/", "localhost"), "localhost");
  });

  it("never finds a wildcard exception, even one that covers the website", () => {
    assert.equal(removable("https://example.com/", "*.example.com"), null);
    assert.equal(removable("https://news.example.com/", "*.example.com", "example.com"), null);
  });

  it("finds an internationalised website by its ASCII form, whatever form the exception was typed in", () => {
    const url = "https://bücher.example/";
    for (const autoMuteExclusions of [ascii("xn--bcher-kva.example"), unicode("xn--bcher-kva.example")]) {
      assert.equal(tabMenuRemovablePattern({ url }, { autoMuteExclusions }), "xn--bcher-kva.example");
    }
  });

  it("finds nothing on pages that are not websites, or with no address", () => {
    assert.equal(removable("about:blank", "example.com"), null);
    assert.equal(tabMenuRemovablePattern({}, { autoMuteExclusions: ascii("example.com") }), null);
  });

  it("finds nothing in a private window", () => {
    const tab = { url: "https://example.com/", incognito: true };
    assert.equal(tabMenuRemovablePattern(tab, { autoMuteExclusions: ascii("example.com") }), null);
  });
});

describe("tabWebsiteMenuItem", () => {
  it("offers to mute again, to allow sound, or nothing", () => {
    const settings = { autoMuteExclusions: ascii("example.com", "*.wild.com") };
    assert.equal(tabWebsiteMenuItem({ url: "https://example.com/" }, settings), WebsiteMenuItem.Mute);
    assert.equal(tabWebsiteMenuItem({ url: "https://other.com/" }, settings), WebsiteMenuItem.Allow);
    assert.equal(tabWebsiteMenuItem({ url: "https://a.wild.com/" }, settings), WebsiteMenuItem.None);
    assert.equal(tabWebsiteMenuItem({ url: "about:blank" }, settings), WebsiteMenuItem.None);
    assert.equal(tabWebsiteMenuItem({ url: "https://example.com/", incognito: true }, settings), WebsiteMenuItem.None);
    assert.equal(tabWebsiteMenuItem({ url: "https://other.com/", incognito: true }, settings), WebsiteMenuItem.None);
  });
});

describe("removeTabSiteException", () => {
  it("removes only the exception that is exactly the website", async () => {
    const storage = fakeStorage({ autoMuteExclusions: [...ascii("a.com", "*.example.com"), ...unicode("example.com")] });
    await removeTabSiteException(storage, { url: "https://www.example.com/page" });
    assert.deepEqual(storage.data.autoMuteExclusions, ascii("a.com", "*.example.com"));
  });

  it("does nothing where no exception is exactly the website", async () => {
    const initial = { autoMuteExclusions: ascii("*.example.com", "localhost") };
    const storage = fakeStorage(initial);
    await removeTabSiteException(storage, { url: "https://example.com/" });
    await removeTabSiteException(storage, { url: "http://localhost:3000/" });
    await removeTabSiteException(storage, { url: "about:blank" });
    await removeTabSiteException(storage, {});
    assert.deepEqual(storage.data, initial);
  });

  it("does nothing from a private window", async () => {
    const initial = { autoMuteExclusions: ascii("example.com") };
    const storage = fakeStorage(initial);
    await removeTabSiteException(storage, { url: "https://example.com/", incognito: true });
    assert.deepEqual(storage.data, initial);
  });
});

describe("container menu items", () => {
  const work = { cookieStoreId: "firefox-container-1" };
  const listed = () => fakeStorage({ [CONTAINER_EXCLUSIONS_KEY]: [work.cookieStoreId] });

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

describe("tabMenuState", () => {
  const on = { tabMenu: true };
  const shown = { visible: true, enabled: true };
  const disabled = { visible: true, enabled: false };
  const hidden = { visible: false, enabled: false };
  const allHidden = {
    [TAB_MENU_ID]: hidden,
    [SITE_MUTE_MENU_ID]: hidden,
    [CONTAINER_ALLOW_MENU_ID]: hidden,
    [CONTAINER_MUTE_MENU_ID]: hidden,
  };

  it("shows two items, the one that does not apply disabled, so that Firefox groups them in a submenu", () => {
    assert.deepEqual(tabMenuState(on, true, ContainerMenuItem.None, WebsiteMenuItem.Allow), {
      [TAB_MENU_ID]: shown,
      [SITE_MUTE_MENU_ID]: hidden,
      [CONTAINER_ALLOW_MENU_ID]: disabled,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
    assert.deepEqual(tabMenuState(on, false, ContainerMenuItem.Allow, WebsiteMenuItem.Allow), {
      [TAB_MENU_ID]: disabled,
      [SITE_MUTE_MENU_ID]: hidden,
      [CONTAINER_ALLOW_MENU_ID]: shown,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
    assert.deepEqual(tabMenuState(on, true, ContainerMenuItem.Allow, WebsiteMenuItem.None), {
      [TAB_MENU_ID]: disabled,
      [SITE_MUTE_MENU_ID]: hidden,
      [CONTAINER_ALLOW_MENU_ID]: shown,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
  });

  it("shows both items enabled in a container, and the mute item for a listed one", () => {
    assert.deepEqual(tabMenuState(on, true, ContainerMenuItem.Allow, WebsiteMenuItem.Allow), {
      [TAB_MENU_ID]: shown,
      [SITE_MUTE_MENU_ID]: hidden,
      [CONTAINER_ALLOW_MENU_ID]: shown,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
    assert.deepEqual(tabMenuState(on, true, ContainerMenuItem.Mute, WebsiteMenuItem.Allow), {
      [TAB_MENU_ID]: shown,
      [SITE_MUTE_MENU_ID]: hidden,
      [CONTAINER_ALLOW_MENU_ID]: hidden,
      [CONTAINER_MUTE_MENU_ID]: shown,
    });
  });

  it("shows the website's mute item instead of its allow item for a website that is an exception", () => {
    assert.deepEqual(tabMenuState(on, true, ContainerMenuItem.None, WebsiteMenuItem.Mute), {
      [TAB_MENU_ID]: hidden,
      [SITE_MUTE_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: disabled,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
    assert.deepEqual(tabMenuState(on, false, ContainerMenuItem.Allow, WebsiteMenuItem.Mute), {
      [TAB_MENU_ID]: disabled,
      [SITE_MUTE_MENU_ID]: hidden,
      [CONTAINER_ALLOW_MENU_ID]: shown,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
  });

  it("hides every item while the setting is off, or when none could be clicked", () => {
    assert.deepEqual(tabMenuState({ tabMenu: false }, true, ContainerMenuItem.Allow, WebsiteMenuItem.Allow), allHidden);
    assert.deepEqual(tabMenuState(on, false, ContainerMenuItem.None, WebsiteMenuItem.Allow), allHidden);
    assert.deepEqual(tabMenuState(on, true, ContainerMenuItem.None, WebsiteMenuItem.None), allHidden);
  });
});

describe("tabMenuChanged", () => {
  it("is true for the settings the items follow, the container exceptions and the sync switch", () => {
    assert.equal(tabMenuChanged({ [SettingKey.TabMenu]: {} }, "sync"), true);
    assert.equal(tabMenuChanged({ [SettingKey.AutoMuteExclusions]: {} }, "sync"), true);
    assert.equal(tabMenuChanged({ [SettingKey.AutoMuteNormal]: {} }, "local"), true);
    assert.equal(tabMenuChanged({ [CONTAINER_EXCLUSIONS_KEY]: {} }, "local"), true);
    assert.equal(tabMenuChanged({ [SYNC_KEY]: {} }, "local"), true);
  });

  it("is false for other settings and storages", () => {
    assert.equal(tabMenuChanged({ [SettingKey.AutoMuteExclusionsPrivate]: {} }, "sync"), false);
    assert.equal(tabMenuChanged({ [CONTAINER_EXCLUSIONS_KEY]: {} }, "sync"), false);
    assert.equal(tabMenuChanged({ [SettingKey.TabMenu]: {} }, "session"), false);
  });
});
