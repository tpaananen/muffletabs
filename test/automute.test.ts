import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  autoMuteNewTab,
  exclusionsChanged,
  isAutoMuteLifted,
  recheckExclusions,
  shouldAutoMute,
  unmuteIfExcluded,
} from "../src/lib/automute.ts";
import { CONTAINER_EXCLUSIONS_KEY } from "../src/lib/container-exclusions.ts";
import { toggleGlobalMute } from "../src/lib/global-mute.ts";
import { DEFAULT_SETTINGS, getSettings, migrateSettings, platformDefaults, SettingKey } from "../src/lib/settings.ts";
import { SYNC_KEY } from "../src/lib/settings-storage.ts";
import { forgetTab, TrackedList } from "../src/lib/tracked-tabs.ts";
import { ascii, type FakeTab, fakeStorage, fakeTabs, mutedIds, unicode } from "./fakes.ts";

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

  it("uses the given defaults, with the tab menu off on macOS", async () => {
    assert.equal((await getSettings(fakeStorage(), platformDefaults("mac"))).tabMenu, false);
    assert.equal((await getSettings(fakeStorage(), platformDefaults("win"))).tabMenu, true);
    assert.equal((await getSettings(fakeStorage({ tabMenu: true }), platformDefaults("mac"))).tabMenu, true);
  });

  it("uses stored values and ignores malformed ones", async () => {
    const storage = fakeStorage({ autoMuteNormal: false, autoMutePrivate: "nope", autoMuteExclusions: [...ascii("a.com"), "b.com", 3] });
    assert.deepEqual(await getSettings(storage), {
      autoMuteNormal: false,
      autoMutePrivate: true,
      autoMuteExclusions: ascii("a.com"),
      autoMuteExclusionsPrivate: true,
      autoMuteExclusionsLocalhost: false,
      tabMenu: true,
    });
  });

  it("ignores a malformed exclusion list", async () => {
    const settings = await getSettings(fakeStorage({ autoMuteExclusions: "a.com" }));
    assert.deepEqual(settings.autoMuteExclusions, []);
  });

  it("drops stored exclusions that the options page would not have saved", async () => {
    const stored = [
      ...ascii("a.com", "*.com", "A.com", "www.b.com", "https://c.com/", "*.d.com", ""),
      { pattern: "e.com", form: "punycode" },
      { pattern: "f.com" },
      "g.com",
      null,
    ];
    const settings = await getSettings(fakeStorage({ autoMuteExclusions: stored }));
    assert.deepEqual(settings.autoMuteExclusions, ascii("a.com", "*.d.com"));
  });

  it("keeps the first entry of a pattern stored twice, and only the known fields", async () => {
    const stored = [{ pattern: "xn--bcher-kva.de", form: "ascii", extra: 1 }, ...unicode("xn--bcher-kva.de")];
    const settings = await getSettings(fakeStorage({ autoMuteExclusions: stored }));
    assert.deepEqual(settings.autoMuteExclusions, ascii("xn--bcher-kva.de"));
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
  const settings = fakeStorage({ autoMuteExclusions: ascii(...exclusions) });
  const local = fakeStorage();
  const session = fakeStorage();
  return { tabs, settings, local, session, deps: { tabs, settings, local, session } };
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

  it("mutes a private tab on an excluded website when exclusions are off in private windows", async () => {
    const { tabs, session, deps } = setup();
    deps.settings.data.autoMuteExclusionsPrivate = false;
    await autoMuteNewTab(deps, { id: 1, incognito: true, url: "https://video.test/" });
    await autoMuteNewTab(deps, { id: 2, incognito: false, url: "https://video.test/" });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [1]);
  });

  it("mutes local tabs like any other website by default", async () => {
    const { tabs, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false, url: "http://localhost:3000/" });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });

  it("skips local tabs while localhost is excepted", async () => {
    const { tabs, session, deps } = setup([]);
    deps.settings.data.autoMuteExclusionsLocalhost = true;
    await autoMuteNewTab(deps, { id: 1, incognito: false, url: "http://localhost:3000/" });
    await autoMuteNewTab(deps, { id: 2, incognito: false, url: "https://example.org/" });
    assert.deepEqual(mutedIds(tabs.tabs), [2]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [2]);
  });

  it("lets a local exception with a port lift auto-mute on that port only", async () => {
    const { tabs, deps } = setup(["localhost:3000"]);
    await autoMuteNewTab(deps, { id: 1, incognito: false, url: "http://localhost:3000/" });
    await autoMuteNewTab(deps, { id: 2, incognito: false, url: "http://localhost:4000/" });
    assert.deepEqual(mutedIds(tabs.tabs), [2]);
  });
});

describe("isAutoMuteLifted", () => {
  const settings = { autoMuteExclusions: ascii("video.test"), autoMuteExclusionsPrivate: true, autoMuteExclusionsLocalhost: false };

  it("lifts auto-mute on excluded websites only", () => {
    assert.equal(isAutoMuteLifted({ url: "https://video.test/", incognito: false }, settings), true);
    assert.equal(isAutoMuteLifted({ url: "https://example.org/", incognito: false }, settings), false);
    assert.equal(isAutoMuteLifted({ url: "http://localhost:3000/", incognito: false }, settings), false);
  });

  it("lifts auto-mute on every local address while localhost is excepted", () => {
    const local = { ...settings, autoMuteExclusionsLocalhost: true };
    for (const url of ["http://localhost:3000/", "http://127.0.0.1/", "http://[::1]:8080/", "http://app.localhost/"]) {
      assert.equal(isAutoMuteLifted({ url: url, incognito: false }, local), true, url);
    }
    assert.equal(isAutoMuteLifted({ url: "https://example.org/", incognito: false }, local), false);
  });

  it("follows the private switch for private tabs, localhost included", () => {
    const all = { ...settings, autoMuteExclusionsLocalhost: true };
    assert.equal(isAutoMuteLifted({ url: "https://video.test/", incognito: true }, all), true);
    assert.equal(isAutoMuteLifted({ url: "http://localhost/", incognito: true }, all), true);
    const off = { ...all, autoMuteExclusionsPrivate: false };
    assert.equal(isAutoMuteLifted({ url: "https://video.test/", incognito: true }, off), false);
    assert.equal(isAutoMuteLifted({ url: "http://localhost/", incognito: true }, off), false);
    assert.equal(isAutoMuteLifted({ url: "http://localhost/", incognito: false }, off), true);
  });
});

describe("unmuteIfExcluded", () => {
  it("unmutes an auto-muted tab that reaches an excluded website, once", async () => {
    const { tabs, session, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await unmuteIfExcluded(deps, 1, { url: "https://example.org/", incognito: false });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);

    await unmuteIfExcluded(deps, 1, { url: "https://music.video.test/", incognito: false });
    assert.deepEqual(mutedIds(tabs.tabs), []);
    assert.deepEqual(session.data[TrackedList.AutoMuted], []);
  });

  it("handles a navigation event that arrives before creation finishes", async () => {
    const { tabs, deps } = setup();
    const created = autoMuteNewTab(deps, { id: 1, incognito: false });
    const navigated = unmuteIfExcluded(deps, 1, { url: "https://video.test/", incognito: false });
    await Promise.all([created, navigated]);
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });

  it("leaves tabs muted by other means alone", async () => {
    const { tabs, deps } = setup();
    tabs.tabs[1]!.muted = true;
    await unmuteIfExcluded(deps, 2, { url: "https://video.test/", incognito: false });
    assert.deepEqual(mutedIds(tabs.tabs), [2]);
  });

  it("does not unmute a tab muted again after it was forgotten", async () => {
    const { tabs, session, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await forgetTab(session, 1); // e.g. the user unmuted and muted it by hand
    await unmuteIfExcluded(deps, 1, { url: "https://video.test/", incognito: false });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });

  it("does nothing without exclusions", async () => {
    const { tabs, deps } = setup([]);
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await unmuteIfExcluded(deps, 1, { url: "https://video.test/", incognito: false });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });

  it("waits while mute all is active", async () => {
    const { tabs, session, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await toggleGlobalMute(deps); // mutes tab 2
    await unmuteIfExcluded(deps, 1, { url: "https://video.test/", incognito: false });
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [1]);
  });

  it("follows the private-window switch for private tabs", async () => {
    const { tabs, session, deps } = setup();
    deps.settings.data.autoMuteExclusionsPrivate = false;
    await autoMuteNewTab(deps, { id: 1, incognito: true });
    await unmuteIfExcluded(deps, 1, { url: "https://video.test/", incognito: true });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [1]);

    deps.settings.data.autoMuteExclusionsPrivate = true;
    await unmuteIfExcluded(deps, 1, { url: "https://video.test/", incognito: true });
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });
});

describe("unmuteIfExcluded with localhost", () => {
  it("unmutes a tab that reaches localhost while localhost is excepted", async () => {
    const { tabs, session, deps } = setup([]);
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await unmuteIfExcluded(deps, 1, { url: "http://localhost:3000/", incognito: false });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);

    deps.settings.data.autoMuteExclusionsLocalhost = true;
    await unmuteIfExcluded(deps, 1, { url: "http://localhost:3000/", incognito: false });
    assert.deepEqual(mutedIds(tabs.tabs), []);
    assert.deepEqual(session.data[TrackedList.AutoMuted], []);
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

    deps.settings.data.autoMuteExclusions = ascii("video.test");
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

  it("unmutes open local tabs when localhost becomes excepted, unless mute all is active", async () => {
    const tabList: FakeTab[] = [
      { id: 1, muted: false, url: "http://localhost:3000/" },
      { id: 2, muted: false, url: "https://example.org/" },
    ];
    const { tabs, session, deps } = setup([], tabList);
    for (const id of [1, 2]) await autoMuteNewTab(deps, { id, incognito: false });
    deps.settings.data.autoMuteExclusionsLocalhost = true;

    tabs.tabs.push({ id: 3, muted: false });
    await toggleGlobalMute(deps); // mutes tab 3
    await recheckExclusions(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2, 3]);

    await toggleGlobalMute(deps);
    await recheckExclusions(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [2]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [2]);
  });
});

describe("container exceptions", () => {
  const work = "firefox-container-1";
  const shopping = "firefox-container-2";

  function containerSetup(tabList?: FakeTab[]) {
    const setupResult = setup([], tabList);
    setupResult.local.data[CONTAINER_EXCLUSIONS_KEY] = [work];
    return setupResult;
  }

  it("leaves a new tab in an excepted container unmuted, whatever its address", async () => {
    const { tabs, session, deps } = containerSetup();
    await autoMuteNewTab(deps, { id: 1, incognito: false, url: "https://example.org/", cookieStoreId: work });
    await autoMuteNewTab(deps, { id: 2, incognito: false, url: "about:blank", cookieStoreId: shopping });
    assert.deepEqual(mutedIds(tabs.tabs), [2]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [2]);
  });

  it("mutes tabs outside containers", async () => {
    const { tabs, deps } = containerSetup();
    await autoMuteNewTab(deps, { id: 1, incognito: false, cookieStoreId: "firefox-default" });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });

  it("mutes a new tab when the container exceptions cannot be read", async (t) => {
    const { tabs, deps } = containerSetup();
    deps.local.get = () => Promise.reject(new Error("storage is broken"));
    const logged = t.mock.method(console, "error", () => {});
    await autoMuteNewTab(deps, { id: 1, incognito: false, cookieStoreId: work });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.equal(logged.mock.callCount(), 1);
  });

  it("waits while mute all is active, and unmutes after restore", async () => {
    const { tabs, deps } = containerSetup([{ id: 1, muted: false }]);
    await toggleGlobalMute(deps);
    tabs.tabs.push({ id: 2, muted: false, cookieStoreId: work });
    await autoMuteNewTab(deps, { id: 2, incognito: false, cookieStoreId: work });
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2]);

    await toggleGlobalMute(deps);
    await recheckExclusions(deps);
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });

  it("unmutes open auto-muted tabs in a container once it is excepted", async () => {
    const tabList: FakeTab[] = [
      { id: 1, muted: false, cookieStoreId: shopping },
      { id: 2, muted: false, cookieStoreId: work },
    ];
    const { tabs, local, session, deps } = setup([], tabList);
    for (const tab of tabList) await autoMuteNewTab(deps, { id: tab.id, incognito: false, cookieStoreId: tab.cookieStoreId });
    assert.deepEqual(mutedIds(tabs.tabs), [1, 2]);

    local.data[CONTAINER_EXCLUSIONS_KEY] = [shopping];
    await recheckExclusions(deps);
    assert.deepEqual(mutedIds(tabs.tabs), [2]);
    assert.deepEqual(session.data[TrackedList.AutoMuted], [2]);
  });

  it("is part of isAutoMuteLifted", () => {
    const settings = { autoMuteExclusions: [], autoMuteExclusionsPrivate: true, autoMuteExclusionsLocalhost: false };
    assert.equal(isAutoMuteLifted({ incognito: false, cookieStoreId: work }, settings, [work]), true);
    assert.equal(isAutoMuteLifted({ incognito: false, cookieStoreId: shopping }, settings, [work]), false);
    assert.equal(isAutoMuteLifted({ incognito: false }, settings, [work]), false);
  });
});

describe("exclusionsChanged", () => {
  it("is true for the website exceptions, their switches, the container exceptions and the sync switch", () => {
    for (const key of [SettingKey.AutoMuteExclusions, SettingKey.AutoMuteExclusionsPrivate, SettingKey.AutoMuteExclusionsLocalhost]) {
      assert.equal(exclusionsChanged({ [key]: {} }, "sync"), true, key);
      assert.equal(exclusionsChanged({ [key]: {} }, "local"), true, key);
    }
    assert.equal(exclusionsChanged({ [CONTAINER_EXCLUSIONS_KEY]: {} }, "local"), true);
    assert.equal(exclusionsChanged({ [SYNC_KEY]: {} }, "local"), true);
  });

  it("is false for other settings and storages", () => {
    assert.equal(exclusionsChanged({ [SettingKey.TabMenu]: {} }, "sync"), false);
    assert.equal(exclusionsChanged({ [CONTAINER_EXCLUSIONS_KEY]: {} }, "sync"), false);
    assert.equal(exclusionsChanged({ [SettingKey.AutoMuteExclusions]: {} }, "session"), false);
  });
});
