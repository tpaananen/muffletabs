import { LogContext, logError } from "../lib/log.ts";
import { getSettings, type Settings } from "../lib/settings.ts";
import { byId } from "../ui/dom.ts";
import type { TabAccessDeps } from "./deps.ts";
import { ElementId } from "./elements.ts";

/** Exclusions need tab addresses, which only this optional permission reports. */
export const TABS_PERMISSION: browser.permissions.Permissions = { permissions: ["tabs"] };

/**
 * Shows the tab access section, and the note in the exceptions section, while
 * the "tabs" permission is missing and some exception depends on it.
 */
export async function renderTabAccess(deps: TabAccessDeps, known?: Settings): Promise<void> {
  const settings = known ?? (await getSettings(deps.settings));
  const hasExceptions = settings.autoMuteExclusions.length > 0 || settings.autoMuteExclusionsLocalhost;
  const needed = hasExceptions && !(await deps.permissions.contains(TABS_PERMISSION));
  byId(ElementId.ExclusionsAccessNote).hidden = !needed;
  byId(ElementId.TabAccess).hidden = !needed;
}

export function initTabAccess(deps: TabAccessDeps): void {
  const render = () => void renderTabAccess(deps).catch(logError(LogContext.RenderTabAccess));
  byId<HTMLButtonElement>(ElementId.GrantPermission).addEventListener("click", () => {
    deps.permissions.request(TABS_PERMISSION).then(render).catch(logError(LogContext.RequestTabAccess));
  });

  // Follow the permission when it changes in Add-ons Manager.
  deps.permissions.onAdded.addListener(render);
  deps.permissions.onRemoved.addListener(render);
}
