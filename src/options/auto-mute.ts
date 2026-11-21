import { LogContext, logError } from "../lib/log.ts";
import { MessageId } from "../lib/messages.ts";
import { BOOLEAN_SETTING_KEYS, type BooleanSettingKey, getSettings, SettingKey, type Settings, saveSettings } from "../lib/settings.ts";
import { settingsChanged } from "../lib/settings-storage.ts";
import { byId, errorMessage, showError } from "../ui/dom.ts";
import type { AutoMuteDeps } from "./deps.ts";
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

interface PageState {
  /**
   * Whether the extension may run in private windows. Changing that in Add-ons Manager restarts the
   * extension, which reloads this page, so reading it once is enough.
   */
  privateAllowed: boolean;
}

/** `defaults` are the platform's, see platformDefaults(). */
export async function initSettings(deps: AutoMuteDeps, defaults: Readonly<Settings>): Promise<void> {
  const state: PageState = { privateAllowed: true };
  followOtherPages(deps, defaults, state);
  state.privateAllowed = await deps.extension.isAllowedIncognitoAccess();
  showBooleanSettings(await getSettings(deps.settings, defaults), state.privateAllowed);
  for (const key of BOOLEAN_SETTING_KEYS) {
    saveOnChange(deps, key, state);
  }
}

/** Follow changes made in another options page. */
function followOtherPages(deps: AutoMuteDeps, defaults: Readonly<Settings>, state: Readonly<PageState>): void {
  deps.onStorageChanged.addListener((changes, areaName) => {
    if (settingsChanged(changes, areaName, BOOLEAN_SETTING_KEYS)) {
      getSettings(deps.settings, defaults)
        .then((settings) => showBooleanSettings(settings, state.privateAllowed))
        .catch(logError(LogContext.ShowAutoMuteSettings));
    }
  });
}

/** Saves the checkbox for `key` when it changes, reverting it and showing an error if that fails. */
function saveOnChange(deps: AutoMuteDeps, key: BooleanSettingKey, state: Readonly<PageState>): void {
  const { t } = deps;
  const checkbox = byId<HTMLInputElement>(key);
  const error = errorElement(key);
  checkbox.addEventListener("change", () => {
    const value = checkbox.checked;
    const revert = (message: string) => {
      checkbox.checked = !value;
      updateDependentSettings(state.privateAllowed);
      showError(error, message);
    };
    updateDependentSettings(state.privateAllowed);
    requestNeededPermission(deps, key, value)
      .then(async (granted) => {
        if (!granted) {
          revert(t(MessageId.LocalhostPermissionDenied));
        } else {
          await saveSettings(deps.settings, { [key]: value });
          error.hidden = true;
        }
      })
      .catch((e: unknown) => revert(t(MessageId.SaveFailed, errorMessage(e))));
  });
}

/** Shown next to the checkbox, which for localhost is in the exceptions section. */
function errorElement(key: BooleanSettingKey): HTMLElement {
  return byId<HTMLElement>(key === SettingKey.AutoMuteExclusionsLocalhost ? ElementId.LocalhostError : ElementId.SettingsError);
}

/**
 * Like any exception, localhost needs tab addresses. Call this before any await so the request still counts as
 * a user action. Resolves to true when no permission is needed.
 */
function requestNeededPermission(deps: AutoMuteDeps, key: BooleanSettingKey, value: boolean): Promise<boolean> {
  return key === SettingKey.AutoMuteExclusionsLocalhost && value ? deps.permissions.request(TABS_PERMISSION) : Promise.resolve(true);
}
