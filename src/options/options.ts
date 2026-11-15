import { getSettings, saveSettings, type Settings } from "../lib/settings.ts";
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
  for (const key of Object.keys(settings) as (keyof Settings)[]) {
    const checkbox = byId<HTMLInputElement>(key);
    checkbox.checked = settings[key];
    checkbox.addEventListener("change", () => {
      saveSettings(browser.storage.local, { [key]: checkbox.checked }).catch(console.error);
    });
  }

  const privateAllowed = await browser.extension.isAllowedIncognitoAccess();
  byId("privateHint").hidden = privateAllowed;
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
  await Promise.all([initSettings(), renderShortcuts(os === "mac")]);
}

init().catch(console.error);
