import { ExclusionKind, parseExclusion } from "../lib/exclusions.ts";
import { MessageId } from "../lib/messages.ts";
import {
  BOOLEAN_SETTING_KEYS,
  type BooleanSettingKey,
  getSettings,
  SETTINGS_AREA,
  SettingKey,
  type Settings,
  saveSettings,
} from "../lib/settings.ts";
import { type CommandShortcut, findShortcutConflict, keyEventToShortcut } from "../lib/shortcut.ts";
import { createQueue } from "../lib/tracked-tabs.ts";
import { ElementId, RECORDING_CLASS, RowClass } from "./elements.ts";

const settingsStorage = browser.storage.sync;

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
  for (const template of root.querySelectorAll("template")) {
    localize(template.content);
  }
}

// --- Auto-mute settings ---

function showBooleanSettings(settings: Pick<Settings, BooleanSettingKey>): void {
  for (const key of BOOLEAN_SETTING_KEYS) {
    byId<HTMLInputElement>(key).checked = settings[key];
  }
  updateDependentSettings();
}

/** Exclusions in private windows can only be changed while private tabs are auto-muted. */
function updateDependentSettings(): void {
  const privateOn = byId<HTMLInputElement>(SettingKey.AutoMutePrivate).checked;
  byId<HTMLInputElement>(SettingKey.AutoMuteExclusionsPrivate).disabled = !privateOn;
  byId(ElementId.ExclusionsPrivateHint).hidden = privateOn;
}

async function initSettings(): Promise<void> {
  const error = byId<HTMLElement>(ElementId.SettingsError);
  showBooleanSettings(await getSettings(settingsStorage));
  for (const key of BOOLEAN_SETTING_KEYS) {
    const checkbox = byId<HTMLInputElement>(key);
    checkbox.addEventListener("change", () => {
      const value = checkbox.checked;
      updateDependentSettings();
      saveSettings(settingsStorage, { [key]: value }).then(
        () => {
          error.hidden = true;
        },
        (e: unknown) => {
          checkbox.checked = !value;
          updateDependentSettings();
          showError(error, t(MessageId.SaveFailed, errorMessage(e)));
        },
      );
    });
  }

  const privateAllowed = await browser.extension.isAllowedIncognitoAccess();
  byId(ElementId.PrivateHint).hidden = privateAllowed;
}

// --- Auto-mute exclusions ---

const TABS_PERMISSION: browser.permissions.Permissions = { permissions: ["tabs"] };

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

async function renderExclusions(): Promise<void> {
  const patterns = await readExclusions();
  const list = byId<HTMLUListElement>(ElementId.ExclusionList);
  const template = byId<HTMLTemplateElement>(ElementId.ExclusionRow);
  const error = byId<HTMLElement>(ElementId.ExclusionError);

  list.replaceChildren();
  for (const pattern of patterns) {
    const row = template.content.cloneNode(true) as DocumentFragment;
    select<HTMLElement>(row, `.${RowClass.Pattern}`).textContent = pattern;
    const remove = select<HTMLButtonElement>(row, `.${RowClass.Remove}`);
    remove.setAttribute("aria-label", t(MessageId.ExclusionRemoveLabel, pattern));
    remove.addEventListener("click", () => {
      editExclusions((current) => current.filter((p) => p !== pattern)).catch((e: unknown) =>
        showError(error, t(MessageId.SaveFailed, errorMessage(e))),
      );
    });
    list.append(row);
  }

  const granted = await browser.permissions.contains(TABS_PERMISSION);
  byId(ElementId.PermissionHint).hidden = granted || patterns.length === 0;
}

function initExclusions(): Promise<void> {
  const form = byId<HTMLFormElement>(ElementId.ExclusionForm);
  const input = byId<HTMLInputElement>(ElementId.ExclusionInput);
  const error = byId<HTMLElement>(ElementId.ExclusionError);

  input.addEventListener("input", () => {
    error.hidden = true;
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
      } catch (e) {
        showError(error, t(MessageId.SaveFailed, errorMessage(e)));
      }
    })();
  });

  byId(ElementId.GrantPermission).addEventListener("click", () => {
    browser.permissions.request(TABS_PERMISSION).then(renderExclusions).catch(console.error);
  });

  // Keep the hint in sync when the permission changes in Add-ons Manager.
  browser.permissions.onAdded.addListener(() => void renderExclusions().catch(console.error));
  browser.permissions.onRemoved.addListener(() => void renderExclusions().catch(console.error));

  return renderExclusions();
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

async function renderShortcuts(platform: Platform): Promise<void> {
  const tbody = byId<HTMLTableSectionElement>(ElementId.ShortcutList);
  const template = byId<HTMLTemplateElement>(ElementId.ShortcutRow);
  const commands = await browser.commands.getAll();

  tbody.replaceChildren();
  for (const command of commands) {
    if (!command.name) continue;
    tbody.append(template.content.cloneNode(true));
    const tr = tbody.lastElementChild as HTMLTableRowElement;
    bindShortcutRow(tr, command, commands, platform);
  }
}

function bindShortcutRow(row: HTMLTableRowElement, command: CommandShortcut, commands: CommandShortcut[], platform: Platform): void {
  const name = command.name ?? "";
  const description = command.description || name;
  const current = command.shortcut ?? "";
  const input = select<HTMLInputElement>(row, `.${RowClass.Shortcut}`);
  const error = select<HTMLElement>(row, `.${RowClass.Error}`);
  const reset = select<HTMLButtonElement>(row, `.${RowClass.Reset}`);
  const clear = select<HTMLButtonElement>(row, `.${RowClass.Clear}`);

  select<HTMLElement>(row, `.${RowClass.Description}`).textContent = description;
  error.id = `shortcutError-${name}`;
  input.setAttribute("aria-describedby", error.id);
  input.setAttribute("aria-label", t(MessageId.ShortcutInputLabel, description));
  reset.setAttribute("aria-label", t(MessageId.ShortcutResetLabel, description));
  clear.setAttribute("aria-label", t(MessageId.ShortcutClearLabel, description));

  /** Message for a shortcut another command already uses, if any. */
  const conflictWith = (shortcut: string): string | undefined => {
    const other = findShortcutConflict(shortcut, name, commands, platform.isMac);
    return other && t(MessageId.ShortcutConflict, [shortcut, other.description || other.name || ""]);
  };
  // Both may already be equal if they were set in Firefox's own shortcut page.
  const existingConflict = conflictWith(current);

  const showCurrent = () => {
    input.value = current;
    input.placeholder = t(MessageId.ShortcutNotSet);
    input.classList.remove(RECORDING_CLASS);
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
      showError(error, shortcut ? t(MessageId.ShortcutRejected, [shortcut, errorMessage(e)]) : errorMessage(e));
    }
  };

  showCurrent();

  input.addEventListener("focus", () => {
    input.value = "";
    input.placeholder = t(MessageId.ShortcutRecording);
    input.classList.add(RECORDING_CLASS);
    clearError();
  });
  input.addEventListener("blur", showCurrent);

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

// --- Start ---

async function init(): Promise<void> {
  localize(document);
  const { os } = await browser.runtime.getPlatformInfo();
  const platform: Platform = { os, isMac: os === "mac" };

  // Follow changes made in another options page or in Add-ons Manager.
  browser.commands.onChanged.addListener(() => void renderShortcuts(platform).catch(console.error));
  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== SETTINGS_AREA) return;
    if (BOOLEAN_SETTING_KEYS.some((key) => key in changes)) {
      getSettings(settingsStorage).then(showBooleanSettings).catch(console.error);
    }
    if (SettingKey.AutoMuteExclusions in changes) {
      renderExclusions().catch(console.error);
    }
  });

  await Promise.all([initSettings(), initExclusions(), renderShortcuts(platform)]);
}

init().catch(console.error);
