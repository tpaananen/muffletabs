import { ExclusionKind, isExcluded, parseExclusion } from "./exclusions.ts";
import { getSettings, type Settings, type StorageArea, saveSettings } from "./settings.ts";

/** Id of the tab context menu item that adds the tab's website to the exceptions. */
export const TAB_MENU_ID = "allow-sound-on-site";

export interface MenuTab {
  url?: string;
  incognito?: boolean;
  mutedInfo?: { muted: boolean };
}

/**
 * The exception pattern the tab menu item adds for a tab, or null when the item does nothing there: the
 * tab is muted, its address is unknown (no "tabs" permission) or not a website, an exception already covers
 * it, auto-mute is off in the tab's kind of window, or it is a private tab while the exceptions are off there.
 */
export function tabMenuPattern(
  tab: MenuTab,
  settings: Pick<Settings, "autoMuteExclusions" | "autoMuteNormal" | "autoMutePrivate" | "autoMuteExclusionsPrivate">,
): string | null {
  if (tab.mutedInfo?.muted || !tab.url) return null;
  const applies = tab.incognito ? settings.autoMutePrivate && settings.autoMuteExclusionsPrivate : settings.autoMuteNormal;
  if (!applies) return null;
  const result = parseExclusion(tab.url);
  if (result.kind !== ExclusionKind.Pattern) return null;
  if (isExcluded(tab.url, settings.autoMuteExclusions)) return null;
  return result.pattern;
}

/** Adds the website of a tab to the exceptions, unless tabMenuPattern() finds that it does not apply. */
export async function addTabSiteException(storage: StorageArea, tab: MenuTab): Promise<void> {
  const settings = await getSettings(storage);
  const pattern = tabMenuPattern(tab, settings);
  if (pattern === null) return;
  await saveSettings(storage, { autoMuteExclusions: [...settings.autoMuteExclusions, pattern] });
}
