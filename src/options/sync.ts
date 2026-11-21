import { LogContext, logError } from "../lib/log.ts";
import { MessageId } from "../lib/messages.ts";
import { readSyncEnabled, setSyncEnabled, syncSwitchChanged } from "../lib/settings-storage.ts";
import { byId, errorMessage, showError } from "../ui/dom.ts";
import type { SyncDeps } from "./deps.ts";
import { ElementId } from "./elements.ts";

/** The "Sync settings" switch. The other sections re-read their settings when it turns, see settingsChanged(). */
export async function initSync(deps: SyncDeps): Promise<void> {
  const { local, sync, t } = deps;
  const checkbox = byId<HTMLInputElement>(ElementId.SyncSettings);
  const error = byId(ElementId.SyncError);
  const render = async () => {
    checkbox.checked = await readSyncEnabled(local);
  };

  // Follow changes made in another options page.
  deps.onStorageChanged.addListener((changes, areaName) => {
    if (syncSwitchChanged(changes, areaName)) render().catch(logError(LogContext.RenderSyncSwitch));
  });

  await render();
  checkbox.addEventListener("change", () => {
    const enabled = checkbox.checked;
    setSyncEnabled(local, sync, enabled)
      .then(() => {
        error.hidden = true;
      })
      .catch((e: unknown) => {
        checkbox.checked = !enabled;
        showError(error, t(MessageId.SaveFailed, errorMessage(e)));
      });
  });
}
