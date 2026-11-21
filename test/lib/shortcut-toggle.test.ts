import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyShortcutDefault,
  areShortcutsEnabled,
  handleShortcutChanged,
  readSavedShortcuts,
  ShortcutStorageKey,
  setShortcutsEnabled,
  shortcutStorageChanged,
} from "../../src/lib/shortcut-toggle.ts";
import { fakeStorage } from "../fakes.ts";

function setup(shortcuts: Record<string, string> = { toggleTab: "Alt+K", toggleAll: "Alt+Shift+K" }, local = {}) {
  const bound = { ...shortcuts };
  const commands = {
    bound,
    async getAll() {
      return Object.entries(bound).map(([name, shortcut]) => ({ name, shortcut }));
    },
    async update({ name, shortcut }: { name: string; shortcut: string }) {
      bound[name] = shortcut;
    },
  };
  const storage = fakeStorage(local);
  return { bound, storage, deps: { commands, local: storage } };
}

describe("setShortcutsEnabled", () => {
  it("keeps the shortcuts while off and gives them back when turned on", async () => {
    const { bound, storage, deps } = setup(undefined, { [ShortcutStorageKey.Enabled]: true });
    await setShortcutsEnabled(deps, false);
    assert.deepEqual(bound, { toggleTab: "", toggleAll: "" });
    assert.equal(await areShortcutsEnabled(storage), false);
    assert.deepEqual(await readSavedShortcuts(storage), { toggleTab: "Alt+K", toggleAll: "Alt+Shift+K" });

    await setShortcutsEnabled(deps, true);
    assert.deepEqual(bound, { toggleTab: "Alt+K", toggleAll: "Alt+Shift+K" });
    assert.equal(await areShortcutsEnabled(storage), true);
    assert.deepEqual(await readSavedShortcuts(storage), {});
  });

  it("does not save cleared shortcuts over the kept ones when turned off twice", async () => {
    const { storage, deps } = setup(undefined, { [ShortcutStorageKey.Enabled]: true });
    await Promise.all([setShortcutsEnabled(deps, false), setShortcutsEnabled(deps, false)]);
    assert.deepEqual(await readSavedShortcuts(storage), { toggleTab: "Alt+K", toggleAll: "Alt+Shift+K" });
  });

  it("keeps a shortcut set elsewhere while off when turned on", async () => {
    const { bound, deps } = setup(undefined, { [ShortcutStorageKey.Enabled]: true });
    await setShortcutsEnabled(deps, false);
    bound.toggleAll = "Alt+Shift+J"; // e.g. in Firefox's own shortcut page
    await setShortcutsEnabled(deps, true);
    assert.deepEqual(bound, { toggleTab: "Alt+K", toggleAll: "Alt+Shift+J" });
  });
});

describe("applyShortcutDefault", () => {
  it("turns shortcuts off on first run only", async () => {
    const { bound, storage, deps } = setup();
    await applyShortcutDefault(deps);
    assert.deepEqual(bound, { toggleTab: "", toggleAll: "" });
    assert.deepEqual(await readSavedShortcuts(storage), { toggleTab: "Alt+K", toggleAll: "Alt+Shift+K" });

    await setShortcutsEnabled(deps, true);
    await applyShortcutDefault(deps);
    assert.deepEqual(bound, { toggleTab: "Alt+K", toggleAll: "Alt+Shift+K" });
  });
});

describe("handleShortcutChanged", () => {
  it("turns shortcuts on when one is set while they are off", async () => {
    const { bound, storage, deps } = setup();
    await applyShortcutDefault(deps);
    await handleShortcutChanged(deps, ""); // our own clearing
    assert.equal(await areShortcutsEnabled(storage), false);

    bound.toggleTab = "Alt+M";
    await handleShortcutChanged(deps, "Alt+M");
    assert.equal(await areShortcutsEnabled(storage), true);
    assert.deepEqual(bound, { toggleTab: "Alt+M", toggleAll: "Alt+Shift+K" });
  });
});

describe("shortcutStorageChanged", () => {
  it("sees a change of either key in storage.local", () => {
    assert.equal(shortcutStorageChanged({ [ShortcutStorageKey.Enabled]: {} }, "local"), true);
    assert.equal(shortcutStorageChanged({ [ShortcutStorageKey.Saved]: {} }, "local"), true);
  });

  it("ignores other storages and keys", () => {
    assert.equal(shortcutStorageChanged({ [ShortcutStorageKey.Enabled]: {} }, "sync"), false);
    assert.equal(shortcutStorageChanged({ other: {} }, "local"), false);
  });
});
