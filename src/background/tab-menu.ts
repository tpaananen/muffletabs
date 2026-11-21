/**
 * The items this add-on puts in the tab context menu: "allow sound on this website" or "mute again on this
 * website", and "allow sound in this container" or "mute again in this container". What each item does is in
 * lib/tab-menu.ts; this file creates the items and keeps their state up to date.
 *
 * Two items always show together, those that do not apply to the tab disabled, so that Firefox always groups
 * them into a "Mute Tabs" submenu, see tabMenuState().
 *
 * On macOS the items never change while a menu is open: redrawing an open menu with menus.refresh() leaves a
 * second copy of an item in macOS's native menus. So there the items follow the active tab, see followActiveTab(),
 * and "allow sound on this website" can be clicked on every tab, doing nothing where there is nothing to add, see
 * addTabSiteException(). Elsewhere the items follow the right-clicked tab, see showTabMenu().
 *
 * In private windows nothing can be clicked, so the submenu does not show: nothing from private browsing is
 * saved, see tabMenuPattern(), and containers do not exist there.
 *
 * The items are not removed and created again, to change the native menu as little as possible. Dead copies of
 * an item can still pile up in the tab menu: that is a Firefox bug in macOS's native context menus, which
 * does not happen with widget.macos.native-context-menus set to false.
 */
import type { MessageId } from "../lib/messages.ts";
import { getSettings, platformDefaults, type StorageArea } from "../lib/settings.ts";
import { type ActiveTabQuery, queryActiveTab } from "../lib/tab-events.ts";
import {
  addTabSiteException,
  CONTAINER_ALLOW_MENU_ID,
  CONTAINER_MUTE_MENU_ID,
  handleContainerMenuClick,
  type MenuItemState,
  type MenuTab,
  removeTabSiteException,
  SITE_MUTE_MENU_ID,
  TAB_MENU_ID,
  TAB_MENU_TITLES,
  tabContainerMenuItem,
  tabMenuRemovablePattern,
  tabMenuState,
  tabWebsiteMenuItem,
  WebsiteMenuItem,
} from "../lib/tab-menu.ts";

interface MenuItemProperties extends MenuItemState {
  contexts: "tab"[];
  title: string;
}

export interface TabMenuDeps {
  menus: {
    create(createProperties: MenuItemProperties & { id: string }, callback: () => void): unknown;
    update(id: string, updateProperties: Partial<MenuItemProperties>): Promise<void>;
    refresh(): Promise<void>;
  };
  /** browser.runtime itself: lastError is only set while a menus.create() callback runs. */
  runtime: {
    getPlatformInfo(): Promise<{ os: string }>;
    readonly lastError?: unknown;
  };
  permissions: { contains(permissions: { permissions: string[] }): Promise<boolean> };
  tabs: ActiveTabQuery<MenuTab>;
  getMessage(name: MessageId): string;
  /** Where settings live, see settings-storage.ts. */
  settings: StorageArea;
  /** Where the container exceptions live (storage.local), see container-exclusions.ts. */
  local: StorageArea;
}

/** The settings with this platform's defaults (the tab menu starts off on macOS), and whether it is macOS. */
async function getMenuSettings(deps: TabMenuDeps) {
  const { os } = await deps.runtime.getPlatformInfo();
  return { settings: await getSettings(deps.settings, platformDefaults(os)), isMac: os === "mac" };
}

/**
 * Every item's state for a tab, see tabMenuState(): the right-clicked one, or between menus the active one.
 * Outside macOS, whether there is a website to add or remove is known only for a right-clicked tab, so between
 * menus "allow sound on this website" shows. On macOS the website item follows the active tab like the container
 * item, but "allow sound on this website" stays clickable, as the menu may open on another tab. On a private tab
 * no website item can be clicked on any platform.
 */
async function menuState(deps: TabMenuDeps, tab?: MenuTab): Promise<Record<string, MenuItemState>> {
  const [{ settings, isMac }, hasTabs, target] = await Promise.all([
    getMenuSettings(deps),
    deps.permissions.contains({ permissions: ["tabs"] }),
    tab ?? queryActiveTab(deps.tabs),
  ]);
  const item = await tabContainerMenuItem(settings, deps.local, target ?? {});
  let website: WebsiteMenuItem = WebsiteMenuItem.Allow;
  if (target?.incognito) {
    website = WebsiteMenuItem.None;
  } else if (isMac) {
    if (target && tabMenuRemovablePattern(target, settings) !== null) website = WebsiteMenuItem.Mute;
  } else if (tab) {
    website = tabWebsiteMenuItem(tab, settings);
  }
  return tabMenuState(settings, hasTabs, item, website);
}

async function updateItems(deps: TabMenuDeps, state: Record<string, MenuItemState>): Promise<void> {
  await Promise.all(Object.entries(state).map(([id, { visible, enabled }]) => deps.menus.update(id, { visible, enabled })));
}

/** Creates one item, or updates it when Firefox kept it from before (menus.create() then reports an error). */
function createItem(deps: TabMenuDeps, id: string, properties: MenuItemProperties): Promise<void> {
  return new Promise((resolve, reject) => {
    deps.menus.create({ id, ...properties }, () => {
      if (!deps.runtime.lastError) {
        resolve();
        return;
      }
      deps.menus.update(id, properties).then(resolve, reject);
    });
  });
}

/** Creates the items when Firefox starts or the add-on is installed or updated. */
export async function createTabMenu(deps: TabMenuDeps): Promise<void> {
  const state = await menuState(deps);
  await Promise.all(
    Object.entries(TAB_MENU_TITLES).map(([id, name]) =>
      createItem(deps, id, {
        contexts: ["tab"],
        title: deps.getMessage(name),
        visible: state[id]?.visible ?? false,
        enabled: state[id]?.enabled ?? false,
      }),
    ),
  );
}

/** Updates the items after a setting, the container exceptions or the permissions changed. */
export async function updateTabMenu(deps: TabMenuDeps): Promise<void> {
  await updateItems(deps, await menuState(deps));
}

/** macOS: sets the items for the active tab ahead of time, as an open menu cannot change there. */
export async function followActiveTab(deps: TabMenuDeps): Promise<void> {
  const { isMac } = await getMenuSettings(deps);
  if (isMac) await updateItems(deps, await menuState(deps));
}

/** Elsewhere than macOS, sets the items for the right-clicked tab, which need not be the active one. */
export async function showTabMenu(deps: TabMenuDeps, contexts: readonly string[], tab?: MenuTab): Promise<void> {
  if (!contexts.includes("tab") || !tab) return;
  const { isMac } = await getMenuSettings(deps);
  if (isMac) return;
  await updateItems(deps, await menuState(deps, tab));
  await deps.menus.refresh();
}

/** Does what the clicked item says for the right-clicked tab. */
export async function clickTabMenu(deps: TabMenuDeps, menuItemId: string | number, tab?: MenuTab): Promise<void> {
  if (!tab) return;
  if (menuItemId === TAB_MENU_ID) {
    await addTabSiteException(deps.settings, tab);
  } else if (menuItemId === SITE_MUTE_MENU_ID) {
    await removeTabSiteException(deps.settings, tab);
  } else if (menuItemId === CONTAINER_ALLOW_MENU_ID || menuItemId === CONTAINER_MUTE_MENU_ID) {
    const { settings } = await getMenuSettings(deps);
    await handleContainerMenuClick(settings, deps.local, menuItemId, tab);
  }
}
