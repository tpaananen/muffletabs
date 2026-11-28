import {
  addContainerExclusion,
  ContainerMenuItem,
  type ContainerMenuSettings,
  containerExclusionsChanged,
  containerMenuItem,
  getContainerExclusions,
  isContainerId,
  removeContainerExclusion,
} from "./container-exclusions.ts";
import { coversPattern, DomainForm, ExclusionKind, isExcluded, isIpHost, parseExclusion } from "./exclusions.ts";
import type { TrackedCount } from "./global-mute.ts";
import { MessageId } from "./messages.ts";
import { type ExceptionSettings, getSettings, SettingKey, type Settings, type StorageArea, saveSettings } from "./settings.ts";
import { StorageAreaName, type StorageChanges, settingsChanged } from "./settings-storage.ts";
import { TrackedList } from "./tracked-tabs.ts";
import type { ValueOf } from "./types.ts";

/** The settings that decide every tab menu item, see tabMenuStateFor(). */
export type TabMenuSettings = ContainerMenuSettings & ExceptionSettings;

/** A tab menu entry: an item with its title, or a separator, which has none. */
export type TabMenuEntry = TabMenuItem | { id: string; separator: true };

/**
 * A tab menu item, with the titles it shows instead of `title` for the notes it can have, and for a count, whose
 * title takes the count as $1.
 */
export interface TabMenuItem {
  id: string;
  title: MessageId;
  noteTitles?: Partial<Record<MenuNote, MessageId>>;
  countTitle?: MessageId;
}

/** Whether a tab menu item shows, and whether it can be clicked. */
export interface MenuItemState {
  visible: boolean;
  enabled: boolean;
  /** What the item's title says more, see MenuNote and tabMenuTitle(). */
  note?: MenuNote;
  /** A number the item's title shows, such as how many tabs "unmute all" unmutes, see tabMenuTitle(). */
  count?: number;
}

/** Every item's state, by item id. */
export type TabMenuState = Record<string, MenuItemState>;

/** What an allow/mute pair offers: whether each item can be clicked, and what the allow item's title says more. */
export interface PairOffer {
  allow: boolean;
  mute: boolean;
  note?: MenuNote;
}

export interface MenuTab {
  id?: number;
  url?: string;
  incognito?: boolean;
  cookieStoreId?: string;
}

/** What the container items need of a tab: its container, see containerOffer(). */
export type ContainerTab = Pick<MenuTab, "cookieStoreId">;

/** Where the items are set for, and what may be known about the tab there. */
export interface MenuContext {
  /** On macOS the items follow the active tab and the window's tabs, as an open menu cannot change there. */
  isMac: boolean;
  /** macOS: the tabs in the window, which the container items follow, see containerOffer(). */
  windowTabs?: readonly ContainerTab[];
  /** Without the "tabs" permission a tab's address is unknown. */
  hasTabsPermission: boolean;
  /** Whether the tab is the right-clicked one, rather than the active one between menus. */
  rightClicked: boolean;
  /** The tabs "mute all" tracks and how many of them are muted; none while it is not active. */
  globallyMuted: TrackedCount;
}

/** Which item of each website pair the menu offers. */
export interface WebsiteMenuItems {
  website: WebsiteMenuItem;
  subdomains: WebsiteMenuItem;
}

type TabMenuAction = (storage: StorageArea, tab: MenuTab) => Promise<void>;

/** Ids of the tab context menu items that mute every tab, and unmute them again, like the toolbar button's popup. */
export const MUTE_ALL_MENU_ID = "mute-all-tabs";
export const UNMUTE_ALL_MENU_ID = "unmute-all-tabs";

/** Id of the separator between the "mute all" items and the website items. */
export const MUTE_ALL_SEPARATOR_MENU_ID = "separator-mute-all";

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

/** Why an item says more in its title: what clicking it asks for first, or why it cannot be clicked. */
export const MenuNote = {
  /** A website "allow sound" item while the extension has no tab access: clicking it asks for that access first. */
  NeedsTabAccess: "needsTabAccess",
  /** "Allow sound in this container" while auto-mute is off in normal windows, where container exceptions do nothing. */
  AutoMuteOff: "autoMuteOff",
  /** macOS: "allow sound in this container" while no tab in the window is in a container, see containerOffer(). */
  NoContainerTabs: "noContainerTabs",
} as const;

export type MenuNote = ValueOf<typeof MenuNote>;

/** Every tab menu entry, in the order they show: Firefox places items in the order they are created. */
export const TAB_MENU_ITEMS: readonly TabMenuEntry[] = [
  { id: MUTE_ALL_MENU_ID, title: MessageId.TabMenuMuteAll },
  { id: UNMUTE_ALL_MENU_ID, title: MessageId.TabMenuUnmuteAll, countTitle: MessageId.TabMenuUnmuteAllCount },
  { id: MUTE_ALL_SEPARATOR_MENU_ID, separator: true },
  { id: TAB_MENU_ID, title: MessageId.TabMenuAllowSound, noteTitles: { [MenuNote.NeedsTabAccess]: MessageId.TabMenuAllowSoundNoAccess } },
  { id: SITE_MUTE_MENU_ID, title: MessageId.TabMenuMuteSite },
  {
    id: SUBDOMAINS_ALLOW_MENU_ID,
    title: MessageId.TabMenuAllowSubdomains,
    noteTitles: { [MenuNote.NeedsTabAccess]: MessageId.TabMenuAllowSubdomainsNoAccess },
  },
  { id: SUBDOMAINS_MUTE_MENU_ID, title: MessageId.TabMenuMuteSubdomains },
  { id: SEPARATOR_MENU_ID, separator: true },
  {
    id: CONTAINER_ALLOW_MENU_ID,
    title: MessageId.TabMenuAllowContainer,
    noteTitles: {
      [MenuNote.AutoMuteOff]: MessageId.TabMenuAllowContainerAutoMuteOff,
      [MenuNote.NoContainerTabs]: MessageId.TabMenuAllowContainerNoContainerTabs,
    },
  },
  { id: CONTAINER_MUTE_MENU_ID, title: MessageId.TabMenuMuteContainer },
];

/** The settings that decide which tab menu items show. */
const TAB_MENU_KEYS = [SettingKey.TabMenu, SettingKey.AutoMuteNormal, SettingKey.AutoMuteExclusions];

/**
 * Whether a storage.onChanged event may have changed which tab menu items show or can be clicked: a setting, the
 * container exceptions, or the tabs "mute all" muted.
 */
export function tabMenuChanged(changes: StorageChanges, areaName: string): boolean {
  return (
    containerExclusionsChanged(changes, areaName) ||
    settingsChanged(changes, areaName, TAB_MENU_KEYS) ||
    (areaName === StorageAreaName.Session && TrackedList.GloballyMuted in changes)
  );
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

export type WebsiteMenuItem = ValueOf<typeof WebsiteMenuItem>;

const SHOWN: MenuItemState = { visible: true, enabled: true };

/**
 * The states of an allow/mute pair: each item that can be clicked shows. When neither can, the allow item shows
 * disabled, so that one item of the pair always shows. The allow item carries the offer's note.
 */
function pairState(allowId: string, muteId: string, { allow, mute, note }: PairOffer): TabMenuState {
  const allowState: MenuItemState = { visible: true, enabled: allow, ...(note ? { note } : {}) };
  return {
    [allowId]: allow || !mute ? allowState : HIDDEN,
    [muteId]: mute ? SHOWN : HIDDEN,
  };
}

/**
 * The title an item shows in a state: the item's title for the state's note if it has one, see MenuNote, such as
 * a website "allow sound" item saying that clicking it first asks for tab access, or for the state's count, which
 * that title takes as $1, see tabMenuSubstitution().
 */
export function tabMenuTitle(entry: TabMenuItem, state: MenuItemState | undefined): MessageId {
  if (state?.count !== undefined && entry.countTitle) return entry.countTitle;
  return (state?.note && entry.noteTitles?.[state.note]) || entry.title;
}

/** What the title tabMenuTitle() gives takes as $1: the state's count, if it has one. */
export function tabMenuSubstitution(state: MenuItemState | undefined): string | undefined {
  return state?.count === undefined ? undefined : String(state.count);
}

/** Whether clicking an item asks for tab access first, see clickTabMenu() in background/tab-menu.ts. */
export function tabMenuItemNeedsTabAccess(menuItemId: string | number): boolean {
  return TAB_MENU_ITEMS.some((entry) => entry.id === menuItemId && "noteTitles" in entry && !!entry.noteTitles?.[MenuNote.NeedsTabAccess]);
}

/**
 * Every item's state. Firefox groups an add-on's items into a submenu named after the add-on only while two or
 * more of them show. "Mute all tabs" and "Unmute all tabs" always show, followed by a separator, and only one of
 * them can be clicked: "unmute all" while "mute all" is active, that is a tab it tracks is muted, and its title
 * then counts those tabs, as the toolbar button's popup offers. Nothing shows while the tab menu setting is off.
 *
 * The website and container items that do not apply to a tab show disabled rather than hidden: one item of each
 * pair (the website, the website and its subdomains, the container) always shows, with a separator before the
 * container pair. When none of them could be clicked, as in a private window, they and the separators are hidden.
 *
 * The website items follow `website` and `subdomains`; with nothing to add or remove, the "allow sound" item shows
 * disabled. Without tab access a tab's address is unknown, so tabWebsiteMenuItems() offers the "allow sound" items,
 * which then say that clicking them asks for tab access. The container items follow `container`, see
 * containerOffer(); on macOS both may show.
 */
export function tabMenuState(
  settings: Pick<Settings, "tabMenu">,
  hasTabsPermission: boolean,
  globallyMuted: TrackedCount,
  container: PairOffer,
  website: WebsiteMenuItem,
  subdomains: WebsiteMenuItem,
): TabMenuState {
  const allHidden = Object.fromEntries(TAB_MENU_ITEMS.map(({ id }) => [id, HIDDEN]));
  if (!settings.tabMenu) return allHidden;
  const { muted } = globallyMuted;
  const muteAll: TabMenuState = {
    [MUTE_ALL_MENU_ID]: { visible: true, enabled: muted === 0 },
    [UNMUTE_ALL_MENU_ID]: muted > 0 ? { visible: true, enabled: true, count: muted } : { visible: true, enabled: false },
  };
  const websiteEnabled = website !== WebsiteMenuItem.None;
  const subdomainsEnabled = subdomains !== WebsiteMenuItem.None;
  const containerEnabled = container.allow || container.mute;
  if (!(websiteEnabled || subdomainsEnabled || containerEnabled)) return { ...allHidden, ...muteAll };
  return {
    ...muteAll,
    [MUTE_ALL_SEPARATOR_MENU_ID]: SHOWN,
    ...pairState(TAB_MENU_ID, SITE_MUTE_MENU_ID, websiteOffer(website, hasTabsPermission)),
    ...pairState(SUBDOMAINS_ALLOW_MENU_ID, SUBDOMAINS_MUTE_MENU_ID, websiteOffer(subdomains, hasTabsPermission)),
    [SEPARATOR_MENU_ID]: SHOWN,
    ...pairState(CONTAINER_ALLOW_MENU_ID, CONTAINER_MUTE_MENU_ID, container),
  };
}

/**
 * What a website pair offers. There is nothing to remove that could be known without tab access, and then a
 * clickable allow item says that clicking it asks for that access.
 */
function websiteOffer(item: WebsiteMenuItem, hasTabsPermission: boolean): PairOffer {
  const mute = hasTabsPermission && item === WebsiteMenuItem.Mute;
  const allow = item !== WebsiteMenuItem.None && !mute;
  return allow && !hasTabsPermission ? { allow, mute, note: MenuNote.NeedsTabAccess } : { allow, mute };
}

/**
 * The exception pattern the tab menu item adds for a tab, or null when there is nothing to add: the tab is in a
 * private window, its address is unknown (no "tabs" permission) or not a website, or an exception already covers
 * it. Nothing from private browsing is saved, as Firefox keeps site permissions set there for the session only.
 * Otherwise whether the tab is muted, and the auto-mute settings, do not matter: the exception is for the website,
 * not the tab.
 */
export function tabMenuPattern(tab: MenuTab, settings: ExceptionSettings): string | null {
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
export function tabMenuRemovablePattern(tab: MenuTab, settings: ExceptionSettings): string | null {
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
export function tabWebsiteMenuItem(tab: MenuTab, settings: ExceptionSettings): WebsiteMenuItem {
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
export function tabSubdomainsPattern(tab: MenuTab, settings: ExceptionSettings): string | null {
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
export function tabSubdomainsRemovablePattern(tab: MenuTab, settings: ExceptionSettings): string | null {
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
export function tabSubdomainsMenuItem(tab: MenuTab, settings: ExceptionSettings): WebsiteMenuItem {
  if (tabSubdomainsRemovablePattern(tab, settings) !== null) return WebsiteMenuItem.Mute;
  return tabSubdomainsPattern(tab, settings) !== null ? WebsiteMenuItem.Allow : WebsiteMenuItem.None;
}

/**
 * What the container items offer on the tabs the menu may open on: the right-clicked tab, or on macOS every tab
 * in the window, as there the menu is set before it is known which tab it opens on. Each item can be clicked
 * where it does something on one of `tabs`, see containerMenuItem(): on macOS both can, when the window has tabs
 * in a container that is an exception and in one that is not.
 *
 * When neither can, the allow item says why, if that is not simply that the right-clicked tab is outside any
 * container: auto-mute is off in normal windows, where container exceptions do nothing, or on macOS no tab in the
 * window is in a container.
 */
export function containerOffer(
  tabs: readonly ContainerTab[],
  containers: readonly string[],
  settings: ContainerMenuSettings,
  isMac: boolean,
): PairOffer {
  const items = tabs.map((tab) => containerMenuItem(tab.cookieStoreId, containers, settings));
  const allow = items.includes(ContainerMenuItem.Allow);
  const mute = items.includes(ContainerMenuItem.Mute);
  if (allow || mute) return { allow, mute };
  const inContainer = tabs.some((tab) => isContainerId(tab.cookieStoreId));
  if (!settings.autoMuteNormal && (inContainer || isMac)) return { allow, mute, note: MenuNote.AutoMuteOff };
  if (!inContainer && isMac) return { allow, mute, note: MenuNote.NoContainerTabs };
  return { allow, mute };
}

/** What the container items offer on `tabs`, see containerOffer(); the container exceptions are read from `local`. */
export async function tabContainerOffer(
  settings: ContainerMenuSettings,
  local: StorageArea,
  tabs: readonly ContainerTab[],
  isMac: boolean,
): Promise<PairOffer> {
  return containerOffer(tabs, await getContainerExclusions(local), settings, isMac);
}

/**
 * Adds the right-clicked tab's container to the exceptions, or removes it, by the item clicked. On macOS the
 * items follow the window's tabs rather than the clicked one, so either item may be clicked on any tab:
 * each does only what its title says, and nothing where the container items do not apply.
 */
export async function handleContainerMenuClick(
  settings: ContainerMenuSettings,
  local: StorageArea,
  menuItemId: string | number,
  tab: ContainerTab,
): Promise<void> {
  const id = tab.cookieStoreId;
  if (id === undefined || containerMenuItem(id, [], settings) === ContainerMenuItem.None) return;
  if (menuItemId === CONTAINER_ALLOW_MENU_ID) await addContainerExclusion(local, id);
  else if (menuItemId === CONTAINER_MUTE_MENU_ID) await removeContainerExclusion(local, id);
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
  settings: ExceptionSettings,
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

/**
 * The tabs the container items follow: the tab, or on macOS the window's tabs, see containerOffer(). A private
 * tab's window has no containers, and nothing from it can be saved, so then only the tab.
 */
function containerMenuTabs(tab: MenuTab | undefined, { isMac, windowTabs }: MenuContext): readonly ContainerTab[] {
  return isMac && windowTabs && !tab?.incognito ? windowTabs : [tab ?? {}];
}

/**
 * Every item's state for a tab, see tabMenuState() and tabWebsiteMenuItems(); the container items follow the tabs
 * containerMenuTabs() gives. The container exceptions are read from `local`.
 */
export async function tabMenuStateFor(
  settings: TabMenuSettings,
  local: StorageArea,
  tab: MenuTab | undefined,
  context: MenuContext,
): Promise<TabMenuState> {
  const container = await tabContainerOffer(settings, local, containerMenuTabs(tab, context), context.isMac);
  const { website, subdomains } = tabWebsiteMenuItems(tab, settings, context);
  return tabMenuState(settings, context.hasTabsPermission, context.globallyMuted, container, website, subdomains);
}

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
  settings: ContainerMenuSettings,
  menuItemId: string | number,
  tab: MenuTab,
): Promise<void> {
  const action = WEBSITE_ACTIONS.get(menuItemId);
  if (action) await action(storage, tab);
  else await handleContainerMenuClick(settings, local, menuItemId, tab);
}
