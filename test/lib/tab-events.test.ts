import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { autoMuteNewTab } from "../../src/lib/automute.ts";
import { handleTabUpdated, queryActiveTab } from "../../src/lib/tab-events.ts";
import { TrackedList } from "../../src/lib/tracked-tabs.ts";
import { ascii, fakeStorage, fakeTabs, mutedIds } from "../fakes.ts";

describe("handleTabUpdated", () => {
  const OWN_ID = "muffletabs@example.test";
  /** A mute change this add-on made, e.g. from the toolbar button's list. */
  const own = (muted: boolean) => ({ muted, reason: "extension", extensionId: OWN_ID });

  function setup() {
    const tabs = fakeTabs([{ id: 1, muted: false }]);
    const settings = fakeStorage({ autoMuteExclusions: ascii("video.test") });
    const local = fakeStorage();
    const session = fakeStorage();
    return { tabs, session, deps: { tabs, settings, local, session, extensionId: OWN_ID } };
  }

  it("keeps tracking a tab the user unmuted, but no longer as auto-muted", async () => {
    const { session, deps } = setup();
    session.data[TrackedList.GloballyMuted] = [1];
    session.data[TrackedList.AutoMuted] = [1];
    await handleTabUpdated(deps, 1, { mutedInfo: { muted: false, reason: "user" } }, { incognito: false });
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [1]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], []);
  });

  it("does not track a tab the user unmuted that was not tracked", async () => {
    const { session, deps } = setup();
    session.data[TrackedList.AutoMuted] = [1];
    await handleTabUpdated(deps, 1, { mutedInfo: { muted: false, reason: "user" } }, { incognito: false });
    assert.equal(TrackedList.GloballyMuted in session.data, false);
    assert.deepEqual(session.data[TrackedList.AutoMuted], []);
  });

  it("forgets a tracked tab the user muted", async () => {
    const { session, deps } = setup();
    session.data[TrackedList.GloballyMuted] = [1, 2];
    await handleTabUpdated(deps, 1, { mutedInfo: { muted: true, reason: "user" } }, { incognito: false });
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [2]);
  });

  it("forgets a tab another add-on muted, and keeps one it unmuted", async () => {
    const { session, deps } = setup();
    session.data[TrackedList.GloballyMuted] = [1, 2];
    const other = { reason: "extension", extensionId: "other@example.test" };
    await handleTabUpdated(deps, 1, { mutedInfo: { muted: true, ...other } }, { incognito: false });
    await handleTabUpdated(deps, 2, { mutedInfo: { muted: false, ...other } }, { incognito: false });
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [2]);
  });

  it("keeps tracking a tab this add-on unmuted, but no longer as auto-muted", async () => {
    const { session, deps } = setup();
    session.data[TrackedList.GloballyMuted] = [1];
    session.data[TrackedList.AutoMuted] = [1];
    await handleTabUpdated(deps, 1, { mutedInfo: own(false) }, { incognito: false });
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [1]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], []);
  });

  it("keeps tracking a tab this add-on muted", async () => {
    const { session, deps } = setup();
    session.data[TrackedList.GloballyMuted] = [1];
    session.data[TrackedList.AutoMuted] = [1];
    await handleTabUpdated(deps, 1, { mutedInfo: own(true) }, { incognito: false });
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [1]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [1]);
  });

  it("unmutes an auto-muted tab that navigates to an excluded website", async () => {
    const { tabs, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await handleTabUpdated(deps, 1, { url: "https://video.test/" }, { incognito: false });
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });

  it("keeps a private tab muted on an excluded website when exclusions are off in private windows", async () => {
    const { tabs, deps } = setup();
    deps.settings.data.autoMuteExclusionsPrivate = false;
    await autoMuteNewTab(deps, { id: 1, incognito: true });
    await handleTabUpdated(deps, 1, { url: "https://video.test/" }, { incognito: true });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });
});

describe("queryActiveTab", () => {
  it("finds the active tab", async () => {
    const tabs = fakeTabs([
      { id: 1, muted: false },
      { id: 2, muted: false, active: true },
    ]);
    assert.equal((await queryActiveTab(tabs))?.id, 2);
  });

  it("is undefined when there is none", async () => {
    assert.equal(await queryActiveTab(fakeTabs([])), undefined);
  });
});
