import { LogContext, logError } from "../lib/log.ts";
import { byId } from "../ui/dom.ts";
import type { ToolbarDeps } from "./deps.ts";
import { ElementId } from "./elements.ts";
import { TABS_PERMISSION } from "./tab-access.ts";

/**
 * Enables the icon while the toolbar button opens its list of tabs, which it does whenever tab access is
 * granted, see refreshBadge(). Without it a click does nothing.
 */
export async function renderToolbarIcon(deps: ToolbarDeps): Promise<void> {
  byId<HTMLButtonElement>(ElementId.ToolbarIcon).disabled = !(await deps.permissions.contains(TABS_PERMISSION));
}

/**
 * A click on the icon, or anywhere on the text beside it, opens the toolbar button's list: people rarely point
 * at the icon itself. A click that ends selecting some of the text does not.
 */
export function initToolbar(deps: ToolbarDeps): Promise<void> {
  const icon = byId<HTMLButtonElement>(ElementId.ToolbarIcon);
  // The icon's own clicks, also from the keyboard, reach the area too, so only the area listens.
  // Firefox opens the popup only from inside the click handler itself, so nothing is awaited before it.
  byId(ElementId.ToolbarExplainer).addEventListener("click", () => {
    if (icon.disabled || document.getSelection()?.isCollapsed === false) return;
    deps.action.openPopup().catch(logError(LogContext.OpenTabList));
  });

  const render = () => void renderToolbarIcon(deps).catch(logError(LogContext.RenderToolbarIcon));
  deps.permissions.onAdded.addListener(render);
  deps.permissions.onRemoved.addListener(render);
  return renderToolbarIcon(deps);
}
