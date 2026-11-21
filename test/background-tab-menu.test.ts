import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clickTabMenu, createTabMenu, followActiveTab, showTabMenu, type TabMenuDeps, updateTabMenu } from "../src/background/tab-menu.ts";
import { CONTAINER_EXCLUSIONS_KEY } from "../src/lib/container-exclusions.ts";
import { MessageId } from "../src/lib/messages.ts";
import { SettingKey } from "../src/lib/settings.ts";
import { CONTAINER_ALLOW_MENU_ID, CONTAINER_MUTE_MENU_ID, SITE_MUTE_MENU_ID, TAB_MENU_ID } from "../src/lib/tab-menu.ts";
import { ascii, type FakeMenuItem, type FakeTab, fakeMenus, fakeStorage, fakeTabs, unicode } from "./fakes.ts";

const work = "firefox-container-1";
const shopping = "firefox-container-2";

interface Setup {
  os?: string;
  hasTabs?: boolean;
  settings?: Record<string, unknown>;
  containers?: string[];
  tabs?: FakeTab[];
  existing?: Record<string, FakeMenuItem>;
}

function setup({ os = "linux", hasTabs = true, settings = {}, containers, tabs = [], existing }: Setup = {}) {
  const { menus, runtime } = fakeMenus(os, existing);
  const sync = fakeStorage(settings);
  const local = fakeStorage(containers ? { [CONTAINER_EXCLUSIONS_KEY]: containers } : {});
  const deps: TabMenuDeps = {
    menus,
    runtime,
    permissions: { contains: async () => hasTabs },
    tabs: fakeTabs(tabs),
    getMessage: (name) => name,
    settings: sync,
    local,
  };
  return { menus, sync, local, deps };
}

/** Each item's visibility, by id. */
function visible(items: Record<string, FakeMenuItem>): Record<string, boolean | undefined> {
  return Object.fromEntries(Object.entries(items).map(([id, item]) => [id, item.visible]));
}

/** Each item's visibility and whether it can be clicked, by id. */
function state(items: Record<string, FakeMenuItem>): Record<string, Pick<FakeMenuItem, "visible" | "enabled">> {
  return Object.fromEntries(Object.entries(items).map(([id, { visible, enabled }]) => [id, { visible, enabled }]));
}

const shown = { visible: true, enabled: true };
const disabled = { visible: true, enabled: false };
const hidden = { visible: false, enabled: false };

/** All four items created, shown and enabled, as a menu that later calls change. */
const allShown = {
  [TAB_MENU_ID]: { ...shown },
  [SITE_MUTE_MENU_ID]: { ...shown },
  [CONTAINER_ALLOW_MENU_ID]: { ...shown },
  [CONTAINER_MUTE_MENU_ID]: { ...shown },
};

const allHidden = {
  [TAB_MENU_ID]: hidden,
  [SITE_MUTE_MENU_ID]: hidden,
  [CONTAINER_ALLOW_MENU_ID]: hidden,
  [CONTAINER_MUTE_MENU_ID]: hidden,
};

describe("createTabMenu", () => {
  it("creates every item in the tab menu, the container items for the active tab", async () => {
    const { menus, deps } = setup({ tabs: [{ id: 1, muted: false, active: true, cookieStoreId: work }] });
    await createTabMenu(deps);
    assert.deepEqual(menus.items, {
      [TAB_MENU_ID]: { contexts: ["tab"], title: MessageId.TabMenuAllowSound, ...shown },
      [SITE_MUTE_MENU_ID]: { contexts: ["tab"], title: MessageId.TabMenuMuteSite, ...hidden },
      [CONTAINER_ALLOW_MENU_ID]: { contexts: ["tab"], title: MessageId.TabMenuAllowContainer, ...shown },
      [CONTAINER_MUTE_MENU_ID]: { contexts: ["tab"], title: MessageId.TabMenuMuteContainer, ...hidden },
    });
  });

  it("updates the items Firefox kept from before", async () => {
    const { menus, deps } = setup({ hasTabs: false, existing: allShown });
    await createTabMenu(deps);
    assert.deepEqual(visible(menus.items), {
      [TAB_MENU_ID]: false,
      [SITE_MUTE_MENU_ID]: false,
      [CONTAINER_ALLOW_MENU_ID]: false,
      [CONTAINER_MUTE_MENU_ID]: false,
    });
    assert.equal(menus.items[TAB_MENU_ID]?.title, MessageId.TabMenuAllowSound);
  });

  it("fails when an item can be neither created nor updated", async () => {
    const { menus, deps } = setup({ existing: allShown });
    menus.update = () => Promise.reject(new Error("menus are broken"));
    await assert.rejects(createTabMenu(deps), /menus are broken/);
  });
});

describe("updateTabMenu", () => {
  it("disables the website item without the tabs permission", async () => {
    const { menus, deps } = setup({
      hasTabs: false,
      tabs: [{ id: 1, muted: false, active: true, cookieStoreId: work }],
      existing: allShown,
    });
    await updateTabMenu(deps);
    assert.deepEqual(state(menus.items), {
      [TAB_MENU_ID]: disabled,
      [SITE_MUTE_MENU_ID]: hidden,
      [CONTAINER_ALLOW_MENU_ID]: shown,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
  });

  it("disables the container item outside containers, keeping two items for Firefox's submenu", async () => {
    const { menus, deps } = setup({ tabs: [{ id: 1, muted: false, active: true }], existing: allShown });
    await updateTabMenu(deps);
    assert.deepEqual(state(menus.items), {
      [TAB_MENU_ID]: shown,
      [SITE_MUTE_MENU_ID]: hidden,
      [CONTAINER_ALLOW_MENU_ID]: disabled,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
  });

  it("hides every item when none could be clicked", async () => {
    const { menus, deps } = setup({ hasTabs: false, tabs: [{ id: 1, muted: false, active: true }], existing: allShown });
    await updateTabMenu(deps);
    assert.deepEqual(state(menus.items), allHidden);
  });

  it("hides every item while the tab menu setting is off", async () => {
    const { menus, deps } = setup({
      settings: { [SettingKey.TabMenu]: false },
      tabs: [{ id: 1, muted: false, active: true, cookieStoreId: work }],
      existing: allShown,
    });
    await updateTabMenu(deps);
    assert.deepEqual(visible(menus.items), {
      [TAB_MENU_ID]: false,
      [SITE_MUTE_MENU_ID]: false,
      [CONTAINER_ALLOW_MENU_ID]: false,
      [CONTAINER_MUTE_MENU_ID]: false,
    });
  });

  it("starts with the website item off on macOS only", async () => {
    for (const [os, settings, shown] of [
      ["mac", {}, false],
      ["mac", { [SettingKey.TabMenu]: true }, true],
      ["linux", {}, true],
    ] as const) {
      const { menus, deps } = setup({ os, settings, existing: allShown });
      await updateTabMenu(deps);
      assert.equal(menus.items[TAB_MENU_ID]?.visible, shown, `${os} ${JSON.stringify(settings)}`);
    }
  });

  it("offers to mute again in the active tab's container when it is an exception", async () => {
    const { menus, deps } = setup({
      containers: [work],
      tabs: [{ id: 1, muted: false, active: true, cookieStoreId: work }],
      existing: allShown,
    });
    await updateTabMenu(deps);
    assert.deepEqual(visible(menus.items), {
      [TAB_MENU_ID]: true,
      [SITE_MUTE_MENU_ID]: false,
      [CONTAINER_ALLOW_MENU_ID]: false,
      [CONTAINER_MUTE_MENU_ID]: true,
    });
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
    assert.deepEqual(state(menus.items), {
      [TAB_MENU_ID]: disabled,
      [SITE_MUTE_MENU_ID]: hidden,
      [CONTAINER_ALLOW_MENU_ID]: shown,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
    assert.equal(menus.refreshes, 1);
  });

  it("disables the website item where a wildcard exception covers the website, and hides every item when nothing applies", async () => {
    const settings = { [SettingKey.AutoMuteExclusions]: unicode("*.example.com") };
    const { menus, deps } = setup({ settings, tabs, existing: allShown });
    await showTabMenu(deps, ["tab"], { ...clicked, url: "https://example.com/" });
    assert.deepEqual(state(menus.items), {
      [TAB_MENU_ID]: disabled,
      [SITE_MUTE_MENU_ID]: hidden,
      [CONTAINER_ALLOW_MENU_ID]: shown,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
    await showTabMenu(deps, ["tab"], { url: "about:blank" });
    assert.deepEqual(state(menus.items), allHidden);
  });

  it("offers to mute again on the right-clicked tab's website when it is exactly an exception", async () => {
    const settings = { [SettingKey.AutoMuteExclusions]: ascii("example.com", "*.wild.com") };
    const { menus, deps } = setup({ settings, tabs, existing: allShown });
    await showTabMenu(deps, ["tab"], { url: "https://www.example.com/" });
    assert.deepEqual(state(menus.items), {
      [TAB_MENU_ID]: hidden,
      [SITE_MUTE_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: disabled,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
    await showTabMenu(deps, ["tab"], { ...clicked, url: "https://a.wild.com/" });
    assert.deepEqual(state(menus.items), {
      [TAB_MENU_ID]: disabled,
      [SITE_MUTE_MENU_ID]: hidden,
      [CONTAINER_ALLOW_MENU_ID]: shown,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
  });

  it("hides every item for a tab in a private window, also on an exception", async () => {
    const settings = { [SettingKey.AutoMuteExclusions]: ascii("example.com") };
    const { menus, deps } = setup({ settings, tabs, existing: allShown });
    await showTabMenu(deps, ["tab"], { url: "https://example.com/", incognito: true, cookieStoreId: "firefox-private" });
    assert.deepEqual(state(menus.items), allHidden);
    await showTabMenu(deps, ["tab"], { url: "https://other.com/", incognito: true, cookieStoreId: "firefox-private" });
    assert.deepEqual(state(menus.items), allHidden);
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
    assert.deepEqual(state(menus.items), {
      [TAB_MENU_ID]: disabled,
      [SITE_MUTE_MENU_ID]: hidden,
      [CONTAINER_ALLOW_MENU_ID]: shown,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
  });

  it("offers on macOS to mute again on the active tab's website when it is exactly an exception", async () => {
    const settings = { [SettingKey.TabMenu]: true, [SettingKey.AutoMuteExclusions]: ascii("example.com") };
    const active = [{ id: 1, muted: false, active: true, url: "https://example.com/" }];
    const { menus, deps } = setup({ os: "mac", settings, tabs: active, existing: allShown });
    await followActiveTab(deps);
    assert.deepEqual(state(menus.items), {
      [TAB_MENU_ID]: hidden,
      [SITE_MUTE_MENU_ID]: shown,
      [CONTAINER_ALLOW_MENU_ID]: disabled,
      [CONTAINER_MUTE_MENU_ID]: hidden,
    });
  });

  it("keeps allowing sound on macOS on any other active tab, as the menu may open on another one", async () => {
    const settings = { [SettingKey.TabMenu]: true, [SettingKey.AutoMuteExclusions]: ascii("*.example.com") };
    const active = [{ id: 1, muted: false, active: true, url: "https://example.com/" }];
    const { menus, deps } = setup({ os: "mac", settings, tabs: active, existing: allShown });
    await followActiveTab(deps);
    assert.deepEqual(state(menus.items)[TAB_MENU_ID], shown);
    assert.deepEqual(state(menus.items)[SITE_MUTE_MENU_ID], hidden);
  });

  it("hides every item on macOS while the active tab is in a private window", async () => {
    const settings = { [SettingKey.TabMenu]: true };
    const active = [{ id: 1, muted: false, active: true, incognito: true, url: "https://example.com/", cookieStoreId: "firefox-private" }];
    const { menus, deps } = setup({ os: "mac", settings, tabs: active, existing: allShown });
    await followActiveTab(deps);
    assert.deepEqual(state(menus.items), allHidden);
  });

  it("does nothing elsewhere, where the menu follows the right-clicked tab", async () => {
    const { menus, deps } = setup({ tabs, existing: allShown });
    await followActiveTab(deps);
    assert.deepEqual(menus.items, allShown);
  });
});

describe("clickTabMenu", () => {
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

  it("saves nothing for a tab in a private window, as on macOS an item set for another tab may be clicked", async () => {
    const initial = { [SettingKey.AutoMuteExclusions]: ascii("example.com") };
    const { sync, local, deps } = setup({ os: "mac", settings: { ...initial, [SettingKey.TabMenu]: true } });
    const tab = { url: "https://example.com/", incognito: true, cookieStoreId: "firefox-private" };
    for (const id of [TAB_MENU_ID, SITE_MUTE_MENU_ID, CONTAINER_ALLOW_MENU_ID, CONTAINER_MUTE_MENU_ID]) {
      await clickTabMenu(deps, id, tab);
    }
    await clickTabMenu(deps, TAB_MENU_ID, { ...tab, url: "https://other.com/" });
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

  it("follows the platform defaults: the container items do nothing on macOS while the tab menu is off", async () => {
    const { local, deps } = setup({ os: "mac" });
    await clickTabMenu(deps, CONTAINER_ALLOW_MENU_ID, { cookieStoreId: work });
    assert.equal(local.data[CONTAINER_EXCLUSIONS_KEY], undefined);
  });

  it("does nothing without a tab or for another item", async () => {
    const { sync, local, deps } = setup();
    await clickTabMenu(deps, TAB_MENU_ID);
    await clickTabMenu(deps, "something-else", { url: "https://example.com/", cookieStoreId: work });
    assert.deepEqual(sync.data, {});
    assert.deepEqual(local.data, {});
  });
});
