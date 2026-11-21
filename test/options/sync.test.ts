import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { MessageId } from "../../src/lib/messages.ts";
import { SettingKey } from "../../src/lib/settings.ts";
import { SYNC_KEY } from "../../src/lib/settings-storage.ts";
import { ElementId } from "../../src/options/elements.ts";
import { initSync } from "../../src/options/sync.ts";
import { fakeStorage } from "../fakes.ts";
import { byId, fakeStorageEvents, fakeT, loadOptionsPage, type PageWindow, settle } from "../options-page.ts";

let window: PageWindow;

beforeEach(() => {
  window = loadOptionsPage();
});

async function start(localData: Record<string, unknown> = {}, syncData: Record<string, unknown> = {}) {
  const local = fakeStorage(localData);
  const sync = fakeStorage(syncData);
  const onStorageChanged = fakeStorageEvents();
  await initSync({ local, sync, onStorageChanged, t: fakeT });
  return { local, sync, onStorageChanged };
}

const checkbox = () => byId<HTMLInputElement>(ElementId.SyncSettings);

async function change(checked: boolean): Promise<void> {
  checkbox().checked = checked;
  checkbox().dispatchEvent(new window.Event("change") as unknown as Event);
  await settle();
}

describe("options page: sync", () => {
  it("is on by default", async () => {
    await start();
    assert.equal(checkbox().checked, true);
  });

  it("shows it off when turned off on this device", async () => {
    await start({ [SYNC_KEY]: false });
    assert.equal(checkbox().checked, false);
  });

  it("turning it off keeps the synced settings on this device", async () => {
    const { local } = await start({}, { [SettingKey.TabMenu]: false });
    await change(false);
    assert.deepEqual(local.data, { [SettingKey.TabMenu]: false, [SYNC_KEY]: false });
  });

  it("turning it on takes the synced settings", async () => {
    const { local, sync } = await start({ [SYNC_KEY]: false, [SettingKey.TabMenu]: true }, { [SettingKey.TabMenu]: false });
    await change(true);
    assert.deepEqual(local.data, { [SYNC_KEY]: true });
    assert.deepEqual(sync.data, { [SettingKey.TabMenu]: false });
  });

  it("goes back and explains when the switch cannot be saved", async () => {
    const { local } = await start();
    local.set = async () => {
      throw new Error("quota");
    };
    await change(false);
    assert.equal(checkbox().checked, true);
    assert.equal(byId(ElementId.SyncError).hidden, false);
    assert.equal(byId(ElementId.SyncError).textContent, `${MessageId.SaveFailed}(quota)`);
  });

  it("follows a change made in another options page", async () => {
    const { local, onStorageChanged } = await start();
    await local.set({ [SYNC_KEY]: false });
    onStorageChanged.emit({ [SYNC_KEY]: { newValue: false } }, "local");
    await settle();
    assert.equal(checkbox().checked, false);
  });
});
