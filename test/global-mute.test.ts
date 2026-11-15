import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { forgetTab, toggleGlobalMute, TRACKED_TABS_KEY } from "../src/lib/global-mute.ts";
import { fakeStorage, fakeTabs, mutedIds } from "./fakes.ts";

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
    assert.equal(await toggleGlobalMute(deps), "muted");
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2, 3]);
    assert.deepEqual(session.data[TRACKED_TABS_KEY], [2, 3]);
  });

  it("restores only the tabs it muted", async () => {
    const { tabs, session, deps } = setup();
    await toggleGlobalMute(deps);
    assert.equal(await toggleGlobalMute(deps), "restored");
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(session.data[TRACKED_TABS_KEY], []);
  });

  it("reports when every tab is already muted", async () => {
    const tabs = fakeTabs([{ id: 1, muted: true }]);
    const session = fakeStorage();
    assert.equal(await toggleGlobalMute({ tabs, session }), "nothing-to-mute");
    assert.deepEqual(session.data[TRACKED_TABS_KEY], []);
  });

  it("does not track tabs that closed while being muted", async () => {
    const { tabs, session, deps } = setup();
    tabs.closed.add(3);
    await toggleGlobalMute(deps);
    assert.deepEqual(session.data[TRACKED_TABS_KEY], [2]);
  });

  it("still restores the rest when a tracked tab has gone", async () => {
    const { tabs, session, deps } = setup();
    await toggleGlobalMute(deps);
    tabs.closed.add(2);
    assert.equal(await toggleGlobalMute(deps), "restored");
    assert.equal(tabs.tabs.find((t) => t.id === 3)?.muted, false);
    assert.deepEqual(session.data[TRACKED_TABS_KEY], []);
  });

  it("serialises overlapping toggles", async () => {
    const { tabs, deps } = setup();
    const results = await Promise.all([toggleGlobalMute(deps), toggleGlobalMute(deps)]);
    assert.deepEqual(results, ["muted", "restored"]);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });
});

describe("forgetTab", () => {
  it("drops a closed or manually unmuted tab so it is not restored", async () => {
    const { tabs, session, deps } = setup();
    await toggleGlobalMute(deps);
    await forgetTab(deps, 2);
    assert.deepEqual(session.data[TRACKED_TABS_KEY], [3]);

    // User mutes tab 2 again by hand; restore must leave it muted.
    await toggleGlobalMute(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2]);
  });

  it("ignores untracked tabs", async () => {
    const { session, deps } = setup();
    await forgetTab(deps, 42);
    assert.equal(TRACKED_TABS_KEY in session.data, false);
  });
});
