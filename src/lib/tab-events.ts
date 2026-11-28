import { type AutoMuteDeps, type TabPlace, unmuteIfExcluded } from "./automute.ts";
import { enqueue, forgetTab, removeTabId, TrackedList } from "./tracked-tabs.ts";

/** The part of browser.tabs that finds the active tab. */
export interface ActiveTabQuery<T> {
  query(queryInfo: { active: true; lastFocusedWindow: true }): Promise<T[]>;
}

export interface TabChange {
  url?: string;
  /** `reason` and `extensionId` say who changed it, see isOwnChange(); only mutes depend on that. */
  mutedInfo?: { muted: boolean; reason?: string; extensionId?: string };
}

export interface TabEventsDeps extends AutoMuteDeps {
  /** This add-on's id, runtime.id: it tells the add-on's own mutes from the user's. */
  extensionId: string;
}

/** The tabs.MutedInfoReason Firefox reports for a change an add-on made. */
const EXTENSION_REASON = "extension";

/** The active tab of the window last focused, if any. */
export async function queryActiveTab<T>(tabs: ActiveTabQuery<T>): Promise<T | undefined> {
  return (await tabs.query({ active: true, lastFocusedWindow: true }))[0];
}

/** Whether this add-on made a mute change, rather than the user, e.g. with the tab's speaker icon, or another add-on. */
function isOwnChange(mutedInfo: NonNullable<TabChange["mutedInfo"]>, extensionId: string): boolean {
  return mutedInfo.reason === EXTENSION_REASON && mutedInfo.extensionId === extensionId;
}

/**
 * Handles tabs.onUpdated for the "url" and "mutedInfo" properties. A tab muted by anything but this add-on, e.g.
 * with the tab's speaker icon, is no longer ours: it is forgotten, so "unmute all" leaves it muted. An unmuted
 * tab, however it was unmuted, stays in the toolbar button's list if it was there, but is no longer auto-muted;
 * a tab that was not tracked is not added.
 */
export async function handleTabUpdated(deps: TabEventsDeps, tabId: number, change: TabChange, tab: TabPlace): Promise<void> {
  const tasks: Promise<void>[] = [];
  // Addresses are only reported with the optional "tabs" permission.
  if (change.url) {
    tasks.push(unmuteIfExcluded(deps, tabId, { url: change.url, incognito: tab.incognito, cookieStoreId: tab.cookieStoreId }));
  }
  const { mutedInfo } = change;
  if (mutedInfo && !mutedInfo.muted) {
    tasks.push(enqueue(() => removeTabId(deps.session, TrackedList.AutoMuted, tabId)));
  } else if (mutedInfo && !isOwnChange(mutedInfo, deps.extensionId)) {
    tasks.push(forgetTab(deps.session, tabId));
  }
  await Promise.all(tasks);
}
