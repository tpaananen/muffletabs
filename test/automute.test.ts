import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { autoMuteNewTab, exclusionsFor, recheckExclusions, shouldAutoMute, unmuteIfExcluded } from "../src/lib/automute.ts";
import { toggleGlobalMute } from "../src/lib/global-mute.ts";
import { DEFAULT_SETTINGS, getSettings, migrateSettings } from "../src/lib/settings.ts";
import { forgetTab, TrackedList } from "../src/lib/tracked-tabs.ts";
import { type FakeTab, fakeStorage, fakeTabs, mutedIds } from "./fakes.ts";

describe("shouldAutoMute", () => {
  const unmuted = { muted: false };

  it("follows the normal-window switch for normal tabs", () => {
    const tab = { incognito: false, mutedInfo: unmuted };
    assert.equal(shouldAutoMute(tab, { autoMuteNormal: true, autoMutePrivate: false }), true);
    assert.equal(shouldAutoMute(tab, { autoMuteNormal: false, autoMutePrivate: true }), false);
  });

  it("follows the private-window switch for private tabs", () => {
    const tab = { incognito: true, mutedInfo: unmuted };
    assert.equal(shouldAutoMute(tab, { autoMuteNormal: false, autoMutePrivate: true }), true);
    assert.equal(shouldAutoMute(tab, { autoMuteNormal: true, autoMutePrivate: false }), false);
  });

  it("leaves already muted tabs alone", () => {
    const tab = { incognito: false, mutedInfo: { muted: true } };
    assert.equal(shouldAutoMute(tab, DEFAULT_SETTINGS), false);
  });

  it("mutes tabs without mutedInfo", () => {
    assert.equal(shouldAutoMute({ incognito: false }, DEFAULT_SETTINGS), true);
  });
});

describe("getSettings", () => {
  it("returns defaults for empty storage", async () => {
    assert.deepEqual(await getSettings(fakeStorage()), DEFAULT_SETTINGS);
  });

  it("uses stored values and ignores malformed ones", async () => {
    const storage = fakeStorage({ autoMuteNormal: false, autoMutePrivate: "nope", autoMuteExclusions: ["a.com", 3] });
    assert.deepEqual(await getSettings(storage), {
      autoMuteNormal: false,
      autoMutePrivate: true,
      autoMuteExclusions: ["a.com"],
      autoMuteExclusionsPrivate: true,
    });
  });

  it("ignores a malformed exclusion list", async () => {
    const settings = await getSettings(fakeStorage({ autoMuteExclusions: "a.com" }));
    assert.deepEqual(settings.autoMuteExclusions, []);
  });

  it("drops stored exclusions that the options page would not have saved", async () => {
    const stored = ["a.com", "*.com", "A.com", "www.b.com", "https://c.com/", "*.d.com", "a.com", ""];
    const settings = await getSettings(fakeStorage({ autoMuteExclusions: stored }));
    assert.deepEqual(settings.autoMuteExclusions, ["a.com", "*.d.com"]);
  });
});

describe("migrateSettings", () => {
  it("moves settings to the new area without overwriting values already there", async () => {
    const local = fakeStorage({ autoMuteNormal: false, autoMuteExclusions: ["a.com"], unrelated: 1 });
    const sync = fakeStorage({ autoMuteExclusions: ["b.com"] });
    await migrateSettings(local, sync);
    assert.deepEqual(sync.data, { autoMuteNormal: false, autoMuteExclusions: ["b.com"] });
    assert.deepEqual(local.data, { unrelated: 1 });
  });

  it("does nothing when there is nothing to move", async () => {
    const sync = fakeStorage({ autoMuteNormal: true });
    await migrateSettings(fakeStorage(), sync);
    assert.deepEqual(sync.data, { autoMuteNormal: true });
  });
});

function setup(exclusions: string[] = ["*.video.test"], tabList?: FakeTab[]) {
  const tabs = fakeTabs(
    tabList ?? [
      { id: 1, muted: false },
      { id: 2, muted: false },
    ],
  );
  const settings = fakeStorage({ autoMuteExclusions: exclusions });
  const session = fakeStorage();
  return { tabs, settings, session, deps: { tabs, settings, session } };
}

describe("autoMuteNewTab", () => {
  it("mutes and tracks a new tab", async () => {
    const { tabs, session, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false, url: "about:blank" });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [1]);
  });

  it("mutes with the default settings when the settings cannot be read", async (t) => {
    const { tabs, session, deps } = setup();
    deps.settings.data.autoMuteNormal = false;
    deps.settings.get = () => Promise.reject(new Error("storage is broken"));
    const logged = t.mock.method(console, "error", () => {});
    await autoMuteNewTab(deps, { id: 1, incognito: false, url: "https://www.video.test/" });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [1]);
    assert.equal(logged.mock.callCount(), 1);
  });

  it("skips a tab whose address is already excluded", async () => {
    const { tabs, session, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false, url: "https://www.video.test/" });
    assert.deepEqual(mutedIds(tabs.tabs), []);
    assert.equal(TrackedList.AutoMuted in session.data, false);
  });

  it("skips tabs when auto-mute is off", async () => {
    const { tabs, deps } = setup();
    deps.settings.data.autoMuteNormal = false;
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });

  it("mutes an excluded tab while mute all is active, and unmutes it after restore", async () => {
    const { tabs, deps } = setup(["*.video.test"], [{ id: 1, muted: false }]);
    await toggleGlobalMute(deps);
    tabs.tabs.push({ id: 2, muted: false, url: "https://video.test/" });
    await autoMuteNewTab(deps, { id: 2, incognito: false, url: "https://video.test/" });
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2]);

    await toggleGlobalMute(deps);
    await recheckExclusions(deps);
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });

  it("applies exclusions to private tabs by default", async () => {
    const { tabs, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: true, url: "https://video.test/" });
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });

  it("mutes a private tab on an excluded site when exclusions are off in private windows", async () => {
    const { tabs, session, deps } = setup();
    deps.settings.data.autoMuteExclusionsPrivate = false;
    await autoMuteNewTab(deps, { id: 1, incognito: true, url: "https://video.test/" });
    await autoMuteNewTab(deps, { id: 2, incognito: false, url: "https://video.test/" });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [1]);
  });
});

describe("exclusionsFor", () => {
  const patterns = ["video.test"];

  it("returns the exclusions for normal tabs whatever the private switch says", () => {
    assert.deepEqual(exclusionsFor(false, { autoMuteExclusions: patterns, autoMuteExclusionsPrivate: false }), patterns);
  });

  it("follows the private switch for private tabs", () => {
    assert.deepEqual(exclusionsFor(true, { autoMuteExclusions: patterns, autoMuteExclusionsPrivate: true }), patterns);
    assert.deepEqual(exclusionsFor(true, { autoMuteExclusions: patterns, autoMuteExclusionsPrivate: false }), []);
  });
});

describe("unmuteIfExcluded", () => {
  it("unmutes an auto-muted tab that reaches an excluded site, once", async () => {
    const { tabs, session, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await unmuteIfExcluded(deps, 1, "https://example.org/", false);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);

    await unmuteIfExcluded(deps, 1, "https://music.video.test/", false);
    assert.deepEqual(mutedIds(tabs.tabs), []);
    assert.deepEqual(session.data[TrackedList.AutoMuted], []);
  });

  it("handles a navigation event that arrives before creation finishes", async () => {
    const { tabs, deps } = setup();
    const created = autoMuteNewTab(deps, { id: 1, incognito: false });
    const navigated = unmuteIfExcluded(deps, 1, "https://video.test/", false);
    await Promise.all([created, navigated]);
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });

  it("leaves tabs muted by other means alone", async () => {
    const { tabs, deps } = setup();
    tabs.tabs[1]!.muted = true;
    await unmuteIfExcluded(deps, 2, "https://video.test/", false);
    assert.deepEqual(mutedIds(tabs.tabs), [2]);
  });

  it("does not unmute a tab muted again after it was forgotten", async () => {
    const { tabs, session, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await forgetTab(session, 1); // e.g. the user unmuted and muted it by hand
    await unmuteIfExcluded(deps, 1, "https://video.test/", false);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });

  it("does nothing without exclusions", async () => {
    const { tabs, deps } = setup([]);
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await unmuteIfExcluded(deps, 1, "https://video.test/", false);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });

  it("waits while mute all is active", async () => {
    const { tabs, session, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await toggleGlobalMute(deps); // mutes tab 2
    await unmuteIfExcluded(deps, 1, "https://video.test/", false);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [1]);
  });

  it("follows the private-window switch for private tabs", async () => {
    const { tabs, session, deps } = setup();
    deps.settings.data.autoMuteExclusionsPrivate = false;
    await autoMuteNewTab(deps, { id: 1, incognito: true });
    await unmuteIfExcluded(deps, 1, "https://video.test/", true);
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [1]);

    deps.settings.data.autoMuteExclusionsPrivate = true;
    await unmuteIfExcluded(deps, 1, "https://video.test/", true);
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });
});

describe("recheckExclusions", () => {
  const openTabs = (): FakeTab[] => [
    { id: 1, muted: false, url: "https://video.test/" },
    { id: 2, muted: false, url: "https://example.org/" },
    { id: 3, muted: false, url: "https://video.test/" },
  ];

  it("unmutes open auto-muted tabs that a new exclusion covers", async () => {
    const { tabs, session, deps } = setup([], openTabs());
    for (const id of [1, 2]) await autoMuteNewTab(deps, { id, incognito: false });
    tabs.tabs[2]!.muted = true; // muted by hand, not tracked

    deps.settings.data.autoMuteExclusions = ["video.test"];
    await recheckExclusions(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [2, 3]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [2]);
  });

  it("drops closed tabs and keeps tabs whose address is unknown", async () => {
    const { tabs, session, deps } = setup(["video.test"], [...openTabs(), { id: 4, muted: false }]);
    session.data[TrackedList.AutoMuted] = [2, 3, 4];
    tabs.closed.add(3);
    await recheckExclusions(deps);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [2, 4]);
  });

  it("waits while mute all is active", async () => {
    const { tabs, deps } = setup(["video.test"], openTabs());
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await toggleGlobalMute(deps);
    await recheckExclusions(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2, 3]);
  });

  it("keeps private tabs muted when exclusions are off in private windows", async () => {
    const tabList = openTabs();
    tabList[2]!.incognito = true;
    const { tabs, session, deps } = setup(["video.test"], tabList);
    session.data[TrackedList.AutoMuted] = [1, 3];
    for (const tab of tabs.tabs) tab.muted = tab.id !== 2;
    deps.settings.data.autoMuteExclusionsPrivate = false;

    await recheckExclusions(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [3]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [3]);

    deps.settings.data.autoMuteExclusionsPrivate = true;
    await recheckExclusions(deps);
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });
});
