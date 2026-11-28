import { containerExclusionsChanged, getContainerExclusions } from "./container-exclusions.ts";
import { isExcluded, isLocalUrl } from "./exclusions.ts";
import { isGlobalMuteActive } from "./global-mute.ts";
import { LogContext, logError } from "./log.ts";
import { DEFAULT_SETTINGS, getSettings, SettingKey, type Settings, type StorageArea } from "./settings.ts";
import { type StorageChanges, settingsChanged } from "./settings-storage.ts";
import { enqueue, readTabIds, TrackedList, writeTabIds } from "./tracked-tabs.ts";

export interface TabMuteState {
  incognito: boolean;
  mutedInfo?: { muted: boolean };
}

export interface NewTab extends TabMuteState {
  id?: number;
  url?: string;
  /** The tab's container, reported without any permission. */
  cookieStoreId?: string;
}

export interface AutoMuteDeps {
  tabs: {
    update(tabId: number, updateProperties: { muted: boolean }): Promise<unknown>;
    /** The address is only reported with the optional "tabs" permission. */
    get(tabId: number): Promise<TabPlace>;
    /** Finds the muted tabs, to tell whether "mute all" is active. */
    query(queryInfo: { muted: boolean }): Promise<{ id?: number }[]>;
  };
  /** Where settings live, see settings-storage.ts. */
  settings: StorageArea;
  /** Where the container exceptions live (storage.local), see container-exclusions.ts. */
  local: StorageArea;
  session: StorageArea;
}

/** The settings that decide whether a new tab is muted, see shouldAutoMute(). */
export type AutoMuteSettings = Pick<Settings, "autoMuteNormal" | "autoMutePrivate">;

/** Where a tab is: its address, its kind of window and its container. */
export interface TabPlace {
  url?: string | undefined;
  incognito: boolean;
  cookieStoreId?: string | undefined;
}

/** The settings that decide whether auto-mute is lifted for a tab, see isAutoMuteLifted(). */
export type LiftSettings = Pick<Settings, "autoMuteExclusions" | "autoMuteExclusionsPrivate" | "autoMuteExclusionsLocalhost">;

/** The settings that decide which tabs are exceptions to auto-mute. */
const EXCLUSION_KEYS = [SettingKey.AutoMuteExclusions, SettingKey.AutoMuteExclusionsPrivate, SettingKey.AutoMuteExclusionsLocalhost];

/**
 * Whether a storage.onChanged event may have changed which open tabs are exceptions: the website exceptions,
 * their private-window or localhost switch, or the container exceptions. See recheckExclusions().
 */
export function exclusionsChanged(changes: StorageChanges, areaName: string): boolean {
  return containerExclusionsChanged(changes, areaName) || settingsChanged(changes, areaName, EXCLUSION_KEYS);
}

/** Decides whether a newly created tab should be muted. */
export function shouldAutoMute(tab: TabMuteState, settings: AutoMuteSettings): boolean {
  if (tab.mutedInfo?.muted) {
    return false;
  }
  return tab.incognito ? settings.autoMutePrivate : settings.autoMuteNormal;
}

/**
 * True when auto-mute does not apply to a tab: its address matches an exclusion, or is local while localhost is
 * excepted, or its container is excepted. None of this applies in a private window while exclusions are off
 * there; containers do not exist in private windows.
 */
export function isAutoMuteLifted(tab: TabPlace, settings: LiftSettings, containers: readonly string[] = []): boolean {
  const { url, incognito, cookieStoreId } = tab;
  if (incognito && !settings.autoMuteExclusionsPrivate) return false;
  if (cookieStoreId !== undefined && containers.includes(cookieStoreId)) return true;
  return (settings.autoMuteExclusionsLocalhost && isLocalUrl(url)) || isExcluded(url, settings.autoMuteExclusions);
}

/** The container exceptions, or none when they cannot be read: the tab is then muted, as with the defaults. */
async function readContainers(deps: AutoMuteDeps): Promise<string[]> {
  try {
    return await getContainerExclusions(deps.local);
  } catch (error) {
    logError(LogContext.ReadContainerExceptions)(error);
    return [];
  }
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
      logError(LogContext.ReadSettings)(error);
      return DEFAULT_SETTINGS;
    });
    if (!shouldAutoMute(tab, settings)) return;
    const containers = await readContainers(deps);
    if (isAutoMuteLifted(tab, settings, containers) && !(await isGlobalMuteActive(deps.session, deps.tabs))) return;
    await deps.tabs.update(tab.id, { muted: true });
    const tracked = await readTabIds(deps.session, TrackedList.AutoMuted);
    await writeTabIds(deps.session, TrackedList.AutoMuted, [...tracked, tab.id]);
  });
}

/** Unmutes an auto-muted tab that has reached an excluded website, unless "mute all" is active. */
export function unmuteIfExcluded(deps: AutoMuteDeps, tabId: number, tab: TabPlace): Promise<void> {
  return enqueue(async () => {
    const tracked = await readTabIds(deps.session, TrackedList.AutoMuted);
    if (!tracked.includes(tabId)) return;
    const [settings, containers] = await Promise.all([getSettings(deps.settings), getContainerExclusions(deps.local)]);
    if (!isAutoMuteLifted(tab, settings, containers)) return;
    if (await isGlobalMuteActive(deps.session, deps.tabs)) return;
    await writeTabIds(
      deps.session,
      TrackedList.AutoMuted,
      tracked.filter((id) => id !== tabId),
    );
    await deps.tabs.update(tabId, { muted: false });
  });
}

/**
 * Unmutes every auto-muted tab that is already on an excluded website or in an excepted container. Run when
 * the exclusions, their private-window or localhost switch, the container exceptions or the "tabs" permission
 * change, and after "mute all" is restored.
 * Tabs that have closed are dropped from the list.
 */
export function recheckExclusions(deps: AutoMuteDeps): Promise<void> {
  return enqueue(async () => {
    if (await isGlobalMuteActive(deps.session, deps.tabs)) return;
    const tracked = await readTabIds(deps.session, TrackedList.AutoMuted);
    if (tracked.length === 0) return;

    const { keep, unmute } = await partitionByExclusion(deps, tracked);
    if (keep.length !== tracked.length) await writeTabIds(deps.session, TrackedList.AutoMuted, keep);
    await Promise.allSettled(unmute.map((id) => deps.tabs.update(id, { muted: false })));
  });
}

/**
 * Splits tracked tab ids into those that stay auto-muted and those that now
 * are on an excluded website or in an excepted container. Closed tabs are in neither.
 */
async function partitionByExclusion(deps: AutoMuteDeps, tracked: number[]): Promise<{ keep: number[]; unmute: number[] }> {
  const [settings, containers, tabs] = await Promise.all([
    getSettings(deps.settings),
    getContainerExclusions(deps.local),
    Promise.allSettled(tracked.map((id) => deps.tabs.get(id))),
  ]);
  const keep: number[] = [];
  const unmute: number[] = [];
  tracked.forEach((id, i) => {
    const result = tabs[i];
    if (result?.status !== "fulfilled") return;
    (isAutoMuteLifted(result.value, settings, containers) ? unmute : keep).push(id);
  });
  return { keep, unmute };
}
