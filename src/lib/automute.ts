import { isExcluded, isLocalUrl } from "./exclusions.ts";
import { isGlobalMuteActive } from "./global-mute.ts";
import { DEFAULT_SETTINGS, getSettings, type Settings, type StorageArea } from "./settings.ts";
import { enqueue, readTabIds, TrackedList, writeTabIds } from "./tracked-tabs.ts";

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
    /** The address is only reported with the optional "tabs" permission. */
    get(tabId: number): Promise<{ url?: string; incognito: boolean }>;
  };
  /** Where settings live (storage.sync). */
  settings: StorageArea;
  session: StorageArea;
}

/** Decides whether a newly created tab should be muted. */
export function shouldAutoMute(tab: TabMuteState, settings: Pick<Settings, "autoMuteNormal" | "autoMutePrivate">): boolean {
  if (tab.mutedInfo?.muted) {
    return false;
  }
  return tab.incognito ? settings.autoMutePrivate : settings.autoMuteNormal;
}

/**
 * True when auto-mute does not apply at an address: it matches an exclusion, or it is local while localhost
 * is excepted. None of this applies in a private window while exclusions are off there.
 */
export function isAutoMuteLifted(
  url: string | undefined,
  incognito: boolean,
  settings: Pick<Settings, "autoMuteExclusions" | "autoMuteExclusionsPrivate" | "autoMuteExclusionsLocalhost">,
): boolean {
  if (incognito && !settings.autoMuteExclusionsPrivate) return false;
  return (settings.autoMuteExclusionsLocalhost && isLocalUrl(url)) || isExcluded(url, settings.autoMuteExclusions);
}

/**
 * Mutes a new tab unless auto-mute is off for it or its address is already
 * excluded. While "mute all" is active exclusions wait: the tab is muted and
 * tracked, and recheckExclusions() unmutes it once "mute all" is restored.
 */
export function autoMuteNewTab(deps: AutoMuteDeps, tab: NewTab): Promise<void> {
  return enqueue(async () => {
    if (tab.id === undefined) return;
    // Settings that cannot be read must not leave the tab unmuted: the defaults mute it.
    const settings = await getSettings(deps.settings).catch((error: unknown) => {
      console.error("[mutetabs] read settings, using defaults:", error);
      return DEFAULT_SETTINGS;
    });
    if (!shouldAutoMute(tab, settings)) return;
    if (isAutoMuteLifted(tab.url, tab.incognito, settings) && !(await isGlobalMuteActive(deps.session))) return;
    await deps.tabs.update(tab.id, { muted: true });
    const tracked = await readTabIds(deps.session, TrackedList.AutoMuted);
    await writeTabIds(deps.session, TrackedList.AutoMuted, [...tracked, tab.id]);
  });
}

/** Unmutes an auto-muted tab that has reached an excluded website, unless "mute all" is active. */
export function unmuteIfExcluded(deps: AutoMuteDeps, tabId: number, url: string, incognito: boolean): Promise<void> {
  return enqueue(async () => {
    const tracked = await readTabIds(deps.session, TrackedList.AutoMuted);
    if (!tracked.includes(tabId)) return;
    const settings = await getSettings(deps.settings);
    if (!isAutoMuteLifted(url, incognito, settings)) return;
    if (await isGlobalMuteActive(deps.session)) return;
    await writeTabIds(
      deps.session,
      TrackedList.AutoMuted,
      tracked.filter((id) => id !== tabId),
    );
    await deps.tabs.update(tabId, { muted: false });
  });
}

/**
 * Unmutes every auto-muted tab that is already on an excluded website. Run when the exclusions, their
 * private-window or localhost switch, or the "tabs" permission change, and after "mute all" is restored.
 * Tabs that have closed are dropped from the list.
 */
export function recheckExclusions(deps: AutoMuteDeps): Promise<void> {
  return enqueue(async () => {
    if (await isGlobalMuteActive(deps.session)) return;
    const tracked = await readTabIds(deps.session, TrackedList.AutoMuted);
    if (tracked.length === 0) return;
    const settings = await getSettings(deps.settings);

    const tabs = await Promise.allSettled(tracked.map((id) => deps.tabs.get(id)));
    const keep: number[] = [];
    const unmute: number[] = [];
    tracked.forEach((id, i) => {
      const result = tabs[i];
      if (result?.status !== "fulfilled") return;
      const { url, incognito } = result.value;
      (isAutoMuteLifted(url, incognito, settings) ? unmute : keep).push(id);
    });

    if (keep.length !== tracked.length) {
      await writeTabIds(deps.session, TrackedList.AutoMuted, keep);
    }
    await Promise.allSettled(unmute.map((id) => deps.tabs.update(id, { muted: false })));
  });
}
