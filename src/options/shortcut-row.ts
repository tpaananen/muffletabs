import { Command } from "../lib/commands.ts";
import { MessageId } from "../lib/messages.ts";
import {
  type CommandShortcut,
  findShortcutConflict,
  formatHeldModifiers,
  formatShortcut,
  keyEventToShortcut,
  normaliseShortcut,
} from "../lib/shortcut.ts";
import type { ShortcutsDeps } from "./deps.ts";
import { errorMessage, select, showError } from "./dom.ts";
import { RECORDING_CLASS, RowClass } from "./elements.ts";

export interface Platform {
  os: browser.runtime.PlatformOs;
  isMac: boolean;
}

/** Manifest keys for per-platform suggested shortcuts, by runtime.getPlatformInfo() os. */
const SUGGESTED_KEY_PLATFORMS: Partial<Record<browser.runtime.PlatformOs, string>> = {
  mac: "mac",
  win: "windows",
  linux: "linux",
  android: "android",
  cros: "chromeos",
};

/** The shortcut commands.reset() would restore, read from the manifest. */
function defaultShortcut(runtime: ShortcutsDeps["runtime"], name: string, platform: Platform): string {
  const commands = runtime.getManifest().commands as Record<string, { suggested_key?: Record<string, string | undefined> }> | undefined;
  const suggested = commands?.[name]?.suggested_key;
  const platformKey = SUGGESTED_KEY_PLATFORMS[platform.os];
  return (platformKey && suggested?.[platformKey]) || suggested?.default || "";
}

/** Short names for the commands; the full description, which Firefox's own shortcut page shows, is in a tooltip. */
const COMMAND_TITLES: Partial<Record<string, MessageId>> = {
  [Command.ToggleActiveTab]: MessageId.ShortcutTitleActiveTab,
  [Command.ToggleAllTabs]: MessageId.ShortcutTitleAllTabs,
};

/** What every row of one rendering of the shortcut list shares. */
export interface ShortcutRowContext {
  deps: Pick<ShortcutsDeps, "commands" | "runtime" | "t">;
  /** All commands as shown, to find conflicts. */
  commands: CommandShortcut[];
  platform: Platform;
  /** False while shortcuts are off: they are shown as kept, and changed only after turning them on. */
  editable: boolean;
  /** Redraws the whole list after a change, since another row's conflict or reset/clear button may change with it. */
  rerender: () => Promise<void>;
}

/** Fills in one shortcut row and wires its recording, reset and clear. */
export function bindShortcutRow(row: HTMLTableRowElement, command: CommandShortcut, context: ShortcutRowContext): void {
  const { deps, commands, platform, editable, rerender } = context;
  const { t } = deps;
  const name = command.name ?? "";
  const description = command.description || name;
  const current = command.shortcut ?? "";
  const input = select<HTMLInputElement>(row, `.${RowClass.Shortcut}`);
  const error = select<HTMLElement>(row, `.${RowClass.Error}`);
  const pressNewKey = select<HTMLElement>(row, `.${RowClass.PressNewKey}`);
  const edit = select<HTMLButtonElement>(row, `.${RowClass.Edit}`);
  const reset = select<HTMLButtonElement>(row, `.${RowClass.Reset}`);
  const clear = select<HTMLButtonElement>(row, `.${RowClass.Clear}`);
  const format = (shortcut: string) => formatShortcut(shortcut, platform.isMac);
  const label = (button: HTMLButtonElement, messageId: MessageId) => {
    button.title = t(messageId, description);
    button.setAttribute("aria-label", button.title);
  };

  const titleId = COMMAND_TITLES[name];
  select<HTMLElement>(row, `.${RowClass.Title}`).textContent = titleId ? t(titleId) : description;
  const info = select<HTMLElement>(row, `.${RowClass.Info}`);
  info.setAttribute("aria-label", description);
  info.title = description;
  info.hidden = !titleId;
  error.id = `shortcutError-${name}`;
  input.setAttribute("aria-describedby", error.id);
  input.setAttribute("aria-label", t(MessageId.ShortcutInputLabel, description));
  label(edit, MessageId.ShortcutEditLabel);
  // How recording works, shown in the edit button's tooltip only: the label stays short for screen readers.
  edit.title = `${edit.title}\n${t(MessageId.ShortcutEditHint)}`;
  label(reset, MessageId.ShortcutResetLabel);
  label(clear, MessageId.ShortcutClearLabel);
  // Like Firefox, a changed shortcut offers reset in place of clear.
  const changed =
    normaliseShortcut(current, platform.isMac) !== normaliseShortcut(defaultShortcut(deps.runtime, name, platform), platform.isMac);
  reset.hidden = !changed;
  clear.hidden = changed;
  // While shortcuts are off they are shown as kept, and changed only after turning them on.
  for (const control of [input, edit, reset, clear]) control.disabled = !editable;

  /** Message for a shortcut another command already uses, if any. */
  const conflictWith = (shortcut: string): string | undefined => {
    const other = findShortcutConflict(shortcut, name, commands, platform.isMac);
    return other && t(MessageId.ShortcutConflict, [format(shortcut), other.description || other.name || ""]);
  };
  // Both may already be equal if they were set in Firefox's own shortcut page.
  const existingConflict = conflictWith(current);

  const setRecording = (recording: boolean) => {
    row.classList.toggle(RECORDING_CLASS, recording);
    pressNewKey.hidden = !recording;
    edit.hidden = recording;
  };
  const showCurrent = () => {
    input.value = format(current);
    input.placeholder = t(MessageId.ShortcutNotSet);
    setRecording(false);
    if (existingConflict) {
      showError(error, existingConflict);
    }
  };
  const clearError = () => {
    error.hidden = true;
  };
  const apply = async (shortcut: string, action: () => Promise<void>) => {
    try {
      await action();
      clearError();
      await rerender();
    } catch (e) {
      showError(error, shortcut ? t(MessageId.ShortcutRejected, [format(shortcut), errorMessage(e)]) : errorMessage(e));
    }
  };
  const showHeldModifiers = (event: KeyboardEvent) => {
    input.value = formatHeldModifiers(event, platform.isMac);
  };

  showCurrent();

  edit.addEventListener("click", () => input.focus());
  input.addEventListener("focus", () => {
    input.value = "";
    input.placeholder = "";
    setRecording(true);
    clearError();
  });
  input.addEventListener("blur", showCurrent);
  input.addEventListener("keyup", showHeldModifiers);

  input.addEventListener("keydown", (event) => {
    if (event.key === "Tab") return;
    event.preventDefault();
    if (event.key === "Escape" && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
      input.blur();
      return;
    }
    const result = keyEventToShortcut(event, platform.isMac);
    switch (result.kind) {
      case "incomplete":
        showHeldModifiers(event);
        return;
      case "invalid":
        showError(error, t(result.messageId));
        return;
      case "shortcut": {
        // Keep recording so another combination can be tried.
        const conflict = conflictWith(result.shortcut);
        if (conflict) {
          showError(error, conflict);
          return;
        }
        input.blur();
        void apply(result.shortcut, () => deps.commands.update({ name, shortcut: result.shortcut }));
      }
    }
  });

  reset.addEventListener("click", () => {
    const conflict = conflictWith(defaultShortcut(deps.runtime, name, platform));
    if (conflict) {
      showError(error, conflict);
      return;
    }
    void apply("", () => deps.commands.reset(name));
  });
  clear.addEventListener("click", () => {
    void apply("", () => deps.commands.update({ name, shortcut: "" }));
  });
}
