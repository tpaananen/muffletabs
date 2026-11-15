import { isExcluded } from "./exclusions.ts";
import { getSettings, type Settings, type StorageArea } from "./settings.ts";
import { createQueue, readTabIds, writeTabIds } from "./tracked-tabs.ts";

/**
 * Tabs that auto-mute muted, kept in storage.session. Only these are unmuted
 * when they reach an excluded site; a tab muted by hand or by shortcut is not.
 */
export const AUTO_MUTED_TABS_KEY = "autoMutedTabIds";

export interface TabMuteState {
  incognito: boolean;
  mutedInfo?: { muted: boolean };
}

export interface NewTab extends TabMuteState {
  id?: number;
  url?: string;
}

export interface AutoMuteDeps {
  tabs: {
    update(tabId: number, updateProperties: { muted: boolean }): Promise<unknown>;
  };
  /** Where settings live (storage.local). */
  local: StorageArea;
  session: StorageArea;
}

/** Decides whether a newly created tab should be muted. */
export function shouldAutoMute(tab: TabMuteState, settings: Pick<Settings, "autoMuteNormal" | "autoMutePrivate">): boolean {
  if (tab.mutedInfo?.muted) {
    return false;
  }
  return tab.incognito ? settings.autoMutePrivate : settings.autoMuteNormal;
}

// One queue for creation, navigation and forget events, so a navigation event
// cannot be handled before the creation event that muted the tab.
const enqueue = createQueue();

/** Mutes a new tab unless auto-mute is off for it or its address is already excluded. */
export function autoMuteNewTab(deps: AutoMuteDeps, tab: NewTab): Promise<void> {
  return enqueue(async () => {
    if (tab.id === undefined) return;
    const settings = await getSettings(deps.local);
    if (!shouldAutoMute(tab, settings) || isExcluded(tab.url, settings.autoMuteExclusions)) return;
    await deps.tabs.update(tab.id, { muted: true });
    const tracked = await readTabIds(deps.session, AUTO_MUTED_TABS_KEY);
    await writeTabIds(deps.session, AUTO_MUTED_TABS_KEY, [...tracked, tab.id]);
  });
}

/** Unmutes an auto-muted tab that has reached an excluded site. */
export function unmuteIfExcluded(deps: AutoMuteDeps, tabId: number, url: string): Promise<void> {
  return enqueue(async () => {
    const tracked = await readTabIds(deps.session, AUTO_MUTED_TABS_KEY);
    if (!tracked.includes(tabId)) return;
    const { autoMuteExclusions } = await getSettings(deps.local);
    if (!isExcluded(url, autoMuteExclusions)) return;
    await writeTabIds(
      deps.session,
      AUTO_MUTED_TABS_KEY,
      tracked.filter((id) => id !== tabId),
    );
    await deps.tabs.update(tabId, { muted: false });
  });
}

/** Stops tracking a tab, e.g. because it closed or was unmuted. */
export function forgetAutoMuted(deps: Pick<AutoMuteDeps, "session">, tabId: number): Promise<void> {
  return enqueue(async () => {
    const tracked = await readTabIds(deps.session, AUTO_MUTED_TABS_KEY);
    if (tracked.includes(tabId)) {
      await writeTabIds(
        deps.session,
        AUTO_MUTED_TABS_KEY,
        tracked.filter((id) => id !== tabId),
      );
    }
  });
}
