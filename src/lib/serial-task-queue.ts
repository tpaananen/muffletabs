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

/**
 * Wraps a task so a burst of calls runs it at most once more after the run in progress, not once per call: a
 * call made while a run is waiting to start joins that run and gets its result. The run gets the arguments of
 * every call it joined, in order; calls without one add nothing. Used where only the latest state matters, such
 * as updating the tab menu after many tabs changed at once, while every closing tab must still be left out.
 */
export function createCoalescedTask<A>(task: (args: readonly A[]) => Promise<void>): (arg?: A) => Promise<void> {
  const queue = createSerialTaskQueue();
  /** The run that has not started yet, if any. */
  let waiting: { args: A[]; result: Promise<void> } | undefined;
  return (arg) => {
    if (waiting) {
      if (arg !== undefined) waiting.args.push(arg);
      return waiting.result;
    }
    const run: { args: A[]; result: Promise<void> } = { args: arg === undefined ? [] : [arg], result: Promise.resolve() };
    run.result = queue(() => {
      waiting = undefined;
      return task(run.args);
    });
    waiting = run;
    return run.result;
  };
}
