import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shouldAutoMute } from "../src/lib/automute.ts";
import { DEFAULT_SETTINGS, getSettings } from "../src/lib/settings.ts";
import { fakeStorage } from "./fakes.ts";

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

  it("uses stored booleans and ignores malformed values", async () => {
    const storage = fakeStorage({ autoMuteNormal: false, autoMutePrivate: "nope" });
    assert.deepEqual(await getSettings(storage), { autoMuteNormal: false, autoMutePrivate: true });
  });
});
