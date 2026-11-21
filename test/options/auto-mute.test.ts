import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { MessageId } from "../../src/lib/messages.ts";
import { DEFAULT_SETTINGS, platformDefaults, SettingKey } from "../../src/lib/settings.ts";
import { initSettings } from "../../src/options/auto-mute.ts";
import { ElementId } from "../../src/options/elements.ts";
import { fakeStorage } from "../fakes.ts";
import { byId, fakePermissions, fakeStorageEvents, fakeT, loadOptionsPage, type PageWindow, settle } from "../options-page.ts";

let window: PageWindow;

beforeEach(() => {
  window = loadOptionsPage();
});

async function start(stored: Record<string, unknown> = {}, options: { privateAllowed?: boolean; granted?: boolean; os?: string } = {}) {
  const settings = fakeStorage(stored);
  const permissions = fakePermissions({ has: false, granted: options.granted ?? true });
  const onStorageChanged = fakeStorageEvents();
  await initSettings(
    {
      settings,
      onStorageChanged,
      permissions,
      extension: { isAllowedIncognitoAccess: async () => options.privateAllowed ?? true },
      t: fakeT,
    },
    platformDefaults(options.os ?? "linux"),
  );
  return { settings, permissions, onStorageChanged };
}

const checkbox = (key: string) => byId<HTMLInputElement>(key);

async function toggle(key: string): Promise<void> {
  const box = checkbox(key);
  box.checked = !box.checked;
  box.dispatchEvent(new window.Event("change") as unknown as Event);
  await settle();
}

describe("options page: auto-mute settings", () => {
  it("shows the stored settings, with defaults for the rest", async () => {
    await start({ autoMuteNormal: false });
    assert.equal(checkbox(SettingKey.AutoMuteNormal).checked, false);
    assert.equal(checkbox(SettingKey.AutoMutePrivate).checked, DEFAULT_SETTINGS.autoMutePrivate);
  });

  it("leaves the tab menu off by default on macOS only", async () => {
    await start({}, { os: "mac" });
    assert.equal(checkbox(SettingKey.TabMenu).checked, false);
    window = loadOptionsPage();
    await start({}, { os: "win" });
    assert.equal(checkbox(SettingKey.TabMenu).checked, true);
  });

  it("shows a stored tab menu setting on macOS", async () => {
    await start({ tabMenu: true }, { os: "mac" });
    assert.equal(checkbox(SettingKey.TabMenu).checked, true);
  });

  it("saves a changed checkbox", async () => {
    const { settings } = await start();
    await toggle(SettingKey.AutoMuteNormal);
    assert.equal(settings.data.autoMuteNormal, !DEFAULT_SETTINGS.autoMuteNormal);
    assert.equal(byId(ElementId.SettingsError).hidden, true);
  });

  it("disables private-window exceptions while private tabs are not auto-muted", async () => {
    await start({ autoMutePrivate: false });
    assert.equal(checkbox(SettingKey.AutoMuteExclusionsPrivate).disabled, true);
    assert.equal(byId(ElementId.ExclusionsPrivateHint).hidden, false);
    await toggle(SettingKey.AutoMutePrivate);
    assert.equal(checkbox(SettingKey.AutoMuteExclusionsPrivate).disabled, false);
    assert.equal(byId(ElementId.ExclusionsPrivateHint).hidden, true);
  });

  it("points out that nothing is muted with both window types off", async () => {
    await start({ autoMuteNormal: true, autoMutePrivate: false });
    assert.equal(byId(ElementId.AutoMuteOffNote).hidden, true);
    await toggle(SettingKey.AutoMuteNormal);
    assert.equal(byId(ElementId.AutoMuteOffNote).hidden, false);
    assert.equal(checkbox(SettingKey.AutoMuteExclusionsLocalhost).disabled, true);
  });

  it("warns when private tabs are auto-muted but the extension may not run in private windows", async () => {
    await start({ autoMutePrivate: true }, { privateAllowed: false });
    assert.equal(byId(ElementId.PrivateHint).hidden, false);
  });

  it("does not warn about private windows when the extension may run in them", async () => {
    await start({ autoMutePrivate: true }, { privateAllowed: true });
    assert.equal(byId(ElementId.PrivateHint).hidden, true);
  });

  describe("localhost exception", () => {
    it("asks for tab access before turning it on", async () => {
      const { settings, permissions } = await start({ autoMuteExclusionsLocalhost: false });
      await toggle(SettingKey.AutoMuteExclusionsLocalhost);
      assert.equal(permissions.state.requests, 1);
      assert.equal(settings.data.autoMuteExclusionsLocalhost, true);
    });

    it("turns back off, with a note, when tab access is refused", async () => {
      const { settings } = await start({ autoMuteExclusionsLocalhost: false }, { granted: false });
      await toggle(SettingKey.AutoMuteExclusionsLocalhost);
      assert.equal(checkbox(SettingKey.AutoMuteExclusionsLocalhost).checked, false);
      assert.equal(byId(ElementId.LocalhostError).textContent, MessageId.LocalhostPermissionDenied);
      assert.equal(settings.data.autoMuteExclusionsLocalhost, false, "not saved as on");
    });

    it("turns off without asking", async () => {
      const { settings, permissions } = await start({ autoMuteExclusionsLocalhost: true });
      await toggle(SettingKey.AutoMuteExclusionsLocalhost);
      assert.equal(permissions.state.requests, 0);
      assert.equal(settings.data.autoMuteExclusionsLocalhost, false);
    });
  });

  it("reverts a checkbox and explains when saving fails", async () => {
    const { settings } = await start({ autoMuteNormal: true });
    settings.set = async () => {
      throw new Error("quota");
    };
    await toggle(SettingKey.AutoMuteNormal);
    assert.equal(checkbox(SettingKey.AutoMuteNormal).checked, true);
    assert.equal(byId(ElementId.SettingsError).textContent, `${MessageId.SaveFailed}(quota)`);
  });

  it("follows a change made in another options page", async () => {
    const { settings, onStorageChanged } = await start({ autoMuteNormal: true });
    await settings.set({ autoMuteNormal: false });
    onStorageChanged.emit({ autoMuteNormal: { newValue: false } }, "sync");
    await settle();
    assert.equal(checkbox(SettingKey.AutoMuteNormal).checked, false);
  });
});
