import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { Command } from "../../src/lib/commands.ts";
import { MessageId } from "../../src/lib/messages.ts";
import type { CommandShortcut, ModifierKeys } from "../../src/lib/shortcut.ts";
import { ShortcutStorageKey } from "../../src/lib/shortcut-toggle.ts";
import type { ShortcutsDeps } from "../../src/options/deps.ts";
import { ElementId, RECORDING_CLASS, RowClass } from "../../src/options/elements.ts";
import type { Platform } from "../../src/options/shortcut-row.ts";
import { initShortcuts } from "../../src/options/shortcuts.ts";
import { fakeStorage } from "../fakes.ts";
import { byId, fakeEvent, fakeStorageEvents, fakeT, loadOptionsPage, type PageWindow, settle } from "../options-page.ts";

interface StartOptions {
  enabled?: boolean;
  saved?: Record<string, string>;
  platform?: Platform;
  rejects?: Set<string>;
}

/** A second command, so conflicts between commands and commands without a short name can be tested. */
const OTHER = "other-command";
const ALL = Command.ToggleAllTabs;
const OTHER_DESCRIPTION = "Do something else";
const ALL_DESCRIPTION = "Mute or unmute all tabs";

/** The suggested shortcuts, which commands.reset() restores; the add-on's own is the manifest's. */
const SUGGESTED: Record<string, Record<string, string>> = {
  [OTHER]: { default: "Alt+K" },
  [ALL]: { default: "Alt+Shift+M", mac: "Command+Shift+M" },
};

const LINUX: Platform = { os: "linux", isMac: false };
const MAC: Platform = { os: "mac", isMac: true };

let window: PageWindow;

beforeEach(() => {
  window = loadOptionsPage();
});

/** Firefox's commands: update() rejects shortcuts listed in `rejects`, reset() restores the suggested one. */
function fakeCommands(shortcuts: Record<string, string>, platform: Platform, rejects = new Set<string>()) {
  const commands: CommandShortcut[] = [
    { name: OTHER, description: OTHER_DESCRIPTION, shortcut: shortcuts[OTHER] ?? "" },
    { name: ALL, description: ALL_DESCRIPTION, shortcut: shortcuts[ALL] ?? "" },
  ];
  const find = (name: string) => {
    const command = commands.find((c) => c.name === name);
    if (!command) throw new Error(`No command ${name}`);
    return command;
  };
  const onChanged = fakeEvent<() => void>();
  return {
    list: commands,
    updates: [] as { name: string; shortcut: string }[],
    onChanged,
    async getAll() {
      return commands.map((command) => ({ ...command }));
    },
    async update(detail: { name: string; shortcut: string }) {
      if (rejects.has(detail.shortcut)) throw new Error("Invalid shortcut");
      this.updates.push(detail);
      find(detail.name).shortcut = detail.shortcut;
    },
    async reset(name: string) {
      const suggested = SUGGESTED[name];
      find(name).shortcut = (platform.isMac && suggested?.mac) || suggested?.default || "";
    },
  };
}

async function start(shortcuts: Record<string, string>, options: StartOptions = {}) {
  const platform = options.platform ?? LINUX;
  const commands = fakeCommands(shortcuts, platform, options.rejects);
  const local = fakeStorage({
    [ShortcutStorageKey.Enabled]: options.enabled ?? true,
    ...(options.saved && { [ShortcutStorageKey.Saved]: options.saved }),
  });
  const onStorageChanged = fakeStorageEvents();
  const deps: ShortcutsDeps = {
    commands,
    local,
    runtime: {
      getManifest: () => ({
        commands: Object.fromEntries(Object.entries(SUGGESTED).map(([name, suggested_key]) => [name, { suggested_key }])),
      }),
    },
    onStorageChanged,
    t: fakeT,
  };
  await initShortcuts(deps, platform);
  return { commands, local, onStorageChanged };
}

/** The tbody of a command, found by its position in the fake's list. */
function row(name: string): HTMLTableSectionElement {
  const index = [OTHER, ALL].indexOf(name as typeof OTHER);
  const tbody = byId(ElementId.ShortcutList).querySelectorAll("tbody")[index];
  if (!tbody) throw new Error(`No row for ${name}`);
  return tbody as HTMLTableSectionElement;
}

function part<T extends HTMLElement>(name: string, className: string): T {
  const element = row(name).querySelector<T>(`.${className}`);
  if (!element) throw new Error(`No .${className} in the row of ${name}`);
  return element;
}

const input = (name: string) => part<HTMLInputElement>(name, RowClass.Shortcut);
const error = (name: string) => part(name, RowClass.Error);
const button = (name: string, className: string) => part<HTMLButtonElement>(name, className);

/** Presses a key in a command's shortcut field, the way recording sees it. */
async function press(name: string, code: string, modifiers: Partial<ModifierKeys> = {}) {
  const key = /^Key([A-Z])$/.exec(code)?.[1]?.toLowerCase() ?? code;
  input(name).dispatchEvent(new window.KeyboardEvent("keydown", { key, code, cancelable: true, ...modifiers }) as unknown as Event);
  await settle();
}

async function startRecording(name: string): Promise<void> {
  button(name, RowClass.Edit).click();
  await settle();
}

describe("options page: shortcuts", () => {
  describe("list", () => {
    it("shows each command by its short name, with a longer description below it", async () => {
      await start({ [OTHER]: "Alt+K", [ALL]: "Alt+Shift+M" });
      assert.equal(byId(ElementId.ShortcutList).querySelectorAll("tbody").length, 2);
      assert.equal(part(ALL, RowClass.Title).textContent, MessageId.ShortcutTitleAllTabs);
      assert.equal(part(ALL, RowClass.Description).textContent, MessageId.ShortcutDescriptionAllTabs);
      assert.equal(part(ALL, RowClass.DescriptionRow).hidden, false);
      assert.equal(input(ALL).getAttribute("aria-describedby"), `${part(ALL, RowClass.Description).id} ${error(ALL).id}`);
    });

    it("shows a command without a short name by its description, with nothing below it", async () => {
      await start({ [OTHER]: "Alt+K", [ALL]: "Alt+Shift+M" });
      assert.equal(part(OTHER, RowClass.Title).textContent, OTHER_DESCRIPTION);
      assert.equal(part(OTHER, RowClass.DescriptionRow).hidden, true);
    });

    it("names the command in each control's label", async () => {
      await start({ [OTHER]: "Alt+K" });
      assert.equal(input(OTHER).getAttribute("aria-label"), `${MessageId.ShortcutInputLabel}(${OTHER_DESCRIPTION})`);
      assert.equal(button(OTHER, RowClass.Edit).getAttribute("aria-label"), `${MessageId.ShortcutEditLabel}(${OTHER_DESCRIPTION})`);
      assert.equal(button(OTHER, RowClass.Clear).getAttribute("aria-label"), `${MessageId.ShortcutClearLabel}(${OTHER_DESCRIPTION})`);
      assert.equal(input(OTHER).getAttribute("aria-describedby"), error(OTHER).id);
    });

    it("shows shortcuts like Firefox does on each platform", async () => {
      await start({ [ALL]: "Alt+Shift+K" });
      assert.equal(input(ALL).value, "Alt+Shift+K");
      loadOptionsPage();
      await start({ [ALL]: "Alt+Shift+K" }, { platform: MAC });
      assert.equal(input(ALL).value, "⌥⇧K");
    });

    it("shows a placeholder for a command without a shortcut", async () => {
      await start({});
      assert.equal(input(OTHER).value, "");
      assert.equal(input(OTHER).placeholder, MessageId.ShortcutNotSet);
    });

    it("offers clear for a default shortcut and reset for a changed one", async () => {
      await start({ [OTHER]: "Alt+K", [ALL]: "Ctrl+Shift+M" });
      assert.equal(button(OTHER, RowClass.Clear).hidden, false);
      assert.equal(button(OTHER, RowClass.Reset).hidden, true);
      assert.equal(button(ALL, RowClass.Clear).hidden, true);
      assert.equal(button(ALL, RowClass.Reset).hidden, false);
    });

    it("compares with the platform's own suggested shortcut", async () => {
      await start({ [ALL]: "Command+Shift+M" }, { platform: MAC });
      assert.equal(button(ALL, RowClass.Reset).hidden, true, "the mac default");
    });

    it("points out two commands that already share a shortcut", async () => {
      await start({ [OTHER]: "Alt+K", [ALL]: "Alt+K" });
      assert.equal(error(OTHER).hidden, false);
      assert.equal(error(OTHER).textContent, `${MessageId.ShortcutConflict}(Alt+K|${ALL_DESCRIPTION})`);
    });
  });

  describe("recording", () => {
    it("starts with the edit button: the field empties and asks for a key", async () => {
      await start({ [OTHER]: "Alt+K" });
      await startRecording(OTHER);
      assert.equal(input(OTHER).value, "");
      assert.equal(row(OTHER).classList.contains(RECORDING_CLASS), true);
      assert.equal(part(OTHER, RowClass.PressNewKey).hidden, false);
      assert.equal(button(OTHER, RowClass.Edit).hidden, true);
    });

    it("shows held modifiers until a key completes the shortcut", async () => {
      await start({ [OTHER]: "Alt+K" });
      await startRecording(OTHER);
      await press(OTHER, "ControlLeft", { ctrlKey: true });
      assert.equal(input(OTHER).value, "Ctrl+");
    });

    it("saves a new shortcut and shows it", async () => {
      const { commands } = await start({ [OTHER]: "Alt+K" });
      await startRecording(OTHER);
      await press(OTHER, "KeyM", { ctrlKey: true, shiftKey: true });
      assert.deepEqual(commands.updates, [{ name: OTHER, shortcut: "Ctrl+Shift+M" }]);
      assert.equal(input(OTHER).value, "Ctrl+Shift+M");
      assert.equal(row(OTHER).classList.contains(RECORDING_CLASS), false);
      assert.equal(button(OTHER, RowClass.Reset).hidden, false, "now differs from the default");
    });

    it("explains a key that cannot be a shortcut and keeps recording", async () => {
      const { commands } = await start({ [OTHER]: "Alt+K" });
      await startRecording(OTHER);
      await press(OTHER, "KeyM");
      assert.equal(error(OTHER).textContent, MessageId.ShortcutNeedModifier);
      assert.equal(row(OTHER).classList.contains(RECORDING_CLASS), true);
      assert.deepEqual(commands.updates, []);
    });

    it("asks for the Mac modifiers on a Mac", async () => {
      await start({ [OTHER]: "Alt+K" }, { platform: MAC });
      await startRecording(OTHER);
      await press(OTHER, "KeyM");
      assert.equal(error(OTHER).textContent, MessageId.ShortcutNeedModifierMac);
    });

    it("refuses a shortcut another command uses, and keeps recording", async () => {
      const { commands } = await start({ [OTHER]: "Alt+K", [ALL]: "Alt+Shift+K" });
      await startRecording(OTHER);
      await press(OTHER, "KeyK", { altKey: true, shiftKey: true });
      assert.equal(error(OTHER).textContent, `${MessageId.ShortcutConflict}(Alt+Shift+K|${ALL_DESCRIPTION})`);
      assert.equal(row(OTHER).classList.contains(RECORDING_CLASS), true);
      assert.deepEqual(commands.updates, []);
    });

    it("explains a shortcut Firefox rejects", async () => {
      await start({ [OTHER]: "Alt+K" }, { rejects: new Set(["Ctrl+M"]) });
      await startRecording(OTHER);
      await press(OTHER, "KeyM", { ctrlKey: true });
      assert.equal(error(OTHER).textContent, `${MessageId.ShortcutRejected}(Ctrl+M|Invalid shortcut)`);
    });

    it("stops with Escape and keeps the shortcut", async () => {
      const { commands } = await start({ [OTHER]: "Alt+K" });
      await startRecording(OTHER);
      await press(OTHER, "Escape");
      assert.equal(row(OTHER).classList.contains(RECORDING_CLASS), false);
      assert.equal(input(OTHER).value, "Alt+K");
      assert.deepEqual(commands.updates, []);
    });

    it("drops the error about the tried keys when recording stops with Escape", async () => {
      await start({ [OTHER]: "Alt+K", [ALL]: "Alt+Shift+K" });
      await startRecording(OTHER);
      await press(OTHER, "KeyK", { altKey: true, shiftKey: true });
      assert.equal(error(OTHER).hidden, false);
      await press(OTHER, "Escape");
      assert.equal(error(OTHER).hidden, true);
      assert.equal(input(OTHER).value, "Alt+K");
    });

    it("drops the error about the tried keys when the field loses focus", async () => {
      await start({ [OTHER]: "Alt+K" });
      await startRecording(OTHER);
      await press(OTHER, "KeyM");
      assert.equal(error(OTHER).hidden, false);
      input(OTHER).blur();
      assert.equal(error(OTHER).hidden, true);
    });

    it("still points out a shared shortcut after recording stops", async () => {
      await start({ [OTHER]: "Alt+K", [ALL]: "Alt+K" });
      await startRecording(OTHER);
      await press(OTHER, "Escape");
      assert.equal(error(OTHER).hidden, false);
      assert.equal(error(OTHER).textContent, `${MessageId.ShortcutConflict}(Alt+K|${ALL_DESCRIPTION})`);
    });

    it("does not record when the field is only focused, and ignores keys pressed in it", async () => {
      const { commands } = await start({ [OTHER]: "Alt+K" });
      input(OTHER).focus();
      await settle();
      assert.equal(input(OTHER).value, "Alt+K");
      assert.equal(row(OTHER).classList.contains(RECORDING_CLASS), false);
      assert.equal(button(OTHER, RowClass.Edit).hidden, false);
      const event = new window.KeyboardEvent("keydown", { key: "m", code: "KeyM", ctrlKey: true, cancelable: true });
      input(OTHER).dispatchEvent(event as unknown as Event);
      await settle();
      assert.equal(event.defaultPrevented, false);
      assert.deepEqual(commands.updates, []);
      assert.equal(input(OTHER).value, "Alt+K");
    });

    it("keeps the warning about a shared shortcut when the field is only focused and left", async () => {
      await start({ [OTHER]: "Alt+K", [ALL]: "Alt+K" });
      input(OTHER).focus();
      input(OTHER).blur();
      assert.equal(error(OTHER).hidden, false);
    });

    it("leaves Tab to move focus", async () => {
      await start({ [OTHER]: "Alt+K" });
      await startRecording(OTHER);
      const event = new window.KeyboardEvent("keydown", { key: "Tab", code: "Tab", cancelable: true });
      input(OTHER).dispatchEvent(event as unknown as Event);
      assert.equal(event.defaultPrevented, false);
    });
  });

  describe("clear and reset", () => {
    it("clears a shortcut", async () => {
      const { commands } = await start({ [OTHER]: "Alt+K" });
      button(OTHER, RowClass.Clear).click();
      await settle();
      assert.deepEqual(commands.updates, [{ name: OTHER, shortcut: "" }]);
      assert.equal(input(OTHER).value, "");
    });

    it("explains when Firefox refuses to clear a shortcut", async () => {
      await start({ [OTHER]: "Alt+K" }, { rejects: new Set([""]) });
      button(OTHER, RowClass.Clear).click();
      await settle();
      assert.equal(error(OTHER).hidden, false);
      assert.equal(error(OTHER).textContent, "Invalid shortcut");
      assert.equal(input(OTHER).value, "Alt+K");
    });

    it("resets a changed shortcut to the suggested one", async () => {
      await start({ [OTHER]: "Ctrl+Shift+M" });
      button(OTHER, RowClass.Reset).click();
      await settle();
      assert.equal(input(OTHER).value, "Alt+K");
      assert.equal(button(OTHER, RowClass.Clear).hidden, false);
    });

    it("does not reset to a shortcut another command now uses", async () => {
      const { commands } = await start({ [OTHER]: "Ctrl+Shift+M", [ALL]: "Alt+K" });
      button(OTHER, RowClass.Reset).click();
      await settle();
      assert.equal(error(OTHER).textContent, `${MessageId.ShortcutConflict}(Alt+K|${ALL_DESCRIPTION})`);
      assert.equal(commands.list[0]?.shortcut, "Ctrl+Shift+M");
    });
  });

  describe("turning shortcuts on and off", () => {
    it("while off, shows the kept shortcuts read-only", async () => {
      await start({}, { enabled: false, saved: { [OTHER]: "Alt+K", [ALL]: "Ctrl+Shift+M" } });
      assert.equal(byId<HTMLInputElement>(ElementId.ShortcutsEnabled).checked, false);
      assert.equal(input(OTHER).value, "Alt+K");
      assert.equal(input(ALL).value, "Ctrl+Shift+M");
      for (const className of [RowClass.Shortcut, RowClass.Edit, RowClass.Reset, RowClass.Clear]) {
        assert.equal(part<HTMLButtonElement>(OTHER, className).disabled, true, className);
      }
    });

    it("turning off keeps the shortcuts and clears them in Firefox; turning on restores them", async () => {
      const { commands, local } = await start({ [OTHER]: "Alt+K", [ALL]: "Ctrl+Shift+M" });
      const checkbox = byId<HTMLInputElement>(ElementId.ShortcutsEnabled);

      checkbox.checked = false;
      checkbox.dispatchEvent(new window.Event("change") as unknown as Event);
      await settle();
      assert.deepEqual(
        commands.list.map((c) => c.shortcut),
        ["", ""],
      );
      assert.deepEqual(local.data[ShortcutStorageKey.Saved], { [OTHER]: "Alt+K", [ALL]: "Ctrl+Shift+M" });
      assert.equal(input(ALL).value, "Ctrl+Shift+M", "shown as kept");
      assert.equal(input(ALL).disabled, true);

      checkbox.checked = true;
      checkbox.dispatchEvent(new window.Event("change") as unknown as Event);
      await settle();
      assert.deepEqual(
        commands.list.map((c) => c.shortcut),
        ["Alt+K", "Ctrl+Shift+M"],
      );
      assert.equal(input(ALL).disabled, false);
    });

    it("explains a failed switch and shows the actual state", async () => {
      const { local } = await start({ [OTHER]: "Alt+K" });
      local.set = async () => {
        throw new Error("quota");
      };
      const checkbox = byId<HTMLInputElement>(ElementId.ShortcutsEnabled);
      checkbox.checked = false;
      checkbox.dispatchEvent(new window.Event("change") as unknown as Event);
      await settle();
      assert.equal(byId(ElementId.ShortcutsEnabledError).textContent, `${MessageId.SaveFailed}(quota)`);
      assert.equal(checkbox.checked, true);
    });
  });

  describe("following changes elsewhere", () => {
    it("follows a shortcut changed in Firefox's own shortcut page", async () => {
      const { commands } = await start({ [OTHER]: "Alt+K" });
      const first = commands.list[0];
      assert.ok(first);
      first.shortcut = "Ctrl+Shift+Y";
      commands.onChanged.emit();
      await settle();
      assert.equal(input(OTHER).value, "Ctrl+Shift+Y");
    });

    it("follows shortcuts turned off in another options page, and ignores other keys", async () => {
      const { local, onStorageChanged } = await start({ [OTHER]: "Alt+K" });
      await local.set({ [ShortcutStorageKey.Enabled]: false, [ShortcutStorageKey.Saved]: { [OTHER]: "Alt+K" } });

      onStorageChanged.emit({ unrelated: { newValue: 1 } }, "local");
      await settle();
      assert.equal(byId<HTMLInputElement>(ElementId.ShortcutsEnabled).checked, true);

      onStorageChanged.emit({ [ShortcutStorageKey.Enabled]: { newValue: false } }, "local");
      await settle();
      assert.equal(byId<HTMLInputElement>(ElementId.ShortcutsEnabled).checked, false);
    });
  });
});
