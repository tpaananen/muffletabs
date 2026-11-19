/** "Mute all": the toolbar button and its keyboard shortcut. */
import { type AutoMuteDeps, recheckExclusions } from "../lib/automute.ts";
import { type BadgeDeps, flashNothingToMute, refreshBadge } from "../lib/badge.ts";
import { type GlobalMuteDeps, ToggleResult, toggleGlobalMute } from "../lib/global-mute.ts";

export interface MuteAllDeps {
  globalMute: GlobalMuteDeps;
  autoMute: AutoMuteDeps;
  badge: BadgeDeps;
  /** How long the badge shows "0" when there was nothing to mute; tests shorten it. */
  nothingToMuteMs?: number;
}

/**
 * Mutes every tab, or unmutes the tabs it muted last time, then shows the result on the badge. After a
 * restore, auto-muted tabs that became exceptions while "mute all" was active are unmuted too.
 */
export async function toggleAllTabs(deps: MuteAllDeps): Promise<void> {
  const result = await toggleGlobalMute(deps.globalMute);
  if (result === ToggleResult.Restored) {
    await recheckExclusions(deps.autoMute);
  }
  await refreshBadge(deps.badge);
  if (result === ToggleResult.NothingToMute) {
    await flashNothingToMute(deps.badge, deps.nothingToMuteMs);
  }
}
