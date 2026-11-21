import { LogContext, logError } from "../lib/log.ts";
import { MessageId } from "../lib/messages.ts";
import { areShortcutsEnabled, readSavedShortcuts, setShortcutsEnabled, shortcutStorageChanged } from "../lib/shortcut-toggle.ts";
import { byId, errorMessage, showError } from "../ui/dom.ts";
import type { ShortcutsDeps } from "./deps.ts";
import { ElementId } from "./elements.ts";
import { bindShortcutRow, type Platform } from "./shortcut-row.ts";

/** Lists the shortcuts: Firefox's while they are on, the kept ones, read-only, while they are off. */
async function renderShortcuts(deps: ShortcutsDeps, platform: Platform): Promise<void> {
  const tbody = byId<HTMLTableSectionElement>(ElementId.ShortcutList);
  const template = byId<HTMLTemplateElement>(ElementId.ShortcutRow);
  const [enabled, saved, commands] = await Promise.all([
    areShortcutsEnabled(deps.local),
    readSavedShortcuts(deps.local),
    deps.commands.getAll(),
  ]);
  const shown = enabled ? commands : commands.map((command) => ({ ...command, shortcut: saved[command.name ?? ""] ?? "" }));
  const context = { deps, commands: shown, platform, editable: enabled, rerender: () => renderShortcuts(deps, platform) };

  byId<HTMLInputElement>(ElementId.ShortcutsEnabled).checked = enabled;
  tbody.replaceChildren();
  for (const command of shown) {
    if (!command.name) continue;
    tbody.append(template.content.cloneNode(true));
    const tr = tbody.lastElementChild as HTMLTableRowElement;
    bindShortcutRow(tr, command, context);
  }
}

export function initShortcuts(deps: ShortcutsDeps, platform: Platform): Promise<void> {
  const checkbox = byId<HTMLInputElement>(ElementId.ShortcutsEnabled);
  const error = byId<HTMLElement>(ElementId.ShortcutsEnabledError);
  checkbox.addEventListener("change", () => {
    setShortcutsEnabled(deps, checkbox.checked)
      .then(() => {
        error.hidden = true;
      })
      .catch((e: unknown) => showError(error, deps.t(MessageId.SaveFailed, errorMessage(e))))
      .finally(() => void renderShortcuts(deps, platform).catch(logError(LogContext.RenderShortcuts)));
  });

  // Follow changes made in another options page or in Add-ons Manager.
  deps.commands.onChanged.addListener(() => void renderShortcuts(deps, platform).catch(logError(LogContext.RenderShortcuts)));
  deps.onStorageChanged.addListener((changes, areaName) => {
    if (shortcutStorageChanged(changes, areaName)) {
      renderShortcuts(deps, platform).catch(logError(LogContext.RenderShortcuts));
    }
  });

  return renderShortcuts(deps, platform);
}
