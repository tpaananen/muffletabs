import { LogContext, logError } from "../lib/log.ts";
import { MessageId } from "../lib/messages.ts";
import { BOOLEAN_SETTING_KEYS, type BooleanSettingKey, getSettings, SettingKey, type Settings, saveSettings } from "../lib/settings.ts";
import { settingsChanged } from "../lib/settings-storage.ts";
import type { AutoMuteDeps } from "./deps.ts";
import { byId, errorMessage, showError } from "./dom.ts";
import { ElementId } from "./elements.ts";
import { TABS_PERMISSION } from "./tab-access.ts";

function showBooleanSettings(settings: Pick<Settings, BooleanSettingKey>, privateAllowed: boolean): void {
  for (const key of BOOLEAN_SETTING_KEYS) {
    byId<HTMLInputElement>(key).checked = settings[key];
  }
  updateDependentSettings(privateAllowed);
}

/**
 * Exclusions in private windows can only be changed while private tabs are auto-muted, and the localhost
 * exception while any tabs are. With both window types off nothing is muted, which the page points out.
 */
function updateDependentSettings(privateAllowed: boolean): void {
  const normalOn = byId<HTMLInputElement>(SettingKey.AutoMuteNormal).checked;
  const privateOn = byId<HTMLInputElement>(SettingKey.AutoMutePrivate).checked;
  const anyOn = normalOn || privateOn;
  byId(ElementId.PrivateHint).hidden = !privateOn || privateAllowed;
  byId<HTMLInputElement>(SettingKey.AutoMuteExclusionsPrivate).disabled = !privateOn;
  byId(ElementId.ExclusionsPrivateHint).hidden = privateOn;
  byId<HTMLInputElement>(SettingKey.AutoMuteExclusionsLocalhost).disabled = !anyOn;
  byId(ElementId.AutoMuteOffNote).hidden = anyOn;
}

/** `defaults` are the platform's, see platformDefaults(). */
export async function initSettings(deps: AutoMuteDeps, defaults: Readonly<Settings>): Promise<void> {
  const { settings: storage, t } = deps;
  /**
   * Whether the extension may run in private windows. Changing that in Add-ons Manager restarts the
   * extension, which reloads this page, so reading it once is enough.
   */
  let privateAllowed = true;
  const updateDependent = () => updateDependentSettings(privateAllowed);

  // Follow changes made in another options page.
  deps.onStorageChanged.addListener((changes, areaName) => {
    if (settingsChanged(changes, areaName, BOOLEAN_SETTING_KEYS)) {
      getSettings(storage, defaults)
        .then((settings) => showBooleanSettings(settings, privateAllowed))
        .catch(logError(LogContext.ShowAutoMuteSettings));
    }
  });

  privateAllowed = await deps.extension.isAllowedIncognitoAccess();
  showBooleanSettings(await getSettings(storage, defaults), privateAllowed);
  for (const key of BOOLEAN_SETTING_KEYS) {
    const checkbox = byId<HTMLInputElement>(key);
    const isLocalhost = key === SettingKey.AutoMuteExclusionsLocalhost;
    // Shown next to the checkbox, which for localhost is in the exceptions section.
    const error = byId<HTMLElement>(isLocalhost ? ElementId.LocalhostError : ElementId.SettingsError);
    checkbox.addEventListener("change", () => {
      const value = checkbox.checked;
      const revert = (message: string) => {
        checkbox.checked = !value;
        updateDependent();
        showError(error, message);
      };
      updateDependent();
      // Like any exception, localhost needs tab addresses. The request must start before any await so it still
      // counts as a user action.
      const permission = isLocalhost && value ? deps.permissions.request(TABS_PERMISSION) : Promise.resolve(true);
      permission
        .then(async (granted) => {
          if (!granted) {
            revert(t(MessageId.LocalhostPermissionDenied));
            return;
          }
          await saveSettings(storage, { [key]: value });
          error.hidden = true;
        })
        .catch((e: unknown) => revert(t(MessageId.SaveFailed, errorMessage(e))));
    });
  }
}
