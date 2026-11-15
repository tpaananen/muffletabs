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
