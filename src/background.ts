// Event page: Firefox may unload it when idle, so every listener is registered
// synchronously at top level and no state is kept in variables between events.
import { type AutoMuteDeps, autoMuteNewTab, recheckExclusions } from "./lib/automute.ts";
import { type BadgeDeps, refreshBadge } from "./lib/badge.ts";
import { Command } from "./lib/commands.ts";
import { type GlobalMuteDeps, ToggleResult, toggleGlobalMute } from "./lib/global-mute.ts";
import { migrateSettings, SETTINGS_AREA, SettingKey } from "./lib/settings.ts";
import { applyShortcutDefault, handleShortcutChanged, type ShortcutToggleDeps } from "./lib/shortcut-toggle.ts";
import { handleTabUpdated, toggleActiveTab } from "./lib/tab-events.ts";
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

browser.runtime.onInstalled.addListener(({ reason }) => {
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
});

browser.permissions.onAdded.addListener(() => {
  recheckExclusions(autoMuteDeps).catch(logError("apply exclusions"));
});
