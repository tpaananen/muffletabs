// Event page: Firefox may unload it when idle, so every listener is registered
// synchronously at top level and no state is kept in variables between events.
import { type AutoMuteDeps, autoMuteNewTab, recheckExclusions } from "./lib/automute.ts";
import { type BadgeDeps, refreshBadge } from "./lib/badge.ts";
import { Command } from "./lib/commands.ts";
import { CONTAINER_EXCLUSIONS_AREA, CONTAINER_EXCLUSIONS_KEY } from "./lib/container-exclusions.ts";
import { type GlobalMuteDeps, ToggleResult, toggleGlobalMute } from "./lib/global-mute.ts";
import { MessageId } from "./lib/messages.ts";
import { getSettings, migrateSettings, platformDefaults, SettingKey } from "./lib/settings.ts";
import { readSyncEnabled, settingsChanged, settingsStorage } from "./lib/settings-storage.ts";
import { applyShortcutDefault, handleShortcutChanged, type ShortcutToggleDeps } from "./lib/shortcut-toggle.ts";
import { handleTabUpdated, toggleActiveTab } from "./lib/tab-events.ts";
import {
  addTabSiteException,
  CONTAINER_ALLOW_MENU_ID,
  CONTAINER_MUTE_MENU_ID,
  containerMenuVisibility,
  handleContainerMenuClick,
  TAB_MENU_ID,
  tabContainerMenuItem,
} from "./lib/tab-menu.ts";
import { forgetTab } from "./lib/tracked-tabs.ts";

/** storage.sync or storage.local, as the "Sync settings" switch says. */
const settingsStore = settingsStorage(browser.storage.local, browser.storage.sync);

const globalMuteDeps: GlobalMuteDeps = {
  tabs: browser.tabs,
  session: browser.storage.session,
};

const autoMuteDeps: AutoMuteDeps = {
  tabs: browser.tabs,
  settings: settingsStore,
  local: browser.storage.local,
  session: browser.storage.session,
};

const badgeDeps: BadgeDeps = {
  action: browser.action,
  session: browser.storage.session,
  getMessage: (name, substitutions) => browser.i18n.getMessage(name, substitutions),
};

const shortcutDeps: ShortcutToggleDeps = {
  commands: browser.commands,
  local: browser.storage.local,
};

/** How long the badge shows "0" when "mute all" found nothing to mute. */
const NOTHING_TO_MUTE_MS = 1500;

function logError(context: string) {
  return (error: unknown) => console.error(`[mutetabs] ${context}:`, error);
}

async function showToggleResult(result: ToggleResult): Promise<void> {
  if (result === ToggleResult.Restored) {
    await recheckExclusions(autoMuteDeps);
  }
  await refreshBadge(badgeDeps);
  if (result === ToggleResult.NothingToMute) {
    await browser.action.setBadgeText({ text: "0" });
    setTimeout(() => refreshBadge(badgeDeps).catch(logError("badge")), NOTHING_TO_MUTE_MS);
  }
}

function toggleAllTabs(): void {
  toggleGlobalMute(globalMuteDeps).then(showToggleResult).catch(logError("toggle all tabs"));
}

/** The tab menu items and their titles. */
const MENU_TITLES = {
  [TAB_MENU_ID]: MessageId.TabMenuAllowSound,
  [CONTAINER_ALLOW_MENU_ID]: MessageId.TabMenuAllowContainer,
  [CONTAINER_MUTE_MENU_ID]: MessageId.TabMenuMuteContainer,
} as const;

/** The settings with this platform's defaults (the tab menu starts off on macOS), and whether it is macOS. */
async function getMenuSettings() {
  const { os } = await browser.runtime.getPlatformInfo();
  return { settings: await getSettings(settingsStore, platformDefaults(os)), isMac: os === "mac" };
}

async function activeTab(): Promise<browser.tabs.Tab | undefined> {
  return (await browser.tabs.query({ active: true, lastFocusedWindow: true }))[0];
}

/** Which container item shows for a tab, by default the active one; neither while the tab menu setting is off. */
async function containerItemsVisibility(tab?: browser.tabs.Tab): Promise<Record<string, boolean>> {
  const [{ settings }, target] = await Promise.all([getMenuSettings(), tab ?? activeTab()]);
  return containerMenuVisibility(await tabContainerMenuItem(settings, browser.storage.local, target ?? {}));
}

/**
 * Every item's visibility. The website item shows while its setting is on (off by default on macOS) and tab
 * access is allowed: without it a tab's address is unknown. The container items need no permission and follow
 * the same setting; between menus they follow the active tab, see containerItemsVisibility().
 */
async function menuVisibility(): Promise<Record<string, boolean>> {
  const [{ settings }, hasTabs, containerItems] = await Promise.all([
    getMenuSettings(),
    browser.permissions.contains({ permissions: ["tabs"] }),
    containerItemsVisibility(),
  ]);
  return { [TAB_MENU_ID]: settings.tabMenu && hasTabs, ...containerItems };
}

async function updateItems(visibility: Record<string, boolean>): Promise<void> {
  await Promise.all(Object.entries(visibility).map(([id, visible]) => browser.menus.update(id, { visible })));
}

/**
 * Creates the tab menu items, or updates them when Firefox kept them from before. On macOS they never change
 * while a menu is open: redrawing an open menu with menus.refresh() leaves a second copy of an item in macOS's
 * native menus. So there the website item shows on every tab and does nothing where it does not apply, see
 * addTabSiteException(), and the container items follow the active tab, see followActiveTab().
 *
 * The items are not removed and created again, to change the native menu as little as possible. Dead copies of
 * an item can still pile up in the tab menu: that is a Firefox bug in macOS's native context menus, which
 * does not happen with widget.macos.native-context-menus set to false.
 */
function createTabMenu(): void {
  menuVisibility()
    .then((visibility) => {
      for (const [id, name] of Object.entries(MENU_TITLES)) {
        const properties = { contexts: ["tab" as const], title: browser.i18n.getMessage(name), visible: visibility[id] ?? false };
        browser.menus.create({ id, ...properties }, () => {
          if (!browser.runtime.lastError) return;
          browser.menus.update(id, properties).catch(logError("update tab menu"));
        });
      }
    })
    .catch(logError("create tab menu"));
}

function updateTabMenu(): void {
  menuVisibility().then(updateItems).catch(logError("update tab menu"));
}

/** macOS: sets the container items for the active tab ahead of time, as an open menu cannot change there. */
function followActiveTab(): void {
  getMenuSettings()
    .then(async ({ isMac }) => {
      if (isMac) await updateItems(await containerItemsVisibility());
    })
    .catch(logError("update container menu"));
}

browser.runtime.onStartup.addListener(createTabMenu);

browser.runtime.onInstalled.addListener(({ reason }) => {
  createTabMenu();
  if (reason === "update") {
    // With sync off the settings are meant to stay in storage.local, so there is nothing to move.
    readSyncEnabled(browser.storage.local)
      .then((enabled) => (enabled ? migrateSettings(browser.storage.local, browser.storage.sync) : undefined))
      .catch(logError("migrate settings"));
  }
  // Shortcuts start off; the user turns them on after checking them on the options page.
  applyShortcutDefault(shortcutDeps).catch(logError("shortcut default"));
});

browser.commands.onChanged.addListener(({ newShortcut }) => {
  handleShortcutChanged(shortcutDeps, newShortcut).catch(logError("shortcut changed"));
});

browser.tabs.onCreated.addListener((tab) => {
  autoMuteNewTab(autoMuteDeps, tab).catch(logError("auto-mute"));
});

browser.commands.onCommand.addListener((command: string, tab?: browser.tabs.Tab) => {
  switch (command) {
    case Command.ToggleActiveTab:
      toggleActiveTab({ tabs: browser.tabs }, tab).catch(logError("toggle active tab"));
      break;
    case Command.ToggleAllTabs:
      toggleAllTabs();
      break;
  }
});

browser.action.onClicked.addListener(toggleAllTabs);

browser.menus.onClicked.addListener((info, tab) => {
  if (!tab) return;
  if (info.menuItemId === TAB_MENU_ID) {
    addTabSiteException(settingsStore, tab).catch(logError("add tab website"));
  } else if (info.menuItemId === CONTAINER_ALLOW_MENU_ID || info.menuItemId === CONTAINER_MUTE_MENU_ID) {
    getMenuSettings()
      .then(({ settings }) => handleContainerMenuClick(settings, browser.storage.local, info.menuItemId, tab))
      .catch(logError("change container exception"));
  }
});

// Elsewhere than macOS, show the container item for the right-clicked tab, which need not be the active one.
browser.menus.onShown.addListener((info, tab) => {
  if (!info.contexts.includes("tab") || !tab) return;
  getMenuSettings()
    .then(async ({ isMac }) => {
      if (isMac) return;
      await updateItems(await containerItemsVisibility(tab));
      await browser.menus.refresh();
    })
    .catch(logError("show container menu"));
});

browser.tabs.onActivated.addListener(followActiveTab);
browser.windows.onFocusChanged.addListener(followActiveTab);

browser.tabs.onRemoved.addListener((tabId) => {
  forgetTab(browser.storage.session, tabId)
    .then(() => refreshBadge(badgeDeps))
    .catch(logError("forget closed tab"));
});

browser.tabs.onUpdated.addListener(
  (tabId, changeInfo, tab) => {
    handleTabUpdated(autoMuteDeps, tabId, changeInfo, tab)
      .then(() => (changeInfo.mutedInfo ? refreshBadge(badgeDeps) : undefined))
      .catch(logError("tab update"));
  },
  { properties: ["mutedInfo", "url"] },
);

const RECHECK_KEYS = [SettingKey.AutoMuteExclusions, SettingKey.AutoMuteExclusionsPrivate, SettingKey.AutoMuteExclusionsLocalhost];

// Apply new exclusions, their switches, or newly readable addresses, to tabs that are already open.
browser.storage.onChanged.addListener((changes, areaName) => {
  if (settingsChanged(changes, areaName, RECHECK_KEYS)) {
    recheckExclusions(autoMuteDeps).catch(logError("apply exclusions"));
  }
  if (settingsChanged(changes, areaName, [SettingKey.TabMenu, SettingKey.AutoMuteNormal])) {
    updateTabMenu();
  }
  if (areaName === CONTAINER_EXCLUSIONS_AREA && CONTAINER_EXCLUSIONS_KEY in changes) {
    recheckExclusions(autoMuteDeps).catch(logError("apply container exceptions"));
    updateTabMenu();
  }
});

browser.permissions.onAdded.addListener(() => {
  recheckExclusions(autoMuteDeps).catch(logError("apply exclusions"));
  updateTabMenu();
});

browser.permissions.onRemoved.addListener(updateTabMenu);
