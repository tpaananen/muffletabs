import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  isGlobalMuteActive,
  muteAllUnmuted,
  muteAndTrack,
  RestoreResult,
  readTrackedCount,
  restoreGlobalMute,
  ToggleResult,
  toggleGlobalMute,
} from "../../src/lib/global-mute.ts";
import { forgetTab, TrackedList } from "../../src/lib/tracked-tabs.ts";
import { fakeStorage, fakeTabs, mutedIds } from "../fakes.ts";

function setup() {
  // Tab 1 was muted by the user beforehand; tabs 2 and 3 are playing.
  const tabs = fakeTabs([
    { id: 1, muted: true },
    { id: 2, muted: false },
    { id: 3, muted: false },
  ]);
  const session = fakeStorage();
  return { tabs, session, deps: { tabs, session } };
}

describe("toggleGlobalMute", () => {
  it("mutes all unmuted tabs and tracks only those", async () => {
    const { tabs, session, deps } = setup();
    assert.equal(await toggleGlobalMute(deps), ToggleResult.Muted);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2, 3]);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [2, 3]);
    assert.equal(await isGlobalMuteActive(session, tabs), true);
  });

  it("restores only the tabs it muted", async () => {
    const { tabs, session, deps } = setup();
    await toggleGlobalMute(deps);
    assert.equal(await toggleGlobalMute(deps), ToggleResult.Restored);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], []);
    assert.equal(await isGlobalMuteActive(session, tabs), false);
  });

  it("mutes all again, tracking them, once every tracked tab was unmuted from the list", async () => {
    const { tabs, session, deps } = setup();
    await toggleGlobalMute(deps);
    await tabs.update(2, { muted: false });
    await tabs.update(3, { muted: false });
    assert.equal(await isGlobalMuteActive(session, tabs), false);
    assert.equal(await toggleGlobalMute(deps), ToggleResult.Muted);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2, 3]);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [2, 3]);
  });

  it("unmutes every tracked tab while any of them is muted", async () => {
    const { tabs, session, deps } = setup();
    await toggleGlobalMute(deps);
    await tabs.update(2, { muted: false });
    assert.equal(await toggleGlobalMute(deps), ToggleResult.Restored);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], []);
  });

  it("reports when every tab is already muted", async () => {
    const tabs = fakeTabs([{ id: 1, muted: true }]);
    const session = fakeStorage();
    assert.equal(await toggleGlobalMute({ tabs, session }), ToggleResult.NothingToMute);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], []);
  });

  it("does not track tabs that closed while being muted", async () => {
    const { tabs, session, deps } = setup();
    // Still listed by query, but closed by the time it is updated.
    const query = tabs.query;
    tabs.query = async (info) => {
      const result = await query(info);
      tabs.closed.add(3);
      return result;
    };
    await toggleGlobalMute(deps);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [2]);
  });

  it("still restores the rest when a tracked tab has gone", async () => {
    const { tabs, session, deps } = setup();
    await toggleGlobalMute(deps);
    tabs.closed.add(2);
    assert.equal(await toggleGlobalMute(deps), ToggleResult.Restored);
    assert.equal(tabs.tabs.find((t) => t.id === 3)?.muted, false);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], []);
  });

  it("serialises overlapping toggles", async () => {
    const { tabs, deps } = setup();
    const results = await Promise.all([toggleGlobalMute(deps), toggleGlobalMute(deps)]);
    assert.deepEqual(results, [ToggleResult.Muted, ToggleResult.Restored]);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });
});

describe("restoreGlobalMute", () => {
  it("restores only the tabs mute all muted", async () => {
    const { tabs, session, deps } = setup();
    await toggleGlobalMute(deps);
    assert.equal(await restoreGlobalMute(deps), RestoreResult.Restored);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], []);
  });

  it("never mutes, even when nothing is tracked", async () => {
    const { tabs, deps } = setup();
    assert.equal(await restoreGlobalMute(deps), RestoreResult.Nothing);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });

  it("only empties the list when every tracked tab is unmuted", async () => {
    const { tabs, session, deps } = setup();
    session.data[TrackedList.GloballyMuted] = [2, 3];
    assert.equal(await restoreGlobalMute(deps), RestoreResult.Cleared);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], []);
  });

  it("waits for a toggle in progress", async () => {
    const { tabs, deps } = setup();
    const [, restored] = await Promise.all([toggleGlobalMute(deps), restoreGlobalMute(deps)]);
    assert.equal(restored, RestoreResult.Restored);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });
});

describe("muteAllUnmuted", () => {
  it("mutes all unmuted tabs and tracks only those", async () => {
    const { tabs, session, deps } = setup();
    assert.equal(await muteAllUnmuted(deps), ToggleResult.Muted);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2, 3]);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [2, 3]);
  });

  it("leaves everything as it is while mute all is active", async () => {
    const { tabs, session, deps } = setup();
    await toggleGlobalMute(deps);
    tabs.tabs.push({ id: 4, muted: false });
    assert.equal(await muteAllUnmuted(deps), undefined);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2, 3]);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [2, 3]);
  });

  it("goes ahead while every tracked tab is unmuted, tracking them again", async () => {
    const { tabs, session, deps } = setup();
    session.data[TrackedList.GloballyMuted] = [3, 9];
    assert.equal(await muteAllUnmuted(deps), ToggleResult.Muted);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2, 3]);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [2, 3]);
  });

  it("reports when every tab is already muted", async () => {
    const tabs = fakeTabs([{ id: 1, muted: true }]);
    assert.equal(await muteAllUnmuted({ tabs, session: fakeStorage() }), ToggleResult.NothingToMute);
  });
});

describe("muteAndTrack", () => {
  it("mutes a tab and adds it to the tracked tabs once", async () => {
    const { tabs, session, deps } = setup();
    session.data[TrackedList.GloballyMuted] = [3];
    assert.equal(await muteAndTrack(deps, 2), true);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2]);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [3, 2]);
  });

  it("leaves a tab that is already muted untracked", async () => {
    const { tabs, session, deps } = setup();
    assert.equal(await muteAndTrack(deps, 1), false);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.equal(TrackedList.GloballyMuted in session.data, false);
  });

  it("tracks nothing when the tab has closed", async () => {
    const { tabs, session, deps } = setup();
    tabs.closed.add(2);
    assert.equal(await muteAndTrack(deps, 2), false);
    assert.equal(TrackedList.GloballyMuted in session.data, false);
  });
});

describe("readTrackedCount", () => {
  it("counts the tracked tabs and those of them that are muted", async () => {
    const { session, tabs } = setup();
    session.data[TrackedList.GloballyMuted] = [1, 2, 9];
    assert.deepEqual(await readTrackedCount(session, tabs), { tracked: 3, muted: 1 });
  });
});

describe("forgetTab", () => {
  it("drops a closed or manually unmuted tab so it is not restored", async () => {
    const { tabs, session, deps } = setup();
    await toggleGlobalMute(deps);
    await forgetTab(session, 2);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [3]);

    // User mutes tab 2 again by hand; restore must leave it muted.
    await toggleGlobalMute(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2]);
  });

  it("removes the tab from both lists", async () => {
    const session = fakeStorage({ [TrackedList.GloballyMuted]: [1, 2], [TrackedList.AutoMuted]: [2, 3] });
    await forgetTab(session, 2);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [1]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [3]);
  });

  it("ignores untracked tabs", async () => {
    const { session } = setup();
    await forgetTab(session, 42);
    assert.equal(TrackedList.GloballyMuted in session.data, false);
    assert.equal(TrackedList.AutoMuted in session.data, false);
  });
});
