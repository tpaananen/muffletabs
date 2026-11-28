/**
 * "Mute all": the toolbar button, its keyboard shortcut and the "Mute all" and "Unmute all" buttons of its popup,
 * and the popup's Mute button for a single tab.
 */
import { type AutoMuteDeps, recheckExclusions } from "../lib/automute.ts";
import { type BadgeDeps, flashNothingToMute, refreshBadge } from "../lib/badge.ts";
import {
  type GlobalMuteDeps,
  muteAllUnmuted,
  muteAndTrack,
  RestoreResult,
  restoreGlobalMute,
  ToggleResult,
  toggleGlobalMute,
} from "../lib/global-mute.ts";

export interface MuteAllDeps {
  globalMute: GlobalMuteDeps;
  autoMute: AutoMuteDeps;
  badge: BadgeDeps;
  /** How long the badge shows "0" when there was nothing to mute; tests shorten it. */
  nothingToMuteMs?: number;
}

/**
 * Mutes every tab, or unmutes the tabs it muted last time, then shows the result on the badge. Whenever "mute
 * all" ends up inactive, auto-muted tabs that became exceptions while it was active are unmuted too.
 */
export async function toggleAllTabs(deps: MuteAllDeps): Promise<void> {
  const result = await toggleGlobalMute(deps.globalMute);
  if (result !== ToggleResult.Muted) {
    await recheckExclusions(deps.autoMute);
  }
  await refreshBadge(deps.badge);
  if (result === ToggleResult.NothingToMute) {
    await flashNothingToMute(deps.badge, deps.nothingToMuteMs);
  }
}

/** The popup's "Unmute all": restores the tabs "mute all" muted, but never mutes every tab as toggleAllTabs() can. */
export async function restoreAllTabs(deps: MuteAllDeps): Promise<void> {
  if ((await restoreGlobalMute(deps.globalMute)) !== RestoreResult.Nothing) {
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

/** The popup's Mute button for a tab that is not tracked yet: mutes it and adds it to the tracked tabs. */
export async function muteOneTab(deps: MuteAllDeps, tabId: number): Promise<void> {
  await muteAndTrack(deps.globalMute, tabId);
  await refreshBadge(deps.badge);
}
