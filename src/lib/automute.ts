import type { Settings } from "./settings.ts";

export interface TabMuteState {
  incognito: boolean;
  mutedInfo?: { muted: boolean };
}

/** Decides whether a newly created tab should be muted. */
export function shouldAutoMute(tab: TabMuteState, settings: Settings): boolean {
  if (tab.mutedInfo?.muted) {
    return false;
  }
  return tab.incognito ? settings.autoMutePrivate : settings.autoMuteNormal;
}
