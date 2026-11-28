import type { StorageArea } from "./settings.ts";
import { enqueue, readTabIds, TrackedList, writeTabIds } from "./tracked-tabs.ts";
import type { ValueOf } from "./types.ts";

export interface GlobalMuteDeps {
  tabs: {
    query(queryInfo: { muted: boolean }): Promise<{ id?: number }[]>;
    update(tabId: number, updateProperties: { muted: boolean }): Promise<unknown>;
    /** Rejects for a tab that has closed. */
    get(tabId: number): Promise<{ mutedInfo?: { muted: boolean } }>;
  };
  session: StorageArea;
}

/** The part of browser.tabs that finds which tabs are muted. */
export interface MutedTabsQuery {
  query(queryInfo: { muted: boolean }): Promise<{ id?: number }[]>;
}

/**
 * How many tabs "mute all" tracks, and how many of those are muted right now. A tracked tab stays tracked while
 * this add-on unmutes it, e.g. from the toolbar button's list, so the two can differ.
 */
export interface TrackedCount {
  tracked: number;
  muted: number;
}

/** What toggleGlobalMute() did. */
export const ToggleResult = {
  Muted: "muted",
  Restored: "restored",
  NothingToMute: "nothing-to-mute",
} as const;

export type ToggleResult = ValueOf<typeof ToggleResult>;

/** What restoreGlobalMute() did. */
export const RestoreResult = {
  /** Tracked tabs were muted; they are unmuted and the list is empty. */
  Restored: "restored",
  /** Every tracked tab was already unmuted, from the toolbar button's list; only the list was emptied. */
  Cleared: "cleared",
  /** Nothing was tracked. */
  Nothing: "nothing",
} as const;

export type RestoreResult = ValueOf<typeof RestoreResult>;

/** Ids of the tabs that "mute all" will unmute; empty when it is not active. */
export function readGloballyMuted(session: StorageArea): Promise<number[]> {
  return readTabIds(session, TrackedList.GloballyMuted);
}

/**
 * True while "mute all" is active, i.e. a tab it tracks is muted. Tracked tabs that were all unmuted from the
 * toolbar button's list leave nothing to restore, so "mute all" is then free to mute every tab again.
 */
export async function isGlobalMuteActive(session: StorageArea, tabs: MutedTabsQuery): Promise<boolean> {
  return (await readTrackedCount(session, tabs)).muted > 0;
}

/** Counts the tracked tabs, and those of them that are muted, see TrackedCount. */
export async function readTrackedCount(session: StorageArea, tabs: MutedTabsQuery): Promise<TrackedCount> {
  const tracked = await readGloballyMuted(session);
  return { tracked: tracked.length, muted: await countMuted(tracked, tabs) };
}

/** How many of the tracked tab ids are muted right now. */
async function countMuted(tracked: number[], tabs: MutedTabsQuery): Promise<number> {
  const mutedIds = new Set((await tabs.query({ muted: true })).map((tab) => tab.id));
  return tracked.filter((id) => mutedIds.has(id)).length;
}

/** Returns ids whose update succeeded; tabs may close while we work on them. */
async function setMuted(deps: GlobalMuteDeps, ids: number[], muted: boolean): Promise<number[]> {
  const results = await Promise.allSettled(ids.map((id) => deps.tabs.update(id, { muted })));
  return ids.filter((_, i) => results[i]?.status === "fulfilled");
}

/**
 * Forgets the remembered tabs and unmutes them, when any of them is muted; see RestoreResult. Call from inside a
 * queued task.
 */
async function restore(deps: GlobalMuteDeps): Promise<RestoreResult> {
  const tracked = await readGloballyMuted(deps.session);
  if (tracked.length === 0) return RestoreResult.Nothing;
  const muted = await countMuted(tracked, deps.tabs);
  await writeTabIds(deps.session, TrackedList.GloballyMuted, []);
  if (muted === 0) return RestoreResult.Cleared;
  await setMuted(deps, tracked, false);
  return RestoreResult.Restored;
}

/**
 * Unmutes the tabs "mute all" muted and empties its list, and never mutes anything: unlike toggleGlobalMute() it
 * is safe to call after the list emptied in the meantime.
 */
export function restoreGlobalMute(deps: GlobalMuteDeps): Promise<RestoreResult> {
  return enqueue(() => restore(deps));
}

/**
 * Mutes every unmuted tab and remembers them, replacing the list. Call from inside a queued task, with no tracked
 * tab muted: tracked tabs that are unmuted are among those it mutes.
 */
async function muteUnmuted(deps: GlobalMuteDeps): Promise<ToggleResult> {
  const unmuted = await deps.tabs.query({ muted: false });
  const ids = unmuted.map((tab) => tab.id).filter((id): id is number => id !== undefined);
  const muted = await setMuted(deps, ids, true);
  await writeTabIds(deps.session, TrackedList.GloballyMuted, muted);
  return muted.length > 0 ? ToggleResult.Muted : ToggleResult.NothingToMute;
}

/**
 * While a tracked tab is muted: unmutes exactly the remembered tabs and forgets them.
 * Otherwise: mutes every unmuted tab and remembers them.
 */
export function toggleGlobalMute(deps: GlobalMuteDeps): Promise<ToggleResult> {
  return enqueue(async () => ((await restore(deps)) === RestoreResult.Restored ? ToggleResult.Restored : muteUnmuted(deps)));
}

/**
 * Mutes every unmuted tab and remembers them, as toggleGlobalMute() does with nothing tracked, but never
 * restores: when "mute all" became active in the meantime it leaves everything as it is and returns undefined.
 */
export function muteAllUnmuted(deps: GlobalMuteDeps): Promise<ToggleResult | undefined> {
  return enqueue(async () => ((await isGlobalMuteActive(deps.session, deps.tabs)) ? undefined : muteUnmuted(deps)));
}

/**
 * Mutes one tab and tracks it, as "mute all" does, so the toolbar button's list keeps it: the popup's Mute button
 * for a tab that is not tracked yet. A tab that is already muted, e.g. by the user meanwhile, is left untracked,
 * as "mute all" would never unmute it. Returns false when the tab was not tracked, also when it closed.
 */
export function muteAndTrack(deps: GlobalMuteDeps, tabId: number): Promise<boolean> {
  return enqueue(async () => {
    const tab = await deps.tabs.get(tabId).catch(() => undefined);
    if (!tab || tab.mutedInfo?.muted) return false;
    if ((await setMuted(deps, [tabId], true)).length === 0) return false;
    const tracked = await readGloballyMuted(deps.session);
    if (!tracked.includes(tabId)) await writeTabIds(deps.session, TrackedList.GloballyMuted, [...tracked, tabId]);
    return true;
  });
}
