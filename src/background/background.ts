/**
 * Entry point of the background script, and the only place it reaches for browser.*: the other files in
 * this folder and in lib/ are given what they need, as on the options page.
 *
 * How it runs: this is an event page. Firefox loads the page when one of the events below fires, runs this
 * file top to bottom, which registers every listener, then delivers the event, and unloads the page again
 * once it is idle. The only work done on load is setting up the toolbar button again, see below. So:
 * - every listener is registered synchronously at top level, or the event that woke the page would be missed;
 * - nothing is kept in variables between events: tracked tabs live in storage.session, settings in
 *   storage.sync or storage.local.
 *
 * The listeners are grouped by what starts them:
 * 1. Firefox starts, or the add-on is installed or updated.
 * 2. The user clicks the toolbar button or its popup, presses a shortcut or uses the tab menu.
 * 3. Tabs open, change, close or are switched to.
 * 4. Settings or permissions change, usually on the options page.
 */
import { type AutoMuteDeps, autoMuteNewTab, exclusionsChanged, recheckExclusions } from "../lib/automute.ts";
import { type BadgeDeps, refreshBadge } from "../lib/badge.ts";
import { Command } from "../lib/commands.ts";
import type { GlobalMuteDeps } from "../lib/global-mute.ts";
import { LogContext, logError } from "../lib/log.ts";
import { isRuntimeMessage, RuntimeRequest } from "../lib/runtime-requests.ts";
import { settingsStorage } from "../lib/settings-storage.ts";
import { applyShortcutDefault, handleShortcutChanged, type ShortcutToggleDeps } from "../lib/shortcut-toggle.ts";
import { handleTabUpdated } from "../lib/tab-events.ts";
import { tabMenuChanged } from "../lib/tab-menu.ts";
import { enqueue, forgetTab } from "../lib/tracked-tabs.ts";
import { type MuteAllDeps, muteAllTabs, restoreAllTabs, toggleAllTabs } from "./mute-all.ts";
import { clickTabMenu, createTabMenu, followActiveTab, showTabMenu, type TabMenuDeps, updateTabMenu } from "./tab-menu.ts";

// ── What each part is given ──────────────────────────────────────────────────────────────────────────

const { local, sync, session } = browser.storage;
/** storage.sync or storage.local, as the "Sync settings" switch says. */
const settings = settingsStorage(local, sync);
const getMessage = (name: string, substitutions?: string | string[]) => browser.i18n.getMessage(name, substitutions);

const autoMuteDeps: AutoMuteDeps = { tabs: browser.tabs, settings, local, session };
const globalMuteDeps: GlobalMuteDeps = { tabs: browser.tabs, session };
const badgeDeps: BadgeDeps = { action: browser.action, permissions: browser.permissions, session, getMessage };
const muteAllDeps: MuteAllDeps = { globalMute: globalMuteDeps, autoMute: autoMuteDeps, badge: badgeDeps };
const shortcutDeps: ShortcutToggleDeps = { commands: browser.commands, local };
const tabMenuDeps: TabMenuDeps = {
  menus: browser.menus,
  runtime: browser.runtime,
  permissions: browser.permissions,
  tabs: browser.tabs,
  getMessage,
  settings,
  local,
  muteAll: muteAllDeps,
};

// ── 1. Firefox starts, or the add-on is installed or updated ─────────────────────────────────────────

// Firefox resets the toolbar button to the manifest's, without a popup, when it starts and when the add-on is
// installed, updated, reloaded or turned back on; only some of those fire an event. So every load of this page
// sets the button up again: with tab access a click should open the list, see refreshBadge(). It goes through
// the tracked-tabs queue, so it finishes before the event that woke the page changes anything.
enqueue(() => refreshBadge(badgeDeps)).catch(logError(LogContext.RefreshBadge));

browser.runtime.onStartup.addListener(() => {
  createTabMenu(tabMenuDeps).catch(logError(LogContext.CreateTabMenu));
});

browser.runtime.onInstalled.addListener(() => {
  createTabMenu(tabMenuDeps).catch(logError(LogContext.CreateTabMenu));
  // Shortcuts start off; the user turns them on after checking them on the options page.
  applyShortcutDefault(shortcutDeps).catch(logError(LogContext.ShortcutDefault));
});

// ── 2. The user clicks the toolbar button or its popup, presses a shortcut or uses the tab menu ──────

// Fires only while the button has no popup, that is without tab access, see refreshBadge().
browser.action.onClicked.addListener(() => {
  toggleAllTabs(muteAllDeps).catch(logError(LogContext.ToggleAllTabs));
});

// "Mute all" and "Unmute all" in the popup. The popup mutes and unmutes single tabs itself; tabs.onUpdated
// below then forgets the ones "mute all" muted.
browser.runtime.onMessage.addListener((message: unknown) => {
  if (isRuntimeMessage(message, RuntimeRequest.RestoreAll)) {
    return restoreAllTabs(muteAllDeps).catch(logError(LogContext.RestoreAllTabs));
  }
  if (isRuntimeMessage(message, RuntimeRequest.MuteAll)) {
    return muteAllTabs(muteAllDeps).catch(logError(LogContext.MuteAllTabs));
  }
  return undefined;
});

browser.commands.onCommand.addListener((command: string) => {
  if (command === Command.ToggleAllTabs) toggleAllTabs(muteAllDeps).catch(logError(LogContext.ToggleAllTabs));
});

// The user changed a shortcut in Firefox's add-on shortcut settings.
browser.commands.onChanged.addListener(({ newShortcut }) => {
  handleShortcutChanged(shortcutDeps, newShortcut).catch(logError(LogContext.ShortcutChanged));
});

browser.menus.onClicked.addListener((info, tab) => {
  clickTabMenu(tabMenuDeps, info.menuItemId, tab).catch(logError(LogContext.TabMenuClick));
});

browser.menus.onShown.addListener((info, tab) => {
  showTabMenu(tabMenuDeps, info.contexts, tab).catch(logError(LogContext.ShowTabMenu));
});

// ── 3. Tabs open, change, close or are switched to ───────────────────────────────────────────────────

// macOS: the website items of the tab menu follow the active tab, and the container items every tab in the
// window, see followActiveTab(). `closedTabId` is a tab that is closing, which Firefox may still list.
const onActiveTabChanged = (closedTabId?: number) => {
  followActiveTab(tabMenuDeps, closedTabId).catch(logError(LogContext.FollowActiveTab));
};

browser.tabs.onCreated.addListener((tab) => {
  autoMuteNewTab(autoMuteDeps, tab).catch(logError(LogContext.AutoMute));
  onActiveTabChanged();
});

browser.tabs.onUpdated.addListener(
  (tabId, changeInfo, tab) => {
    handleTabUpdated(autoMuteDeps, tabId, changeInfo, tab)
      .then(() => (changeInfo.mutedInfo ? refreshBadge(badgeDeps) : undefined))
      .catch(logError(LogContext.TabUpdate));
    // macOS: the website item of the tab menu follows the active tab's address, see followActiveTab().
    if (changeInfo.url && tab.active) onActiveTabChanged();
  },
  { properties: ["mutedInfo", "url"] },
);

browser.tabs.onRemoved.addListener((tabId) => {
  forgetTab(session, tabId)
    .then(() => refreshBadge(badgeDeps))
    .catch(logError(LogContext.ForgetClosedTab));
  onActiveTabChanged(tabId);
});

browser.tabs.onActivated.addListener(() => onActiveTabChanged());
browser.tabs.onAttached.addListener(() => onActiveTabChanged());
browser.tabs.onDetached.addListener(() => onActiveTabChanged());
browser.windows.onFocusChanged.addListener(() => onActiveTabChanged());

// ── 4. Settings or permissions change ────────────────────────────────────────────────────────────────

browser.storage.onChanged.addListener((changes, areaName) => {
  // New exceptions apply to tabs that are already open.
  if (exclusionsChanged(changes, areaName)) {
    recheckExclusions(autoMuteDeps).catch(logError(LogContext.ApplyExclusions));
  }
  if (tabMenuChanged(changes, areaName)) {
    updateTabMenu(tabMenuDeps).catch(logError(LogContext.UpdateTabMenu));
  }
});

// Granting "tabs" makes tab addresses and titles readable: exceptions may now apply, the website item can show,
// and the toolbar button can list the tabs it muted.
browser.permissions.onAdded.addListener(() => {
  recheckExclusions(autoMuteDeps).catch(logError(LogContext.ApplyExclusions));
  updateTabMenu(tabMenuDeps).catch(logError(LogContext.UpdateTabMenu));
  refreshBadge(badgeDeps).catch(logError(LogContext.RefreshBadge));
});

browser.permissions.onRemoved.addListener(() => {
  updateTabMenu(tabMenuDeps).catch(logError(LogContext.UpdateTabMenu));
  refreshBadge(badgeDeps).catch(logError(LogContext.RefreshBadge));
});
