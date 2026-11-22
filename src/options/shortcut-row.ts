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
import { errorMessage, select, showError } from "../ui/dom.ts";
import type { Translate } from "../ui/i18n.ts";
import type { ShortcutsDeps } from "./deps.ts";
import { RECORDING_CLASS, RowClass } from "./elements.ts";

export interface Platform {
  os: browser.runtime.PlatformOs;
  isMac: boolean;
}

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

/** The controls inside one shortcutRow template. */
interface RowElements {
  /** The command's tbody: its main row and the description row below it. */
  row: HTMLTableSectionElement;
  title: HTMLElement;
  description: HTMLElement;
  descriptionRow: HTMLTableRowElement;
  input: HTMLInputElement;
  error: HTMLElement;
  pressNewKey: HTMLElement;
  edit: HTMLButtonElement;
  reset: HTMLButtonElement;
  clear: HTMLButtonElement;
}

interface RecordingOptions {
  current: string;
  platform: Platform;
  t: Translate;
  /** Message for a shortcut another command already uses, if any. */
  conflictWith: (shortcut: string) => string | undefined;
  /** Saves a recorded shortcut no other command uses. */
  onRecorded: (shortcut: string) => void;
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

/** Whether two shortcuts are the same key combination, however they are written. */
function sameShortcut(a: string, b: string, platform: Platform): boolean {
  return normaliseShortcut(a, platform.isMac) === normaliseShortcut(b, platform.isMac);
}

/** Short names for the commands, in place of the manifest's description that Firefox's own shortcut page shows. */
const COMMAND_TITLES: Partial<Record<string, MessageId>> = {
  [Command.ToggleAllTabs]: MessageId.ShortcutTitleAllTabs,
};

/**
 * What the commands do, shown under their short names. Longer than the manifest's description, which stays
 * short since Firefox's shortcut page, the conflict messages and the controls' labels use it too.
 */
const COMMAND_DESCRIPTIONS: Partial<Record<string, MessageId>> = {
  [Command.ToggleAllTabs]: MessageId.ShortcutDescriptionAllTabs,
};

function queryRowElements(row: HTMLTableSectionElement): RowElements {
  return {
    row,
    title: select(row, `.${RowClass.Title}`),
    description: select(row, `.${RowClass.Description}`),
    descriptionRow: select(row, `.${RowClass.DescriptionRow}`),
    input: select(row, `.${RowClass.Shortcut}`),
    error: select(row, `.${RowClass.Error}`),
    pressNewKey: select(row, `.${RowClass.PressNewKey}`),
    edit: select(row, `.${RowClass.Edit}`),
    reset: select(row, `.${RowClass.Reset}`),
    clear: select(row, `.${RowClass.Clear}`),
  };
}

/** Names the command in the row's title, the description below it and every control's label. */
function labelRow(els: RowElements, name: string, description: string, t: Translate): void {
  const titleId = COMMAND_TITLES[name];
  els.title.textContent = titleId ? t(titleId) : description;
  // A command without a short name already shows its description as the title.
  const descriptionId = COMMAND_DESCRIPTIONS[name];
  els.description.textContent = descriptionId ? t(descriptionId) : description;
  els.descriptionRow.hidden = !titleId;
  els.description.id = `shortcutDescription-${name}`;

  els.error.id = `shortcutError-${name}`;
  const describedBy = titleId ? [els.description.id, els.error.id] : [els.error.id];
  els.input.setAttribute("aria-describedby", describedBy.join(" "));
  els.input.setAttribute("aria-label", t(MessageId.ShortcutInputLabel, description));

  const editLabel = t(MessageId.ShortcutEditLabel, description);
  els.edit.setAttribute("aria-label", editLabel);
  // How recording works, shown in the tooltip only: the label stays short for screen readers.
  els.edit.title = `${editLabel}\n${t(MessageId.ShortcutEditHint)}`;
  for (const [button, messageId] of [
    [els.reset, MessageId.ShortcutResetLabel],
    [els.clear, MessageId.ShortcutClearLabel],
  ] as const) {
    button.title = t(messageId, description);
    button.setAttribute("aria-label", button.title);
  }
}

/** Like Firefox, a changed shortcut offers reset in place of clear. */
function showResetOrClear(els: RowElements, changed: boolean): void {
  els.reset.hidden = !changed;
  els.clear.hidden = changed;
}

function setEditable(els: RowElements, editable: boolean): void {
  for (const control of [els.input, els.edit, els.reset, els.clear]) control.disabled = !editable;
}

/** Escape with no modifiers stops recording; with modifiers it may be part of a shortcut. */
function isPlainEscape(event: KeyboardEvent): boolean {
  return event.key === "Escape" && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
}

/**
 * The edit button starts recording a new shortcut, like Firefox's own shortcut page: the field
 * shows the held modifiers until a key completes one, which is saved unless another command uses
 * it. Leaving the field, or Escape, stops recording and shows the current shortcut again. The
 * field is read-only otherwise: focusing it does not record.
 */
function bindRecording(els: RowElements, options: RecordingOptions): void {
  const { current, platform, t, conflictWith, onRecorded } = options;
  const { row, input, error, pressNewKey, edit } = els;
  // Both may already be equal if they were set in Firefox's own shortcut page.
  const existingConflict = conflictWith(current);
  let recording = false;

  const setRecording = (value: boolean) => {
    recording = value;
    row.classList.toggle(RECORDING_CLASS, value);
    pressNewKey.hidden = !value;
    edit.hidden = value;
  };
  const startRecording = () => {
    input.value = "";
    input.placeholder = "";
    setRecording(true);
    error.hidden = true;
  };
  const stopRecording = () => {
    input.value = formatShortcut(current, platform.isMac);
    input.placeholder = t(MessageId.ShortcutNotSet);
    setRecording(false);
    // An error about the keys just tried no longer applies once the current shortcut is back.
    if (existingConflict) showError(error, existingConflict);
    else error.hidden = true;
  };
  const showHeldModifiers = (event: KeyboardEvent) => {
    if (recording) input.value = formatHeldModifiers(event, platform.isMac);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (!recording || event.key === "Tab") return;
    event.preventDefault();
    if (isPlainEscape(event)) {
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
        const conflict = conflictWith(result.shortcut);
        if (conflict) {
          // Keep recording so another combination can be tried.
          showError(error, conflict);
          return;
        }
        input.blur();
        onRecorded(result.shortcut);
      }
    }
  };

  stopRecording();
  edit.addEventListener("click", () => {
    startRecording();
    input.focus();
  });
  // Tabbing through the field must not wipe an error shown for the shortcut, so only recording stops.
  input.addEventListener("blur", () => {
    if (recording) stopRecording();
  });
  input.addEventListener("keyup", showHeldModifiers);
  input.addEventListener("keydown", onKeyDown);
}

/** Fills in one shortcut row and wires its recording, reset and clear. */
export function bindShortcutRow(row: HTMLTableSectionElement, command: CommandShortcut, context: ShortcutRowContext): void {
  const { deps, commands, platform, editable, rerender } = context;
  const { t } = deps;
  const els = queryRowElements(row);
  const name = command.name ?? "";
  const description = command.description || name;
  const current = command.shortcut ?? "";
  const suggested = defaultShortcut(deps.runtime, name, platform);
  const format = (shortcut: string) => formatShortcut(shortcut, platform.isMac);

  const conflictWith = (shortcut: string): string | undefined => {
    const other = findShortcutConflict(shortcut, name, commands, platform.isMac);
    return other && t(MessageId.ShortcutConflict, [format(shortcut), other.description || other.name || ""]);
  };
  /** Runs a change and redraws the list, or explains why Firefox refused the `attempted` shortcut. */
  const save = async (change: () => Promise<void>, attempted?: string) => {
    try {
      await change();
      els.error.hidden = true;
      await rerender();
    } catch (e) {
      showError(els.error, attempted ? t(MessageId.ShortcutRejected, [format(attempted), errorMessage(e)]) : errorMessage(e));
    }
  };

  labelRow(els, name, description, t);
  showResetOrClear(els, !sameShortcut(current, suggested, platform));
  setEditable(els, editable);

  bindRecording(els, {
    current,
    platform,
    t,
    conflictWith,
    onRecorded: (shortcut) => void save(() => deps.commands.update({ name, shortcut }), shortcut),
  });
  els.reset.addEventListener("click", () => {
    const conflict = conflictWith(suggested);
    if (conflict) {
      showError(els.error, conflict);
      return;
    }
    void save(() => deps.commands.reset(name));
  });
  els.clear.addEventListener("click", () => {
    void save(() => deps.commands.update({ name, shortcut: "" }));
  });
}
