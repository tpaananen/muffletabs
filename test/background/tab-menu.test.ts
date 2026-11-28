import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clickTabMenu,
  createTabMenu,
  followActiveTab,
  showTabMenu,
  type TabMenuDeps,
  updateTabMenu,
} from "../../src/background/tab-menu.ts";
import { CONTAINER_EXCLUSIONS_KEY } from "../../src/lib/container-exclusions.ts";
import { MessageId } from "../../src/lib/messages.ts";
import { SettingKey } from "../../src/lib/settings.ts";
import {
  CONTAINER_ALLOW_MENU_ID,
  CONTAINER_MUTE_MENU_ID,
  type MenuItemState,
  MUTE_ALL_MENU_ID,
  MUTE_ALL_SEPARATOR_MENU_ID,
  SEPARATOR_MENU_ID,
  SITE_MUTE_MENU_ID,
  SUBDOMAINS_ALLOW_MENU_ID,
  SUBDOMAINS_MUTE_MENU_ID,
  TAB_MENU_ID,
  UNMUTE_ALL_MENU_ID,
} from "../../src/lib/tab-menu.ts";
import { TrackedList } from "../../src/lib/tracked-tabs.ts";
import {
  ascii,
  type FakeMenuItem,
  type FakeTab,
  fakeAction,
  fakeMenus,
  fakeStorage,
  fakeTabs,
  fakeTabsPermission,
  mutedIds,
  unicode,
} from "../fakes.ts";

interface Setup {
  os?: string;
  hasTabs?: boolean;
  /** Whether the user refuses tab access when asked for it. */
  denyRequest?: boolean;
  settings?: Record<string, unknown>;
  containers?: string[];
  tabs?: FakeTab[];
  existing?: Record<string, FakeMenuItem>;
}

/** Whether an item shows and whether it can be clicked. */
type ShownState = Pick<FakeMenuItem, "visible" | "enabled">;

/** The allow item of a pair shown as given, or the mute item shown. */
type Pair = MenuItemState | "mute";

const work = "firefox-container-1";
const shopping = "firefox-container-2";

function setup({ os = "linux", hasTabs = true, denyRequest = false, settings = {}, containers, tabs = [], existing }: Setup = {}) {
  const { menus, runtime } = fakeMenus(os, existing);
  /** Whether tab access is granted, and how many times it was asked for. */
  const access = { granted: hasTabs, requests: 0 };
  const sync = fakeStorage(settings);
  const local = fakeStorage(containers ? { [CONTAINER_EXCLUSIONS_KEY]: containers } : {});
  const session = fakeStorage();
  const fake = fakeTabs(tabs);
  const action = fakeAction();
  const deps: TabMenuDeps = {
    menus,
    runtime,
    permissions: {
      contains: async () => access.granted,
      // Counts the request at once, so a test can tell whether it came before anything was awaited.
      request: (_permissions) => {
        access.requests++;
        if (!denyRequest) access.granted = true;
        return Promise.resolve(access.granted);
      },
    },
    tabs: fake,
    getMessage: (name, substitutions) => (substitutions === undefined ? name : `${name}:${substitutions}`),
    settings: sync,
    local,
    muteAll: {
      globalMute: { tabs: fake, session },
      autoMute: { tabs: fake, settings: sync, local, session },
      badge: { action, tabs: fake, permissions: fakeTabsPermission(hasTabs), session, getMessage: (name) => name },
      nothingToMuteMs: 0,
    },
  };
  return { menus, sync, local, session, tabs: fake.tabs, badges: action.state.badges, deps, access };
}

/** Each item's visibility, by id. */
function visible(items: Record<string, FakeMenuItem>): Record<string, boolean | undefined> {
  return Object.fromEntries(Object.entries(items).map(([id, item]) => [id, item.visible]));
}

/** Each item's visibility and whether it can be clicked, by id. */
function state(items: Record<string, FakeMenuItem>): Record<string, ShownState> {
  return Object.fromEntries(Object.entries(items).map(([id, { visible, enabled }]) => [id, { visible, enabled }]));
}

const shown = { visible: true, enabled: true };
const disabled = { visible: true, enabled: false };
const hidden = { visible: false, enabled: false };

/** The "mute all" items while "mute all" is not active. */
const muteAllItems = { [MUTE_ALL_MENU_ID]: shown, [UNMUTE_ALL_MENU_ID]: disabled };

/**
 * The state of a shown menu: the "mute all" items and their separator, the website pair, the website and
 * subdomains pair, the separator, the container pair.
 */
function menu(site: Pair, subdomains: Pair, container: Pair): Record<string, MenuItemState> {
  const pair = (allowId: string, muteId: string, item: Pair) =>
    item === "mute" ? { [allowId]: hidden, [muteId]: shown } : { [allowId]: item, [muteId]: hidden };
  return {
    ...muteAllItems,
    [MUTE_ALL_SEPARATOR_MENU_ID]: shown,
    ...pair(TAB_MENU_ID, SITE_MUTE_MENU_ID, site),
    ...pair(SUBDOMAINS_ALLOW_MENU_ID, SUBDOMAINS_MUTE_MENU_ID, subdomains),
    [SEPARATOR_MENU_ID]: shown,
    ...pair(CONTAINER_ALLOW_MENU_ID, CONTAINER_MUTE_MENU_ID, container),
  };
}

const ALL_IDS = [
  MUTE_ALL_MENU_ID,
  UNMUTE_ALL_MENU_ID,
  MUTE_ALL_SEPARATOR_MENU_ID,
  TAB_MENU_ID,
  SITE_MUTE_MENU_ID,
  SUBDOMAINS_ALLOW_MENU_ID,
  SUBDOMAINS_MUTE_MENU_ID,
  SEPARATOR_MENU_ID,
  CONTAINER_ALLOW_MENU_ID,
  CONTAINER_MUTE_MENU_ID,
];

/** Every item created, shown and enabled, as a menu that later calls change. */
const allShown = Object.fromEntries(ALL_IDS.map((id) => [id, { ...shown }]));

const allHidden = Object.fromEntries(ALL_IDS.map((id) => [id, hidden]));

/** Only the "mute all" items, as where no other item could be clicked. */
const onlyMuteAll = { ...allHidden, ...muteAllItems };

describe("createTabMenu", () => {
  it("creates every item in the tab menu in order, the container items for the active tab", async () => {
    const { menus, deps } = setup({ tabs: [{ id: 1, muted: false, active: true, cookieStoreId: work }] });
    await createTabMenu(deps);
    assert.deepEqual(menus.items, {
      [MUTE_ALL_MENU_ID]: { contexts: ["tab"], title: MessageId.TabMenuMuteAll, ...shown },
      [UNMUTE_ALL_MENU_ID]: { contexts: ["tab"], title: MessageId.TabMenuUnmuteAll, ...disabled },
      [MUTE_ALL_SEPARATOR_MENU_ID]: { contexts: ["tab"], type: "separator", ...shown },
      [TAB_MENU_ID]: { contexts: ["tab"], title: MessageId.TabMenuAllowSound, ...shown },
      [SITE_MUTE_MENU_ID]: { contexts: ["tab"], title: MessageId.TabMenuMuteSite, ...hidden },
      [SUBDOMAINS_ALLOW_MENU_ID]: { contexts: ["tab"], title: MessageId.TabMenuAllowSubdomains, ...shown },
      [SUBDOMAINS_MUTE_MENU_ID]: { contexts: ["tab"], title: MessageId.TabMenuMuteSubdomains, ...hidden },
      [SEPARATOR_MENU_ID]: { contexts: ["tab"], type: "separator", ...shown },
      [CONTAINER_ALLOW_MENU_ID]: { contexts: ["tab"], title: MessageId.TabMenuAllowContainer, ...shown },
      [CONTAINER_MUTE_MENU_ID]: { contexts: ["tab"], title: MessageId.TabMenuMuteContainer, ...hidden },
    });
    assert.deepEqual(Object.keys(menus.items), ALL_IDS);
  });

  it("replaces the items Firefox kept from an earlier version, so that new items show in order", async () => {
    const earlier = {
      [TAB_MENU_ID]: { ...shown },
      [SITE_MUTE_MENU_ID]: { ...shown },
      [CONTAINER_ALLOW_MENU_ID]: { ...shown },
      [CONTAINER_MUTE_MENU_ID]: { ...shown },
      "an-old-item": { ...shown },
    };
    const { menus, deps } = setup({ hasTabs: false, existing: earlier });
    await createTabMenu(deps);
    assert.deepEqual(Object.keys(menus.items), ALL_IDS);
    assert.deepEqual(state(menus.items), menu(shown, shown, disabled));
    assert.equal(menus.items[TAB_MENU_ID]?.title, MessageId.TabMenuAllowSoundNoAccess);
  });

  it("creates the items once, in order, when Firefox starts and updates the add-on at the same time", async () => {
    const { menus, deps } = setup({ existing: allShown });
    await Promise.all([createTabMenu(deps), createTabMenu(deps)]);
    assert.deepEqual(Object.keys(menus.items), ALL_IDS);
  });

  it("fails when an item cannot be created", async () => {
    const { menus, deps } = setup({ existing: allShown });
    menus.removeAll = async () => {};
    await assert.rejects(createTabMenu(deps), /already exists/);
  });
});

describe("updateTabMenu", () => {
  it("offers the website items without tab access, as clicking one asks for it", async () => {
    const { menus, deps } = setup({
      hasTabs: false,
      tabs: [{ id: 1, muted: false, active: true, cookieStoreId: work }],
      existing: allShown,
    });
    await updateTabMenu(deps);
    assert.deepEqual(state(menus.items), menu(shown, shown, shown));
  });

  it("disables the container item outside containers, keeping the submenu for Firefox", async () => {
    const { menus, deps } = setup({ tabs: [{ id: 1, muted: false, active: true }], existing: allShown });
    await updateTabMenu(deps);
    assert.deepEqual(state(menus.items), menu(shown, shown, disabled));
  });

  it("offers the website items without tab access also outside containers", async () => {
    const { menus, deps } = setup({ hasTabs: false, tabs: [{ id: 1, muted: false, active: true }], existing: allShown });
    await updateTabMenu(deps);
    assert.deepEqual(state(menus.items), menu(shown, shown, disabled));
  });

  it('shows only the "mute all" items when no other item could be clicked', async () => {
    const active = [{ id: 1, muted: false, active: true, incognito: true, cookieStoreId: "firefox-private" }];
    const { menus, deps } = setup({ hasTabs: false, tabs: active, existing: allShown });
    await updateTabMenu(deps);
    assert.deepEqual(state(menus.items), onlyMuteAll);
  });

  it('lets "unmute all" be clicked instead of "mute all" while mute all is active', async () => {
    const tabs = [
      { id: 1, muted: false, active: true },
      { id: 2, muted: true },
      { id: 3, muted: true },
      { id: 4, muted: false },
    ];
    const { menus, session, deps } = setup({ tabs, existing: allShown });
    // Tab 4 is tracked but was unmuted from the toolbar button's list: it is not counted.
    session.data[TrackedList.GloballyMuted] = [2, 3, 4];
    await updateTabMenu(deps);
    assert.deepEqual(state(menus.items), { ...menu(shown, shown, disabled), [MUTE_ALL_MENU_ID]: disabled, [UNMUTE_ALL_MENU_ID]: shown });
    assert.equal(menus.items[UNMUTE_ALL_MENU_ID]?.title, `${MessageId.TabMenuUnmuteAllCount}:2`);
    session.data[TrackedList.GloballyMuted] = [];
    await updateTabMenu(deps);
    assert.equal(menus.items[UNMUTE_ALL_MENU_ID]?.title, MessageId.TabMenuUnmuteAll);
  });

  it("hides every item while the tab menu setting is off", async () => {
    const { menus, deps } = setup({
      settings: { [SettingKey.TabMenu]: false },
      tabs: [{ id: 1, muted: false, active: true, cookieStoreId: work }],
      existing: allShown,
    });
    await updateTabMenu(deps);
    assert.deepEqual(visible(menus.items), Object.fromEntries(ALL_IDS.map((id) => [id, false])));
  });

  it("shows the website item by default on every platform", async () => {
    for (const os of ["mac", "linux", "win"]) {
      const { menus, deps } = setup({ os, existing: allShown });
      await updateTabMenu(deps);
      assert.equal(menus.items[TAB_MENU_ID]?.visible, true, os);
    }
  });

  it("offers to mute again in the active tab's container when it is an exception", async () => {
    const { menus, deps } = setup({
      containers: [work],
      tabs: [{ id: 1, muted: false, active: true, cookieStoreId: work }],
      existing: allShown,
    });
    await updateTabMenu(deps);
    assert.deepEqual(state(menus.items), menu(shown, shown, "mute"));
  });
});

describe("tab access in the titles", () => {
  it("says on the website items that they need tab access, and stops once it is granted", async () => {
    const { menus, deps, access } = setup({ hasTabs: false, tabs: [{ id: 1, muted: false, active: true, cookieStoreId: work }] });
    await createTabMenu(deps);
    assert.equal(menus.items[TAB_MENU_ID]?.title, MessageId.TabMenuAllowSoundNoAccess);
    assert.equal(menus.items[SUBDOMAINS_ALLOW_MENU_ID]?.title, MessageId.TabMenuAllowSubdomainsNoAccess);
    assert.equal(menus.items[CONTAINER_ALLOW_MENU_ID]?.title, MessageId.TabMenuAllowContainer);
    access.granted = true;
    await updateTabMenu(deps);
    assert.equal(menus.items[TAB_MENU_ID]?.title, MessageId.TabMenuAllowSound);
    assert.equal(menus.items[SUBDOMAINS_ALLOW_MENU_ID]?.title, MessageId.TabMenuAllowSubdomains);
    assert.equal(menus.items[SEPARATOR_MENU_ID]?.title, undefined);
  });
});

describe("showTabMenu", () => {
  const tabs: FakeTab[] = [
    { id: 1, muted: false, active: true },
    { id: 2, muted: false, cookieStoreId: shopping },
  ];
  const clicked = { cookieStoreId: shopping };

  it("sets the items for the right-clicked tab and redraws the menu", async () => {
    const { menus, deps } = setup({ hasTabs: false, tabs, existing: allShown });
    await showTabMenu(deps, ["tab"], clicked);
    assert.deepEqual(state(menus.items), menu(shown, shown, shown));
    assert.equal(menus.refreshes, 1);
  });

  it("offers to mute the website and its subdomains again where exactly that wildcard is an exception", async () => {
    const settings = { [SettingKey.AutoMuteExclusions]: unicode("*.example.com") };
    const { menus, deps } = setup({ settings, tabs, existing: allShown });
    await showTabMenu(deps, ["tab"], { ...clicked, url: "https://example.com/" });
    assert.deepEqual(state(menus.items), menu(disabled, "mute", shown));
    await showTabMenu(deps, ["tab"], { ...clicked, url: "https://news.example.com/" });
    assert.deepEqual(state(menus.items), menu(disabled, disabled, shown));
    await showTabMenu(deps, ["tab"], { url: "about:blank" });
    assert.deepEqual(state(menus.items), onlyMuteAll);
  });

  it("offers to mute again on the right-clicked tab's website when it is exactly an exception", async () => {
    const settings = { [SettingKey.AutoMuteExclusions]: ascii("example.com", "*.wild.com") };
    const { menus, deps } = setup({ settings, tabs, existing: allShown });
    await showTabMenu(deps, ["tab"], { url: "https://www.example.com/" });
    assert.deepEqual(state(menus.items), menu("mute", shown, disabled));
    await showTabMenu(deps, ["tab"], { ...clicked, url: "https://a.wild.com/" });
    assert.deepEqual(state(menus.items), menu(disabled, disabled, shown));
  });

  it("disables the subdomains item for IP addresses and single-label hosts", async () => {
    const { menus, deps } = setup({ tabs, existing: allShown });
    for (const url of ["http://127.0.0.1:3000/", "http://[::1]/", "http://192.168.1.1/", "http://localhost:3000/"]) {
      await showTabMenu(deps, ["tab"], { url });
      assert.deepEqual(state(menus.items), menu(shown, disabled, disabled), url);
    }
  });

  it('shows only the "mute all" items for a tab in a private window, also on an exception', async () => {
    const settings = { [SettingKey.AutoMuteExclusions]: ascii("example.com", "*.example.com") };
    const { menus, deps } = setup({ settings, tabs, existing: allShown });
    await showTabMenu(deps, ["tab"], { url: "https://example.com/", incognito: true, cookieStoreId: "firefox-private" });
    assert.deepEqual(state(menus.items), onlyMuteAll);
    await showTabMenu(deps, ["tab"], { url: "https://other.com/", incognito: true, cookieStoreId: "firefox-private" });
    assert.deepEqual(state(menus.items), onlyMuteAll);
  });

  it("changes nothing on macOS, where an open menu must not be redrawn", async () => {
    const { menus, deps } = setup({ os: "mac", settings: { [SettingKey.TabMenu]: true }, tabs, existing: allShown });
    await showTabMenu(deps, ["tab"], clicked);
    assert.deepEqual(menus.items, allShown);
    assert.equal(menus.refreshes, 0);
  });

  it("ignores other menus and menus without a tab", async () => {
    const { menus, deps } = setup({ tabs, existing: allShown });
    await showTabMenu(deps, ["page"], clicked);
    await showTabMenu(deps, ["tab"]);
    assert.deepEqual(menus.items, allShown);
    assert.equal(menus.refreshes, 0);
  });
});

describe("followActiveTab", () => {
  const tabs: FakeTab[] = [{ id: 1, muted: false, active: true, cookieStoreId: work }];

  it("sets the items for the active tab on macOS", async () => {
    const { menus, deps } = setup({ os: "mac", settings: { [SettingKey.TabMenu]: true }, hasTabs: false, tabs, existing: allShown });
    await followActiveTab(deps);
    assert.deepEqual(state(menus.items), menu(shown, shown, shown));
  });

  it("offers on macOS to mute again on the active tab's website when it is exactly an exception", async () => {
    const settings = { [SettingKey.TabMenu]: true, [SettingKey.AutoMuteExclusions]: ascii("example.com") };
    const active = [{ id: 1, muted: false, active: true, url: "https://example.com/" }];
    const { menus, deps } = setup({ os: "mac", settings, tabs: active, existing: allShown });
    await followActiveTab(deps);
    assert.deepEqual(state(menus.items), menu("mute", shown, disabled));
  });

  it("offers on macOS to mute the active tab's website and subdomains again when exactly that wildcard is an exception", async () => {
    const settings = { [SettingKey.TabMenu]: true, [SettingKey.AutoMuteExclusions]: ascii("*.example.com") };
    const active = [{ id: 1, muted: false, active: true, url: "https://example.com/" }];
    const { menus, deps } = setup({ os: "mac", settings, tabs: active, existing: allShown });
    await followActiveTab(deps);
    assert.deepEqual(state(menus.items), menu(shown, "mute", disabled));
  });

  it("keeps allowing sound on macOS on any other active tab, as the menu may open on another one", async () => {
    const settings = { [SettingKey.TabMenu]: true, [SettingKey.AutoMuteExclusions]: ascii("*.example.com") };
    const active = [{ id: 1, muted: false, active: true, url: "https://news.example.com/" }];
    const { menus, deps } = setup({ os: "mac", settings, tabs: active, existing: allShown });
    await followActiveTab(deps);
    assert.deepEqual(state(menus.items), menu(shown, shown, disabled));
  });

  it("lets the container items on macOS follow every tab in the window, not only the active one", async () => {
    const home = "firefox-container-2";
    const windowTabs: FakeTab[] = [
      { id: 1, muted: false, active: true, url: "https://example.com/" },
      { id: 2, muted: false, cookieStoreId: home },
    ];
    const { menus, deps } = setup({ os: "mac", tabs: windowTabs, existing: allShown });
    await followActiveTab(deps);
    assert.deepEqual(state(menus.items), menu(shown, shown, shown));

    windowTabs.push({ id: 3, muted: false, cookieStoreId: work });
    const both = setup({ os: "mac", containers: [work], tabs: windowTabs, existing: allShown });
    await followActiveTab(both.deps);
    assert.deepEqual(state(both.menus.items), { ...menu(shown, shown, shown), [CONTAINER_MUTE_MENU_ID]: shown });
  });

  it("leaves out a closing tab on macOS, which Firefox may still list", async () => {
    const windowTabs: FakeTab[] = [
      { id: 1, muted: false, active: true, url: "https://example.com/" },
      { id: 2, muted: false, cookieStoreId: work },
    ];
    const { menus, deps } = setup({ os: "mac", tabs: windowTabs, existing: allShown });
    await followActiveTab(deps, [2]);
    assert.deepEqual(state(menus.items), menu(shown, shown, disabled));
    assert.equal(menus.items[CONTAINER_ALLOW_MENU_ID]?.title, MessageId.TabMenuAllowContainerNoContainerTabs);
  });

  it("leaves out every tab of a burst that closed together on macOS", async () => {
    const windowTabs: FakeTab[] = [
      { id: 1, muted: false, active: true, url: "https://example.com/" },
      { id: 2, muted: false, cookieStoreId: work },
      { id: 3, muted: false, cookieStoreId: work },
    ];
    const { menus, deps } = setup({ os: "mac", tabs: windowTabs, existing: allShown });
    await followActiveTab(deps, [2, 3]);
    assert.deepEqual(state(menus.items), menu(shown, shown, disabled));
    assert.equal(menus.items[CONTAINER_ALLOW_MENU_ID]?.title, MessageId.TabMenuAllowContainerNoContainerTabs);
  });

  it("says on macOS why the container item is disabled", async () => {
    const plain: FakeTab[] = [{ id: 1, muted: false, active: true, url: "https://example.com/" }];
    const noContainers = setup({ os: "mac", tabs: plain, existing: allShown });
    await followActiveTab(noContainers.deps);
    assert.equal(noContainers.menus.items[CONTAINER_ALLOW_MENU_ID]?.title, MessageId.TabMenuAllowContainerNoContainerTabs);

    const off = setup({ os: "mac", settings: { [SettingKey.AutoMuteNormal]: false }, tabs, existing: allShown });
    await followActiveTab(off.deps);
    assert.deepEqual(state(off.menus.items), menu(shown, shown, disabled));
    assert.equal(off.menus.items[CONTAINER_ALLOW_MENU_ID]?.title, MessageId.TabMenuAllowContainerAutoMuteOff);

    const allowed = setup({ os: "mac", tabs, existing: allShown });
    await followActiveTab(allowed.deps);
    assert.equal(allowed.menus.items[CONTAINER_ALLOW_MENU_ID]?.title, MessageId.TabMenuAllowContainer);
  });

  it('shows only the "mute all" items on macOS while the active tab is in a private window', async () => {
    const settings = { [SettingKey.TabMenu]: true };
    const active = [{ id: 1, muted: false, active: true, incognito: true, url: "https://example.com/", cookieStoreId: "firefox-private" }];
    const { menus, deps } = setup({ os: "mac", settings, tabs: active, existing: allShown });
    await followActiveTab(deps);
    assert.deepEqual(state(menus.items), onlyMuteAll);
  });

  it("does nothing elsewhere, where the menu follows the right-clicked tab", async () => {
    const { menus, deps } = setup({ tabs, existing: allShown });
    await followActiveTab(deps);
    assert.deepEqual(menus.items, allShown);
  });
});

describe("clickTabMenu", () => {
  describe("without tab access", () => {
    // Without tab access Firefox leaves out the clicked tab's address.
    const tabs: FakeTab[] = [{ id: 1, muted: false, url: "https://www.example.com/page" }];

    it("asks for it before anything is awaited, then adds the tab's website", async () => {
      const { sync, deps, access } = setup({ hasTabs: false, tabs });
      const click = clickTabMenu(deps, TAB_MENU_ID, { id: 1 });
      assert.equal(access.requests, 1);
      await click;
      assert.deepEqual(sync.data[SettingKey.AutoMuteExclusions], unicode("example.com"));
    });

    it("adds the wildcard for the website and its subdomains once access is granted", async () => {
      const { sync, deps } = setup({ hasTabs: false, tabs });
      await clickTabMenu(deps, SUBDOMAINS_ALLOW_MENU_ID, { id: 1 });
      assert.deepEqual(sync.data[SettingKey.AutoMuteExclusions], unicode("*.example.com"));
    });

    it("adds nothing when access is refused", async () => {
      const { sync, deps, access } = setup({ hasTabs: false, denyRequest: true, tabs });
      await clickTabMenu(deps, TAB_MENU_ID, { id: 1 });
      await clickTabMenu(deps, SUBDOMAINS_ALLOW_MENU_ID, { id: 1 });
      assert.equal(access.requests, 2);
      assert.deepEqual(sync.data, {});
    });

    it("asks nothing for the other items or a private tab", async () => {
      const { deps, access } = setup({ hasTabs: false, tabs });
      for (const id of [SITE_MUTE_MENU_ID, SUBDOMAINS_MUTE_MENU_ID, CONTAINER_ALLOW_MENU_ID, CONTAINER_MUTE_MENU_ID, "something-else"]) {
        await clickTabMenu(deps, id, { id: 1, cookieStoreId: work });
      }
      await clickTabMenu(deps, TAB_MENU_ID, { id: 1, incognito: true });
      assert.equal(access.requests, 0);
    });
  });

  it("adds the tab's website to the exceptions, also when the tab is muted", async () => {
    const { sync, deps } = setup();
    const tab = { url: "https://www.example.com/page", incognito: false, mutedInfo: { muted: true } };
    await clickTabMenu(deps, TAB_MENU_ID, tab);
    assert.deepEqual(sync.data[SettingKey.AutoMuteExclusions], unicode("example.com"));
  });

  it("removes only the exception that is exactly the tab's website", async () => {
    const { sync, deps } = setup({ settings: { [SettingKey.AutoMuteExclusions]: ascii("example.com", "*.example.com") } });
    await clickTabMenu(deps, SITE_MUTE_MENU_ID, { url: "https://www.example.com/page" });
    assert.deepEqual(sync.data[SettingKey.AutoMuteExclusions], ascii("*.example.com"));
    await clickTabMenu(deps, SITE_MUTE_MENU_ID, { url: "https://news.example.com/" });
    assert.deepEqual(sync.data[SettingKey.AutoMuteExclusions], ascii("*.example.com"));
  });

  it("allows sound on the tab's website and all its subdomains, and mutes them again", async () => {
    const { sync, deps } = setup({ settings: { [SettingKey.AutoMuteExclusions]: ascii("a.com", "news.example.com") } });
    await clickTabMenu(deps, SUBDOMAINS_ALLOW_MENU_ID, { url: "https://www.example.com/page" });
    assert.deepEqual(sync.data[SettingKey.AutoMuteExclusions], [...ascii("a.com", "news.example.com"), ...unicode("*.example.com")]);
    await clickTabMenu(deps, SUBDOMAINS_MUTE_MENU_ID, { url: "https://example.com/" });
    assert.deepEqual(sync.data[SettingKey.AutoMuteExclusions], ascii("a.com"));
  });

  it("saves nothing for a tab in a private window, as on macOS an item set for another tab may be clicked", async () => {
    const initial = { [SettingKey.AutoMuteExclusions]: ascii("example.com", "*.example.com") };
    const { sync, local, deps } = setup({ os: "mac", settings: { ...initial, [SettingKey.TabMenu]: true } });
    const tab = { url: "https://example.com/", incognito: true, cookieStoreId: "firefox-private" };
    for (const id of ALL_IDS.filter((id) => id !== MUTE_ALL_MENU_ID && id !== UNMUTE_ALL_MENU_ID)) {
      await clickTabMenu(deps, id, tab);
    }
    await clickTabMenu(deps, TAB_MENU_ID, { ...tab, url: "https://other.com/" });
    await clickTabMenu(deps, SUBDOMAINS_ALLOW_MENU_ID, { ...tab, url: "https://other.com/" });
    assert.deepEqual(sync.data[SettingKey.AutoMuteExclusions], initial[SettingKey.AutoMuteExclusions]);
    assert.deepEqual(local.data, {});
  });

  it("allows sound in the tab's container, and mutes it again", async () => {
    const { local, deps } = setup();
    await clickTabMenu(deps, CONTAINER_ALLOW_MENU_ID, { cookieStoreId: work });
    assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], [work]);
    await clickTabMenu(deps, CONTAINER_MUTE_MENU_ID, { cookieStoreId: work });
    assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], []);
  });

  it("allows sound in the tab's container on macOS with the default settings", async () => {
    const { local, deps } = setup({ os: "mac" });
    await clickTabMenu(deps, CONTAINER_ALLOW_MENU_ID, { cookieStoreId: work });
    assert.deepEqual(local.data[CONTAINER_EXCLUSIONS_KEY], [work]);
  });

  it("mutes every tab, and unmutes them again, like the toolbar button's popup, on any tab or none", async () => {
    const { tabs, badges, deps, access } = setup({
      hasTabs: false,
      tabs: [
        { id: 1, muted: false },
        { id: 2, muted: true },
        { id: 3, muted: false, incognito: true },
      ],
    });
    await clickTabMenu(deps, MUTE_ALL_MENU_ID, { id: 3, incognito: true });
    assert.deepEqual(mutedIds(tabs), [1, 2, 3]);
    assert.deepEqual(badges, ["2"]);
    await clickTabMenu(deps, UNMUTE_ALL_MENU_ID);
    assert.deepEqual(mutedIds(tabs), [2]);
    assert.equal(access.requests, 0);
  });

  it('leaves "mute all" as it is when its other item is clicked', async () => {
    const { tabs, deps } = setup({ tabs: [{ id: 1, muted: false }] });
    await clickTabMenu(deps, UNMUTE_ALL_MENU_ID);
    assert.deepEqual(mutedIds(tabs), []);
    await clickTabMenu(deps, MUTE_ALL_MENU_ID);
    tabs.push({ id: 2, muted: false });
    await clickTabMenu(deps, MUTE_ALL_MENU_ID);
    assert.deepEqual(mutedIds(tabs), [1]);
  });

  it("does nothing without a tab or for another item", async () => {
    const { sync, local, deps } = setup();
    await clickTabMenu(deps, TAB_MENU_ID);
    await clickTabMenu(deps, "something-else", { url: "https://example.com/", cookieStoreId: work });
    await clickTabMenu(deps, SEPARATOR_MENU_ID, { url: "https://example.com/", cookieStoreId: work });
    assert.deepEqual(sync.data, {});
    assert.deepEqual(local.data, {});
  });
});
