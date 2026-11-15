import type { StorageArea } from "./settings.ts";

/**
 * Global mute keeps the ids of the tabs it muted in storage.session, so the
 * list survives the background page being unloaded but not a browser restart.
 */
export const TRACKED_TABS_KEY = "globallyMutedTabIds";

export interface GlobalMuteDeps {
  tabs: {
    query(queryInfo: { muted: boolean }): Promise<{ id?: number }[]>;
    update(tabId: number, updateProperties: { muted: boolean }): Promise<unknown>;
  };
  session: StorageArea;
}

export type ToggleResult = "muted" | "restored" | "nothing-to-mute";

// Serialises every read-modify-write of the tracked list, so a quick double
// press or a tab event arriving mid-toggle cannot interleave with a toggle.
let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task);
  queue = result.catch(() => undefined);
  return result;
}

async function readTracked(session: StorageArea): Promise<number[]> {
  const stored = await session.get(TRACKED_TABS_KEY);
  const value = stored[TRACKED_TABS_KEY];
  return Array.isArray(value) ? value.filter((id): id is number => typeof id === "number") : [];
}

async function writeTracked(session: StorageArea, ids: number[]): Promise<void> {
  await session.set({ [TRACKED_TABS_KEY]: ids });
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
    const tracked = await readTracked(deps.session);
    if (tracked.length > 0) {
      await writeTracked(deps.session, []);
      await setMuted(deps, tracked, false);
      return "restored";
    }

    const unmuted = await deps.tabs.query({ muted: false });
    const ids = unmuted.map((tab) => tab.id).filter((id): id is number => id !== undefined);
    const muted = await setMuted(deps, ids, true);
    await writeTracked(deps.session, muted);
    return muted.length > 0 ? "muted" : "nothing-to-mute";
  });
}

/** Stops tracking a tab, e.g. because it closed or the user unmuted it by hand. */
export function forgetTab(deps: Pick<GlobalMuteDeps, "session">, tabId: number): Promise<void> {
  return enqueue(async () => {
    const tracked = await readTracked(deps.session);
    if (tracked.includes(tabId)) {
      await writeTracked(
        deps.session,
        tracked.filter((id) => id !== tabId),
      );
    }
  });
}
