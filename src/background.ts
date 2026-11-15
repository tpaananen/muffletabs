// Event page: Firefox may unload it when idle, so every listener is registered
// synchronously at top level and no state is kept in variables between events.
import { autoMuteNewTab, forgetAutoMuted, unmuteIfExcluded, type AutoMuteDeps } from "./lib/automute.ts";
import { forgetTab, toggleGlobalMute, type GlobalMuteDeps } from "./lib/global-mute.ts";

const globalMuteDeps: GlobalMuteDeps = {
  tabs: browser.tabs,
  session: browser.storage.session,
};

const autoMuteDeps: AutoMuteDeps = {
  tabs: browser.tabs,
  local: browser.storage.local,
  session: browser.storage.session,
};

function logError(context: string) {
  return (error: unknown) => console.error(`[mutetabs] ${context}:`, error);
}

async function toggleActiveTab(tab: browser.tabs.Tab | undefined): Promise<void> {
  const target = tab ?? (await browser.tabs.query({ active: true, lastFocusedWindow: true }))[0];
  if (target?.id === undefined) return;
  await browser.tabs.update(target.id, { muted: !target.mutedInfo?.muted });
}

browser.tabs.onCreated.addListener((tab) => {
  autoMuteNewTab(autoMuteDeps, tab).catch(logError("auto-mute"));
});

browser.commands.onCommand.addListener((command: string, tab?: browser.tabs.Tab) => {
  switch (command) {
    case "toggle-mute-active-tab":
      toggleActiveTab(tab).catch(logError("toggle active tab"));
      break;
    case "toggle-mute-all-tabs":
      toggleGlobalMute(globalMuteDeps).catch(logError("toggle all tabs"));
      break;
  }
});

browser.tabs.onRemoved.addListener((tabId) => {
  forgetTab(globalMuteDeps, tabId).catch(logError("forget closed tab"));
  forgetAutoMuted(autoMuteDeps, tabId).catch(logError("forget closed tab"));
});

browser.tabs.onUpdated.addListener(
  (tabId, changeInfo) => {
    // Addresses are only reported with the optional "tabs" permission.
    if (changeInfo.url) {
      unmuteIfExcluded(autoMuteDeps, tabId, changeInfo.url).catch(logError("auto-mute exclusion"));
    }
    // A tab the user unmuted by hand is no longer ours to restore.
    if (changeInfo.mutedInfo && !changeInfo.mutedInfo.muted) {
      forgetTab(globalMuteDeps, tabId).catch(logError("forget unmuted tab"));
      forgetAutoMuted(autoMuteDeps, tabId).catch(logError("forget unmuted tab"));
    }
  },
  { properties: ["mutedInfo", "url"] },
);
