import { type AutoMuteDeps, unmuteIfExcluded } from "./automute.ts";
import { forgetTab } from "./tracked-tabs.ts";

export interface TabLike {
  id?: number;
  mutedInfo?: { muted: boolean };
}

/** The part of browser.tabs that finds the active tab. */
export interface ActiveTabQuery<T> {
  query(queryInfo: { active: true; lastFocusedWindow: true }): Promise<T[]>;
}

/** The active tab of the window last focused, if any. */
export async function queryActiveTab<T>(tabs: ActiveTabQuery<T>): Promise<T | undefined> {
  return (await tabs.query({ active: true, lastFocusedWindow: true }))[0];
}

export interface ActiveTabDeps {
  tabs: ActiveTabQuery<TabLike> & {
    update(tabId: number, updateProperties: { muted: boolean }): Promise<unknown>;
  };
}

/** Flips the mute state of the given tab, or of the active tab when none is given. */
export async function toggleActiveTab(deps: ActiveTabDeps, tab?: TabLike): Promise<void> {
  const target = tab ?? (await queryActiveTab(deps.tabs));
  if (target?.id === undefined) return;
  await deps.tabs.update(target.id, { muted: !target.mutedInfo?.muted });
}

export interface TabChange {
  url?: string;
  mutedInfo?: { muted: boolean };
}

/** Handles tabs.onUpdated for the "url" and "mutedInfo" properties. */
export async function handleTabUpdated(
  deps: AutoMuteDeps,
  tabId: number,
  change: TabChange,
  tab: { incognito: boolean; cookieStoreId?: string | undefined },
): Promise<void> {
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
