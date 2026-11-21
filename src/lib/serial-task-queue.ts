/**
 * Returns a function that runs tasks one after another, so read-modify-write
 * cycles cannot interleave.
 */
export function createSerialTaskQueue(): <T>(task: () => Promise<T>) => Promise<T> {
  let queue: Promise<unknown> = Promise.resolve();
  return (task) => {
    const result = queue.then(task);
    // A failed task rejects only its own promise, which the caller handles; the next task still runs.
    queue = result.catch(() => undefined);
    return result;
  };
}
