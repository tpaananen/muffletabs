import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AUTO_MUTED_TABS_KEY, autoMuteNewTab, forgetAutoMuted, shouldAutoMute, unmuteIfExcluded } from "../src/lib/automute.ts";
import { DEFAULT_SETTINGS, getSettings } from "../src/lib/settings.ts";
import { fakeStorage, fakeTabs, mutedIds } from "./fakes.ts";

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
    });
  });

  it("ignores a malformed exclusion list", async () => {
    const settings = await getSettings(fakeStorage({ autoMuteExclusions: "a.com" }));
    assert.deepEqual(settings.autoMuteExclusions, []);
  });
});

function setup(exclusions: string[] = ["*.video.test"]) {
  const tabs = fakeTabs([
    { id: 1, muted: false },
    { id: 2, muted: false },
  ]);
  const local = fakeStorage({ autoMuteExclusions: exclusions });
  const session = fakeStorage();
  return { tabs, session, deps: { tabs, local, session } };
}

describe("autoMuteNewTab", () => {
  it("mutes and tracks a new tab", async () => {
    const { tabs, session, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false, url: "about:blank" });
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
    assert.deepEqual(session.data[AUTO_MUTED_TABS_KEY], [1]);
  });

  it("skips a tab whose address is already excluded", async () => {
    const { tabs, session, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false, url: "https://www.video.test/" });
    assert.deepEqual(mutedIds(tabs.tabs), []);
    assert.equal(AUTO_MUTED_TABS_KEY in session.data, false);
  });

  it("skips tabs when auto-mute is off", async () => {
    const { tabs, deps } = setup();
    deps.local.data.autoMuteNormal = false;
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });
});

describe("unmuteIfExcluded", () => {
  it("unmutes an auto-muted tab that reaches an excluded site, once", async () => {
    const { tabs, session, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await unmuteIfExcluded(deps, 1, "https://example.org/");
    assert.deepEqual(mutedIds(tabs.tabs), [1]);

    await unmuteIfExcluded(deps, 1, "https://music.video.test/");
    assert.deepEqual(mutedIds(tabs.tabs), []);
    assert.deepEqual(session.data[AUTO_MUTED_TABS_KEY], []);
  });

  it("handles a navigation event that arrives before creation finishes", async () => {
    const { tabs, deps } = setup();
    const created = autoMuteNewTab(deps, { id: 1, incognito: false });
    const navigated = unmuteIfExcluded(deps, 1, "https://video.test/");
    await Promise.all([created, navigated]);
    assert.deepEqual(mutedIds(tabs.tabs), []);
  });

  it("leaves tabs muted by other means alone", async () => {
    const { tabs, deps } = setup();
    tabs.tabs[1]!.muted = true;
    await unmuteIfExcluded(deps, 2, "https://video.test/");
    assert.deepEqual(mutedIds(tabs.tabs), [2]);
  });

  it("does not unmute a tab muted again after it was forgotten", async () => {
    const { tabs, deps } = setup();
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await forgetAutoMuted(deps, 1); // e.g. the user unmuted and muted it by hand
    await unmuteIfExcluded(deps, 1, "https://video.test/");
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });

  it("does nothing without exclusions", async () => {
    const { tabs, deps } = setup([]);
    await autoMuteNewTab(deps, { id: 1, incognito: false });
    await unmuteIfExcluded(deps, 1, "https://video.test/");
    assert.deepEqual(mutedIds(tabs.tabs), [1]);
  });
});
