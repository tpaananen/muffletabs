// Event page: Firefox may unload it when idle, so every listener is registered
// synchronously at top level and no state is kept in variables between events.
import { type AutoMuteDeps, autoMuteNewTab, recheckExclusions } from "./lib/automute.ts";
import { type BadgeDeps, refreshBadge } from "./lib/badge.ts";
import { Command } from "./lib/commands.ts";
import { type GlobalMuteDeps, ToggleResult, toggleGlobalMute } from "./lib/global-mute.ts";
import { MessageId } from "./lib/messages.ts";
import { getSettings, migrateSettings, platformDefaults, SETTINGS_AREA, SettingKey } from "./lib/settings.ts";
import { applyShortcutDefault, handleShortcutChanged, type ShortcutToggleDeps } from "./lib/shortcut-toggle.ts";
import { handleTabUpdated, toggleActiveTab } from "./lib/tab-events.ts";
import { addTabSiteException, TAB_MENU_ID } from "./lib/tab-menu.ts";
import { forgetTab } from "./lib/tracked-tabs.ts";

const globalMuteDeps: GlobalMuteDeps = {
  tabs: browser.tabs,
  session: browser.storage.session,
};

const autoMuteDeps: AutoMuteDeps = {
  tabs: browser.tabs,
  settings: browser.storage.sync,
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

/**
 * Creates the tab menu item, or updates it when Firefox kept it from before. It never changes while a menu
 * is open: redrawing an open menu with menus.refresh() leaves a second copy of the item in macOS's native
 * menus. So it shows on every tab and does nothing where it does not apply, see addTabSiteException().
 *
 * The item is not removed and created again, to change the native menu as little as possible. Dead copies of
 * the item can still pile up in the tab menu: that is a Firefox bug in macOS's native context menus, which
 * does not happen with widget.macos.native-context-menus set to false.
 */
function createTabMenu(): void {
  isTabMenuWanted()
    .then((visible) => {
      const title = browser.i18n.getMessage(MessageId.TabMenuAllowSound);
      browser.menus.create({ id: TAB_MENU_ID, contexts: ["tab"], title, visible }, () => {
        if (!browser.runtime.lastError) return;
        browser.menus.update(TAB_MENU_ID, { contexts: ["tab"], title, visible }).catch(logError("update tab menu"));
      });
    })
    .catch(logError("create tab menu"));
}

/**
 * The item is shown while its setting is on (off by default on macOS) and tab access is allowed: without it a
 * tab's address is unknown.
 */
async function isTabMenuWanted(): Promise<boolean> {
  const { os } = await browser.runtime.getPlatformInfo();
  const [settings, hasTabs] = await Promise.all([
    getSettings(browser.storage.sync, platformDefaults(os)),
    browser.permissions.contains({ permissions: ["tabs"] }),
  ]);
  return settings.tabMenu && hasTabs;
}

function updateTabMenu(): void {
  isTabMenuWanted()
    .then((visible) => browser.menus.update(TAB_MENU_ID, { visible }))
    .catch(logError("update tab menu"));
}

browser.runtime.onStartup.addListener(createTabMenu);

browser.runtime.onInstalled.addListener(({ reason }) => {
  createTabMenu();
  if (reason === "update") {
    migrateSettings(browser.storage.local, browser.storage.sync).catch(logError("migrate settings"));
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
  if (info.menuItemId !== TAB_MENU_ID || !tab) return;
  addTabSiteException(browser.storage.sync, tab).catch(logError("add tab website"));
});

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
  if (areaName === SETTINGS_AREA && RECHECK_KEYS.some((key) => key in changes)) {
    recheckExclusions(autoMuteDeps).catch(logError("apply exclusions"));
  }
  if (areaName === SETTINGS_AREA && SettingKey.TabMenu in changes) {
    updateTabMenu();
  }
});

browser.permissions.onAdded.addListener(() => {
  recheckExclusions(autoMuteDeps).catch(logError("apply exclusions"));
  updateTabMenu();
});

browser.permissions.onRemoved.addListener(updateTabMenu);
