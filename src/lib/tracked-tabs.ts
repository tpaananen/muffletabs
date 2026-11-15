import type { StorageArea } from "./settings.ts";

/**
 * Tab id lists kept in storage.session, so they survive the background page
 * being unloaded but not a browser restart.
 */

/** storage.session keys of the lists. */
export const TrackedList = {
  /** Tabs that "mute all" muted and will unmute again. */
  GloballyMuted: "globallyMutedTabIds",
  /** Tabs that auto-mute muted; only these are unmuted when they reach an excluded website. */
  AutoMuted: "autoMutedTabIds",
} as const;

export type TrackedList = (typeof TrackedList)[keyof typeof TrackedList];

/**
 * Returns a function that runs tasks one after another, so read-modify-write
 * cycles cannot interleave.
 */
export function createQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let queue: Promise<unknown> = Promise.resolve();
  return (task) => {
    const result = queue.then(task);
    queue = result.catch(() => undefined);
    return result;
  };
}

/**
 * One queue for every change to the tracked lists. Creation, navigation,
 * toggle and forget events then run in the order they arrived, and a task may
 * read both lists consistently. A queued task must not wait for another
 * queued task, or both stop.
 */
export const enqueue = createQueue();

export async function readTabIds(session: StorageArea, key: TrackedList): Promise<number[]> {
  const stored = await session.get(key);
  const value = stored[key];
  return Array.isArray(value) ? value.filter((id): id is number => typeof id === "number") : [];
}

export async function writeTabIds(session: StorageArea, key: TrackedList, ids: number[]): Promise<void> {
  await session.set({ [key]: ids });
}

/** Removes a tab from one list. Call from inside a queued task. */
export async function removeTabId(session: StorageArea, key: TrackedList, tabId: number): Promise<void> {
  const ids = await readTabIds(session, key);
  if (ids.includes(tabId)) {
    await writeTabIds(
      session,
      key,
      ids.filter((id) => id !== tabId),
    );
  }
}

/** Stops tracking a tab in every list, e.g. because it closed or the user unmuted it. */
export function forgetTab(session: StorageArea, tabId: number): Promise<void> {
  return enqueue(async () => {
    await removeTabId(session, TrackedList.GloballyMuted, tabId);
    await removeTabId(session, TrackedList.AutoMuted, tabId);
  });
}
