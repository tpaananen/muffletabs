/**
 * The items this add-on puts in the tab context menu: "mute all tabs" and "unmute all tabs", as in the toolbar
 * button's popup, then after a separator "allow sound on this website" or "mute again on this website", the same
 * for the website and all its subdomains, then after another separator "allow sound in this container" or "mute
 * again in this container". What each item does is in lib/tab-menu.ts and mute-all.ts; this file creates the items
 * and keeps their state up to date.
 *
 * One item of each pair always shows, those that do not apply to the tab disabled, so that Firefox always groups
 * them into a "Muffle Tabs" submenu, see tabMenuState().
 *
 * On macOS the items never change while a menu is open: redrawing an open menu with menus.refresh() leaves a
 * second copy of an item in macOS's native menus. So there the items are set ahead of time, see followActiveTab():
 * the website items follow the active tab, and "allow sound on this website" can be clicked on every tab, doing
 * nothing where there is nothing to add, see addTabSiteException(). The container items follow every tab in the
 * window, see containerOffer(). Elsewhere the items follow the right-clicked tab, see showTabMenu().
 *
 * In private windows only the "mute all" items show: nothing from private browsing is saved, see
 * tabMenuPattern(), and containers do not exist there.
 *
 * After they are created, the items are only updated, never removed and created again, to change the native menu
 * as little as possible; createTabMenu() recreates them only when no menu is open.
 */
import { readTrackedCount } from "../lib/global-mute.ts";
import type { MessageId } from "../lib/messages.ts";
import { createSerialTaskQueue } from "../lib/serial-task-queue.ts";
import { getSettings, type StorageArea } from "../lib/settings.ts";
import { queryActiveTab } from "../lib/tab-events.ts";
import {
  handleTabMenuClick,
  type MenuItemState,
  type MenuTab,
  MUTE_ALL_MENU_ID,
  TAB_MENU_ITEMS,
  type TabMenuEntry,
  type TabMenuState,
  tabMenuItemNeedsTabAccess,
  tabMenuStateFor,
  tabMenuSubstitution,
  tabMenuTitle,
  UNMUTE_ALL_MENU_ID,
} from "../lib/tab-menu.ts";
import { type MuteAllDeps, muteAllTabs, restoreAllTabs } from "./mute-all.ts";

/** What an entry shows: an item's title or a separator's type, whether it shows, and whether it can be clicked. */
interface MenuEntryProperties {
  /** Every item has a title; a separator has none. */
  title?: string;
  type?: "separator";
  visible: boolean;
  enabled: boolean;
}

interface MenuItemProperties extends MenuEntryProperties {
  contexts: "tab"[];
}

export interface TabMenuDeps {
  menus: {
    create(createProperties: MenuItemProperties & { id: string }, callback: () => void): unknown;
    update(id: string, updateProperties: Partial<MenuItemProperties>): Promise<void>;
    refresh(): Promise<void>;
    removeAll(): Promise<void>;
  };
  /** browser.runtime itself: lastError is only set while a menus.create() callback runs. */
  runtime: {
    getPlatformInfo(): Promise<{ os: string }>;
    readonly lastError?: unknown;
  };
  permissions: {
    contains(permissions: browser.permissions.Permissions): Promise<boolean>;
    request(permissions: browser.permissions.Permissions): Promise<boolean>;
  };
  tabs: {
    /** The active tab, or every tab, of the window last focused. */
    query(queryInfo: { active?: true; lastFocusedWindow: true }): Promise<MenuTab[]>;
    get(tabId: number): Promise<MenuTab>;
  };
  getMessage(name: MessageId, substitutions?: string): string;
  /** Where settings live, see settings-storage.ts. */
  settings: StorageArea;
  /** Where the container exceptions live (storage.local), see container-exclusions.ts. */
  local: StorageArea;
  /** What "mute all tabs" and "unmute all tabs" need, see mute-all.ts. */
  muteAll: MuteAllDeps;
}

/** Tab access: without it Firefox leaves out a tab's address. */
const TABS_PERMISSION: browser.permissions.Permissions = { permissions: ["tabs"] };

/** What the "mute all" items do, by id; they need no tab. A Map, so that an id such as "toString" finds nothing. */
const MUTE_ALL_ACTIONS: ReadonlyMap<string | number, (deps: MuteAllDeps) => Promise<void>> = new Map([
  [MUTE_ALL_MENU_ID, muteAllTabs],
  [UNMUTE_ALL_MENU_ID, restoreAllTabs],
]);

/** The settings, and whether it is macOS. */
async function getMenuSettings(deps: TabMenuDeps) {
  const [{ os }, settings] = await Promise.all([deps.runtime.getPlatformInfo(), getSettings(deps.settings)]);
  return { settings, isMac: os === "mac" };
}

/**
 * Every item's state for a tab, see tabMenuStateFor(): the right-clicked one, or between menus the active one. On
 * macOS the container items follow the window's tabs, leaving out `closedTabIds`, tabs that are closing.
 */
async function menuState(deps: TabMenuDeps, tab?: MenuTab, closedTabIds: readonly number[] = []): Promise<TabMenuState> {
  const [{ settings, isMac }, hasTabsPermission, target, windowTabs, globallyMuted] = await Promise.all([
    getMenuSettings(deps),
    deps.permissions.contains(TABS_PERMISSION),
    tab ?? queryActiveTab(deps.tabs),
    deps.tabs.query({ lastFocusedWindow: true }),
    readTrackedCount(deps.muteAll.globalMute.session, deps.muteAll.globalMute.tabs),
  ]);
  return tabMenuStateFor(settings, deps.local, target, {
    isMac,
    hasTabsPermission,
    rightClicked: tab !== undefined,
    globallyMuted,
    windowTabs: windowTabs.filter(({ id }) => id === undefined || !closedTabIds.includes(id)),
  });
}

/**
 * What an entry shows in a state: an item's title, which changes with it (see tabMenuTitle()), or a separator's
 * type, and whether it shows and can be clicked.
 */
function entryProperties(deps: TabMenuDeps, entry: TabMenuEntry, state: MenuItemState | undefined): MenuEntryProperties {
  return {
    ...("title" in entry ? { title: deps.getMessage(tabMenuTitle(entry, state), tabMenuSubstitution(state)) } : { type: "separator" }),
    visible: state?.visible ?? false,
    enabled: state?.enabled ?? false,
  };
}

async function updateItems(deps: TabMenuDeps, state: TabMenuState): Promise<void> {
  await Promise.all(TAB_MENU_ITEMS.map((entry) => deps.menus.update(entry.id, entryProperties(deps, entry, state[entry.id]))));
}

/** Creates one item; fails with the error menus.create() reports. */
function createItem(deps: TabMenuDeps, id: string, properties: MenuItemProperties): Promise<void> {
  return new Promise((resolve, reject) => {
    deps.menus.create({ id, ...properties }, () => {
      const error = deps.runtime.lastError;
      if (error) reject(error);
      else resolve();
    });
  });
}

/** onStartup and onInstalled can both fire as Firefox starts: one creation must not remove the other's items halfway. */
const serialCreate = createSerialTaskQueue();

/**
 * Creates the items when Firefox starts or the add-on is installed or updated. Firefox keeps an add-on's items
 * across updates and restarts of its background page, in the order they were first created, so an item new in an
 * update would show after the old ones, and a separator last, where Firefox does not draw it. So every item is
 * removed and all are created again, in order. No menu is open then, so this does not redraw one.
 */
export function createTabMenu(deps: TabMenuDeps): Promise<void> {
  return serialCreate(() => recreateTabMenu(deps));
}

async function recreateTabMenu(deps: TabMenuDeps): Promise<void> {
  const state = await menuState(deps);
  await deps.menus.removeAll();
  // Firefox shows the items in the order menus.create() is called, which map() keeps.
  await Promise.all(
    TAB_MENU_ITEMS.map((entry) => createItem(deps, entry.id, { contexts: ["tab"], ...entryProperties(deps, entry, state[entry.id]) })),
  );
}

/** Updates the items after a setting, the container exceptions or the permissions changed. */
export async function updateTabMenu(deps: TabMenuDeps): Promise<void> {
  await updateItems(deps, await menuState(deps));
}

/**
 * macOS: sets the items for the active tab and the window's tabs ahead of time, as an open menu cannot change
 * there. `closedTabIds` are tabs that are closing, which Firefox may still list.
 */
export async function followActiveTab(deps: TabMenuDeps, closedTabIds: readonly number[] = []): Promise<void> {
  const { isMac } = await getMenuSettings(deps);
  if (isMac) await updateItems(deps, await menuState(deps, undefined, closedTabIds));
}

/** Elsewhere than macOS, sets the items for the right-clicked tab, which need not be the active one. */
export async function showTabMenu(deps: TabMenuDeps, contexts: readonly string[], tab?: MenuTab): Promise<void> {
  if (!contexts.includes("tab") || !tab) return;
  const { isMac } = await getMenuSettings(deps);
  if (isMac) return;
  await updateItems(deps, await menuState(deps, tab));
  await deps.menus.refresh();
}

/**
 * Does what the clicked item says: "mute all tabs" and "unmute all tabs" act on every tab, the other items on the
 * right-clicked tab. The website "allow sound" items first ask for tab
 * access, which Firefox allows only while it handles the click, so before anything is awaited; with access
 * already granted, the request resolves to true without asking. Once access is granted the tab is read again, as
 * Firefox left out its address. Granting access updates the items through permissions.onAdded, see updateTabMenu().
 * Nothing is asked for a private tab, where the items do nothing, as on macOS one may be clicked there.
 */
export async function clickTabMenu(deps: TabMenuDeps, menuItemId: string | number, tab?: MenuTab): Promise<void> {
  const muteAll = MUTE_ALL_ACTIONS.get(menuItemId);
  if (muteAll) return muteAll(deps.muteAll);
  if (!tab) return;
  let target = tab;
  if (tabMenuItemNeedsTabAccess(menuItemId) && !tab.incognito) {
    if (!(await deps.permissions.request(TABS_PERMISSION))) return;
    if (target.url === undefined && target.id !== undefined) target = await deps.tabs.get(target.id);
  }
  const { settings } = await getMenuSettings(deps);
  await handleTabMenuClick(deps.settings, deps.local, settings, menuItemId, target);
}
