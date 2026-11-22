/** "Mute all": the toolbar button, its keyboard shortcut and the "Mute all" and "Unmute all" buttons of its popup. */
import { type AutoMuteDeps, recheckExclusions } from "../lib/automute.ts";
import { type BadgeDeps, flashNothingToMute, refreshBadge } from "../lib/badge.ts";
import { type GlobalMuteDeps, muteAllUnmuted, restoreGlobalMute, ToggleResult, toggleGlobalMute } from "../lib/global-mute.ts";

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

/** The popup's "Unmute all": restores the tabs "mute all" muted, but never mutes every tab as toggleAllTabs() can. */
export async function restoreAllTabs(deps: MuteAllDeps): Promise<void> {
  if (await restoreGlobalMute(deps.globalMute)) {
    await recheckExclusions(deps.autoMute);
  }
  await refreshBadge(deps.badge);
}

/** The popup's "Mute all unmuted tabs": mutes every tab like toggleAllTabs(), but never restores. */
export async function muteAllTabs(deps: MuteAllDeps): Promise<void> {
  const result = await muteAllUnmuted(deps.globalMute);
  await refreshBadge(deps.badge);
  if (result === ToggleResult.NothingToMute) {
    await flashNothingToMute(deps.badge, deps.nothingToMuteMs);
  }
}
