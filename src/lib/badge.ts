import { type MutedTabsQuery, readTrackedCount, type TrackedCount } from "./global-mute.ts";
import { MessageId } from "./messages.ts";
import type { StorageArea } from "./settings.ts";

export interface BadgeDeps {
  action: {
    setBadgeText(details: { text: string }): Promise<void>;
    setTitle(details: { title: string }): Promise<void>;
    setPopup(details: { popup: string }): Promise<void>;
  };
  tabs: MutedTabsQuery;
  permissions: { contains(permissions: { permissions: string[] }): Promise<boolean> };
  session: StorageArea;
  getMessage(name: MessageId, substitutions?: string | string[]): string;
}

/** How long the badge shows "0" when "mute all" found nothing to mute. */
export const NOTHING_TO_MUTE_MS = 1500;

/** The popup that lists the tabs "mute all" muted, or else the unmuted tabs, relative to the extension's root. */
export const MUTED_TABS_POPUP = "popup/popup.html";

/** Shows "0" for a moment when "mute all" found nothing to mute, then the usual badge again. */
export async function flashNothingToMute(deps: BadgeDeps, ms = NOTHING_TO_MUTE_MS): Promise<void> {
  await deps.action.setBadgeText({ text: "0" });
  await new Promise((resolve) => setTimeout(resolve, ms));
  await refreshBadge(deps);
}

/** The tooltip for the button's current job. */
function actionTitle(deps: BadgeDeps, { tracked, muted }: TrackedCount, popup: boolean): string {
  // The popup lists the tracked tabs while there are any, muted or not; a click without it restores only muted ones.
  if (popup)
    return tracked > 0 ? deps.getMessage(MessageId.ActionTitleList, String(muted)) : deps.getMessage(MessageId.ActionTitleListUnmuted);
  return muted > 0 ? deps.getMessage(MessageId.ActionTitleRestore, String(muted)) : deps.getMessage(MessageId.ActionTitleMute);
}

/**
 * Shows how many of the tabs "mute all" tracks are muted, or nothing when none are. While tab titles are readable
 * (the optional "tabs" permission), a click opens a list instead of muting or restoring all tabs: of the tabs
 * "mute all" muted while it is active, else of the unmuted tabs. With a popup set, Firefox does not fire
 * action.onClicked.
 */
export async function refreshBadge(deps: BadgeDeps): Promise<void> {
  const [count, hasTabs] = await Promise.all([
    readTrackedCount(deps.session, deps.tabs),
    deps.permissions.contains({ permissions: ["tabs"] }),
  ]);
  await Promise.all([
    deps.action.setBadgeText({ text: count.muted > 0 ? String(count.muted) : "" }),
    deps.action.setTitle({ title: actionTitle(deps, count, hasTabs) }),
    deps.action.setPopup({ popup: hasTabs ? MUTED_TABS_POPUP : "" }),
  ]);
}
