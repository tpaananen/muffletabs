import type { StorageArea } from "./settings.ts";
import { enqueue, readTabIds, TrackedList, writeTabIds } from "./tracked-tabs.ts";
import type { ValueOf } from "./types.ts";

export interface GlobalMuteDeps {
  tabs: {
    query(queryInfo: { muted: boolean }): Promise<{ id?: number }[]>;
    update(tabId: number, updateProperties: { muted: boolean }): Promise<unknown>;
  };
  session: StorageArea;
}

/** What toggleGlobalMute() did. */
export const ToggleResult = {
  Muted: "muted",
  Restored: "restored",
  NothingToMute: "nothing-to-mute",
} as const;

export type ToggleResult = ValueOf<typeof ToggleResult>;

/** Ids of the tabs that "mute all" will unmute; empty when it is not active. */
export function readGloballyMuted(session: StorageArea): Promise<number[]> {
  return readTabIds(session, TrackedList.GloballyMuted);
}

/** True while "mute all" is active, i.e. it has tabs to restore. */
export async function isGlobalMuteActive(session: StorageArea): Promise<boolean> {
  return (await readGloballyMuted(session)).length > 0;
}

/** Returns ids whose update succeeded; tabs may close while we work on them. */
async function setMuted(deps: GlobalMuteDeps, ids: number[], muted: boolean): Promise<number[]> {
  const results = await Promise.allSettled(ids.map((id) => deps.tabs.update(id, { muted })));
  return ids.filter((_, i) => results[i]?.status === "fulfilled");
}

/** Unmutes exactly the remembered tabs and forgets them; false when none were remembered. Call from inside a queued task. */
async function restore(deps: GlobalMuteDeps): Promise<boolean> {
  const tracked = await readGloballyMuted(deps.session);
  if (tracked.length === 0) return false;
  await writeTabIds(deps.session, TrackedList.GloballyMuted, []);
  await setMuted(deps, tracked, false);
  return true;
}

/**
 * Unmutes the tabs "mute all" muted, if it is active, and never mutes anything: unlike toggleGlobalMute() it is
 * safe to call after the list emptied in the meantime. Returns whether anything was restored.
 */
export function restoreGlobalMute(deps: GlobalMuteDeps): Promise<boolean> {
  return enqueue(() => restore(deps));
}

/** Mutes every unmuted tab and remembers them. Call from inside a queued task, with nothing tracked. */
async function muteUnmuted(deps: GlobalMuteDeps): Promise<ToggleResult> {
  const unmuted = await deps.tabs.query({ muted: false });
  const ids = unmuted.map((tab) => tab.id).filter((id): id is number => id !== undefined);
  const muted = await setMuted(deps, ids, true);
  await writeTabIds(deps.session, TrackedList.GloballyMuted, muted);
  return muted.length > 0 ? ToggleResult.Muted : ToggleResult.NothingToMute;
}

/**
 * With nothing tracked: mutes every unmuted tab and remembers them.
 * Otherwise: unmutes exactly the remembered tabs and forgets them.
 */
export function toggleGlobalMute(deps: GlobalMuteDeps): Promise<ToggleResult> {
  return enqueue(async () => ((await restore(deps)) ? ToggleResult.Restored : muteUnmuted(deps)));
}

/**
 * Mutes every unmuted tab and remembers them, as toggleGlobalMute() does with nothing tracked, but never
 * restores: when "mute all" became active in the meantime it leaves everything as it is and returns undefined.
 */
export function muteAllUnmuted(deps: GlobalMuteDeps): Promise<ToggleResult | undefined> {
  return enqueue(async () => ((await isGlobalMuteActive(deps.session)) ? undefined : muteUnmuted(deps)));
}
