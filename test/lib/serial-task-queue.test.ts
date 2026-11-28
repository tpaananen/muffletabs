import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createCoalescedTask, createSerialTaskQueue } from "../../src/lib/serial-task-queue.ts";

describe("createSerialTaskQueue", () => {
  it("runs tasks one after another, and keeps going after a failure", async () => {
    const enqueue = createSerialTaskQueue();
    const order: string[] = [];
    const failed = enqueue(async () => {
      order.push("first");
      throw new Error("boom");
    });
    const second = enqueue(async () => {
      order.push("second");
    });
    await assert.rejects(failed);
    await second;
    assert.deepEqual(order, ["first", "second"]);
  });
});

describe("createCoalescedTask", () => {
  /** A task that records its runs and waits for release() before finishing each one. */
  function gatedTask() {
    const runs: (readonly number[])[] = [];
    let release = () => {};
    const task = createCoalescedTask<number>(async (args) => {
      runs.push(args);
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    });
    return { runs, task, release: () => release() };
  }

  it("runs a burst of calls once more after the running task, not once per call, with all their arguments", async () => {
    const { runs, task, release } = gatedTask();
    const first = task();
    await Promise.resolve();
    assert.deepEqual(runs, [[]]);

    const burst = [task(), task(7), task(), task(8)];
    release();
    await first;
    await Promise.resolve();
    assert.deepEqual(runs, [[], [7, 8]]);
    release();
    await Promise.all(burst);
    assert.deepEqual(runs, [[], [7, 8]]);
  });

  it("runs again for a call made after the coalesced run started", async () => {
    const { runs, task, release } = gatedTask();
    const first = task(1);
    await Promise.resolve();
    const second = task(2);
    release();
    await first;
    await Promise.resolve();
    const third = task(3);
    release();
    await second;
    await Promise.resolve();
    release();
    await third;
    assert.deepEqual(runs, [[1], [2], [3]]);
  });
});
