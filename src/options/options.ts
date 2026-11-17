import {
  isLook,
  LOOK_AREA,
  LOOK_KEY,
  Look,
  lookForAutomatic,
  type ResolvedLook,
  readLook,
  resolveLook,
  saveLook,
} from "../lib/appearance.ts";
import { Command } from "../lib/commands.ts";
import { ExclusionKind, parseExclusion, SortDirection, sortExclusions } from "../lib/exclusions.ts";
import { MessageId } from "../lib/messages.ts";
import { toUnicodeHost } from "../lib/punycode.ts";
import {
  BOOLEAN_SETTING_KEYS,
  type BooleanSettingKey,
  getSettings,
  SETTINGS_AREA,
  SettingKey,
  type Settings,
  saveSettings,
} from "../lib/settings.ts";
import {
  type CommandShortcut,
  findShortcutConflict,
  formatHeldModifiers,
  formatShortcut,
  keyEventToShortcut,
  normaliseShortcut,
} from "../lib/shortcut.ts";
import {
  areShortcutsEnabled,
  readSavedShortcuts,
  SHORTCUTS_AREA,
  ShortcutStorageKey,
  type ShortcutToggleDeps,
  setShortcutsEnabled,
} from "../lib/shortcut-toggle.ts";
import { shortenMiddle } from "../lib/shorten.ts";
import { createQueue } from "../lib/tracked-tabs.ts";
import { ElementId, RECORDING_CLASS, RowClass, VISUALLY_HIDDEN_CLASS } from "./elements.ts";

const settingsStorage = browser.storage.sync;

// --- Look ---

/** Remembers the last look shown, so the page opens in it before the storage and version reads finish. */
const LOOK_CACHE_KEY = "resolvedLook";

function showLook(look: ResolvedLook): void {
  document.documentElement.dataset.look = look;
  try {
    localStorage.setItem(LOOK_CACHE_KEY, look);
  } catch {
    // Without site data the page still works; it may only open in the wrong look for a moment.
  }
}

/** Runs before anything else on the page, so it never paints in the wrong look. */
function showCachedLook(): void {
  try {
    const cached = localStorage.getItem(LOOK_CACHE_KEY);
    if (cached === Look.Classic || cached === Look.Nova) {
      document.documentElement.dataset.look = cached;
    }
  } catch {
    // See showLook().
  }
}

showCachedLook();

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

/** querySelector() for elements the page's own markup guarantees. */
function select<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing element ${selector}`);
  return element;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function showError(element: HTMLElement, message: string): void {
  element.textContent = message;
  element.hidden = false;
}

// --- Localisation ---

/** Looks up any text, e.g. one named in the page's data-i18n* attributes. */
function getText(name: string, substitutions?: string | string[]): string {
  return browser.i18n.getMessage(name, substitutions) || name;
}

/** Translates a text the code names; the name `t` follows the common i18n convention. */
function t(name: MessageId, substitutions?: string | string[]): string {
  return getText(name, substitutions);
}

/** Private-use character that marks where a data-i18n-code value goes. */
const CODE_MARK = "\uE000";

/** Fills in texts named by data-i18n* attributes, including inside templates. */
function localize(root: ParentNode): void {
  for (const element of root.querySelectorAll<HTMLElement>("[data-i18n]")) {
    const name = element.dataset.i18n ?? "";
    const codes = element.dataset.i18nCode?.split("|");
    if (!codes) {
      element.textContent = getText(name);
      continue;
    }
    // Substitutions are shown as <code>: odd parts of the split are their indexes.
    const parts = getText(
      name,
      codes.map((_, i) => `${CODE_MARK}${i}${CODE_MARK}`),
    ).split(CODE_MARK);
    element.replaceChildren(
      ...parts.map((part, i) => {
        if (i % 2 === 0) return part;
        const code = document.createElement("code");
        code.textContent = codes[Number(part)] ?? "";
        return code;
      }),
    );
  }
  for (const element of root.querySelectorAll<HTMLElement>("[data-i18n-placeholder]")) {
    element.setAttribute("placeholder", getText(element.dataset.i18nPlaceholder ?? ""));
  }
  for (const element of root.querySelectorAll<HTMLElement>("[data-i18n-aria-label]")) {
    element.setAttribute("aria-label", getText(element.dataset.i18nAriaLabel ?? ""));
  }
  for (const element of root.querySelectorAll<HTMLElement>("[data-i18n-title]")) {
    element.title = getText(element.dataset.i18nTitle ?? "");
  }
  for (const template of root.querySelectorAll("template")) {
    localize(template.content);
  }
}

// --- Auto-mute settings ---

/** Exclusions need tab addresses, which only this optional permission reports. */
const TABS_PERMISSION: browser.permissions.Permissions = { permissions: ["tabs"] };

function showBooleanSettings(settings: Pick<Settings, BooleanSettingKey>): void {
  for (const key of BOOLEAN_SETTING_KEYS) {
    byId<HTMLInputElement>(key).checked = settings[key];
  }
  updateDependentSettings();
}

/**
 * Exclusions in private windows can only be changed while private tabs are auto-muted, and the localhost
 * exception while any tabs are. With both window types off nothing is muted, which the page points out.
 */
function updateDependentSettings(): void {
  const normalOn = byId<HTMLInputElement>(SettingKey.AutoMuteNormal).checked;
  const privateOn = byId<HTMLInputElement>(SettingKey.AutoMutePrivate).checked;
  const anyOn = normalOn || privateOn;
  byId(ElementId.PrivateHint).hidden = !privateOn || privateAllowed;
  byId<HTMLInputElement>(SettingKey.AutoMuteExclusionsPrivate).disabled = !privateOn;
  byId(ElementId.ExclusionsPrivateHint).hidden = privateOn;
  byId<HTMLInputElement>(SettingKey.AutoMuteExclusionsLocalhost).disabled = !anyOn;
  byId(ElementId.AutoMuteOffNote).hidden = anyOn;
}

/**
 * Whether the extension may run in private windows. Changing that in Add-ons Manager restarts the
 * extension, which reloads this page, so reading it once is enough.
 */
let privateAllowed = true;

async function initSettings(): Promise<void> {
  privateAllowed = await browser.extension.isAllowedIncognitoAccess();
  showBooleanSettings(await getSettings(settingsStorage));
  for (const key of BOOLEAN_SETTING_KEYS) {
    const checkbox = byId<HTMLInputElement>(key);
    const isLocalhost = key === SettingKey.AutoMuteExclusionsLocalhost;
    // Shown next to the checkbox, which for localhost is in the exceptions section.
    const error = byId<HTMLElement>(isLocalhost ? ElementId.LocalhostError : ElementId.SettingsError);
    checkbox.addEventListener("change", () => {
      const value = checkbox.checked;
      const revert = (message: string) => {
        checkbox.checked = !value;
        updateDependentSettings();
        showError(error, message);
      };
      updateDependentSettings();
      // Like any exception, localhost needs tab addresses. The request must start before any await so it still
      // counts as a user action.
      const permission = isLocalhost && value ? browser.permissions.request(TABS_PERMISSION) : Promise.resolve(true);
      permission
        .then(async (granted) => {
          if (!granted) {
            revert(t(MessageId.LocalhostPermissionDenied));
            return;
          }
          await saveSettings(settingsStorage, { [key]: value });
          error.hidden = true;
        })
        .catch((e: unknown) => revert(t(MessageId.SaveFailed, errorMessage(e))));
    });
  }
}

// --- Auto-mute exclusions ---

// Edits run one at a time, so two quick clicks cannot both start from the same
// list and the second write cannot bring back what the first removed.
const enqueueEdit = createQueue();

async function readExclusions(): Promise<string[]> {
  return (await getSettings(settingsStorage)).autoMuteExclusions;
}

function editExclusions(change: (current: string[]) => string[]): Promise<void> {
  return enqueueEdit(async () => {
    const current = await readExclusions();
    const next = change(current);
    if (next !== current) {
      await saveSettings(settingsStorage, { autoMuteExclusions: next });
    }
    await renderExclusions();
  });
}

/** Longest pattern shown in full; about what fits the table's Website column, see options.css. */
const PATTERN_MAX_LENGTH = 56;

/** Order of the exceptions table, toggled by its Website header; A to Z when the page opens. */
let exclusionSort: SortDirection = SortDirection.Ascending;

/**
 * Shows a pattern on one line, as `display`. A long one loses its middle, so
 * its start and end stay readable; the full pattern is in the tooltip and for
 * screen readers.
 */
function showPattern(element: HTMLElement, display: string): void {
  const short = shortenMiddle(display, PATTERN_MAX_LENGTH);
  if (short === display) {
    element.textContent = display;
    return;
  }
  const visible = document.createElement("span");
  visible.textContent = short;
  visible.setAttribute("aria-hidden", "true");
  const full = document.createElement("span");
  full.textContent = display;
  full.className = VISUALLY_HIDDEN_CLASS;
  element.replaceChildren(visible, full);
  element.title = display;
}

/**
 * Shows a check for a plain ASCII domain, or an info icon for an
 * internationalised one, whose tooltip gives the stored ASCII form: that tells
 * apart look-alike letters from different scripts.
 */
function showDomainNote(row: ParentNode, pattern: string, display: string): void {
  if (display === pattern) {
    select<HTMLElement>(row, `.${RowClass.AsciiNote}`).hidden = false;
    return;
  }
  const idnNote = select<HTMLElement>(row, `.${RowClass.IdnNote}`);
  const note = t(MessageId.ExclusionIdnNote, pattern);
  idnNote.setAttribute("aria-label", note);
  idnNote.title = note;
  idnNote.hidden = false;
}

async function renderExclusions(): Promise<void> {
  const settings = await getSettings(settingsStorage);
  const patterns = settings.autoMuteExclusions;
  const list = byId<HTMLTableSectionElement>(ElementId.ExclusionList);
  const template = byId<HTMLTemplateElement>(ElementId.ExclusionRow);
  const error = byId<HTMLElement>(ElementId.ExclusionError);

  byId(ElementId.ExclusionSortHeader).setAttribute("aria-sort", exclusionSort);
  list.replaceChildren();
  for (const pattern of sortExclusions(patterns, exclusionSort)) {
    const row = template.content.cloneNode(true) as DocumentFragment;
    const display = toUnicodeHost(pattern);
    showDomainNote(row, pattern, display);
    showPattern(select<HTMLElement>(row, `.${RowClass.Pattern}`), display);
    const remove = select<HTMLButtonElement>(row, `.${RowClass.Remove}`);
    remove.setAttribute("aria-label", t(MessageId.ExclusionRemoveLabel, display));
    remove.title = remove.getAttribute("aria-label") ?? "";
    remove.addEventListener("click", () => {
      editExclusions((current) => current.filter((p) => p !== pattern)).catch((e: unknown) =>
        showError(error, t(MessageId.SaveFailed, errorMessage(e))),
      );
    });
    list.append(row);
  }
  byId(ElementId.ExclusionsEmpty).hidden = patterns.length > 0;
  byId<HTMLButtonElement>(ElementId.ExclusionsRemoveAll).disabled = patterns.length === 0;
  // The list may have been emptied in another options page while this one was asking.
  if (patterns.length === 0) closeRemoveAll(false);

  await renderTabAccess(settings);
}

// --- Tab access ---

/**
 * Shows the tab access section, and the note in the exceptions section, while
 * the "tabs" permission is missing and some exception depends on it.
 */
async function renderTabAccess(known?: Settings): Promise<void> {
  const settings = known ?? (await getSettings(settingsStorage));
  const hasExceptions = settings.autoMuteExclusions.length > 0 || settings.autoMuteExclusionsLocalhost;
  const needed = hasExceptions && !(await browser.permissions.contains(TABS_PERMISSION));
  byId(ElementId.ExclusionsAccessNote).hidden = !needed;
  byId(ElementId.TabAccess).hidden = !needed;
}

function initTabAccess(): void {
  const grant = byId<HTMLButtonElement>(ElementId.GrantPermission);
  grant.addEventListener("click", () => {
    browser.permissions
      .request(TABS_PERMISSION)
      .then(() => renderTabAccess())
      .catch(console.error);
  });

  // Follow the permission when it changes in Add-ons Manager.
  browser.permissions.onAdded.addListener(() => void renderTabAccess().catch(console.error));
  browser.permissions.onRemoved.addListener(() => void renderTabAccess().catch(console.error));
}

function initExclusions(): Promise<void> {
  const form = byId<HTMLFormElement>(ElementId.ExclusionForm);
  const input = byId<HTMLInputElement>(ElementId.ExclusionInput);
  const error = byId<HTMLElement>(ElementId.ExclusionError);
  const add = byId<HTMLButtonElement>(ElementId.ExclusionAdd);
  // Nothing to add from an empty field; a disabled submit button also stops Enter from submitting.
  const updateAdd = () => {
    add.disabled = input.value.trim() === "";
  };
  updateAdd();

  input.addEventListener("input", () => {
    error.hidden = true;
    updateAdd();
  });

  byId(ElementId.ExclusionClear).addEventListener("click", () => {
    input.value = "";
    error.hidden = true;
    updateAdd();
    input.focus();
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const result = parseExclusion(input.value);
    if (result.kind === ExclusionKind.Invalid) {
      showError(error, t(result.messageId, result.args));
      return;
    }
    // The request must start before any await so it still counts as a user action.
    const permission = browser.permissions.request(TABS_PERMISSION);
    void (async () => {
      try {
        if (!(await permission)) {
          showError(error, t(MessageId.PermissionDenied));
          return;
        }
        await editExclusions((current) => (current.includes(result.pattern) ? current : [...current, result.pattern]));
        input.value = "";
        error.hidden = true;
        updateAdd();
      } catch (e) {
        showError(error, t(MessageId.SaveFailed, errorMessage(e)));
      }
    })();
  });

  byId(ElementId.ExclusionSort).addEventListener("click", () => {
    exclusionSort = exclusionSort === SortDirection.Ascending ? SortDirection.Descending : SortDirection.Ascending;
    renderExclusions().catch(console.error);
  });

  initRemoveAll(input, error);
  return renderExclusions();
}

/** Hides the "Remove all websites?" question and shows its button again, focused if `focus`. */
function closeRemoveAll(focus: boolean): void {
  const confirm = byId(ElementId.ExclusionsRemoveAllConfirm);
  if (confirm.hidden) return;
  const removeAll = byId<HTMLButtonElement>(ElementId.ExclusionsRemoveAll);
  confirm.hidden = true;
  removeAll.hidden = false;
  if (focus) removeAll.focus();
}

/** "Remove all websites" asks first, in place: the list is saved at once and cannot be restored. */
function initRemoveAll(input: HTMLInputElement, error: HTMLElement): void {
  const removeAll = byId<HTMLButtonElement>(ElementId.ExclusionsRemoveAll);
  const confirm = byId(ElementId.ExclusionsRemoveAllConfirm);

  removeAll.addEventListener("click", () => {
    removeAll.hidden = true;
    confirm.hidden = false;
    // The harmless answer, so pressing Enter again does not clear the list.
    byId(ElementId.ExclusionsRemoveAllNo).focus();
  });
  byId(ElementId.ExclusionsRemoveAllNo).addEventListener("click", () => closeRemoveAll(true));
  confirm.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeRemoveAll(true);
    }
  });
  byId(ElementId.ExclusionsRemoveAllYes).addEventListener("click", () => {
    editExclusions(() => [])
      .then(() => {
        error.hidden = true;
        closeRemoveAll(false);
        input.focus();
      })
      .catch((e: unknown) => showError(error, t(MessageId.SaveFailed, errorMessage(e))));
  });
}

// --- Shortcuts ---

interface Platform {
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
function defaultShortcut(name: string, platform: Platform): string {
  const commands = browser.runtime.getManifest().commands as
    | Record<string, { suggested_key?: Record<string, string | undefined> }>
    | undefined;
  const suggested = commands?.[name]?.suggested_key;
  const platformKey = SUGGESTED_KEY_PLATFORMS[platform.os];
  return (platformKey && suggested?.[platformKey]) || suggested?.default || "";
}

const shortcutDeps: ShortcutToggleDeps = { commands: browser.commands, local: browser.storage.local };

/** Lists the shortcuts: Firefox's while they are on, the kept ones, read-only, while they are off. */
async function renderShortcuts(platform: Platform): Promise<void> {
  const tbody = byId<HTMLTableSectionElement>(ElementId.ShortcutList);
  const template = byId<HTMLTemplateElement>(ElementId.ShortcutRow);
  const [enabled, saved, commands] = await Promise.all([
    areShortcutsEnabled(shortcutDeps.local),
    readSavedShortcuts(shortcutDeps.local),
    browser.commands.getAll(),
  ]);
  const shown = enabled ? commands : commands.map((command) => ({ ...command, shortcut: saved[command.name ?? ""] ?? "" }));

  byId<HTMLInputElement>(ElementId.ShortcutsEnabled).checked = enabled;
  tbody.replaceChildren();
  for (const command of shown) {
    if (!command.name) continue;
    tbody.append(template.content.cloneNode(true));
    const tr = tbody.lastElementChild as HTMLTableRowElement;
    bindShortcutRow(tr, command, shown, platform, enabled);
  }
}

function initShortcuts(platform: Platform): Promise<void> {
  const checkbox = byId<HTMLInputElement>(ElementId.ShortcutsEnabled);
  const error = byId<HTMLElement>(ElementId.ShortcutsEnabledError);
  checkbox.addEventListener("change", () => {
    setShortcutsEnabled(shortcutDeps, checkbox.checked)
      .then(() => {
        error.hidden = true;
      })
      .catch((e: unknown) => showError(error, t(MessageId.SaveFailed, errorMessage(e))))
      .finally(() => void renderShortcuts(platform).catch(console.error));
  });

  // Follow changes made in another options page or in Add-ons Manager.
  browser.commands.onChanged.addListener(() => void renderShortcuts(platform).catch(console.error));
  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === SHORTCUTS_AREA && Object.values(ShortcutStorageKey).some((key) => key in changes)) {
      renderShortcuts(platform).catch(console.error);
    }
  });

  return renderShortcuts(platform);
}

/** Short names for the commands; the full description, which Firefox's own shortcut page shows, is in a tooltip. */
const COMMAND_TITLES: Partial<Record<string, MessageId>> = {
  [Command.ToggleActiveTab]: MessageId.ShortcutTitleActiveTab,
  [Command.ToggleAllTabs]: MessageId.ShortcutTitleAllTabs,
};

function bindShortcutRow(
  row: HTMLTableRowElement,
  command: CommandShortcut,
  commands: CommandShortcut[],
  platform: Platform,
  editable: boolean,
): void {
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
  const changed = normaliseShortcut(current, platform.isMac) !== normaliseShortcut(defaultShortcut(name, platform), platform.isMac);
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
      await renderShortcuts(platform);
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
        void apply(result.shortcut, () => browser.commands.update({ name, shortcut: result.shortcut }));
      }
    }
  });

  reset.addEventListener("click", () => {
    const conflict = conflictWith(defaultShortcut(name, platform));
    if (conflict) {
      showError(error, conflict);
      return;
    }
    void apply("", () => browser.commands.reset(name));
  });
  clear.addEventListener("click", () => {
    void apply("", () => browser.commands.update({ name, shortcut: "" }));
  });
}

// --- Appearance ---

const lookStorage = browser.storage.sync;

const LOOK_RADIOS = {
  [Look.Classic]: ElementId.LookClassic,
  [Look.Nova]: ElementId.LookNova,
} as const satisfies Record<ResolvedLook, string>;

/** Shows a look in the controls and the page; with Automatic on, the radios are disabled and show its pick. */
function showLookControls(look: Look, firefoxVersion: string): void {
  const resolved = resolveLook(look, firefoxVersion);
  byId<HTMLInputElement>(ElementId.LookAuto).checked = look === Look.Auto;
  for (const [radioLook, id] of Object.entries(LOOK_RADIOS)) {
    const radio = byId<HTMLInputElement>(id);
    radio.checked = radioLook === resolved;
    radio.disabled = look === Look.Auto;
  }
  showLook(resolved);
}

async function renderLook(firefoxVersion: string): Promise<void> {
  showLookControls(await readLook(lookStorage), firefoxVersion);
}

async function initAppearance(): Promise<void> {
  const { version } = await browser.runtime.getBrowserInfo();
  await renderLook(version);
  const error = byId(ElementId.LookError);
  const auto = byId<HTMLInputElement>(ElementId.LookAuto);
  const save = (look: Look) => {
    // Shown at once; storage.onChanged then updates any other open options page.
    showLookControls(look, version);
    saveLook(lookStorage, look)
      .then(() => {
        error.hidden = true;
      })
      .catch((e: unknown) => {
        showError(error, t(MessageId.SaveFailed, errorMessage(e)));
        renderLook(version).catch(console.error);
      });
  };
  auto.addEventListener("change", () => save(lookForAutomatic(auto.checked, version)));
  for (const id of Object.values(LOOK_RADIOS)) {
    const radio = byId<HTMLInputElement>(id);
    radio.addEventListener("change", () => {
      if (radio.checked && isLook(radio.value)) save(radio.value);
    });
  }
  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === LOOK_AREA && LOOK_KEY in changes) {
      renderLook(version).catch(console.error);
    }
  });
}

// --- Start ---

async function init(): Promise<void> {
  localize(document);
  const { os } = await browser.runtime.getPlatformInfo();
  const platform: Platform = { os, isMac: os === "mac" };

  // Follow changes made in another options page.
  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== SETTINGS_AREA) return;
    if (BOOLEAN_SETTING_KEYS.some((key) => key in changes)) {
      getSettings(settingsStorage).then(showBooleanSettings).catch(console.error);
    }
    if (SettingKey.AutoMuteExclusions in changes) {
      renderExclusions().catch(console.error);
    } else if (SettingKey.AutoMuteExclusionsLocalhost in changes) {
      renderTabAccess().catch(console.error);
    }
  });

  initTabAccess();
  await Promise.all([initAppearance(), initSettings(), initExclusions(), initShortcuts(platform)]);
}

init().catch(console.error);
