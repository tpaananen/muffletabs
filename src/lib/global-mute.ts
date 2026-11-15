import type { StorageArea } from "./settings.ts";
import { enqueue, GLOBALLY_MUTED_KEY, readTabIds, writeTabIds } from "./tracked-tabs.ts";

export interface GlobalMuteDeps {
  tabs: {
    query(queryInfo: { muted: boolean }): Promise<{ id?: number }[]>;
    update(tabId: number, updateProperties: { muted: boolean }): Promise<unknown>;
  };
  session: StorageArea;
}

export type ToggleResult = "muted" | "restored" | "nothing-to-mute";

/** Ids of the tabs that "mute all" will unmute; empty when it is not active. */
export function readGloballyMuted(session: StorageArea): Promise<number[]> {
  return readTabIds(session, GLOBALLY_MUTED_KEY);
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

/**
 * With nothing tracked: mutes every unmuted tab and remembers them.
 * Otherwise: unmutes exactly the remembered tabs and forgets them.
 */
export function toggleGlobalMute(deps: GlobalMuteDeps): Promise<ToggleResult> {
  return enqueue(async () => {
    const tracked = await readGloballyMuted(deps.session);
    if (tracked.length > 0) {
      await writeTabIds(deps.session, GLOBALLY_MUTED_KEY, []);
      await setMuted(deps, tracked, false);
      return "restored";
    }

    const unmuted = await deps.tabs.query({ muted: false });
    const ids = unmuted.map((tab) => tab.id).filter((id): id is number => id !== undefined);
    const muted = await setMuted(deps, ids, true);
    await writeTabIds(deps.session, GLOBALLY_MUTED_KEY, muted);
    return muted.length > 0 ? "muted" : "nothing-to-mute";
  });
}
