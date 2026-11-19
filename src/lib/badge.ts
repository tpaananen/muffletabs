import { readGloballyMuted } from "./global-mute.ts";
import { MessageId } from "./messages.ts";
import type { StorageArea } from "./settings.ts";

export interface BadgeDeps {
  action: {
    setBadgeText(details: { text: string }): Promise<void>;
    setTitle(details: { title: string }): Promise<void>;
  };
  session: StorageArea;
  getMessage(name: MessageId, substitutions?: string | string[]): string;
}

/** How long the badge shows "0" when "mute all" found nothing to mute. */
export const NOTHING_TO_MUTE_MS = 1500;

/** Shows "0" for a moment when "mute all" found nothing to mute, then the usual badge again. */
export async function flashNothingToMute(deps: BadgeDeps, ms = NOTHING_TO_MUTE_MS): Promise<void> {
  await deps.action.setBadgeText({ text: "0" });
  await new Promise((resolve) => setTimeout(resolve, ms));
  await refreshBadge(deps);
}

/** Shows how many tabs "mute all" will restore, or nothing when it is not active. */
export async function refreshBadge(deps: BadgeDeps): Promise<void> {
  const count = (await readGloballyMuted(deps.session)).length;
  await Promise.all([
    deps.action.setBadgeText({ text: count > 0 ? String(count) : "" }),
    deps.action.setTitle({
      title: count > 0 ? deps.getMessage(MessageId.ActionTitleRestore, String(count)) : deps.getMessage(MessageId.ActionTitleMute),
    }),
  ]);
}
