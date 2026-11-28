import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CONTAINER_EXCLUSIONS_KEY } from "../../src/lib/container-exclusions.ts";
import { MessageId } from "../../src/lib/messages.ts";
import { DEFAULT_SETTINGS, SettingKey } from "../../src/lib/settings.ts";
import { SYNC_KEY } from "../../src/lib/settings-storage.ts";
import {
  addTabSiteException,
  addTabSubdomainsException,
  CONTAINER_ALLOW_MENU_ID,
  CONTAINER_MUTE_MENU_ID,
  containerOffer,
  handleContainerMenuClick,
  handleTabMenuClick,
  MenuNote,
  MUTE_ALL_MENU_ID,
  MUTE_ALL_SEPARATOR_MENU_ID,
  removeTabSiteException,
  removeTabSubdomainsException,
  SEPARATOR_MENU_ID,
  SITE_MUTE_MENU_ID,
  SUBDOMAINS_ALLOW_MENU_ID,
  SUBDOMAINS_MUTE_MENU_ID,
  TAB_MENU_ID,
  TAB_MENU_ITEMS,
  tabContainerOffer,
  tabMenuChanged,
  tabMenuPattern,
  tabMenuRemovablePattern,
  tabMenuState,
  tabMenuSubstitution,
  tabMenuTitle,
  tabSubdomainsMenuItem,
  tabSubdomainsPattern,
  tabSubdomainsRemovablePattern,
  tabWebsiteMenuItem,
  tabWebsiteMenuItems,
  UNMUTE_ALL_MENU_ID,
  WebsiteMenuItem,
} from "../../src/lib/tab-menu.ts";
import { TrackedList } from "../../src/lib/tracked-tabs.ts";
import { ascii, fakeStorage, unicode } from "../fakes.ts";

const none = DEFAULT_SETTINGS;

/** "Mute all" is not active. */
const NOT_TRACKING = { tracked: 0, muted: 0 };
/** "Mute all" tracks three tabs, all muted. */
const THREE_MUTED = { tracked: 3, muted: 3 };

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

  it("reads the items for a tab from storage", async () => {
    assert.deepEqual(await tabContainerOffer(none, fakeStorage(), [work], false), { allow: true, mute: false });
    assert.deepEqual(await tabContainerOffer(none, listed(), [work], false), { allow: false, mute: true });
    assert.deepEqual(await tabContainerOffer({ ...none, tabMenu: false }, listed(), [work], false), { allow: false, mute: false });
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

describe("tabSubdomainsPattern", () => {
  const pattern = (url: string, ...patterns: string[]) => tabSubdomainsPattern({ url }, { autoMuteExclusions: ascii(...patterns) });

  it("applies to the website of a tab and all its subdomains", () => {
    assert.equal(pattern("https://www.example.com/page"), "*.example.com");
    assert.equal(pattern("https://news.example.com/"), "*.news.example.com");
  });

  it("keeps the port of a local address", () => {
    assert.equal(pattern("http://app.localhost:3000/"), "*.app.localhost:3000");
  });

  it("does nothing for IP addresses, single-label hosts and pages that are not websites", () => {
    for (const url of ["http://127.0.0.1/", "http://192.168.1.1:8080/", "http://[::1]:3000/", "http://localhost/", "about:blank"]) {
      assert.equal(pattern(url), null, url);
    }
    assert.equal(tabSubdomainsPattern({}, none), null);
  });

  it("does nothing when a wildcard exception already covers it, but does where only the website is an exception", () => {
    assert.equal(pattern("https://example.com/", "*.example.com"), null);
    assert.equal(pattern("https://news.example.com/", "*.example.com"), null);
    assert.equal(pattern("https://example.com/", "example.com", "news.example.com"), "*.example.com");
  });

  it("does nothing in private windows", () => {
    assert.equal(tabSubdomainsPattern({ url: "https://example.com/", incognito: true }, none), null);
  });
});

describe("addTabSubdomainsException", () => {
  it("appends the wildcard, keeping the exceptions it covers", async () => {
    const existing = ascii("a.com", "example.com", "news.example.com", "*.a.example.com", "notexample.com");
    const storage = fakeStorage({ autoMuteExclusions: existing });
    await addTabSubdomainsException(storage, { url: "https://www.example.com/page" });
    assert.deepEqual(storage.data.autoMuteExclusions, [...existing, ...unicode("*.example.com")]);
  });

  it("keeps a subdomain added before, which removing the wildcard takes with it", async () => {
    const storage = fakeStorage();
    await addTabSiteException(storage, { url: "https://finance.yahoo.com/" });
    await addTabSubdomainsException(storage, { url: "https://yahoo.com/" });
    assert.deepEqual(storage.data.autoMuteExclusions, unicode("finance.yahoo.com", "*.yahoo.com"));
    await removeTabSubdomainsException(storage, { url: "https://yahoo.com/" });
    assert.deepEqual(storage.data.autoMuteExclusions, []);
  });

  it("adds nothing where tabSubdomainsPattern() finds nothing", async () => {
    const initial = { autoMuteExclusions: ascii("*.example.com") };
    const storage = fakeStorage(initial);
    await addTabSubdomainsException(storage, { url: "https://news.example.com/" });
    await addTabSubdomainsException(storage, { url: "http://localhost:3000/" });
    await addTabSubdomainsException(storage, { url: "https://other.com/", incognito: true });
    assert.deepEqual(storage.data, initial);
  });
});

describe("tabSubdomainsRemovablePattern", () => {
  const removable = (url: string, ...patterns: string[]) =>
    tabSubdomainsRemovablePattern({ url }, { autoMuteExclusions: ascii(...patterns) });

  it("finds the wildcard that is exactly the tab's website and its subdomains", () => {
    assert.equal(removable("https://www.example.com/", "*.example.com"), "*.example.com");
    assert.equal(removable("http://app.localhost:3000/", "*.app.localhost:3000"), "*.app.localhost:3000");
  });

  it("never finds a wider wildcard, or the website alone", () => {
    assert.equal(removable("https://news.example.com/", "*.example.com"), null);
    assert.equal(removable("https://example.com/", "example.com"), null);
    assert.equal(removable("http://app.localhost:3000/", "*.app.localhost"), null);
  });

  it("finds nothing in a private window", () => {
    const tab = { url: "https://example.com/", incognito: true };
    assert.equal(tabSubdomainsRemovablePattern(tab, { autoMuteExclusions: ascii("*.example.com") }), null);
  });
});

describe("removeTabSubdomainsException", () => {
  it("removes the wildcard and every exception for the website or its subdomains", async () => {
    const storage = fakeStorage({
      autoMuteExclusions: ascii("a.com", "*.example.com", "example.com", "news.example.com", "*.a.example.com", "notexample.com"),
    });
    await removeTabSubdomainsException(storage, { url: "https://example.com/" });
    assert.deepEqual(storage.data.autoMuteExclusions, ascii("a.com", "notexample.com"));
  });

  it("keeps the exceptions for other ports of a local wildcard with a port", async () => {
    const storage = fakeStorage({
      autoMuteExclusions: ascii("*.app.localhost:3000", "x.app.localhost:3000", "x.app.localhost:4000", "app.localhost"),
    });
    await removeTabSubdomainsException(storage, { url: "http://app.localhost:3000/" });
    assert.deepEqual(storage.data.autoMuteExclusions, ascii("x.app.localhost:4000", "app.localhost"));
  });

  it("does nothing where the wildcard is not exactly an exception", async () => {
    const initial = { autoMuteExclusions: ascii("*.example.com", "news.example.com") };
    const storage = fakeStorage(initial);
    await removeTabSubdomainsException(storage, { url: "https://news.example.com/" });
    await removeTabSubdomainsException(storage, { url: "https://example.com/", incognito: true });
    await removeTabSubdomainsException(storage, {});
    assert.deepEqual(storage.data, initial);
  });
});

describe("tabSubdomainsMenuItem", () => {
  it("offers to mute again, to allow sound, or nothing", () => {
    const settings = { autoMuteExclusions: ascii("*.example.com") };
    assert.equal(tabSubdomainsMenuItem({ url: "https://example.com/" }, settings), WebsiteMenuItem.Mute);
    assert.equal(tabSubdomainsMenuItem({ url: "https://other.com/" }, settings), WebsiteMenuItem.Allow);
    assert.equal(tabSubdomainsMenuItem({ url: "https://news.example.com/" }, settings), WebsiteMenuItem.None);
    assert.equal(tabSubdomainsMenuItem({ url: "http://127.0.0.1/" }, settings), WebsiteMenuItem.None);
  });
});

describe("tabWebsiteMenuItems", () => {
  const { Allow, Mute, None } = WebsiteMenuItem;
  const settings = { autoMuteExclusions: ascii("example.com", "*.wild.com") };
  const linux = { isMac: false, hasTabsPermission: true, rightClicked: true, globallyMuted: NOT_TRACKING };
  const mac = { isMac: true, hasTabsPermission: true, rightClicked: false, globallyMuted: NOT_TRACKING };

  it("follows a right-clicked tab outside macOS", () => {
    assert.deepEqual(tabWebsiteMenuItems({ url: "https://example.com/" }, settings, linux), { website: Mute, subdomains: Allow });
    assert.deepEqual(tabWebsiteMenuItems({ url: "https://a.wild.com/" }, settings, linux), { website: None, subdomains: None });
  });

  it("offers to allow sound between menus outside macOS, whatever the active tab", () => {
    const between = { isMac: false, hasTabsPermission: true, rightClicked: false, globallyMuted: NOT_TRACKING };
    assert.deepEqual(tabWebsiteMenuItems({ url: "https://example.com/" }, settings, between), { website: Allow, subdomains: Allow });
    assert.deepEqual(tabWebsiteMenuItems(undefined, settings, between), { website: Allow, subdomains: Allow });
  });

  it("on macOS offers to mute again where there is something to remove, and to allow sound everywhere else", () => {
    assert.deepEqual(tabWebsiteMenuItems({ url: "https://example.com/" }, settings, mac), { website: Mute, subdomains: Allow });
    assert.deepEqual(tabWebsiteMenuItems({ url: "https://wild.com/" }, settings, mac), { website: Allow, subdomains: Mute });
    assert.deepEqual(tabWebsiteMenuItems({ url: "about:blank" }, settings, mac), { website: Allow, subdomains: Allow });
  });

  it("offers to allow sound without tab access, as a tab's address is unknown then", () => {
    for (const context of [linux, mac]) {
      const noAccess = { ...context, hasTabsPermission: false };
      assert.deepEqual(tabWebsiteMenuItems({}, settings, noAccess), { website: Allow, subdomains: Allow });
    }
  });

  it("offers nothing on a private tab on any platform", () => {
    const tab = { url: "https://example.com/", incognito: true };
    for (const context of [linux, mac, { isMac: false, hasTabsPermission: false, rightClicked: true, globallyMuted: NOT_TRACKING }]) {
      assert.deepEqual(tabWebsiteMenuItems(tab, settings, context), { website: None, subdomains: None });
    }
  });
});

describe("handleTabMenuClick", () => {
  const work = { cookieStoreId: "firefox-container-1" };

  it("does what each item says", async () => {
    const storage = fakeStorage();
    const local = fakeStorage();
    const tab = { url: "https://example.com/", ...work };
    await handleTabMenuClick(storage, local, none, TAB_MENU_ID, tab);
    assert.deepEqual(storage.data.autoMuteExclusions, unicode("example.com"));
    await handleTabMenuClick(storage, local, none, SITE_MUTE_MENU_ID, tab);
    await handleTabMenuClick(storage, local, none, SUBDOMAINS_ALLOW_MENU_ID, tab);
    assert.deepEqual(storage.data.autoMuteExclusions, unicode("*.example.com"));
    await handleTabMenuClick(storage, local, none, SUBDOMAINS_MUTE_MENU_ID, tab);
    assert.deepEqual(storage.data.autoMuteExclusions, []);
    await handleTabMenuClick(storage, local, none, CONTAINER_ALLOW_MENU_ID, tab);
    assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], [work.cookieStoreId]);
    await handleTabMenuClick(storage, local, none, CONTAINER_MUTE_MENU_ID, tab);
    assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], []);
  });

  it("does nothing for other ids, also those of the object prototype", async () => {
    const storage = fakeStorage();
    const local = fakeStorage();
    const tab = { url: "https://example.com/", ...work };
    for (const id of [SEPARATOR_MENU_ID, "something-else", "toString", "constructor", 7]) {
      await handleTabMenuClick(storage, local, none, id, tab);
    }
    assert.deepEqual(storage.data, {});
    assert.deepEqual(local.data, {});
  });
});

describe("containerOffer", () => {
  const work = { cookieStoreId: "firefox-container-1" };
  const home = { cookieStoreId: "firefox-container-2" };
  const plain = { cookieStoreId: "firefox-default" };
  const listed = [work.cookieStoreId];
  const autoMuteOff = { ...none, autoMuteNormal: false };

  it("on macOS says auto-mute is off, where container exceptions do nothing", () => {
    for (const tabs of [[plain], [plain, work]]) {
      assert.deepEqual(containerOffer(tabs, listed, autoMuteOff, true), { allow: false, mute: false, note: MenuNote.AutoMuteOff });
    }
  });

  it("on macOS says when no tab in the window is in a container", () => {
    assert.deepEqual(containerOffer([plain, {}], listed, none, true), { allow: false, mute: false, note: MenuNote.NoContainerTabs });
    assert.deepEqual(containerOffer([], listed, none, true), { allow: false, mute: false, note: MenuNote.NoContainerTabs });
  });

  it("on macOS offers each item that does something on a tab in the window, whichever tab is active", () => {
    assert.deepEqual(containerOffer([plain, home], listed, none, true), { allow: true, mute: false });
    assert.deepEqual(containerOffer([plain, work], listed, none, true), { allow: false, mute: true });
    assert.deepEqual(containerOffer([plain, work, home], listed, none, true), { allow: true, mute: true });
  });

  it("elsewhere follows the right-clicked tab, saying only that auto-mute is off on a container tab", () => {
    assert.deepEqual(containerOffer([home], listed, none, false), { allow: true, mute: false });
    assert.deepEqual(containerOffer([work], listed, none, false), { allow: false, mute: true });
    assert.deepEqual(containerOffer([plain], listed, none, false), { allow: false, mute: false });
    assert.deepEqual(containerOffer([plain], listed, autoMuteOff, false), { allow: false, mute: false });
    assert.deepEqual(containerOffer([home], listed, autoMuteOff, false), { allow: false, mute: false, note: MenuNote.AutoMuteOff });
  });
});

describe("tabMenuState", () => {
  const on = { tabMenu: true };
  const shown = { visible: true, enabled: true };
  const disabled = { visible: true, enabled: false };
  const hidden = { visible: false, enabled: false };
  const noAccess = { visible: true, enabled: true, note: MenuNote.NeedsTabAccess };
  const offer = {
    None: { allow: false, mute: false },
    Allow: { allow: true, mute: false },
    Mute: { allow: false, mute: true },
  };
  const { Allow, Mute, None } = WebsiteMenuItem;
  const allHidden = {
    [MUTE_ALL_MENU_ID]: hidden,
    [UNMUTE_ALL_MENU_ID]: hidden,
    [MUTE_ALL_SEPARATOR_MENU_ID]: hidden,
    [TAB_MENU_ID]: hidden,
    [SITE_MUTE_MENU_ID]: hidden,
    [SUBDOMAINS_ALLOW_MENU_ID]: hidden,
    [SUBDOMAINS_MUTE_MENU_ID]: hidden,
    [SEPARATOR_MENU_ID]: hidden,
    [CONTAINER_ALLOW_MENU_ID]: hidden,
    [CONTAINER_MUTE_MENU_ID]: hidden,
  };
  /** The "mute all" items while "mute all" is not active, with their separator, and nothing else. */
  const base = {
    ...allHidden,
    [MUTE_ALL_MENU_ID]: shown,
    [UNMUTE_ALL_MENU_ID]: disabled,
    [MUTE_ALL_SEPARATOR_MENU_ID]: shown,
  };

  it("shows one item of each pair and the separator, those that do not apply disabled, so that Firefox groups them in a submenu", () => {
    assert.deepEqual(tabMenuState(on, true, NOT_TRACKING, offer.None, Allow, Allow), {
      ...base,
      [TAB_MENU_ID]: shown,
      [SUBDOMAINS_ALLOW_MENU_ID]: shown,
      [SEPARATOR_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: disabled,
    });
    assert.deepEqual(tabMenuState(on, false, NOT_TRACKING, offer.Allow, Allow, Allow), {
      ...base,
      [TAB_MENU_ID]: noAccess,
      [SUBDOMAINS_ALLOW_MENU_ID]: noAccess,
      [SEPARATOR_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: shown,
    });
    assert.deepEqual(tabMenuState(on, true, NOT_TRACKING, offer.Allow, None, None), {
      ...base,
      [TAB_MENU_ID]: disabled,
      [SUBDOMAINS_ALLOW_MENU_ID]: disabled,
      [SEPARATOR_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: shown,
    });
  });

  it("shows the subdomains items when only they apply", () => {
    assert.deepEqual(tabMenuState(on, true, NOT_TRACKING, offer.None, None, Mute), {
      ...base,
      [TAB_MENU_ID]: disabled,
      [SUBDOMAINS_MUTE_MENU_ID]: shown,
      [SEPARATOR_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: disabled,
    });
    assert.deepEqual(tabMenuState(on, true, NOT_TRACKING, offer.None, None, Allow), {
      ...base,
      [TAB_MENU_ID]: disabled,
      [SUBDOMAINS_ALLOW_MENU_ID]: shown,
      [SEPARATOR_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: disabled,
    });
  });

  it("shows the container's mute item for a listed one", () => {
    assert.deepEqual(tabMenuState(on, true, NOT_TRACKING, offer.Mute, Allow, Allow), {
      ...base,
      [TAB_MENU_ID]: shown,
      [SUBDOMAINS_ALLOW_MENU_ID]: shown,
      [SEPARATOR_MENU_ID]: shown,
      [CONTAINER_MUTE_MENU_ID]: shown,
    });
  });

  it("shows the website's mute item instead of its allow item for a website that is an exception", () => {
    assert.deepEqual(tabMenuState(on, true, NOT_TRACKING, offer.None, Mute, Allow), {
      ...base,
      [SITE_MUTE_MENU_ID]: shown,
      [SUBDOMAINS_ALLOW_MENU_ID]: shown,
      [SEPARATOR_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: disabled,
    });
    assert.deepEqual(tabMenuState(on, false, NOT_TRACKING, offer.Allow, Mute, Mute), {
      ...base,
      [TAB_MENU_ID]: noAccess,
      [SUBDOMAINS_ALLOW_MENU_ID]: noAccess,
      [SEPARATOR_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: shown,
    });
  });

  it("offers the allow items without tab access, never the mute items, as nothing to remove can be known", () => {
    assert.deepEqual(tabMenuState(on, false, NOT_TRACKING, offer.None, Allow, Allow), {
      ...base,
      [TAB_MENU_ID]: noAccess,
      [SUBDOMAINS_ALLOW_MENU_ID]: noAccess,
      [SEPARATOR_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: disabled,
    });
  });

  it("shows both container items when both can be clicked, and the allow item's note", () => {
    assert.deepEqual(tabMenuState(on, true, NOT_TRACKING, { allow: true, mute: true }, Allow, Allow), {
      ...base,
      [TAB_MENU_ID]: shown,
      [SUBDOMAINS_ALLOW_MENU_ID]: shown,
      [SEPARATOR_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: shown,
      [CONTAINER_MUTE_MENU_ID]: shown,
    });
    assert.deepEqual(tabMenuState(on, true, NOT_TRACKING, { allow: false, mute: false, note: MenuNote.AutoMuteOff }, Allow, Allow), {
      ...base,
      [TAB_MENU_ID]: shown,
      [SUBDOMAINS_ALLOW_MENU_ID]: shown,
      [SEPARATOR_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: { ...disabled, note: MenuNote.AutoMuteOff },
    });
  });

  it('lets only one of the "mute all" items be clicked: unmute all while mute all is active', () => {
    assert.deepEqual(tabMenuState(on, true, THREE_MUTED, offer.None, Allow, Allow), {
      ...base,
      [MUTE_ALL_MENU_ID]: disabled,
      [UNMUTE_ALL_MENU_ID]: { ...shown, count: 3 },
      [TAB_MENU_ID]: shown,
      [SUBDOMAINS_ALLOW_MENU_ID]: shown,
      [SEPARATOR_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: disabled,
    });
  });

  it('lets "mute all" be clicked again while every tracked tab is unmuted', () => {
    assert.deepEqual(tabMenuState(on, true, { tracked: 2, muted: 0 }, offer.None, None, None), {
      ...allHidden,
      [MUTE_ALL_MENU_ID]: shown,
      [UNMUTE_ALL_MENU_ID]: disabled,
    });
  });

  it('shows only the "mute all" items, without separators, when no other item could be clicked', () => {
    assert.deepEqual(tabMenuState(on, true, NOT_TRACKING, offer.None, None, None), {
      ...allHidden,
      [MUTE_ALL_MENU_ID]: shown,
      [UNMUTE_ALL_MENU_ID]: disabled,
    });
    assert.deepEqual(tabMenuState(on, true, THREE_MUTED, offer.None, None, None), {
      ...allHidden,
      [MUTE_ALL_MENU_ID]: disabled,
      [UNMUTE_ALL_MENU_ID]: { ...shown, count: 3 },
    });
  });

  it("hides every item while the setting is off", () => {
    assert.deepEqual(tabMenuState({ tabMenu: false }, true, NOT_TRACKING, offer.Allow, Allow, Allow), allHidden);
    assert.deepEqual(tabMenuState({ tabMenu: false }, true, THREE_MUTED, offer.None, None, None), allHidden);
  });
});

describe("tabMenuTitle", () => {
  const item = (id: string) => {
    const entry = TAB_MENU_ITEMS.find((candidate) => candidate.id === id);
    assert.ok(entry && "title" in entry, id);
    return entry;
  };

  it("says when a website item needs tab access", () => {
    const noAccess = { visible: true, enabled: false, note: MenuNote.NeedsTabAccess } as const;
    assert.equal(tabMenuTitle(item(TAB_MENU_ID), noAccess), MessageId.TabMenuAllowSoundNoAccess);
    assert.equal(tabMenuTitle(item(SUBDOMAINS_ALLOW_MENU_ID), noAccess), MessageId.TabMenuAllowSubdomainsNoAccess);
  });

  it("says why the container allow item is disabled", () => {
    const off = { visible: true, enabled: false, note: MenuNote.AutoMuteOff } as const;
    const noTabs = { visible: true, enabled: false, note: MenuNote.NoContainerTabs } as const;
    assert.equal(tabMenuTitle(item(CONTAINER_ALLOW_MENU_ID), off), MessageId.TabMenuAllowContainerAutoMuteOff);
    assert.equal(tabMenuTitle(item(CONTAINER_ALLOW_MENU_ID), noTabs), MessageId.TabMenuAllowContainerNoContainerTabs);
    assert.equal(tabMenuTitle(item(TAB_MENU_ID), off), MessageId.TabMenuAllowSound);
  });

  it('counts the tabs "unmute all" unmutes', () => {
    const counted = { visible: true, enabled: true, count: 3 };
    assert.equal(tabMenuTitle(item(UNMUTE_ALL_MENU_ID), counted), MessageId.TabMenuUnmuteAllCount);
    assert.equal(tabMenuSubstitution(counted), "3");
    assert.equal(tabMenuTitle(item(UNMUTE_ALL_MENU_ID), { visible: true, enabled: false }), MessageId.TabMenuUnmuteAll);
    assert.equal(tabMenuSubstitution({ visible: true, enabled: false }), undefined);
  });

  it("keeps the plain title otherwise", () => {
    const disabled = { visible: true, enabled: false };
    assert.equal(tabMenuTitle(item(TAB_MENU_ID), disabled), MessageId.TabMenuAllowSound);
    assert.equal(tabMenuTitle(item(TAB_MENU_ID), undefined), MessageId.TabMenuAllowSound);
    assert.equal(tabMenuTitle(item(CONTAINER_ALLOW_MENU_ID), disabled), MessageId.TabMenuAllowContainer);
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

  it('is true for the tabs "mute all" muted', () => {
    assert.equal(tabMenuChanged({ [TrackedList.GloballyMuted]: {} }, "session"), true);
    assert.equal(tabMenuChanged({ [TrackedList.AutoMuted]: {} }, "session"), false);
    assert.equal(tabMenuChanged({ [TrackedList.GloballyMuted]: {} }, "local"), false);
  });

  it("is false for other settings and storages", () => {
    assert.equal(tabMenuChanged({ [SettingKey.AutoMuteExclusionsPrivate]: {} }, "sync"), false);
    assert.equal(tabMenuChanged({ [CONTAINER_EXCLUSIONS_KEY]: {} }, "sync"), false);
    assert.equal(tabMenuChanged({ [SettingKey.TabMenu]: {} }, "session"), false);
  });
});
