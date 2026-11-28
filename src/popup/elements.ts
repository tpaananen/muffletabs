/**
 * Ids and classes in popup.html that the popup script looks up.
 * test/static-ids.test.ts checks that each of these exists in the page.
 */

export const PopupElementId = {
  Heading: "popupHeading",
  TrackingHint: "trackingHint",
  MutedTabs: "mutedTabs",
  MutedTabRow: "mutedTabRow",
  UnmuteAll: "unmuteAll",
  MuteAll: "muteAll",
  NothingToMute: "nothingToMute",
} as const;

/** Classes inside the row template. */
export const PopupRowClass = {
  Switch: "tab-switch",
  Title: "tab-title",
  Site: "tab-site",
  Favicon: "tab-favicon",
  Host: "tab-host",
  Unmute: "tab-unmute",
  Mute: "tab-mute",
  /** Both the Unmute and the Mute button: the row's one button that acts on its tab. */
  Action: "tab-action",
} as const;
