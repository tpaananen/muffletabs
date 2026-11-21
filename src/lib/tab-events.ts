import { type AutoMuteDeps, type TabPlace, unmuteIfExcluded } from "./automute.ts";
import { forgetTab } from "./tracked-tabs.ts";

/** The part of browser.tabs that finds the active tab. */
export interface ActiveTabQuery<T> {
  query(queryInfo: { active: true; lastFocusedWindow: true }): Promise<T[]>;
}

export interface TabChange {
  url?: string;
  mutedInfo?: { muted: boolean };
}

/** The active tab of the window last focused, if any. */
export async function queryActiveTab<T>(tabs: ActiveTabQuery<T>): Promise<T | undefined> {
  return (await tabs.query({ active: true, lastFocusedWindow: true }))[0];
}

/** Handles tabs.onUpdated for the "url" and "mutedInfo" properties. */
export async function handleTabUpdated(deps: AutoMuteDeps, tabId: number, change: TabChange, tab: TabPlace): Promise<void> {
  const tasks: Promise<void>[] = [];
  // Addresses are only reported with the optional "tabs" permission.
  if (change.url) {
    tasks.push(unmuteIfExcluded(deps, tabId, { url: change.url, incognito: tab.incognito, cookieStoreId: tab.cookieStoreId }));
  }
  // A tab that was unmuted, by the user or by us, is no longer ours to restore.
  if (change.mutedInfo && !change.mutedInfo.muted) {
    tasks.push(forgetTab(deps.session, tabId));
  }
  await Promise.all(tasks);
}
