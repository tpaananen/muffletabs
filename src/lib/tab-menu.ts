import {
  addContainerExclusion,
  ContainerMenuItem,
  containerExclusionsChanged,
  containerMenuItem,
  getContainerExclusions,
  removeContainerExclusion,
} from "./container-exclusions.ts";
import { DomainForm, ExclusionKind, isExcluded, parseExclusion } from "./exclusions.ts";
import { MessageId } from "./messages.ts";
import { getSettings, SettingKey, type Settings, type StorageArea, saveSettings } from "./settings.ts";
import { settingsChanged } from "./settings-storage.ts";

/** Ids of the tab context menu items that add the tab's website to the exceptions, and remove it again. */
export const TAB_MENU_ID = "allow-sound-on-site";
export const SITE_MUTE_MENU_ID = "mute-on-site";

/** Ids of the tab context menu items that add the tab's container to the exceptions, and remove it again. */
export const CONTAINER_ALLOW_MENU_ID = "allow-sound-in-container";
export const CONTAINER_MUTE_MENU_ID = "mute-in-container";

/** Every tab menu item, by id, with its title. */
export const TAB_MENU_TITLES = {
  [TAB_MENU_ID]: MessageId.TabMenuAllowSound,
  [SITE_MUTE_MENU_ID]: MessageId.TabMenuMuteSite,
  [CONTAINER_ALLOW_MENU_ID]: MessageId.TabMenuAllowContainer,
  [CONTAINER_MUTE_MENU_ID]: MessageId.TabMenuMuteContainer,
} as const;

/** The settings that decide which tab menu items show. */
const TAB_MENU_KEYS = [SettingKey.TabMenu, SettingKey.AutoMuteNormal, SettingKey.AutoMuteExclusions];

/** Whether a storage.onChanged event may have changed which tab menu items show. */
export function tabMenuChanged(changes: Record<string, unknown>, areaName: string): boolean {
  return containerExclusionsChanged(changes, areaName) || settingsChanged(changes, areaName, TAB_MENU_KEYS);
}

/** Whether a tab menu item shows, and whether it can be clicked. */
export interface MenuItemState {
  visible: boolean;
  enabled: boolean;
}

const HIDDEN: MenuItemState = { visible: false, enabled: false };

/** Which website item the tab menu offers for a tab. */
export const WebsiteMenuItem = {
  /** "Allow sound on this website": the website can be added, see tabMenuPattern(). */
  Allow: "allow",
  /** "Mute new tabs on this website again": an exception is exactly the website, see tabMenuRemovablePattern(). */
  Mute: "mute",
  /** Nothing to add or remove: "allow sound on this website" shows disabled. */
  None: "none",
} as const;

export type WebsiteMenuItem = (typeof WebsiteMenuItem)[keyof typeof WebsiteMenuItem];

/**
 * Every item's state. Firefox groups an add-on's items into a submenu named after the add-on only while two or
 * more of them show, so the items that do not apply to a tab show disabled rather than hidden: one of the two
 * website items, and one of the two container items, always show together. Nothing shows while the tab menu
 * setting is off (off by default on macOS), or when no item could be clicked.
 *
 * The website items can be clicked with tab access, as without it a tab's address is unknown, and as `website`
 * says; with nothing to add or remove, "allow sound on this website" shows disabled. The container item can be
 * clicked where tabContainerMenuItem() offers one; otherwise "allow sound in this container" shows disabled.
 */
export function tabMenuState(
  settings: Pick<Settings, "tabMenu">,
  hasTabsPermission: boolean,
  containerItem: ContainerMenuItem,
  website: WebsiteMenuItem,
): Record<string, MenuItemState> {
  const websiteEnabled = hasTabsPermission && website !== WebsiteMenuItem.None;
  const containerEnabled = containerItem !== ContainerMenuItem.None;
  if (!settings.tabMenu || !(websiteEnabled || containerEnabled)) {
    return {
      [TAB_MENU_ID]: HIDDEN,
      [SITE_MUTE_MENU_ID]: HIDDEN,
      [CONTAINER_ALLOW_MENU_ID]: HIDDEN,
      [CONTAINER_MUTE_MENU_ID]: HIDDEN,
    };
  }
  const muteSite = websiteEnabled && website === WebsiteMenuItem.Mute;
  const muteContainer = containerItem === ContainerMenuItem.Mute;
  return {
    [TAB_MENU_ID]: muteSite ? HIDDEN : { visible: true, enabled: websiteEnabled },
    [SITE_MUTE_MENU_ID]: muteSite ? { visible: true, enabled: true } : HIDDEN,
    [CONTAINER_ALLOW_MENU_ID]: muteContainer ? HIDDEN : { visible: true, enabled: containerEnabled },
    [CONTAINER_MUTE_MENU_ID]: muteContainer ? { visible: true, enabled: true } : HIDDEN,
  };
}

export interface MenuTab {
  url?: string;
  incognito?: boolean;
  cookieStoreId?: string;
}

/**
 * The exception pattern the tab menu item adds for a tab, or null when there is nothing to add: the tab is in a
 * private window, its address is unknown (no "tabs" permission) or not a website, or an exception already covers
 * it. Nothing from private browsing is saved, as Firefox keeps site permissions set there for the session only.
 * Otherwise whether the tab is muted, and the auto-mute settings, do not matter: the exception is for the website,
 * not the tab.
 */
export function tabMenuPattern(tab: MenuTab, settings: Pick<Settings, "autoMuteExclusions">): string | null {
  if (tab.incognito || !tab.url) return null;
  const result = parseExclusion(tab.url);
  if (result.kind !== ExclusionKind.Pattern) return null;
  if (isExcluded(tab.url, settings.autoMuteExclusions)) return null;
  return result.pattern;
}

/** Adds the website of a tab to the exceptions, unless tabMenuPattern() finds nothing to add. */
export async function addTabSiteException(storage: StorageArea, tab: MenuTab): Promise<void> {
  const settings = await getSettings(storage);
  const pattern = tabMenuPattern(tab, settings);
  if (pattern === null) return;
  // Taken from the address, not typed, so it is shown with its "xn--" labels decoded.
  await saveSettings(storage, { autoMuteExclusions: [...settings.autoMuteExclusions, { pattern, form: DomainForm.Unicode }] });
}

/**
 * The exception pattern "mute new tabs on this website again" removes for a tab, or null when there is none: an
 * exception equal to the pattern tabMenuPattern() would add, so the "www." prefix, default ports and ports of
 * non-local hosts make no difference. Only that exact exception goes: "*.example.com" stays even though it covers
 * "example.com", as does "localhost" for a tab on "localhost:3000". Patterns are compared in their stored ASCII
 * form, which is also the host of a tab's address, whatever form the exception was typed in. Like adding, removing
 * does nothing for a tab in a private window.
 */
export function tabMenuRemovablePattern(tab: MenuTab, settings: Pick<Settings, "autoMuteExclusions">): string | null {
  if (tab.incognito || !tab.url) return null;
  const result = parseExclusion(tab.url);
  if (result.kind !== ExclusionKind.Pattern) return null;
  const { pattern } = result;
  return settings.autoMuteExclusions.some((exclusion) => exclusion.pattern === pattern) ? pattern : null;
}

/** Removes the website of a tab from the exceptions, unless tabMenuRemovablePattern() finds nothing to remove. */
export async function removeTabSiteException(storage: StorageArea, tab: MenuTab): Promise<void> {
  const settings = await getSettings(storage);
  const pattern = tabMenuRemovablePattern(tab, settings);
  if (pattern === null) return;
  await saveSettings(storage, {
    autoMuteExclusions: settings.autoMuteExclusions.filter((exclusion) => exclusion.pattern !== pattern),
  });
}

/** The website item the tab menu offers for a tab whose address is known. */
export function tabWebsiteMenuItem(tab: MenuTab, settings: Pick<Settings, "autoMuteExclusions">): WebsiteMenuItem {
  if (tabMenuRemovablePattern(tab, settings) !== null) return WebsiteMenuItem.Mute;
  return tabMenuPattern(tab, settings) !== null ? WebsiteMenuItem.Allow : WebsiteMenuItem.None;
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
