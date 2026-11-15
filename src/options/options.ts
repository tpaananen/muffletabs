import { parseExclusion } from "../lib/exclusions.ts";
import { BOOLEAN_SETTING_KEYS, getSettings, saveSettings } from "../lib/settings.ts";
import { keyEventToShortcut } from "../lib/shortcut.ts";

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// --- Auto-mute settings ---

async function initSettings(): Promise<void> {
  const settings = await getSettings(browser.storage.local);
  for (const key of BOOLEAN_SETTING_KEYS) {
    const checkbox = byId<HTMLInputElement>(key);
    checkbox.checked = settings[key];
    checkbox.addEventListener("change", () => {
      saveSettings(browser.storage.local, { [key]: checkbox.checked }).catch(console.error);
    });
  }

  const privateAllowed = await browser.extension.isAllowedIncognitoAccess();
  byId("privateHint").hidden = privateAllowed;
}

// --- Auto-mute exclusions ---

const TABS_PERMISSION: browser.permissions.Permissions = { permissions: ["tabs"] };

async function readExclusions(): Promise<string[]> {
  return (await getSettings(browser.storage.local)).autoMuteExclusions;
}

async function saveExclusions(patterns: string[]): Promise<void> {
  await saveSettings(browser.storage.local, { autoMuteExclusions: patterns });
  await renderExclusions();
}

async function renderExclusions(): Promise<void> {
  const patterns = await readExclusions();
  const list = byId<HTMLUListElement>("exclusions");
  const template = byId<HTMLTemplateElement>("exclusionRow");

  list.replaceChildren();
  for (const pattern of patterns) {
    const row = template.content.cloneNode(true) as DocumentFragment;
    row.querySelector<HTMLElement>(".pattern")!.textContent = pattern;
    row.querySelector(".remove")!.addEventListener("click", () => {
      readExclusions()
        .then((current) => saveExclusions(current.filter((p) => p !== pattern)))
        .catch(console.error);
    });
    list.append(row);
  }

  const granted = await browser.permissions.contains(TABS_PERMISSION);
  byId("permissionHint").hidden = granted || patterns.length === 0;
}

function initExclusions(): Promise<void> {
  const form = byId<HTMLFormElement>("exclusionForm");
  const input = byId<HTMLInputElement>("exclusionInput");
  const error = byId<HTMLElement>("exclusionError");

  const showError = (message: string) => {
    error.textContent = message;
    error.hidden = false;
  };

  input.addEventListener("input", () => {
    error.hidden = true;
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const result = parseExclusion(input.value);
    if (result.kind === "invalid") {
      showError(result.reason);
      return;
    }
    // The request must start before any await so it still counts as a user action.
    const permission = browser.permissions.request(TABS_PERMISSION);
    void (async () => {
      try {
        if (!(await permission)) {
          showError("Firefox needs access to tab addresses to recognise these sites. Nothing was added.");
          return;
        }
        const current = await readExclusions();
        if (!current.includes(result.pattern)) {
          await saveExclusions([...current, result.pattern]);
        } else {
          await renderExclusions();
        }
        input.value = "";
        error.hidden = true;
      } catch (e) {
        showError(errorMessage(e));
      }
    })();
  });

  byId("grantPermission").addEventListener("click", () => {
    browser.permissions.request(TABS_PERMISSION).then(renderExclusions).catch(console.error);
  });

  // Keep the hint in sync when the permission changes in Add-ons Manager.
  browser.permissions.onAdded.addListener(() => void renderExclusions().catch(console.error));
  browser.permissions.onRemoved.addListener(() => void renderExclusions().catch(console.error));

  return renderExclusions();
}

// --- Shortcuts ---

async function renderShortcuts(isMac: boolean): Promise<void> {
  const tbody = byId<HTMLTableSectionElement>("shortcuts");
  const template = byId<HTMLTemplateElement>("shortcutRow");
  const commands = await browser.commands.getAll();

  tbody.replaceChildren();
  for (const command of commands) {
    if (!command.name) continue;
    const row = template.content.cloneNode(true) as DocumentFragment;
    tbody.append(row);
    const tr = tbody.lastElementChild as HTMLTableRowElement;
    bindShortcutRow(tr, command.name, command.description ?? command.name, command.shortcut ?? "", isMac);
  }
}

function bindShortcutRow(row: HTMLTableRowElement, name: string, description: string, current: string, isMac: boolean): void {
  const input = row.querySelector<HTMLInputElement>(".shortcut")!;
  const error = row.querySelector<HTMLElement>(".error")!;
  row.querySelector<HTMLElement>(".description")!.textContent = description;

  const showCurrent = () => {
    input.value = current;
    input.placeholder = "Not set";
    input.classList.remove("recording");
  };
  const showError = (message: string) => {
    error.textContent = message;
    error.hidden = false;
  };
  const clearError = () => {
    error.hidden = true;
  };
  const apply = async (shortcut: string, action: () => Promise<void>) => {
    try {
      await action();
      clearError();
      await renderShortcuts(isMac);
    } catch (e) {
      showError(shortcut ? `Firefox did not accept “${shortcut}”: ${errorMessage(e)}` : errorMessage(e));
    }
  };

  showCurrent();

  input.addEventListener("focus", () => {
    input.value = "";
    input.placeholder = "Press a key combination…";
    input.classList.add("recording");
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
    const result = keyEventToShortcut(event, isMac);
    switch (result.kind) {
      case "incomplete":
        return;
      case "invalid":
        showError(result.reason);
        return;
      case "shortcut":
        input.blur();
        void apply(result.shortcut, () => browser.commands.update({ name, shortcut: result.shortcut }));
    }
  });

  row.querySelector(".reset")!.addEventListener("click", () => {
    void apply("", () => browser.commands.reset(name));
  });
  row.querySelector(".clear")!.addEventListener("click", () => {
    void apply("", () => browser.commands.update({ name, shortcut: "" }));
  });
}

async function init(): Promise<void> {
  const { os } = await browser.runtime.getPlatformInfo();
  await Promise.all([initSettings(), initExclusions(), renderShortcuts(os === "mac")]);
}

init().catch(console.error);
