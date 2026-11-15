import type { StorageArea } from "./settings.ts";

/**
 * Returns a function that runs tasks one after another, so read-modify-write
 * cycles on a tracked list cannot interleave.
 */
export function createQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let queue: Promise<unknown> = Promise.resolve();
  return (task) => {
    const result = queue.then(task);
    queue = result.catch(() => undefined);
    return result;
  };
}

export async function readTabIds(session: StorageArea, key: string): Promise<number[]> {
  const stored = await session.get(key);
  const value = stored[key];
  return Array.isArray(value) ? value.filter((id): id is number => typeof id === "number") : [];
}

export async function writeTabIds(session: StorageArea, key: string, ids: number[]): Promise<void> {
  await session.set({ [key]: ids });
}
