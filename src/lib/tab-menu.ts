import {
  addContainerExclusion,
  ContainerMenuItem,
  containerExclusionsChanged,
  containerMenuItem,
  getContainerExclusions,
  removeContainerExclusion,
} from "./container-exclusions.ts";
import { coversPattern, DomainForm, ExclusionKind, isExcluded, isIpHost, parseExclusion } from "./exclusions.ts";
import { MessageId } from "./messages.ts";
import { getSettings, SettingKey, type Settings, type StorageArea, saveSettings } from "./settings.ts";
import { settingsChanged } from "./settings-storage.ts";

/** Ids of the tab context menu items that add the tab's website to the exceptions, and remove it again. */
export const TAB_MENU_ID = "allow-sound-on-site";
export const SITE_MUTE_MENU_ID = "mute-on-site";

/** Ids of the tab context menu items that add a wildcard for the tab's website and its subdomains, and remove it again. */
export const SUBDOMAINS_ALLOW_MENU_ID = "allow-sound-on-subdomains";
export const SUBDOMAINS_MUTE_MENU_ID = "mute-on-subdomains";

/** Id of the separator between the website items and the container items. */
export const SEPARATOR_MENU_ID = "separator-containers";

/** Ids of the tab context menu items that add the tab's container to the exceptions, and remove it again. */
export const CONTAINER_ALLOW_MENU_ID = "allow-sound-in-container";
export const CONTAINER_MUTE_MENU_ID = "mute-in-container";

/** A tab menu entry: an item with its title, or a separator, which has none. */
export type TabMenuEntry = TabMenuItem | { id: string; separator: true };

/** A tab menu item, with the title it shows when it is disabled for want of tab access, if it can be. */
export interface TabMenuItem {
  id: string;
  title: MessageId;
  noAccessTitle?: MessageId;
}

/** Every tab menu entry, in the order they show: Firefox places items in the order they are created. */
export const TAB_MENU_ITEMS: readonly TabMenuEntry[] = [
  { id: TAB_MENU_ID, title: MessageId.TabMenuAllowSound, noAccessTitle: MessageId.TabMenuAllowSoundNoAccess },
  { id: SITE_MUTE_MENU_ID, title: MessageId.TabMenuMuteSite },
  {
    id: SUBDOMAINS_ALLOW_MENU_ID,
    title: MessageId.TabMenuAllowSubdomains,
    noAccessTitle: MessageId.TabMenuAllowSubdomainsNoAccess,
  },
  { id: SUBDOMAINS_MUTE_MENU_ID, title: MessageId.TabMenuMuteSubdomains },
  { id: SEPARATOR_MENU_ID, separator: true },
  { id: CONTAINER_ALLOW_MENU_ID, title: MessageId.TabMenuAllowContainer },
  { id: CONTAINER_MUTE_MENU_ID, title: MessageId.TabMenuMuteContainer },
];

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
  /** Set on a website "allow sound" item while the extension has no tab access: its title says clicking asks for it. */
  needsTabAccess?: true;
}

const HIDDEN: MenuItemState = { visible: false, enabled: false };

/**
 * Which item of a website pair the tab menu offers for a tab: the pair for exactly the website, or the pair for
 * the website and all its subdomains.
 */
export const WebsiteMenuItem = {
  /** "Allow sound on this website …": there is something to add, see tabMenuPattern() and tabSubdomainsPattern(). */
  Allow: "allow",
  /** "Mute new tabs on this website … again": see tabMenuRemovablePattern() and tabSubdomainsRemovablePattern(). */
  Mute: "mute",
  /** Nothing to add or remove: the "allow sound" item shows disabled. */
  None: "none",
} as const;

export type WebsiteMenuItem = (typeof WebsiteMenuItem)[keyof typeof WebsiteMenuItem];

const SHOWN: MenuItemState = { visible: true, enabled: true };

/**
 * The states of an allow/mute pair: the mute item when `mute`, otherwise the allow item, disabled unless `enabled`.
 * An enabled allow item that `needsTabAccess` says so, see tabMenuTitle().
 */
function pairState(
  allowId: string,
  muteId: string,
  enabled: boolean,
  mute: boolean,
  needsTabAccess = false,
): Record<string, MenuItemState> {
  const allow: MenuItemState = needsTabAccess && enabled ? { visible: true, enabled, needsTabAccess } : { visible: true, enabled };
  return {
    [allowId]: mute ? HIDDEN : allow,
    [muteId]: mute ? SHOWN : HIDDEN,
  };
}

/**
 * The title an item shows in a state: the website "allow sound" items say when clicking them first asks for tab
 * access.
 */
export function tabMenuTitle(entry: TabMenuItem, state: MenuItemState | undefined): MessageId {
  return state?.needsTabAccess && entry.noAccessTitle ? entry.noAccessTitle : entry.title;
}

/** Whether clicking an item asks for tab access first, see clickTabMenu() in background/tab-menu.ts. */
export function tabMenuItemNeedsTabAccess(menuItemId: string | number): boolean {
  return TAB_MENU_ITEMS.some((entry) => entry.id === menuItemId && "noAccessTitle" in entry);
}

/**
 * Every item's state. Firefox groups an add-on's items into a submenu named after the add-on only while two or
 * more of them show, so the items that do not apply to a tab show disabled rather than hidden: one item of each
 * pair (the website, the website and its subdomains, the container) always shows, with a separator before the
 * container pair. Nothing shows while the tab menu setting is off (off by default on macOS), or when no item
 * could be clicked.
 *
 * The website items follow `website` and `subdomains`; with nothing to add or remove, the "allow sound" item shows
 * disabled. Without tab access a tab's address is unknown, so tabWebsiteMenuItems() offers the "allow sound" items,
 * which then say that clicking them asks for tab access. The container item can be clicked where
 * tabContainerMenuItem() offers one; otherwise "allow sound in this container" shows disabled.
 */
export function tabMenuState(
  settings: Pick<Settings, "tabMenu">,
  hasTabsPermission: boolean,
  containerItem: ContainerMenuItem,
  website: WebsiteMenuItem,
  subdomains: WebsiteMenuItem,
): Record<string, MenuItemState> {
  const websiteEnabled = website !== WebsiteMenuItem.None;
  const subdomainsEnabled = subdomains !== WebsiteMenuItem.None;
  const containerEnabled = containerItem !== ContainerMenuItem.None;
  if (!settings.tabMenu || !(websiteEnabled || subdomainsEnabled || containerEnabled)) {
    return Object.fromEntries(TAB_MENU_ITEMS.map(({ id }) => [id, HIDDEN]));
  }
  // There is nothing to remove that could be known without tab access.
  const muteSite = hasTabsPermission && website === WebsiteMenuItem.Mute;
  const muteSubdomains = hasTabsPermission && subdomains === WebsiteMenuItem.Mute;
  const needsTabAccess = !hasTabsPermission;
  return {
    ...pairState(TAB_MENU_ID, SITE_MUTE_MENU_ID, websiteEnabled, muteSite, needsTabAccess),
    ...pairState(SUBDOMAINS_ALLOW_MENU_ID, SUBDOMAINS_MUTE_MENU_ID, subdomainsEnabled, muteSubdomains, needsTabAccess),
    [SEPARATOR_MENU_ID]: SHOWN,
    ...pairState(CONTAINER_ALLOW_MENU_ID, CONTAINER_MUTE_MENU_ID, containerEnabled, containerItem === ContainerMenuItem.Mute),
  };
}

export interface MenuTab {
  id?: number;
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

/**
 * The wildcard for a tab's website and all its subdomains, such as "*.news.example.com" for a tab on
 * "www.news.example.com", or null when there is none: as for tabMenuPattern(), and for IP addresses and hosts of a
 * single label, such as "localhost". Local hosts keep their port, as in "*.app.localhost:3000".
 */
function tabSubdomainsWildcard(tab: MenuTab): string | null {
  if (tab.incognito || !tab.url) return null;
  const site = parseExclusion(tab.url);
  if (site.kind !== ExclusionKind.Pattern || isIpHost(site.pattern.replace(/:\d+$/, ""))) return null;
  const wildcard = parseExclusion(`*.${site.pattern}`);
  return wildcard.kind === ExclusionKind.Pattern ? wildcard.pattern : null;
}

/**
 * The wildcard "allow sound on this website and all subdomains" adds for a tab, or null when there is nothing to
 * add: tabSubdomainsWildcard() finds none, or a wildcard exception already covers it, as "*.example.com" covers
 * "*.news.example.com".
 */
export function tabSubdomainsPattern(tab: MenuTab, settings: Pick<Settings, "autoMuteExclusions">): string | null {
  const wildcard = tabSubdomainsWildcard(tab);
  if (wildcard === null) return null;
  return settings.autoMuteExclusions.some((exclusion) => coversPattern(exclusion.pattern, wildcard)) ? null : wildcard;
}

/**
 * Adds the wildcard for a tab's website and its subdomains to the exceptions, unless tabSubdomainsPattern() finds
 * nothing to add. The exceptions it covers, such as "example.com" and "news.example.com", stay as they are; only
 * removing the wildcard from the tab menu takes them with it, see removeTabSubdomainsException().
 */
export async function addTabSubdomainsException(storage: StorageArea, tab: MenuTab): Promise<void> {
  const settings = await getSettings(storage);
  const wildcard = tabSubdomainsPattern(tab, settings);
  if (wildcard === null) return;
  // Taken from the address, not typed, so it is shown with its "xn--" labels decoded.
  await saveSettings(storage, {
    autoMuteExclusions: [...settings.autoMuteExclusions, { pattern: wildcard, form: DomainForm.Unicode }],
  });
}

/**
 * The wildcard "mute new tabs on this website and all subdomains again" removes for a tab, or null when there is
 * none: an exception equal to tabSubdomainsWildcard(). A wider wildcard, such as "*.example.com" for a tab on
 * "news.example.com", stays.
 */
export function tabSubdomainsRemovablePattern(tab: MenuTab, settings: Pick<Settings, "autoMuteExclusions">): string | null {
  const wildcard = tabSubdomainsWildcard(tab);
  if (wildcard === null) return null;
  return settings.autoMuteExclusions.some((exclusion) => exclusion.pattern === wildcard) ? wildcard : null;
}

/**
 * Removes the wildcard for a tab's website and its subdomains from the exceptions, with every exception it
 * covers, such as "example.com", "news.example.com" and "*.news.example.com", unless
 * tabSubdomainsRemovablePattern() finds nothing to remove.
 */
export async function removeTabSubdomainsException(storage: StorageArea, tab: MenuTab): Promise<void> {
  const settings = await getSettings(storage);
  const wildcard = tabSubdomainsRemovablePattern(tab, settings);
  if (wildcard === null) return;
  await saveSettings(storage, {
    autoMuteExclusions: settings.autoMuteExclusions.filter((exclusion) => !coversPattern(wildcard, exclusion.pattern)),
  });
}

/** The subdomains item the tab menu offers for a tab whose address is known. */
export function tabSubdomainsMenuItem(tab: MenuTab, settings: Pick<Settings, "autoMuteExclusions">): WebsiteMenuItem {
  if (tabSubdomainsRemovablePattern(tab, settings) !== null) return WebsiteMenuItem.Mute;
  return tabSubdomainsPattern(tab, settings) !== null ? WebsiteMenuItem.Allow : WebsiteMenuItem.None;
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

/** Where the items are set for, and what may be known about the tab there. */
export interface MenuContext {
  /** On macOS the items follow the active tab, as an open menu cannot change there. */
  isMac: boolean;
  /** Without the "tabs" permission a tab's address is unknown. */
  hasTabsPermission: boolean;
  /** Whether the tab is the right-clicked one, rather than the active one between menus. */
  rightClicked: boolean;
}

/** Which item of each website pair the menu offers. */
export interface WebsiteMenuItems {
  website: WebsiteMenuItem;
  subdomains: WebsiteMenuItem;
}

/**
 * The website items for a tab. Outside macOS, whether there is a website to add or remove is known only for a
 * right-clicked tab, so between menus the "allow sound" items show. On macOS they follow the active tab like the
 * container items, but the "allow sound" items stay clickable, as the menu may open on another tab. Without tab
 * access a tab's address is unknown, so the "allow sound" items show: clicking one asks for access first. On a
 * private tab no website item can be clicked on any platform; whether a tab is private is known without access.
 */
export function tabWebsiteMenuItems(
  tab: MenuTab | undefined,
  settings: Pick<Settings, "autoMuteExclusions">,
  { isMac, hasTabsPermission, rightClicked }: MenuContext,
): WebsiteMenuItems {
  const { Allow, Mute, None } = WebsiteMenuItem;
  if (tab?.incognito) return { website: None, subdomains: None };
  if (!tab || !hasTabsPermission) return { website: Allow, subdomains: Allow };
  if (isMac) {
    return {
      website: tabMenuRemovablePattern(tab, settings) !== null ? Mute : Allow,
      subdomains: tabSubdomainsRemovablePattern(tab, settings) !== null ? Mute : Allow,
    };
  }
  if (!rightClicked) return { website: Allow, subdomains: Allow };
  return { website: tabWebsiteMenuItem(tab, settings), subdomains: tabSubdomainsMenuItem(tab, settings) };
}

/** Every item's state for a tab, see tabMenuState() and tabWebsiteMenuItems(); the container exceptions are read from `local`. */
export async function tabMenuStateFor(
  settings: Pick<Settings, "tabMenu" | "autoMuteNormal" | "autoMuteExclusions">,
  local: StorageArea,
  tab: MenuTab | undefined,
  context: MenuContext,
): Promise<Record<string, MenuItemState>> {
  const container = await tabContainerMenuItem(settings, local, tab ?? {});
  const { website, subdomains } = tabWebsiteMenuItems(tab, settings, context);
  return tabMenuState(settings, context.hasTabsPermission, container, website, subdomains);
}

type TabMenuAction = (storage: StorageArea, tab: MenuTab) => Promise<void>;

/** What each website item does, by id. A Map, so that an id such as "toString" finds nothing. */
const WEBSITE_ACTIONS: ReadonlyMap<string | number, TabMenuAction> = new Map([
  [TAB_MENU_ID, addTabSiteException],
  [SITE_MUTE_MENU_ID, removeTabSiteException],
  [SUBDOMAINS_ALLOW_MENU_ID, addTabSubdomainsException],
  [SUBDOMAINS_MUTE_MENU_ID, removeTabSubdomainsException],
]);

/**
 * Does what the clicked item says for the right-clicked tab: the website items change the exceptions in
 * `storage`, the container items those in `local`. Each does nothing where it does not apply, see the functions
 * it calls. Any other id does nothing.
 */
export async function handleTabMenuClick(
  storage: StorageArea,
  local: StorageArea,
  settings: Pick<Settings, "tabMenu" | "autoMuteNormal">,
  menuItemId: string | number,
  tab: MenuTab,
): Promise<void> {
  const action = WEBSITE_ACTIONS.get(menuItemId);
  if (action) await action(storage, tab);
  else await handleContainerMenuClick(settings, local, menuItemId, tab);
}
