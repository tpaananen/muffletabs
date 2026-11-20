/**
 * The items this add-on puts in the tab context menu: "allow sound on this website", and "allow sound in
 * this container" or "mute again in this container". What each item does is in lib/tab-menu.ts; this file
 * creates the items and keeps their visibility up to date.
 *
 * On macOS the items never change while a menu is open: redrawing an open menu with menus.refresh() leaves a
 * second copy of an item in macOS's native menus. So there the website item shows on every tab and does
 * nothing where there is nothing to add, see addTabSiteException(), and the container items follow the active tab,
 * see followActiveTab(). Elsewhere the container items follow the right-clicked tab, see showTabMenu().
 *
 * The items are not removed and created again, to change the native menu as little as possible. Dead copies of
 * an item can still pile up in the tab menu: that is a Firefox bug in macOS's native context menus, which
 * does not happen with widget.macos.native-context-menus set to false.
 */
import type { ContainerMenuItem } from "../lib/container-exclusions.ts";
import type { MessageId } from "../lib/messages.ts";
import { getSettings, platformDefaults, type StorageArea } from "../lib/settings.ts";
import { type ActiveTabQuery, queryActiveTab } from "../lib/tab-events.ts";
import {
  addTabSiteException,
  CONTAINER_ALLOW_MENU_ID,
  CONTAINER_MUTE_MENU_ID,
  containerMenuVisibility,
  handleContainerMenuClick,
  type MenuTab,
  TAB_MENU_ID,
  TAB_MENU_TITLES,
  tabContainerMenuItem,
  tabMenuVisibility,
} from "../lib/tab-menu.ts";

interface MenuItemProperties {
  contexts: "tab"[];
  title: string;
  visible: boolean;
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

/** Which container item shows for a tab, by default the active one; neither while the tab menu setting is off. */
async function containerItem(deps: TabMenuDeps, tab?: MenuTab): Promise<ContainerMenuItem> {
  const [{ settings }, target] = await Promise.all([getMenuSettings(deps), tab ?? queryActiveTab(deps.tabs)]);
  return tabContainerMenuItem(settings, deps.local, target ?? {});
}

/** The visibility of the two container items only, leaving the website item as it is. */
async function containerItemsVisibility(deps: TabMenuDeps, tab?: MenuTab): Promise<Record<string, boolean>> {
  return containerMenuVisibility(await containerItem(deps, tab));
}

/** Every item's visibility, see tabMenuVisibility(); between menus the container items follow the active tab. */
async function menuVisibility(deps: TabMenuDeps): Promise<Record<string, boolean>> {
  const [{ settings }, hasTabs, item] = await Promise.all([
    getMenuSettings(deps),
    deps.permissions.contains({ permissions: ["tabs"] }),
    containerItem(deps),
  ]);
  return tabMenuVisibility(settings, hasTabs, item);
}

async function updateItems(deps: TabMenuDeps, visibility: Record<string, boolean>): Promise<void> {
  await Promise.all(Object.entries(visibility).map(([id, visible]) => deps.menus.update(id, { visible })));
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
  const visibility = await menuVisibility(deps);
  await Promise.all(
    Object.entries(TAB_MENU_TITLES).map(([id, name]) =>
      createItem(deps, id, { contexts: ["tab"], title: deps.getMessage(name), visible: visibility[id] ?? false }),
    ),
  );
}

/** Shows or hides the items after a setting, the container exceptions or the permissions changed. */
export async function updateTabMenu(deps: TabMenuDeps): Promise<void> {
  await updateItems(deps, await menuVisibility(deps));
}

/** macOS: sets the container items for the active tab ahead of time, as an open menu cannot change there. */
export async function followActiveTab(deps: TabMenuDeps): Promise<void> {
  const { isMac } = await getMenuSettings(deps);
  if (isMac) await updateItems(deps, await containerItemsVisibility(deps));
}

/** Elsewhere than macOS, shows the container item for the right-clicked tab, which need not be the active one. */
export async function showTabMenu(deps: TabMenuDeps, contexts: readonly string[], tab?: MenuTab): Promise<void> {
  if (!contexts.includes("tab") || !tab) return;
  const { isMac } = await getMenuSettings(deps);
  if (isMac) return;
  await updateItems(deps, await containerItemsVisibility(deps, tab));
  await deps.menus.refresh();
}

/** Does what the clicked item says for the right-clicked tab. */
export async function clickTabMenu(deps: TabMenuDeps, menuItemId: string | number, tab?: MenuTab): Promise<void> {
  if (!tab) return;
  if (menuItemId === TAB_MENU_ID) {
    await addTabSiteException(deps.settings, tab);
  } else if (menuItemId === CONTAINER_ALLOW_MENU_ID || menuItemId === CONTAINER_MUTE_MENU_ID) {
    const { settings } = await getMenuSettings(deps);
    await handleContainerMenuClick(settings, deps.local, menuItemId, tab);
  }
}
