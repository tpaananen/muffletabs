import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { autoMuteNewTab } from "../src/lib/automute.ts";
import { refreshBadge } from "../src/lib/badge.ts";
import { handleTabUpdated, queryActiveTab, toggleActiveTab } from "../src/lib/tab-events.ts";
import { TrackedList } from "../src/lib/tracked-tabs.ts";
import { fakeStorage, fakeTabs, mutedIds } from "./fakes.ts";

describe("toggleActiveTab", () => {
  it("flips the given tab", async () => {
    const tabs = fakeTabs([{ id: 1, muted: false }]);
    await toggleActiveTab({ tabs }, { id: 1, mutedInfo: { muted: false } });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    await toggleActiveTab({ tabs }, { id: 1, mutedInfo: { muted: true } });
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });

  it("falls back to the active tab", async () => {
    const tabs = fakeTabs([
      { id: 1, muted: false },
      { id: 2, muted: true, active: true },
    ]);
    await toggleActiveTab({ tabs });
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });

  it("does nothing without a tab", async () => {
    await toggleActiveTab({ tabs: fakeTabs([]) });
  });
});

describe("handleTabUpdated", () => {
  function setup() {
    const tabs = fakeTabs([{ id: 1, muted: false }]);
    const settings = fakeStorage({ autoMuteExclusions: ["video.test"] });
    const local = fakeStorage();
    const session = fakeStorage();
    return { tabs, session, deps: { tabs, settings, local, session } };
  }

  it("forgets a tab when it is unmuted", async () => {
    const { session, deps } = setup();
    session.data[TrackedList.GloballyMuted] = [1];
    session.data[TrackedList.AutoMuted] = [1];
    await handleTabUpdated(deps, 1, { mutedInfo: { muted: false } }, { incognito: false });
    assert.deepEqual(session.data[TrackedList.GloballyMuted], []);
    assert.deepEqual(session.data[TrackedList.AutoMuted], []);
  });

  it("keeps tracking a tab that was muted", async () => {
    const { session, deps } = setup();
    session.data[TrackedList.AutoMuted] = [1];
    await handleTabUpdated(deps, 1, { mutedInfo: { muted: true } }, { incognito: false });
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

describe("refreshBadge", () => {
  function setup(tracked: number[]) {
    const calls: Record<string, string> = {};
    const deps = {
      action: {
        async setBadgeText({ text }: { text: string }) {
          calls.text = text;
        },
        async setTitle({ title }: { title: string }) {
          calls.title = title;
        },
      },
      session: fakeStorage({ [TrackedList.GloballyMuted]: tracked }),
      getMessage: (name: string, substitutions?: string | string[]) => [name, substitutions].flat().filter(Boolean).join(":"),
    };
    return { calls, deps };
  }

  it("shows the number of tabs mute all will restore", async () => {
    const { calls, deps } = setup([4, 5]);
    await refreshBadge(deps);
    assert.deepEqual(calls, { text: "2", title: "actionTitleRestore:2" });
  });

  it("is empty when mute all is not active", async () => {
    const { calls, deps } = setup([]);
    await refreshBadge(deps);
    assert.deepEqual(calls, { text: "", title: "actionTitleMute" });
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
