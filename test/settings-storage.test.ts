import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LOOK_KEY, THEME_KEY } from "../src/lib/appearance.ts";
import { CONTAINER_EXCLUSIONS_KEY } from "../src/lib/container-exclusions.ts";
import { getSettings, SettingKey, saveSettings } from "../src/lib/settings.ts";
import {
  migrateSyncedSettings,
  readSyncEnabled,
  SYNC_KEY,
  SYNCED_KEYS,
  setSyncEnabled,
  settingsChanged,
  settingsStorage,
  syncSwitchChanged,
} from "../src/lib/settings-storage.ts";
import { fakeStorage } from "./fakes.ts";

describe("readSyncEnabled", () => {
  it("is on unless turned off", async () => {
    assert.equal(await readSyncEnabled(fakeStorage()), true);
    assert.equal(await readSyncEnabled(fakeStorage({ [SYNC_KEY]: true })), true);
    assert.equal(await readSyncEnabled(fakeStorage({ [SYNC_KEY]: "no" })), true);
    assert.equal(await readSyncEnabled(fakeStorage({ [SYNC_KEY]: false })), false);
  });
});

describe("SYNCED_KEYS", () => {
  it("has the settings, look and theme, but not the per-device container exceptions", () => {
    for (const key of [SettingKey.AutoMuteNormal, SettingKey.AutoMuteExclusions, LOOK_KEY, THEME_KEY]) {
      assert.ok(SYNCED_KEYS.includes(key), key);
    }
    assert.ok(!SYNCED_KEYS.includes(CONTAINER_EXCLUSIONS_KEY));
    assert.ok(!SYNCED_KEYS.includes(SYNC_KEY));
  });
});

describe("settingsStorage", () => {
  it("uses storage.sync by default", async () => {
    const local = fakeStorage();
    const sync = fakeStorage({ [SettingKey.TabMenu]: false });
    const storage = settingsStorage(local, sync);
    assert.equal((await getSettings(storage)).tabMenu, false);
    await saveSettings(storage, { autoMuteNormal: false });
    assert.equal(sync.data[SettingKey.AutoMuteNormal], false);
    assert.deepEqual(local.data, {});
  });

  it("uses storage.local while sync is off, leaving storage.sync alone", async () => {
    const local = fakeStorage({ [SYNC_KEY]: false, [SettingKey.TabMenu]: true });
    const sync = fakeStorage({ [SettingKey.TabMenu]: false });
    const storage = settingsStorage(local, sync);
    assert.equal((await getSettings(storage)).tabMenu, true);
    await saveSettings(storage, { autoMuteNormal: false });
    assert.equal(local.data[SettingKey.AutoMuteNormal], false);
    assert.deepEqual(sync.data, { [SettingKey.TabMenu]: false });
  });

  it("follows the switch from one call to the next", async () => {
    const local = fakeStorage({ [THEME_KEY]: "dark" });
    const sync = fakeStorage({ [THEME_KEY]: "light" });
    const storage = settingsStorage(local, sync);
    assert.deepEqual(await storage.get(THEME_KEY), { [THEME_KEY]: "light" });
    await local.set({ [SYNC_KEY]: false });
    assert.deepEqual(await storage.get(THEME_KEY), { [THEME_KEY]: "dark" });
  });
});

describe("setSyncEnabled", () => {
  it("off: copies the synced settings to this device and keeps them in sync", async () => {
    const synced = { [SettingKey.TabMenu]: false, [THEME_KEY]: "dark", other: 1 };
    const local = fakeStorage({ [CONTAINER_EXCLUSIONS_KEY]: ["firefox-container-1"] });
    const sync = fakeStorage(synced);
    await setSyncEnabled(local, sync, false);
    assert.deepEqual(local.data, {
      [CONTAINER_EXCLUSIONS_KEY]: ["firefox-container-1"],
      [SettingKey.TabMenu]: false,
      [THEME_KEY]: "dark",
      [SYNC_KEY]: false,
    });
    assert.deepEqual(sync.data, synced);
  });

  it("on: takes the synced settings and drops this device's copies", async () => {
    const local = fakeStorage({ [SYNC_KEY]: false, [SettingKey.TabMenu]: true, [CONTAINER_EXCLUSIONS_KEY]: [] });
    const sync = fakeStorage({ [SettingKey.TabMenu]: false });
    await setSyncEnabled(local, sync, true);
    assert.deepEqual(sync.data, { [SettingKey.TabMenu]: false });
    assert.deepEqual(local.data, { [SYNC_KEY]: true, [CONTAINER_EXCLUSIONS_KEY]: [] });
    assert.equal((await getSettings(settingsStorage(local, sync))).tabMenu, false);
  });

  it("on: uploads this device's settings when nothing has been synced", async () => {
    const local = fakeStorage({ [SYNC_KEY]: false, [SettingKey.TabMenu]: false, [LOOK_KEY]: "nova" });
    const sync = fakeStorage();
    await setSyncEnabled(local, sync, true);
    assert.deepEqual(sync.data, { [SettingKey.TabMenu]: false, [LOOK_KEY]: "nova" });
    assert.deepEqual(local.data, { [SYNC_KEY]: true });
  });

  it("writes the switch last, once the settings are in place", async () => {
    const local = fakeStorage({ [SYNC_KEY]: false });
    const sync = fakeStorage({ [THEME_KEY]: "dark" });
    const writes: string[][] = [];
    const set = local.set.bind(local);
    local.set = async (items) => {
      writes.push(Object.keys(items));
      await set(items);
    };
    await setSyncEnabled(local, sync, false);
    assert.deepEqual(writes, [[THEME_KEY], [SYNC_KEY]]);
  });
});

describe("settingsChanged", () => {
  const keys = [SettingKey.TabMenu];

  it("sees a change of a watched key in either storage", () => {
    assert.equal(settingsChanged({ [SettingKey.TabMenu]: {} }, "sync", keys), true);
    assert.equal(settingsChanged({ [SettingKey.TabMenu]: {} }, "local", keys), true);
  });

  it("sees a turn of the switch, but only in storage.local", () => {
    assert.equal(settingsChanged({ [SYNC_KEY]: {} }, "local", keys), true);
    assert.equal(settingsChanged({ [SYNC_KEY]: {} }, "sync", keys), false);
  });

  it("ignores other keys and storages", () => {
    assert.equal(settingsChanged({ [SettingKey.AutoMuteNormal]: {} }, "sync", keys), false);
    assert.equal(settingsChanged({ [SettingKey.TabMenu]: {} }, "session", keys), false);
  });
});

describe("syncSwitchChanged", () => {
  it("sees a turn of the switch in storage.local only", () => {
    assert.equal(syncSwitchChanged({ [SYNC_KEY]: {} }, "local"), true);
    assert.equal(syncSwitchChanged({ [SYNC_KEY]: {} }, "sync"), false);
    assert.equal(syncSwitchChanged({ other: {} }, "local"), false);
  });
});

describe("migrateSyncedSettings", () => {
  it("moves settings left in storage.local to storage.sync", async () => {
    const local = fakeStorage({ [SettingKey.TabMenu]: false });
    const sync = fakeStorage();
    await migrateSyncedSettings(local, sync);
    assert.deepEqual(sync.data, { [SettingKey.TabMenu]: false });
    assert.deepEqual(local.data, {});
  });

  it("leaves them in storage.local while sync is off", async () => {
    const local = fakeStorage({ [SYNC_KEY]: false, [SettingKey.TabMenu]: false });
    const sync = fakeStorage();
    await migrateSyncedSettings(local, sync);
    assert.deepEqual(sync.data, {});
    assert.deepEqual(local.data, { [SYNC_KEY]: false, [SettingKey.TabMenu]: false });
  });
});
