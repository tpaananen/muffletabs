import {
  addContainerExclusion,
  ContainerMenuItem,
  containerExclusionsChanged,
  containerMenuItem,
  getContainerExclusions,
  removeContainerExclusion,
} from "./container-exclusions.ts";
import { ExclusionKind, isExcluded, parseExclusion } from "./exclusions.ts";
import { MessageId } from "./messages.ts";
import { getSettings, SettingKey, type Settings, type StorageArea, saveSettings } from "./settings.ts";
import { settingsChanged } from "./settings-storage.ts";

/** Id of the tab context menu item that adds the tab's website to the exceptions. */
export const TAB_MENU_ID = "allow-sound-on-site";

/** Ids of the tab context menu items that add the tab's container to the exceptions, and remove it again. */
export const CONTAINER_ALLOW_MENU_ID = "allow-sound-in-container";
export const CONTAINER_MUTE_MENU_ID = "mute-in-container";

/** Every tab menu item, by id, with its title. */
export const TAB_MENU_TITLES = {
  [TAB_MENU_ID]: MessageId.TabMenuAllowSound,
  [CONTAINER_ALLOW_MENU_ID]: MessageId.TabMenuAllowContainer,
  [CONTAINER_MUTE_MENU_ID]: MessageId.TabMenuMuteContainer,
} as const;

/** The settings that decide which tab menu items show. */
const TAB_MENU_KEYS = [SettingKey.TabMenu, SettingKey.AutoMuteNormal];

/** Whether a storage.onChanged event may have changed which tab menu items show. */
export function tabMenuChanged(changes: Record<string, unknown>, areaName: string): boolean {
  return containerExclusionsChanged(changes, areaName) || settingsChanged(changes, areaName, TAB_MENU_KEYS);
}

/**
 * Every item's visibility. The website item shows while the tab menu setting is on (off by default on macOS)
 * and tab access is allowed: without it a tab's address is unknown. The container items need no permission;
 * `containerItem` says which of them shows, see tabContainerMenuItem().
 */
export function tabMenuVisibility(
  settings: Pick<Settings, "tabMenu">,
  hasTabsPermission: boolean,
  containerItem: ContainerMenuItem,
): Record<string, boolean> {
  return { [TAB_MENU_ID]: settings.tabMenu && hasTabsPermission, ...containerMenuVisibility(containerItem) };
}

export interface MenuTab {
  url?: string;
  incognito?: boolean;
  mutedInfo?: { muted: boolean };
  cookieStoreId?: string;
}

/**
 * The exception pattern the tab menu item adds for a tab, or null when the item does nothing there: the
 * tab is muted, its address is unknown (no "tabs" permission) or not a website, an exception already covers
 * it, auto-mute is off in the tab's kind of window, or it is a private tab while the exceptions are off there.
 */
export function tabMenuPattern(
  tab: MenuTab,
  settings: Pick<Settings, "autoMuteExclusions" | "autoMuteNormal" | "autoMutePrivate" | "autoMuteExclusionsPrivate">,
): string | null {
  if (tab.mutedInfo?.muted || !tab.url) return null;
  const applies = tab.incognito ? settings.autoMutePrivate && settings.autoMuteExclusionsPrivate : settings.autoMuteNormal;
  if (!applies) return null;
  const result = parseExclusion(tab.url);
  if (result.kind !== ExclusionKind.Pattern) return null;
  if (isExcluded(tab.url, settings.autoMuteExclusions)) return null;
  return result.pattern;
}

/** Adds the website of a tab to the exceptions, unless tabMenuPattern() finds that it does not apply. */
export async function addTabSiteException(storage: StorageArea, tab: MenuTab): Promise<void> {
  const settings = await getSettings(storage);
  const pattern = tabMenuPattern(tab, settings);
  if (pattern === null) return;
  await saveSettings(storage, { autoMuteExclusions: [...settings.autoMuteExclusions, pattern] });
}

/** Which of the two container items to show for a container menu item, see containerMenuItem(). */
export function containerMenuVisibility(item: ContainerMenuItem): Record<string, boolean> {
  return {
    [CONTAINER_ALLOW_MENU_ID]: item === ContainerMenuItem.Allow,
    [CONTAINER_MUTE_MENU_ID]: item === ContainerMenuItem.Mute,
  };
}

/** The container item the tab menu offers for a tab, read from storage. */
export async function tabContainerMenuItem(
  settings: Pick<Settings, "tabMenu" | "autoMuteNormal">,
  local: StorageArea,
  tab: Pick<MenuTab, "cookieStoreId">,
): Promise<ContainerMenuItem> {
  return containerMenuItem(tab.cookieStoreId, await getContainerExclusions(local), settings);
}

/**
 * Adds the right-clicked tab's container to the exceptions, or removes it, by the item clicked. On macOS the
 * items follow the active tab rather than the clicked one, so either item may be clicked on any container tab:
 * each does only what its title says, and nothing where the container items do not apply.
 */
export async function handleContainerMenuClick(
  settings: Pick<Settings, "tabMenu" | "autoMuteNormal">,
  local: StorageArea,
  menuItemId: string | number,
  tab: Pick<MenuTab, "cookieStoreId">,
): Promise<void> {
  const id = tab.cookieStoreId;
  if (id === undefined || containerMenuItem(id, [], settings) === ContainerMenuItem.None) return;
  if (menuItemId === CONTAINER_ALLOW_MENU_ID) await addContainerExclusion(local, id);
  else if (menuItemId === CONTAINER_MUTE_MENU_ID) await removeContainerExclusion(local, id);
}
