/**
 * Ids and classes in popup.html that the popup script looks up.
 * test/static-ids.test.ts checks that each of these exists in the page.
 */

export const PopupElementId = {
  MutedTabs: "mutedTabs",
  MutedTabRow: "mutedTabRow",
  UnmuteAll: "unmuteAll",
} as const;

/** Classes inside the row template. */
export const PopupRowClass = {
  Switch: "tab-switch",
  Title: "tab-title",
  Host: "tab-host",
  Unmute: "tab-unmute",
} as const;
