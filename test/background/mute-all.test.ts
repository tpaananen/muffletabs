import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type MuteAllDeps, muteAllTabs, muteOneTab, restoreAllTabs, toggleAllTabs } from "../../src/background/mute-all.ts";
import { autoMuteNewTab } from "../../src/lib/automute.ts";
import { MUTED_TABS_POPUP } from "../../src/lib/badge.ts";
import { SettingKey } from "../../src/lib/settings.ts";
import { TrackedList } from "../../src/lib/tracked-tabs.ts";
import { ascii, type FakeTab, fakeAction, fakeStorage, fakeTabs, fakeTabsPermission, mutedIds } from "../fakes.ts";

function setup(tabList: FakeTab[], settings: Record<string, unknown> = {}, hasTabs = false) {
  const tabs = fakeTabs(tabList);
  const session = fakeStorage();
  const action = fakeAction();
  const deps: MuteAllDeps = {
    globalMute: { tabs, session },
    autoMute: { tabs, settings: fakeStorage(settings), local: fakeStorage(), session },
    badge: { action, tabs, permissions: fakeTabsPermission(hasTabs), session, getMessage: (name) => name },
    nothingToMuteMs: 0,
  };
  /** Every badge text shown, in order. */
  return { tabs, session, badges: action.state.badges, action: action.state, deps };
}

describe("toggleAllTabs", () => {
  it("mutes every tab and shows how many it will restore", async () => {
    const { tabs, badges, deps } = setup([
      { id: 1, muted: false },
      { id: 2, muted: false },
    ]);
    await toggleAllTabs(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2]);
    assert.deepEqual(badges, ["2"]);
  });

  it("restores, clears the badge, and unmutes tabs that became exceptions meanwhile", async () => {
    const { tabs, session, badges, deps } = setup([{ id: 1, muted: false }], { [SettingKey.AutoMuteExclusions]: ascii("example.com") });
    await toggleAllTabs(deps);
    // While "mute all" is active a new tab on an excepted website stays muted.
    tabs.tabs.push({ id: 2, muted: false, url: "https://example.com/" });
    await autoMuteNewTab(deps.autoMute, { id: 2, incognito: false, url: "https://example.com/" });
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2]);

    await toggleAllTabs(deps);
    assert.deepEqual(mutedIds(tabs.tabs), []);
    assert.deepEqual(session.data[TrackedList.AutoMuted], []);
    assert.deepEqual(badges, ["1", ""]);
  });

  it("shows 0 for a moment when there is nothing to mute", async () => {
    const { badges, deps } = setup([{ id: 1, muted: true }]);
    await toggleAllTabs(deps);
    assert.deepEqual(badges, ["", "0", ""]);
  });
});

describe("toggleAllTabs after every tracked tab was unmuted from the list", () => {
  it("mutes every tab again and counts them on the badge", async () => {
    const { tabs, session, action, deps } = setup([
      { id: 1, muted: false },
      { id: 2, muted: false },
    ]);
    session.data[TrackedList.GloballyMuted] = [1];
    await toggleAllTabs(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2]);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [1, 2]);
    assert.equal(action.text, "2");
  });
});

describe("restoreAllTabs", () => {
  it("unmutes only the tabs mute all muted, and keeps the popup for the unmuted tabs", async () => {
    const { tabs, action, deps } = setup(
      [
        { id: 1, muted: true },
        { id: 2, muted: false },
        { id: 3, muted: false },
      ],
      {},
      true,
    );
    await toggleAllTabs(deps);
    assert.equal(action.popup, MUTED_TABS_POPUP);

    await restoreAllTabs(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.equal(action.popup, MUTED_TABS_POPUP);
    assert.equal(action.title, "actionTitleListUnmuted");
    assert.equal(action.text, "");
  });

  it("empties the list and unmutes tabs that became exceptions, when every tracked tab was unmuted", async () => {
    const { tabs, session, deps } = setup(
      [
        { id: 1, muted: false },
        { id: 2, muted: true, url: "https://video.test/" },
      ],
      { autoMuteExclusions: ascii("video.test") },
    );
    session.data[TrackedList.GloballyMuted] = [1];
    session.data[TrackedList.AutoMuted] = [2];
    await restoreAllTabs(deps);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], []);
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });

  it("mutes nothing when mute all is no longer active", async () => {
    const { tabs, session, deps } = setup([{ id: 1, muted: false }], {}, true);
    await restoreAllTabs(deps);
    assert.deepEqual(mutedIds(tabs.tabs), []);
    assert.equal(TrackedList.GloballyMuted in session.data, false);
  });
});

describe("muteAllTabs", () => {
  it("mutes every tab and shows how many it will restore", async () => {
    const { tabs, badges, deps } = setup([
      { id: 1, muted: true },
      { id: 2, muted: false },
      { id: 3, muted: false },
    ]);
    await muteAllTabs(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2, 3]);
    assert.deepEqual(badges, ["2"]);
  });

  it("restores nothing when mute all is already active", async () => {
    const { tabs, badges, deps } = setup([{ id: 1, muted: false }]);
    await toggleAllTabs(deps);
    await muteAllTabs(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(badges, ["1", "1"]);
  });

  it("shows 0 for a moment when there is nothing to mute", async () => {
    const { badges, deps } = setup([{ id: 1, muted: true }]);
    await muteAllTabs(deps);
    assert.deepEqual(badges, ["", "0", ""]);
  });
});

describe("muteOneTab", () => {
  it("mutes and tracks one tab, and counts it on the badge", async () => {
    const { tabs, session, badges, deps } = setup([
      { id: 1, muted: false },
      { id: 2, muted: false },
    ]);
    await muteOneTab(deps, 2);
    assert.deepEqual(mutedIds(tabs.tabs), [2]);
    assert.deepEqual(session.data[TrackedList.GloballyMuted], [2]);
    assert.deepEqual(badges, ["1"]);
  });
});
